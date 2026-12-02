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
import { readTaint, TAINT_TTL_MS } from "../src/core/policy/egress.ts";
import {
  REPLY_HELD_REASON_LINE,
  SKILL_HOLD_REASON_LINE,
} from "../src/read/model-text.ts";
import { connectAndGetToken } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
  type ToolCall,
} from "./helpers/phase3.ts";
import { acceptedMessage, pendingRows, taintOf } from "./helpers/phase4.ts";
import { ageAccount } from "./helpers/phase6.ts";
import {
  deliveredSkill,
  installedSkillPair,
  installOf,
  installOnWeb,
  sampleSkill,
} from "./helpers/phase9.ts";
import { freshEmail } from "./helpers/signin.ts";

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
