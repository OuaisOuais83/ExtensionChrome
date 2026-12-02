// set_reminders (plan 04.1-02, NOTIF-01 « Stop »): the user tells Claude to switch the in-Claude
// reminder off or on. The tool writes only the caller's own reminder_pref row. Switching off is
// refused for two hours after a received message was read, and when the read state cannot be
// read; switching on is always allowed (research Pattern 1b, Pitfall 17: mute-by-injection).
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setReminderPref } from "../src/core/reminders.ts";
import { assertServerAuthoredText } from "./helpers/compromised-model.ts";
import { callInProcess, dbFailingOn } from "./helpers/in-process.ts";
import { type ConsoleCapture, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  readerPair,
  taintOf,
} from "./helpers/phase4.ts";
import { installedSkillPair } from "./helpers/phase9.ts";

const BASE_URL = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const FROZEN = Date.now();

// The four texts of the UI-SPEC « Model-facing text contract (P53) », written out.
const OFF_TEXT =
  "Rappels dans Claude : désactivés. Les e-mails et les notifications du navigateur ne changent pas. Le réglage figure aussi sur la page Notifications du site.";
const ON_TEXT =
  "Rappels dans Claude : activés. Un message en attente de décision est signalé au plus une fois toutes les 24 heures.";
const REFUSED_READ_TEXT =
  "Réglage non modifié : un message reçu a été lu dans les dernières 2 heures. Pendant ce délai, la désactivation des rappels se fait sur la page Notifications du site.";
const REFUSED_UNREADABLE_TEXT =
  "Réglage non modifié : l'état de lecture n'a pas pu être vérifié. La désactivation des rappels reste possible sur la page Notifications du site.";

interface PrefRow {
  enabled: number;
  updated_at: number;
  updated_via: string;
}

function prefRow(userId: string): Promise<PrefRow | null> {
  return env.DB.prepare(
    "SELECT enabled, updated_at, updated_via FROM reminder_pref WHERE user_id = ?1",
  )
    .bind(userId)
    .first<PrefRow>();
}

let capture: ConsoleCapture;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FROZEN);
  capture = captureConsole();
});

afterEach(() => {
  capture.restore();
  vi.useRealTimers();
});

function events(name: string): Array<Record<string, unknown>> {
  return capture.lines
    .filter((entry) => entry.startsWith("{"))
    .map((entry) => JSON.parse(entry) as Record<string, unknown>)
    .filter((entry) => entry.event === name);
}

function toolOutcomes(): Array<Record<string, unknown>> {
  return events("tool_outcome").filter(
    (entry) => entry.tool === "set_reminders",
  );
}

function prefLogs(): Array<Record<string, unknown>> {
  return events("reminder_pref");
}

async function lonelyAccount(prefix: string): Promise<ClaudeAccount> {
  return accountWithClaude(prefix, "Personne Seule");
}

describe("set_reminders: off and on", () => {
  it("switches the reminder off for an untainted user, with the exact text and one log line", async () => {
    const b = await lonelyAccount("p41-sr-off");
    const answer = await callTool(b.token, "set_reminders", {
      enabled: false,
    });
    expect(answer.isError).toBe(false);
    expect(answer.blocks).toEqual([OFF_TEXT]);
    expect(answer.structured).toBeUndefined();
    expect(await prefRow(b.id)).toEqual({
      enabled: 0,
      updated_at: FROZEN,
      updated_via: "claude",
    });
    const logs = prefLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      reminderChange: "off",
      reminderVia: "claude",
    });
    expect(Object.keys(logs[0] ?? {}).sort()).toEqual([
      "event",
      "reminderChange",
      "reminderVia",
    ]);
    const outcomes = toolOutcomes();
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({
      tool: "set_reminders",
      toolOutcome: "ok",
    });
  });

  it("answers the same text and leaves the row untouched when it is already off", async () => {
    const b = await lonelyAccount("p41-sr-off-twice");
    await callTool(b.token, "set_reminders", { enabled: false });
    vi.setSystemTime(FROZEN + 5000);
    capture.lines.length = 0;
    const again = await callTool(b.token, "set_reminders", { enabled: false });
    expect(again.isError).toBe(false);
    expect(again.blocks).toEqual([OFF_TEXT]);
    expect(await prefRow(b.id)).toEqual({
      enabled: 0,
      updated_at: FROZEN,
      updated_via: "claude",
    });
    const logs = prefLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ reminderChange: "unchanged" });
    expect(logs[0]?.reminderVia).toBe("claude");
  });

  it("switches back on with the exact text, whoever switched it off", async () => {
    const b = await lonelyAccount("p41-sr-on");
    await setReminderPref(env.DB, b.id, false, "web", FROZEN - 1000);
    const answer = await callTool(b.token, "set_reminders", { enabled: true });
    expect(answer.isError).toBe(false);
    expect(answer.blocks).toEqual([ON_TEXT]);
    expect(await prefRow(b.id)).toEqual({
      enabled: 1,
      updated_at: FROZEN,
      updated_via: "claude",
    });
    expect(prefLogs()).toHaveLength(1);
    expect(prefLogs()[0]).toMatchObject({
      reminderChange: "on",
      reminderVia: "claude",
    });
  });

  it("writes nothing when enabling with no row at all, and answers the same text", async () => {
    const b = await lonelyAccount("p41-sr-on-norow");
    const answer = await callTool(b.token, "set_reminders", { enabled: true });
    expect(answer.isError).toBe(false);
    expect(answer.blocks).toEqual([ON_TEXT]);
    expect(await prefRow(b.id)).toBeNull();
    expect(prefLogs()).toHaveLength(1);
    expect(prefLogs()[0]).toMatchObject({ reminderChange: "unchanged" });
  });

  it("writes only the row of the caller", async () => {
    const mine = await lonelyAccount("p41-sr-mine");
    const other = await lonelyAccount("p41-sr-other");
    await callTool(mine.token, "set_reminders", { enabled: false });
    expect(await prefRow(mine.id)).not.toBeNull();
    expect(await prefRow(other.id)).toBeNull();
  });

  it("does not echo the input in any answer", async () => {
    const b = await lonelyAccount("p41-sr-echo");
    const answer = await callTool(b.token, "set_reminders", {
      enabled: false,
    });
    expect(answer.text).not.toMatch(/true|false/);
  });
});

describe("set_reminders: the mute-by-injection asymmetry", () => {
  it("refuses to switch off for 2 hours after a received message was read, and leaves the row unchanged", async () => {
    const { a, b } = await readerPair("p41-sr-tainted");
    const accepted = await acceptedMessage(a, b);
    const opened = await openMessage(b.token, accepted.id);
    expect(opened.isError).toBe(false);
    expect((await taintOf(b.id))?.tainted_until).toBeGreaterThan(FROZEN);
    capture.lines.length = 0;
    const refused = await callTool(b.token, "set_reminders", {
      enabled: false,
    });
    expect(refused.isError).toBe(true);
    expect(refused.blocks).toEqual([REFUSED_READ_TEXT]);
    expect(await prefRow(b.id)).toBeNull();
    const logs = prefLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      reminderChange: "off_refused_tainted",
      reminderVia: "claude",
    });
    expect(toolOutcomes()[0]).toMatchObject({
      tool: "set_reminders",
      toolOutcome: "refused",
    });
  });

  it("switches on while tainted", async () => {
    const { a, b } = await readerPair("p41-sr-tainted-allowed");
    await setReminderPref(env.DB, b.id, false, "web", FROZEN - 1000);
    const accepted = await acceptedMessage(a, b);
    await openMessage(b.token, accepted.id);
    const answer = await callTool(b.token, "set_reminders", { enabled: true });
    expect(answer.isError).toBe(false);
    expect(answer.blocks[0]).toBe(ON_TEXT);
    expect((await prefRow(b.id))?.enabled).toBe(1);
  });

  it("allows switching off again once the taint window is over", async () => {
    const { a, b } = await readerPair("p41-sr-tainted-over");
    const accepted = await acceptedMessage(a, b);
    await openMessage(b.token, accepted.id);
    await env.DB.prepare(
      "UPDATE read_taint SET tainted_until = ?2 WHERE user_id = ?1",
    )
      .bind(b.id, FROZEN - 1)
      .run();
    const answer = await callTool(b.token, "set_reminders", {
      enabled: false,
    });
    expect(answer.isError).toBe(false);
    expect(answer.blocks[0]).toBe(OFF_TEXT);
    expect((await prefRow(b.id))?.enabled).toBe(0);
  });

  it("refuses to switch off, without claiming a read, when the taint cannot be read", async () => {
    const b = await lonelyAccount("p41-sr-unreadable");
    const failing = {
      ...env,
      DB: dbFailingOn(/read_taint/),
    } as unknown as Env;
    capture.lines.length = 0;
    const answer = await callInProcess(failing, b.id, "set_reminders", {
      enabled: false,
    });
    expect(answer.isError).toBe(true);
    expect(answer.blocks).toEqual([REFUSED_UNREADABLE_TEXT]);
    expect(answer.blocks.join("\n")).not.toContain("a été lu");
    expect(await prefRow(b.id)).toBeNull();
    const logs = prefLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      reminderChange: "off_refused_unreadable",
      reminderVia: "claude",
    });
    expect(toolOutcomes()[0]).toMatchObject({
      tool: "set_reminders",
      toolOutcome: "taint_failed",
    });
    // Switching on never reads the taint.
    const on = await callInProcess(failing, b.id, "set_reminders", {
      enabled: true,
    });
    expect(on.isError).toBe(false);
    expect(on.blocks[0]).toBe(ON_TEXT);
  });

  it("leaves an existing row unchanged on both refusals", async () => {
    const { a, b } = await readerPair("p41-sr-unchanged");
    await env.DB.prepare(
      `INSERT INTO reminder_pref (user_id, enabled, updated_at, updated_via)
       VALUES (?1, 1, ?2, 'web')`,
    )
      .bind(b.id, FROZEN - 500)
      .run();
    const before = await prefRow(b.id);
    const accepted = await acceptedMessage(a, b);
    await openMessage(b.token, accepted.id);
    const tainted = await callTool(b.token, "set_reminders", {
      enabled: false,
    });
    expect(tainted.isError).toBe(true);
    const failing = {
      ...env,
      DB: dbFailingOn(/read_taint/),
    } as unknown as Env;
    const unreadable = await callInProcess(failing, b.id, "set_reminders", {
      enabled: false,
    });
    expect(unreadable.isError).toBe(true);
    expect(await prefRow(b.id)).toEqual(before);
  });
});

describe("set_reminders: scope of the switch", () => {
  it("changes no message, keeps the arrival e-mail, silences the line and the listing says so; on brings the line back when due", async () => {
    const { a, b } = await readerPair("p41-sr-scope");
    const off = await callTool(b.token, "set_reminders", { enabled: false });
    expect(off.isError).toBe(false);
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("scope-one"),
    });
    expect(sent.isError, sent.text).toBe(false);
    const firstId = String(sent.structured?.messageId);
    // The arrival e-mail notification is created exactly as before.
    const notification = await env.DB.prepare(
      `SELECT state FROM notification
        WHERE kind = 'message_received' AND ref_id = ?1 AND user_id = ?2`,
    )
      .bind(firstId, b.id)
      .first<{ state: string }>();
    expect(notification).not.toBeNull();
    expect(notification?.state).not.toBe("suppressed");
    const message = await env.DB.prepare(
      "SELECT state, reminded_at FROM message WHERE id = ?1",
    )
      .bind(firstId)
      .first<{ state: string; reminded_at: number | null }>();
    expect(message).toEqual({ state: "delivered", reminded_at: null });

    // No count line while off.
    const ping = await callTool(b.token, "ping", {});
    expect(ping.blocks).toHaveLength(1);
    const listed = await callTool(b.token, "list_inbox", {});
    expect(listed.text.split("\n")[0]).toBe(
      "Rappels dans Claude : désactivés.",
    );
    expect(listed.text).toContain(`Identifiant : ${firstId}.`);

    // On again: a message that arrives later brings the line back.
    const on = await callTool(b.token, "set_reminders", { enabled: true });
    expect(on.blocks[0]).toBe(ON_TEXT);
    const second = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("scope-two"),
    });
    expect(second.isError, second.text).toBe(false);
    const after = await callTool(b.token, "ping", {});
    expect(after.blocks).toHaveLength(2);
    expect(after.blocks[1]).toBe(
      `Messages reçus en attente de décision de l'utilisateur sur ${env.PRODUCT_NAME} : 2.`,
    );
  });
});

describe("set_reminders: input and texts", () => {
  it("refuses a missing enabled, a string, a number and an extra key, and never writes", async () => {
    const b = await lonelyAccount("p41-sr-input");
    const invalid: Array<Record<string, unknown>> = [
      {},
      { enabled: "false" },
      { enabled: 0 },
      { enabled: null },
      { enabled: false, id: `msg_${"A".repeat(22)}` },
      { enabled: false, extra: true },
    ];
    for (const args of invalid) {
      const answer = await callTool(b.token, "set_reminders", args);
      expect(answer.isError, JSON.stringify(args)).toBe(true);
      expect(answer.text, JSON.stringify(args)).not.toBe(OFF_TEXT);
      expect(answer.text, JSON.stringify(args)).not.toBe(ON_TEXT);
      expect(await prefRow(b.id), JSON.stringify(args)).toBeNull();
    }
  });

  it("passes the server-authored text rules on the four texts", () => {
    for (const text of [
      OFF_TEXT,
      ON_TEXT,
      REFUSED_READ_TEXT,
      REFUSED_UNREADABLE_TEXT,
    ]) {
      assertServerAuthoredText(text, { base: BASE_URL });
      expect(text).not.toMatch(/https?:|\*\*|`/);
    }
  });
});

describe("set_reminders: a received skill is installed (plan 09-08, T-09-38)", () => {
  const REFUSED_SKILL_TEXT = `Les rappels ne se désactivent pas depuis Claude tant qu'une skill reçue est installée sur ce compte. Ce réglage se fait sur ${BASE_URL}/notifications.`;

  it("refuses to switch off, with the skill sentence and no read claimed, as long as the install is active", async () => {
    const { b, installId } = await installedSkillPair("p9-08-sr");
    // No read at all: only the install holds the setting.
    expect(await taintOf(b.id)).toBeNull();
    capture.lines.length = 0;
    const refused = await callTool(b.token, "set_reminders", {
      enabled: false,
    });
    expect(refused.isError).toBe(true);
    expect(refused.blocks).toEqual([REFUSED_SKILL_TEXT]);
    expect(refused.blocks.join("\n")).not.toContain("a été lu");
    expect(await prefRow(b.id)).toBeNull();
    expect(prefLogs()[0]).toMatchObject({
      reminderChange: "off_refused_tainted",
      reminderVia: "claude",
    });
    expect(toolOutcomes()[0]).toMatchObject({
      tool: "set_reminders",
      toolOutcome: "refused",
    });
    // Switching on is always allowed.
    const on = await callTool(b.token, "set_reminders", { enabled: true });
    expect(on.isError).toBe(false);

    // Marked removed (the person's act): the setting is free again.
    await env.DB.prepare(
      "UPDATE skill_install SET removed_at = ?2 WHERE id = ?1",
    )
      .bind(installId, FROZEN)
      .run();
    const off = await callTool(b.token, "set_reminders", { enabled: false });
    expect(off.isError).toBe(false);
    expect(off.blocks[0]).toBe(OFF_TEXT);
  });

  it("passes the server-authored text rules", () => {
    assertServerAuthoredText(REFUSED_SKILL_TEXT, { base: BASE_URL });
  });
});
