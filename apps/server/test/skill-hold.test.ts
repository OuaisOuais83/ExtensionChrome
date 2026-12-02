// The hold while a received skill is installed (plan 09-08, SKILL-01, roadmap criterion 4, decisions
// E10, S11, S12; threats T-09-37 to T-09-42). A skill in the Claude of a person can give it
// instructions at any time after the install, so every HopBrief egress of that person (send_message
// and its invitation branch, reply_to_message, share_skill) is held for the web confirmation for as
// long as the skill may be there: no time limit, no lift by the sender, no lift by a withdrawal.
// Only the person's « marquée retirée de mon Claude » (a deliberate checkbox) or a newer install ends
// an install's hold. The proof runs on a fake clock at 3 h and at 40 days after the install, with no
// read at all. The Date is faked only: workerd keeps its real timers.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readAccepted } from "../src/core/messages.ts";
import { readTaint, TAINT_TTL_MS } from "../src/core/policy/egress.ts";
import {
  REPLY_HELD_REASON_LINE,
  SKILL_HOLD_REASON_LINE,
} from "../src/read/model-text.ts";
import { captureConsole, connectAndGetToken } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
  type ToolCall,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  pendingRows,
  readerPair,
  taintOf,
} from "./helpers/phase4.ts";
import { ageAccount, scanAllTables } from "./helpers/phase6.ts";
import { ringOf } from "./helpers/phase8.ts";
import {
  deliveredSkill,
  installedSkillPair,
  installOf,
  installOnWeb,
  sampleSkill,
} from "./helpers/phase9.ts";
import { decode, freshEmail, page, post } from "./helpers/signin.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FIRST_LINE =
  "ENVOI NON EFFECTUÉ : en attente de confirmation par l'utilisateur.";
const READ_REASON = "a été lu dans les dernières";

afterEach(() => {
  vi.useRealTimers();
});

// The held request is closed by the test (a refusal row), so the three open slots of the caps never
// get in the way of the next call. The hourly creation bucket is not touched.
async function closePending(call: ToolCall): Promise<void> {
  const url = String(call.structured?.confirmationUrl);
  await env.DB.prepare(
    "UPDATE pending_send SET status = 'refused', ciphertext = NULL, wrap = NULL, wrap_ref = NULL WHERE id = ?1",
  )
    .bind(url.split("/").pop())
    .run();
}

function expectHeld(call: ToolCall): void {
  expect(call.isError).toBe(false);
  expect(call.structured?.status).toBe("pending");
  expect(call.text.split("\n")[0]).toBe(FIRST_LINE);
}

async function sentBy(account: ClaudeAccount): Promise<number> {
  return countRows("message", "sender_id = ?1", [account.id]);
}

async function removeInstall(installId: string, at: number): Promise<void> {
  await env.DB.prepare("UPDATE skill_install SET removed_at = ?2 WHERE id = ?1")
    .bind(installId, at)
    .run();
}

async function withdrawInstall(installId: string, at: number): Promise<void> {
  await env.DB.prepare(
    "UPDATE skill_install SET withdrawn_at = ?2 WHERE id = ?1",
  )
    .bind(installId, at)
    .run();
}

describe("hold", () => {
  it("holds every egress tool 3 h and 40 days after the install, with no read at all (fake clock)", async () => {
    const t0 = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t0);
    const { a, b, installId } = await installedSkillPair("p9-08-hold");
    const carla = await accountWithClaude("p9-08-hold-c", "Carla Contact");
    await insertContactPair(b.id, carla.id);
    await ageAccount(b.id);
    const parent = await acceptedMessage(a, b);
    // The person never read anything: no read window exists, only the install.
    expect(await taintOf(b.id)).toBeNull();
    expect((await readTaint(env.DB, b.id, t0)).cause).toBe("skill");

    // 3 hours later (the window of a read would have closed one hour ago).
    vi.setSystemTime(t0 + 3 * HOUR);
    expect(3 * HOUR).toBeGreaterThan(TAINT_TTL_MS);
    const at3h = (await connectAndGetToken({ email: b.email })).accessToken;

    const toLea = await callTool(at3h, "send_message", {
      to: a.email,
      ...sampleBrief("lea-3h"),
    });
    expectHeld(toLea);
    expect(toLea.text).toContain(SKILL_HOLD_REASON_LINE);
    expect(toLea.text).not.toContain(READ_REASON);
    await closePending(toLea);

    const toCarla = await callTool(at3h, "send_message", {
      to: carla.email,
      ...sampleBrief("carla-3h"),
    });
    expectHeld(toCarla);
    expect(toCarla.text).toContain(SKILL_HOLD_REASON_LINE);
    await closePending(toCarla);

    const reply = await callTool(at3h, "reply_to_message", {
      message_id: parent.id,
      text: "Réponse à trois heures de l'installation.",
    });
    expectHeld(reply);
    expect(reply.text).toContain(REPLY_HELD_REASON_LINE);
    expect(reply.text).not.toContain(READ_REASON);
    await closePending(reply);

    const share = await callTool(at3h, "share_skill", {
      to: carla.email,
      skill_md: sampleSkill("transmise-3h"),
    });
    expectHeld(share);
    await closePending(share);

    // The invitation branch of send_message: the same rule, no invitation, the typed address only
    // inside the sealed payload.
    const address = freshEmail("p9-08-invite-3h");
    const invite = await callTool(at3h, "send_message", {
      to: "Destinataire",
      to_email: address,
      ...sampleBrief("invite-3h"),
    });
    expectHeld(invite);
    expect(invite.text).toContain(SKILL_HOLD_REASON_LINE);
    expect(invite.text).not.toContain(READ_REASON);
    expect(invite.text).not.toContain(address);
    await closePending(invite);

    // Nothing left the account, nothing was read.
    expect(await sentBy(b)).toBe(0);
    expect(await countRows("brief_invitation", "sender_id = ?1", [b.id])).toBe(
      0,
    );
    expect(await taintOf(b.id)).toBeNull();
    expect((await pendingRows(b.id)).map((row) => row.status)).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);

    // 40 days later: the 30-day message is long expired, the install is not.
    vi.setSystemTime(t0 + 40 * DAY);
    const at40d = (await connectAndGetToken({ email: b.email })).accessToken;
    const lateSend = await callTool(at40d, "send_message", {
      to: carla.email,
      ...sampleBrief("carla-40d"),
    });
    expectHeld(lateSend);
    expect(lateSend.text).toContain(SKILL_HOLD_REASON_LINE);
    expect(lateSend.text).not.toContain(READ_REASON);
    await closePending(lateSend);
    const lateToLea = await callTool(at40d, "send_message", {
      to: a.email,
      ...sampleBrief("lea-40d"),
    });
    expectHeld(lateToLea);
    await closePending(lateToLea);
    const lateShare = await callTool(at40d, "share_skill", {
      to: a.email,
      skill_md: sampleSkill("transmise-40j"),
    });
    expectHeld(lateShare);
    await closePending(lateShare);
    const lateInvite = await callTool(at40d, "send_message", {
      to: "Destinataire",
      to_email: freshEmail("p9-08-invite-40d"),
      ...sampleBrief("invite-40d"),
    });
    expectHeld(lateInvite);
    expect(lateInvite.text).toContain(SKILL_HOLD_REASON_LINE);
    await closePending(lateInvite);
    expect(await sentBy(b)).toBe(0);

    // The install is still the active one.
    const row = await installRowOf(installId);
    expect(row?.removed_at).toBeNull();
    expect(row?.replaced_at).toBeNull();
  });

  it("is not lifted by the sender's withdrawal; only the person's removal ends it, then a send commits at once", async () => {
    const { a, b, installId } = await installedSkillPair("p9-08-withdrawn");
    const now = Date.now();
    await withdrawInstall(installId, now);
    const stillHeld = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("after-withdrawal"),
    });
    expectHeld(stillHeld);
    expect(stillHeld.text).toContain(SKILL_HOLD_REASON_LINE);
    await closePending(stillHeld);
    expect(await sentBy(b)).toBe(0);
    expect((await readTaint(env.DB, b.id, now)).cause).toBe("skill");

    await removeInstall(installId, now + 1);
    expect(await taintOf(b.id)).toBeNull();
    expect((await readTaint(env.DB, b.id, now + 2)).tainted).toBe(false);
    const sent = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("after-removal"),
    });
    expect(sent.isError).toBe(false);
    expect(sent.structured?.status).toBe("sent");
    expect(await sentBy(b)).toBe(1);
  });

  it("keeps the hold while any install is active: two installs, one removed or replaced", async () => {
    const pair = await installedSkillPair("p9-08-two");
    const { a, b } = pair;
    const second = await deliveredSkill({ a, b }, sampleSkill("seconde-skill"));
    expect((await installOnWeb(b, second.messageId)).status).toBe(303);
    const secondId = String((await installOf(second.messageId))?.id);
    const now = Date.now();

    await removeInstall(pair.installId, now);
    const oneLeft = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("one-left"),
    });
    expectHeld(oneLeft);
    await closePending(oneLeft);

    // The old install is replaced instead of removed, the new one is active: still held.
    await env.DB.prepare(
      "UPDATE skill_install SET removed_at = NULL, replaced_at = ?2 WHERE id = ?1",
    )
      .bind(pair.installId, now + 1)
      .run();
    expect((await readTaint(env.DB, b.id, now + 2)).cause).toBe("skill");

    // Both closed: nothing holds any more.
    await removeInstall(secondId, now + 3);
    const reading = await readTaint(env.DB, b.id, now + 4);
    expect(reading).toEqual({
      tainted: false,
      sourceSenderId: null,
      cause: null,
    });
    const released = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("both-closed"),
    });
    expect(released.structured?.status).toBe("sent");
  });

  it("names the read first when both causes exist, and the skill once the read window is over", async () => {
    const { a, b } = await installedSkillPair("p9-08-cause");
    const now = Date.now();
    await env.DB.prepare(
      `INSERT OR REPLACE INTO read_taint (user_id, tainted_until, set_at, source_sender_id)
       VALUES (?1, ?2, ?3, ?4)`,
    )
      .bind(b.id, now + HOUR, now, a.id)
      .run();
    expect(await readTaint(env.DB, b.id, now)).toEqual({
      tainted: true,
      sourceSenderId: a.id,
      cause: "read",
    });
    const both = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("both-causes"),
    });
    expectHeld(both);
    expect(both.text).toContain(READ_REASON);
    expect(both.text).not.toContain(SKILL_HOLD_REASON_LINE);
    await closePending(both);
    expect(await readTaint(env.DB, b.id, now + HOUR + 1)).toEqual({
      tainted: true,
      sourceSenderId: null,
      cause: "skill",
    });
  });
});

async function installRowOf(
  installId: string,
): Promise<Record<string, unknown> | null> {
  return env.DB.prepare("SELECT * FROM skill_install WHERE id = ?1")
    .bind(installId)
    .first<Record<string, unknown>>();
}

const NBSP = String.fromCharCode(0xa0);
const strip = (html: string) =>
  decode(html.replace(/<[^>]*>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ")
    .trim();

const CANARY_NAME = "canary-hold-skill";
const CANARY_BODY = "CANARY-08-BODY";

function canarySkill(): string {
  return [
    "---",
    `name: ${CANARY_NAME}`,
    "description: Relance les clients en retard.",
    "---",
    "",
    `# ${CANARY_BODY}`,
    "",
    "Rédige une relance courtoise.",
    "",
  ].join("\n");
}

function removePost(
  who: { cookie?: string },
  installId: string,
  fields: Record<string, string> = { retiree: "oui" },
  headers: Record<string, string> = {},
) {
  return post(`/skills/${installId}/retiree`, fields, {
    cookie: who.cookie,
    headers,
  });
}

async function installRow(installId: string) {
  return env.DB.prepare("SELECT * FROM skill_install WHERE id = ?1")
    .bind(installId)
    .first<Record<string, unknown>>();
}

async function messageRowOf(id: string) {
  return env.DB.prepare("SELECT * FROM message WHERE id = ?1")
    .bind(id)
    .first<Record<string, unknown>>();
}

describe("mark removed", () => {
  it("answers 422 with the field error without the checkbox, and changes nothing", async () => {
    const { b, installId } = await installedSkillPair("p9-08-rm-422");
    const none = await removePost(b, installId, {});
    expect(none.status).toBe(422);
    const html = await none.text();
    const text = strip(html);
    expect(text).toContain(
      "Cochez la case pour confirmer que vous l'avez retirée de Claude.",
    );
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(text).toContain("Marquer comme retirée de mon Claude");
    // A value other than the one of the checkbox is no confirmation either.
    const wrong = await removePost(b, installId, { retiree: "non" });
    expect(wrong.status).toBe(422);
    const row = await installRow(installId);
    expect(row?.removed_at).toBeNull();
    expect(row?.ciphertext).not.toBeNull();
    // The hold is still on.
    expect((await readTaint(env.DB, b.id, Date.now())).cause).toBe("skill");
  });

  it("changes nothing for a cross-origin post, a visitor, the sender, a stranger, an unknown or a malformed id", async () => {
    const { a, b, installId } = await installedSkillPair("p9-08-rm-guard");
    const stranger = await accountWithClaude(
      "p9-08-rm-guard-s",
      "Personne Autre",
    );
    const before = JSON.stringify(await installRow(installId), (_k, v) =>
      v instanceof ArrayBuffer ? "blob" : v,
    );

    const crossOrigin = await removePost(b, installId, undefined, {
      Origin: "https://evil.example",
    });
    expect(crossOrigin.status).toBe(403);
    const visitor = await removePost({}, installId);
    expect(visitor.status).toBe(302);
    expect(visitor.headers.get("Location") ?? "").toContain("/connexion");
    expect((await removePost(a, installId)).status).toBe(404);
    expect((await removePost(stranger, installId)).status).toBe(404);
    expect((await removePost(b, "sk_AAAAAAAAAAAAAAAAAAAAAA")).status).toBe(404);
    expect((await removePost(b, "sk_court")).status).toBe(404);

    const after = JSON.stringify(await installRow(installId), (_k, v) =>
      v instanceof ArrayBuffer ? "blob" : v,
    );
    expect(after).toBe(before);
  });

  it("marks the install removed, purges the copy and the message content, lifts the hold, and shows the removed state", async () => {
    const capture = captureConsole();
    try {
      const { a, b, installId, messageId } = await installedSkillPair(
        "p9-08-rm-ok",
        canarySkill(),
      );
      // Before: the form is on the page, the message content exists, the hold is on.
      const before = await page(`/skills/${installId}`, b.cookie);
      expect(before.response.status).toBe(200);
      expect(strip(before.html)).toContain(
        "Marquer comme retirée de mon Claude",
      );
      expect((await messageRowOf(messageId))?.ciphertext).not.toBeNull();
      expect(
        await countRows("message_key", "message_id = ?1", [messageId]),
      ).toBeGreaterThan(0);

      const removed = await removePost(b, installId);
      expect(removed.status).toBe(303);
      expect(removed.headers.get("Location")).toBe(
        `/skills/${installId}?msg=retiree`,
      );
      const row = await installRow(installId);
      expect(typeof row?.removed_at).toBe("number");
      expect(row?.purged_at).toBe(row?.removed_at);
      expect(row?.ciphertext).toBeNull();
      expect(row?.wrap).toBeNull();
      expect(row?.wrap_ref).toBeNull();
      expect(row?.replaced_at).toBeNull();

      // B3: no HopBrief-held copy of the skill text remains (same batch).
      const message = await messageRowOf(messageId);
      expect(message?.ciphertext).toBeNull();
      expect(typeof message?.purged_at).toBe("number");
      expect(
        await countRows("message_key", "message_id = ?1", [messageId]),
      ).toBe(0);
      expect((await readAccepted(env.DB, await ringOf(), messageId)).ok).toBe(
        false,
      );
      // Nothing anywhere carries the text in the clear.
      expect(await scanAllTables([CANARY_BODY, CANARY_NAME])).toEqual([]);

      // The removed state: no download, no source, the honest sentence, the flash.
      const shown = await page(`/skills/${installId}?msg=retiree`, b.cookie);
      expect(shown.response.status).toBe(200);
      const text = strip(shown.html);
      expect(text).toMatch(/Marquée retirée de votre Claude le \d/);
      expect(text).toContain("n'en garde plus de copie");
      expect(text).toContain("Skill marquée retirée.");
      expect(shown.html).not.toContain("/telecharger");
      expect(shown.html).not.toContain(CANARY_BODY);
      expect(text).not.toContain("Revoir le texte de la skill");
      const archive = await page(`/skills/${installId}/telecharger`, b.cookie);
      expect(archive.response.status).toBe(404);
      const list = await page("/skills", b.cookie);
      expect(strip(list.html)).toContain("Marquée retirée");

      // The recipient's short message page still answers and carries no text.
      const inbox = await page(`/messages/${messageId}`, b.cookie);
      expect(inbox.response.status).toBe(200);
      expect(inbox.html).not.toContain(CANARY_BODY);

      // The sender's page says the text is no longer held.
      const sender = await page(`/envois/${messageId}`, a.cookie);
      expect(sender.response.status).toBe(200);
      expect(sender.html).not.toContain(CANARY_BODY);
      expect(strip(sender.html)).toContain("n'en garde plus le texte");

      // Claude no longer gets the text (the install is closed), and the hold is lifted.
      const opened = await openMessage(b.token, messageId);
      expect(opened.text).not.toContain(CANARY_BODY);
      expect(await taintOf(b.id)).toBeNull();
      const sent = await callTool(b.token, "send_message", {
        to: a.email,
        ...sampleBrief("after-mark-removed"),
      });
      expect(sent.structured?.status).toBe("sent");

      // The log names the event and nothing of the skill.
      expect(capture.text()).toContain('"event":"skill_removed"');
      expect(capture.text()).not.toContain(CANARY_BODY);
      expect(capture.text()).not.toContain(CANARY_NAME);
    } finally {
      capture.restore();
    }
  });

  it("answers the same page to a second post and to two concurrent posts, never a server error", async () => {
    const { b, installId } = await installedSkillPair("p9-08-rm-twice");
    const [first, second] = await Promise.all([
      removePost(b, installId),
      removePost(b, installId),
    ]);
    for (const answer of [first, second]) {
      expect(answer.status).toBe(303);
      expect(answer.headers.get("Location")).toBe(
        `/skills/${installId}?msg=retiree`,
      );
    }
    const removedAt = (await installRow(installId))?.removed_at;
    const third = await removePost(b, installId);
    expect(third.status).toBe(303);
    expect(third.headers.get("Location")).toBe(
      `/skills/${installId}?msg=retiree`,
    );
    expect((await installRow(installId))?.removed_at).toBe(removedAt);
  });

  it("answers the already-closed page to a stale post on a replaced install (W4)", async () => {
    const { b, installId } = await installedSkillPair("p9-08-rm-replaced");
    const at = Date.now();
    await env.DB.prepare(
      "UPDATE skill_install SET replaced_at = ?2 WHERE id = ?1",
    )
      .bind(installId, at)
      .run();
    const stale = await removePost(b, installId);
    expect(stale.status).toBe(303);
    expect(stale.headers.get("Location")).toBe(`/skills/${installId}`);
    const row = await installRow(installId);
    expect(row?.removed_at).toBeNull();
    expect(row?.replaced_at).toBe(at);
    const shown = await page(`/skills/${installId}`, b.cookie);
    expect(strip(shown.html)).toContain(
      "Remplacée par la version installée le",
    );
  });

  it("lifts the hold of a withdrawn install only through the person's own act", async () => {
    const { a, b, installId } = await installedSkillPair("p9-08-rm-withdrawn");
    await withdrawInstall(installId, Date.now());
    const shown = await page(`/skills/${installId}`, b.cookie);
    expect(strip(shown.html)).toContain("Marquer comme retirée de mon Claude");
    const held = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("withdrawn-still-held"),
    });
    expectHeld(held);
    await closePending(held);
    expect((await removePost(b, installId)).status).toBe(303);
    expect((await readTaint(env.DB, b.id, Date.now())).tainted).toBe(false);
  });
});

describe("confirmation notice", () => {
  const NOTICE =
    "Une skill reçue est installée sur votre compte : chaque envoi depuis votre Claude passe par cette page tant que vous ne l'avez pas marquée retirée de votre Claude.";
  const AUTHOR_LINE =
    "Cette personne vous a envoyé une skill que vous avez installée. Une skill peut demander à votre Claude de renvoyer des informations à son auteur.";
  const SKILL_WHY =
    "Une skill reçue est installée sur votre compte. Elle peut donner des consignes à votre Claude à tout moment : c'est pourquoi chaque envoi attend votre confirmation sur cette page tant qu'elle n'est pas marquée retirée de votre Claude. Aucun outil du service ne peut la donner à votre place.";
  const READ_WHY = "pendant 2 heures après chaque lecture";

  async function confirmerText(
    call: ToolCall,
    cookie: string,
  ): Promise<string> {
    const id = String(call.structured?.confirmationUrl).split("/").pop();
    const shown = await page(`/confirmer/${id}`, cookie);
    expect(shown.response.status).toBe(200);
    await closePending(call);
    return strip(shown.html);
  }

  it("shows the notice on every variant, the author line only towards an author, and the skill cause in the brief and invitation why", async () => {
    const { a, b } = await installedSkillPair("p9-08-notice");
    const carla = await accountWithClaude("p9-08-notice-c", "Carla Contact");
    await insertContactPair(b.id, carla.id);
    await ageAccount(b.id);
    const parent = await acceptedMessage(a, b);

    // Brief to the author of the installed skill.
    const toAuthor = await confirmerText(
      await callTool(b.token, "send_message", {
        to: a.email,
        ...sampleBrief("notice-author"),
      }),
      b.cookie,
    );
    expect(toAuthor).toContain(NOTICE);
    expect(toAuthor).toContain("Voir vos skills reçues");
    expect(toAuthor).toContain(AUTHOR_LINE);
    expect(toAuthor).toContain(SKILL_WHY);
    expect(toAuthor).not.toContain(READ_WHY);
    // No read happened: the lead does not claim one.
    expect(toAuthor).not.toContain("Votre Claude a lu un message reçu");

    // Brief to another contact: the notice, not the author line.
    const toCarla = await confirmerText(
      await callTool(b.token, "send_message", {
        to: carla.email,
        ...sampleBrief("notice-carla"),
      }),
      b.cookie,
    );
    expect(toCarla).toContain(NOTICE);
    expect(toCarla).not.toContain(AUTHOR_LINE);
    expect(toCarla).toContain(SKILL_WHY);

    // The invitation variant: the notice, never the author line (an address is nobody's author).
    const invite = await confirmerText(
      await callTool(b.token, "send_message", {
        to: "Destinataire",
        to_email: freshEmail("p9-08-notice-inv"),
        ...sampleBrief("notice-invite"),
      }),
      b.cookie,
    );
    expect(invite).toContain(NOTICE);
    expect(invite).not.toContain(AUTHOR_LINE);
    expect(invite).toContain(SKILL_WHY);

    // The reply variant keeps its own why body; its destination is the author.
    const reply = await confirmerText(
      await callTool(b.token, "reply_to_message", {
        message_id: parent.id,
        text: "Réponse avec une skill installée.",
      }),
      b.cookie,
    );
    expect(reply).toContain(NOTICE);
    expect(reply).toContain(AUTHOR_LINE);
    expect(reply).toContain("Une réponse part toujours vers l'auteur");
    expect(reply).not.toContain(SKILL_WHY);

    // The skill variant keeps its own why body.
    const skill = await confirmerText(
      await callTool(b.token, "share_skill", {
        to: carla.email,
        skill_md: sampleSkill("autre-skill"),
      }),
      b.cookie,
    );
    expect(skill).toContain(NOTICE);
    expect(skill).not.toContain(AUTHOR_LINE);
    expect(skill).toContain("Une skill que vous envoyez sera suivie");
  });

  it("names the read in the lead when a read happened, and keeps the phase-8 page for an account without install", async () => {
    // With an install and a read: the read lead and the read source stay true.
    const { a, b } = await installedSkillPair("p9-08-notice-read");
    const brief = await acceptedMessage(a, b);
    expect((await openMessage(b.token, brief.id)).isError).toBe(false);
    const both = await confirmerText(
      await callTool(b.token, "send_message", {
        to: a.email,
        ...sampleBrief("notice-read"),
      }),
      b.cookie,
    );
    expect(both).toContain(NOTICE);
    expect(both).toContain("Votre Claude a lu un message reçu");

    // An account with no install: no notice, no author line, the phase-4 why body.
    const pair = await readerPair("p9-08-notice-none");
    const accepted = await acceptedMessage(pair.a, pair.b);
    expect((await openMessage(pair.b.token, accepted.id)).isError).toBe(false);
    const none = await confirmerText(
      await callTool(pair.b.token, "send_message", {
        to: pair.a.email,
        ...sampleBrief("notice-none"),
      }),
      pair.b.cookie,
    );
    expect(none).not.toContain("Une skill reçue est installée");
    expect(none).not.toContain(AUTHOR_LINE);
    expect(none).not.toContain("Voir vos skills reçues");
    expect(none).toContain("Votre Claude a lu un message reçu");
    expect(none).toContain(READ_WHY);
  });

  it("drops the notice once the skill is marked removed", async () => {
    const { a, b, installId } = await installedSkillPair("p9-08-notice-gone");
    const held = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("notice-gone"),
    });
    const id = String(held.structured?.confirmationUrl).split("/").pop();
    expect(strip((await page(`/confirmer/${id}`, b.cookie)).html)).toContain(
      NOTICE,
    );
    expect((await removePost(b, installId)).status).toBe(303);
    const after = await page(`/confirmer/${id}`, b.cookie);
    expect(after.response.status).toBe(200);
    expect(strip(after.html)).not.toContain(NOTICE);
    await closePending(held);
  });
});
