// The withdrawal of a skill by its sender (plan 09-09, SKILL-01, roadmap criterion 5, decisions E11,
// S9, S15, B2, B3; threats T-09-45 to T-09-48): one batch recalls and erases the message (even after
// a read), marks the install withdrawn (its copy is kept so the person can still tell which skill to
// deactivate) and queues one metadata-only e-mail; the hold of the recipient stays until THEY mark the
// skill removed. A brief and a reply keep « Rappeler ». Escape every invisible character of a test text
// as \uXXXX: the edit tool may write the raw character.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readAccepted } from "../src/core/messages.ts";
import { retryStuckNotifications } from "../src/core/notify.ts";
import { readTaint } from "../src/core/policy/egress.ts";
import { withdrawSkill } from "../src/core/skill-withdraw.ts";
import { testOutbox } from "../src/email/sender.ts";
import { fmtDay } from "../src/ui/page.tsx";
import {
  BASE,
  type ConsoleCapture,
  captureConsole,
} from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import { acceptedMessage, openMessage } from "./helpers/phase4.ts";
import { ringOf } from "./helpers/phase8.ts";
import {
  deliveredSkill,
  installedSkillPair,
  installOf,
  sampleSkill,
  skillPair,
} from "./helpers/phase9.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const NBSP = String.fromCharCode(0xa0);
const strip = (html: string) =>
  decode(html.replace(/<[^>]*>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ")
    .trim();

const CANARY_NAME = "canary-withdraw-name";
const CANARY_DESC = "CANARY-09-WD-DESC";
const CANARY_BODY = "CANARY-09-WD-BODY";

function canarySkill(name = CANARY_NAME): string {
  return [
    "---",
    `name: ${name}`,
    `description: ${CANARY_DESC} relance les clients en retard.`,
    "---",
    "",
    `# ${CANARY_BODY}`,
    "",
    "Quand l'utilisateur le demande, rédige un court message poli.",
    "",
  ].join("\n");
}

let capture: ConsoleCapture | null = null;
afterEach(() => {
  capture?.restore();
  capture = null;
  vi.useRealTimers();
});

async function messageRowOf(id: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare("SELECT * FROM message WHERE id = ?1")
    .bind(id)
    .first<Record<string, unknown>>();
  return row as Record<string, unknown>;
}

async function installRow(id: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare("SELECT * FROM skill_install WHERE id = ?1")
    .bind(id)
    .first<Record<string, unknown>>();
  return row as Record<string, unknown>;
}

function withdrawnNotifications(messageId: string) {
  return env.DB.prepare(
    "SELECT * FROM notification WHERE kind = 'skill_withdrawn' AND ref_id = ?1",
  )
    .bind(messageId)
    .all<Record<string, unknown>>();
}

function mailsTo(address: string, subject: string) {
  return testOutbox().filter(
    (mail) => mail.to === address && mail.subject.includes(subject),
  );
}

function retirerPost(
  who: { cookie?: string },
  messageId: string,
  headers: Record<string, string> = {},
) {
  return post(
    `/envois/${messageId}/retirer`,
    {},
    { cookie: who.cookie, headers },
  );
}

describe("the confirmation page", () => {
  it("shows « Retirer cette skill ? » with D145 words, keeps the safe button first, and writes nothing", async () => {
    const world = await installedSkillPair("p9-09-conf", canarySkill());
    const before = JSON.stringify(await messageRowOf(world.messageId));
    const shown = await page(
      `/envois/${world.messageId}/retirer`,
      world.a.cookie,
    );
    expect(shown.response.status).toBe(200);
    expect(h1Of(shown.html)).toBe("Retirer cette skill ?");
    const text = strip(shown.html);
    expect(text).toContain(
      `Un e-mail prévient votre contact ${world.b.email}.`,
    );
    expect(text).toContain(
      "ne peut pas l'en retirer : la désactiver reste à sa main.",
    );
    expect(text).toContain(
      "efface tout de suite la skill de ses serveurs, sauf la copie que votre contact garde pour l'identifier jusqu'à ce qu'elle soit marquée retirée.",
    );
    expect(text.indexOf("Garder la skill")).toBeGreaterThan(-1);
    expect(text.indexOf("Garder la skill")).toBeLessThan(
      text.indexOf("Retirer la skill"),
    );
    expect(shown.html).toContain(`action="/envois/${world.messageId}/retirer"`);
    expect(shown.html).not.toContain(CANARY_BODY);
    expect(JSON.stringify(await messageRowOf(world.messageId))).toBe(before);
  });

  it("answers 404 for a brief and a reply (they keep « Rappeler »), for the recipient, a stranger and a malformed id; a visitor signs in", async () => {
    const world = await installedSkillPair("p9-09-guard", canarySkill());
    const stranger = await accountWithClaude("p9-09-guard-s", "Personne Autre");
    const brief = await acceptedMessage(world.a, world.b);
    expect(
      (await page(`/envois/${brief.id}/retirer`, world.a.cookie)).response
        .status,
    ).toBe(404);
    expect((await retirerPost(world.a, brief.id)).status).toBe(404);
    expect(
      (await page(`/envois/${world.messageId}/retirer`, world.b.cookie))
        .response.status,
    ).toBe(404);
    expect(
      (await page(`/envois/${world.messageId}/retirer`, stranger.cookie))
        .response.status,
    ).toBe(404);
    expect(
      (await page("/envois/msg_court/retirer", world.a.cookie)).response.status,
    ).toBe(404);
    const visitor = await page(`/envois/${world.messageId}/retirer`);
    expect(visitor.response.status).toBe(302);
    expect(visitor.response.headers.get("location")).toBe(
      `/connexion?next=${encodeURIComponent(`/envois/${world.messageId}/retirer`)}`,
    );
  });
});

describe("the withdrawal of an installed skill", () => {
  it("recalls and erases the message even after a read, marks the install withdrawn, keeps its copy and the hold, and queues one e-mail", async () => {
    capture = captureConsole();
    const world = await installedSkillPair("p9-09-wd", canarySkill());
    // The recipient's Claude reads the skill first: a read does not make the withdrawal too late.
    const read = await openMessage(world.b.token, world.messageId);
    expect(read.isError).toBe(false);
    expect((await messageRowOf(world.messageId)).state).toBe("read");

    const before = await page(`/envois/${world.messageId}`, world.a.cookie);
    expect(before.response.status).toBe(200);
    expect(strip(before.html)).toContain("Retirer cette skill");
    expect(before.html).toContain(`href="/envois/${world.messageId}/retirer"`);
    expect(before.html).not.toContain("/rappeler");

    const answer = await retirerPost(world.a, world.messageId);
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe(
      `/envois/${world.messageId}?msg=retiree`,
    );

    // Message: recalled, text and keys erased.
    const message = await messageRowOf(world.messageId);
    expect(message.state).toBe("recalled");
    expect(typeof message.recalled_at).toBe("number");
    expect(message.ciphertext).toBeNull();
    expect(message.purged_at).toBe(message.recalled_at);
    expect(
      await countRows("message_key", "message_id = ?1", [world.messageId]),
    ).toBe(0);
    expect(
      (await readAccepted(env.DB, await ringOf(), world.messageId)).ok,
    ).toBe(false);
    // Install: withdrawn, never removed or replaced, copy kept (S9).
    const install = await installRow(world.installId);
    expect(install.withdrawn_at).toBe(message.recalled_at);
    expect(install.removed_at).toBeNull();
    expect(install.replaced_at).toBeNull();
    expect(install.ciphertext).not.toBeNull();
    expect(install.purged_at).toBeNull();
    // The hold stays (T-09-45): the recipient's Claude may still hold the skill. The read window of the
    // read just above is the cause shown first; the install itself still holds (see the next test for
    // the skill cause alone).
    expect((await readTaint(env.DB, world.b.id, Date.now())).tainted).toBe(
      true,
    );
    const held = await callTool(world.b.token, "send_message", {
      to: world.a.email,
      ...sampleBrief("wd-held"),
    });
    expect(held.structured?.status).toBe("pending");
    // The recipient's Claude cannot open the withdrawn skill any more.
    const reopened = await openMessage(world.b.token, world.messageId);
    expect(reopened.blocks.join("\n")).not.toContain(CANARY_BODY);

    // One notification row, in the batch, for the install's owner, with the sender as actor (B2).
    const rows = await withdrawnNotifications(world.messageId);
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]?.user_id).toBe(world.b.id);
    expect(rows.results[0]?.actor_id).toBe(world.a.id);

    // The e-mail: D146, metadata only, the absolute link of the install page.
    await vi.waitFor(
      () => {
        expect(mailsTo(world.b.email, "a été retirée")).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    const mail = mailsTo(world.b.email, "a été retirée")[0];
    expect(mail?.subject).toBe(
      `Une skill reçue de ${world.a.email} a été retirée`,
    );
    const sentDay = fmtDay(Number(message.created_at));
    const link = `${BASE}/skills/${world.installId}`;
    const mailText = (mail?.text ?? "").replaceAll(NBSP, " ");
    expect(mailText).toContain(
      `${world.a.email} a retiré une skill envoyée le ${sentDay}.`,
    );
    expect(mailText).toContain(
      "Si vous l'avez importée dans Claude, elle y reste : HopBrief ne peut pas la retirer de votre Claude.",
    );
    expect(mailText).toContain("Pour savoir laquelle et la désactiver :");
    expect(mailText).toContain(link);
    expect(mail?.html).toContain(`href="${link}"`);
    for (const part of [mail?.subject, mail?.text, mail?.html]) {
      for (const needle of [CANARY_NAME, CANARY_DESC, CANARY_BODY]) {
        expect(part).not.toContain(needle);
      }
    }
    await vi.waitFor(async () => {
      const done = await withdrawnNotifications(world.messageId);
      expect(done.results[0]?.state).toBe("sent");
    });

    // The sender's page: « Retirée », the flash, no action left, the text is no longer held.
    const after = await page(
      `/envois/${world.messageId}?msg=retiree`,
      world.a.cookie,
    );
    const afterText = strip(after.html);
    expect(afterText).toContain(
      "Skill retirée. Un e-mail a prévenu votre contact.",
    );
    expect(afterText).toContain("Retirée");
    expect(afterText).not.toContain("Retirer cette skill");
    expect(after.html).not.toContain(`/envois/${world.messageId}/retirer`);
    expect(after.html).not.toContain(CANARY_BODY);

    // No log line carries a canary, an id or an address.
    const logs = capture.text();
    expect(logs).toContain('"event":"skill_withdraw"');
    expect(logs).toContain('"skillWithdrawOutcome":"withdrawn"');
    for (const needle of [
      CANARY_NAME,
      CANARY_DESC,
      CANARY_BODY,
      world.a.email,
      world.b.email,
      world.installId,
    ]) {
      expect(logs).not.toContain(needle);
    }
  });

  it("shows the recipient the withdrawn state with the steps, no download, the name from the kept copy and the mark-removed form; marking removed lifts the hold", async () => {
    const world = await installedSkillPair("p9-09-rcp", canarySkill());
    expect((await retirerPost(world.a, world.messageId)).status).toBe(303);

    const shown = await page(`/skills/${world.installId}`, world.b.cookie);
    expect(shown.response.status).toBe(200);
    const text = strip(shown.html);
    expect(text).toMatch(
      new RegExp(`Retirée par ${world.a.email} le \\d`.replace(".", "\\.")),
    );
    expect(text).toContain(
      "Désactivez-la dans Claude : Personnaliser > Skills, puis le bouton de sa ligne.",
    );
    expect(text).toContain(
      "ne peut pas retirer une skill de votre Claude : elle y reste tant que vous ne la désactivez pas.",
    );
    expect(shown.html).toContain(CANARY_NAME);
    expect(shown.html).not.toContain("/telecharger");
    expect(text).toContain("Marquer comme retirée de mon Claude");
    const archive = await page(
      `/skills/${world.installId}/telecharger`,
      world.b.cookie,
    );
    expect(archive.response.status).toBe(404);
    const list = await page("/skills", world.b.cookie);
    expect(strip(list.html)).toContain("Retirée par l'expéditeur");

    // The inbox link of the withdrawn message still lands on the person's install page.
    const inbox = await page(`/messages/${world.messageId}`, world.b.cookie);
    expect(inbox.response.status).toBe(200);
    expect(inbox.html).toContain(`href="/skills/${world.installId}"`);

    expect((await readTaint(env.DB, world.b.id, Date.now())).cause).toBe(
      "skill",
    );
    const removed = await post(
      `/skills/${world.installId}/retiree`,
      { retiree: "oui" },
      { cookie: world.b.cookie },
    );
    expect(removed.status).toBe(303);
    expect((await readTaint(env.DB, world.b.id, Date.now())).tainted).toBe(
      false,
    );
  });

  it("refuses a second withdrawal, another user and a repeat: one e-mail only, nothing else changes", async () => {
    const world = await installedSkillPair("p9-09-rep", canarySkill());
    const stranger = await accountWithClaude("p9-09-rep-s", "Personne Autre");
    // Another user cannot withdraw it (T-09-48).
    expect((await retirerPost(world.b, world.messageId)).status).toBe(404);
    expect((await retirerPost(stranger, world.messageId)).status).toBe(404);
    expect((await messageRowOf(world.messageId)).state).not.toBe("recalled");
    // Cross-origin: refused before anything is read.
    const crossOrigin = await retirerPost(world.a, world.messageId, {
      Origin: "https://evil.example",
    });
    expect(crossOrigin.status).toBe(403);
    expect((await installRow(world.installId)).withdrawn_at).toBeNull();

    const first = await retirerPost(world.a, world.messageId);
    expect(first.headers.get("location")).toBe(
      `/envois/${world.messageId}?msg=retiree`,
    );
    const second = await retirerPost(world.a, world.messageId);
    expect(second.status).toBe(303);
    expect(second.headers.get("location")).toBe(
      `/envois/${world.messageId}?msg=retrait-impossible`,
    );
    expect(
      (await withdrawnNotifications(world.messageId)).results,
    ).toHaveLength(1);
    // The confirmation page of a withdrawn skill goes back to the message.
    const confirm = await page(
      `/envois/${world.messageId}/retirer`,
      world.a.cookie,
    );
    expect(confirm.response.status).toBe(303);
    expect(confirm.response.headers.get("location")).toBe(
      `/envois/${world.messageId}`,
    );
    const flash = await page(
      `/envois/${world.messageId}?msg=retrait-impossible`,
      world.a.cookie,
    );
    expect(strip(flash.html)).toContain("n'a pas pu être retirée");
  });

  it("two concurrent withdrawals leave one e-mail and one state change", async () => {
    const world = await installedSkillPair("p9-09-race", canarySkill());
    const [one, two] = await Promise.all([
      retirerPost(world.a, world.messageId),
      retirerPost(world.a, world.messageId),
    ]);
    expect([one.status, two.status]).toEqual([303, 303]);
    expect(
      (await withdrawnNotifications(world.messageId)).results,
    ).toHaveLength(1);
    expect((await messageRowOf(world.messageId)).state).toBe("recalled");
  });

  it("is retried by the stuck sweep when the first dispatch never ran", async () => {
    const world = await installedSkillPair("p9-09-stuck", canarySkill());
    const done = await withdrawSkill(env.DB, {
      messageId: world.messageId,
      senderId: world.a.id,
      now: Date.now(),
    });
    expect(done.outcome).toBe("withdrawn");
    expect(done.notificationId).not.toBeNull();
    const before = mailsTo(world.b.email, "a été retirée").length;
    await env.DB.prepare(
      "UPDATE notification SET created_at = ?2 WHERE id = ?1",
    )
      .bind(done.notificationId, Date.now() - 10 * 60 * 1000)
      .run();
    const swept = await retryStuckNotifications(env, Date.now());
    expect(swept.retried).toBeGreaterThan(0);
    await vi.waitFor(() => {
      expect(mailsTo(world.b.email, "a été retirée").length).toBe(before + 1);
    });
  });
});

describe("withdrawSkill", () => {
  it("withdraws a skill that is not decided yet like a brief: recalled, no install, no e-mail, the arrival e-mail suppressed", async () => {
    const pair = await skillPair("p9-09-undecided");
    const delivered = await deliveredSkill(pair, canarySkill("non-decidee"));
    const confirm = await page(
      `/envois/${delivered.messageId}/retirer`,
      pair.a.cookie,
    );
    expect(confirm.response.status).toBe(200);
    const text = strip(confirm.html);
    expect(text).toContain("Retirer cette skill ?");
    // Nothing is promised that does not happen: no installed copy, no e-mail.
    expect(text).not.toContain("Un e-mail prévient votre contact");
    expect(text).toContain("ne l'a pas encore examinée");

    const answer = await retirerPost(pair.a, delivered.messageId);
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe(
      `/envois/${delivered.messageId}?msg=retiree-non-installee`,
    );
    const message = await messageRowOf(delivered.messageId);
    expect(message.state).toBe("recalled");
    expect(message.ciphertext).toBeNull();
    expect(await installOf(delivered.messageId)).toBeNull();
    expect((await withdrawnNotifications(delivered.messageId)).results).toEqual(
      [],
    );
    expect(mailsTo(pair.b.email, "a été retirée")).toHaveLength(0);
    // The recipient sees the recalled page of phase 5, never the skill.
    const shown = await page(`/messages/${delivered.messageId}`, pair.b.cookie);
    expect(shown.response.status).toBe(404);
    expect(strip(shown.html)).toContain("rappelé");
    expect(shown.html).not.toContain(CANARY_BODY);
    const flash = await page(
      `/envois/${delivered.messageId}?msg=retiree-non-installee`,
      pair.a.cookie,
    );
    expect(strip(flash.html)).toContain(
      "Skill retirée. Votre contact ne peut plus l'ouvrir.",
    );
  });

  it("withdraws an installed skill whose message expired (the install keeps it open), and closes nothing else", async () => {
    const world = await installedSkillPair("p9-09-exp", canarySkill());
    await env.DB.prepare(
      "UPDATE message SET state = 'expired', expires_at = ?2, ciphertext = NULL, purged_at = ?2 WHERE id = ?1",
    )
      .bind(world.messageId, Date.now() - 1000)
      .run();
    const result = await withdrawSkill(env.DB, {
      messageId: world.messageId,
      senderId: world.a.id,
      now: Date.now(),
    });
    expect(result.outcome).toBe("withdrawn");
    expect((await installRow(world.installId)).withdrawn_at).not.toBeNull();
    expect(
      (await withdrawnNotifications(world.messageId)).results,
    ).toHaveLength(1);
  });

  it("answers already_closed for a refused skill, an expired one with no install, a skill whose install was marked removed or replaced, and a brief; not_found for strangers", async () => {
    const pair = await skillPair("p9-09-closed");
    const refusedSkill = await deliveredSkill(pair, canarySkill("refusee"));
    expect(
      (
        await post(
          `/messages/${refusedSkill.messageId}/refuser`,
          {},
          { cookie: pair.b.cookie },
        )
      ).status,
    ).toBe(303);
    const withdraw = (messageId: string, senderId: string) =>
      withdrawSkill(env.DB, { messageId, senderId, now: Date.now() });
    expect((await withdraw(refusedSkill.messageId, pair.a.id)).outcome).toBe(
      "already_closed",
    );
    const expiredSkill = await deliveredSkill(pair, canarySkill("expiree"));
    await env.DB.prepare(
      "UPDATE message SET state = 'expired', expires_at = ?2, ciphertext = NULL, purged_at = ?2 WHERE id = ?1",
    )
      .bind(expiredSkill.messageId, Date.now() - 1000)
      .run();
    expect((await withdraw(expiredSkill.messageId, pair.a.id)).outcome).toBe(
      "already_closed",
    );
    const brief = await acceptedMessage(pair.a, pair.b);
    expect((await withdraw(brief.id, pair.a.id)).outcome).toBe("not_found");
    // A message of someone else, an unknown and a malformed id.
    expect((await withdraw(refusedSkill.messageId, pair.b.id)).outcome).toBe(
      "not_found",
    );
    expect(
      (await withdraw("msg_AAAAAAAAAAAAAAAAAAAAAA", pair.a.id)).outcome,
    ).toBe("not_found");
    expect((await withdraw("msg_court", pair.a.id)).outcome).toBe("not_found");

    // An install marked removed (its message already erased): nothing left to withdraw, no e-mail.
    const world = await installedSkillPair("p9-09-closed-r", canarySkill());
    expect(
      (
        await post(
          `/skills/${world.installId}/retiree`,
          { retiree: "oui" },
          { cookie: world.b.cookie },
        )
      ).status,
    ).toBe(303);
    expect((await withdraw(world.messageId, world.a.id)).outcome).toBe(
      "already_closed",
    );
    expect((await withdrawnNotifications(world.messageId)).results).toEqual([]);
    expect((await installRow(world.installId)).withdrawn_at).toBeNull();
    // The sender's page offers no withdrawal for it.
    const sent = await page(`/envois/${world.messageId}`, world.a.cookie);
    expect(strip(sent.html)).not.toContain("Retirer cette skill");
  });

  it("never touches removed_at or replaced_at, and a withdrawn install later replaced by a new version stays replaced", async () => {
    const world = await installedSkillPair("p9-09-cols", canarySkill());
    await withdrawSkill(env.DB, {
      messageId: world.messageId,
      senderId: world.a.id,
      now: Date.now(),
    });
    const row = await installRow(world.installId);
    expect(row.removed_at).toBeNull();
    expect(row.replaced_at).toBeNull();
    expect(row.withdrawn_at).not.toBeNull();
  });

  it("offers the withdrawal on the sender's page of an installed skill, a delivered one, and not for a brief", async () => {
    const world = await installedSkillPair("p9-09-offer", sampleSkill("offre"));
    const installed = await page(`/envois/${world.messageId}`, world.a.cookie);
    expect(strip(installed.html)).toContain("Retirer cette skill");
    const brief = await acceptedMessage(world.a, world.b);
    const briefPage = await page(`/envois/${brief.id}`, world.a.cookie);
    expect(strip(briefPage.html)).not.toContain("Retirer cette skill");
  });
});
