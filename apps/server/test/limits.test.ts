// The caps of the service on the send path (plan 04-08, SEND-05, owner decision O2): hour, day,
// distinct recipients, one recipient and unaccepted messages waiting at one recipient, each
// admitted by one atomic D1 statement, refused with the factual text of the UI-SPEC and writing
// nothing, given back when nothing left, and never charged to a replay (decision R13).
// Recipients are created as rows (no sign-in, so no sign-in rate limit), a fake Date moves
// across hours and days, tokens are refreshed when the clock moves.
import { env } from "cloudflare:workers";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decideMessage } from "../src/core/messages.ts";
import {
  admitAndCommit,
  admitCall,
  admitSend,
  LIMITS,
  nextWindowStart,
  releaseSend,
  windowStart,
} from "../src/core/policy/limits.ts";
import { prepareSend } from "../src/core/send-message.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import { clockUtc } from "../src/read/model-text.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import {
  type ConnectedSession,
  captureConsole,
  connectAndGetToken,
  refreshTokens,
} from "./helpers/oauth-flow.ts";
import {
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { freshEmail } from "./helpers/signin.ts";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// A UTC day three days ahead: the windows of these tests never meet a real one.
const DAY0 = windowStart(Date.now(), "day") + 3 * DAY;
const TOMORROW = "Nouvel envoi possible demain à 00:00 UTC.";
const NOT_SENT = "Aucun message n'est parti.";

afterEach(() => {
  vi.useRealTimers();
});

// A connected Claude whose token follows the fake clock (access tokens live one hour).
class Claude {
  private issuedAt: number | null = null;
  private token: string;

  constructor(private session: ConnectedSession) {
    this.token = session.accessToken;
  }

  async at(now: number): Promise<string> {
    vi.setSystemTime(now);
    if (this.issuedAt !== null && Math.abs(now - this.issuedAt) < 30 * MINUTE) {
      return this.token;
    }
    const renewed = await refreshTokens({
      clientId: this.session.clientId,
      refreshToken: this.session.refreshToken,
    });
    this.token = String(renewed.json.access_token);
    this.session = {
      ...this.session,
      accessToken: this.token,
      refreshToken: String(renewed.json.refresh_token),
    };
    this.issuedAt = now;
    return this.token;
  }
}

interface Sender {
  id: string;
  email: string;
  claude: Claude;
}

async function newSender(prefix: string): Promise<Sender> {
  const email = freshEmail(prefix);
  const session = await connectAndGetToken({ email });
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, claude: new Claude(session) };
}

interface Contact {
  id: string;
  email: string;
}

// A recipient created as rows, with an active contact pair to the sender.
async function newContact(sender: Sender, prefix: string): Promise<Contact> {
  const id = `usr_${crypto.randomUUID()}`;
  const email = freshEmail(prefix);
  const stamp = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO "user" ("id", "name", "email", "emailVerified", "image", "createdAt", "updatedAt")
     VALUES (?1, ?2, ?3, 1, NULL, ?4, ?4)`,
  )
    .bind(id, "Contact Test", email, stamp)
    .run();
  await insertContactPair(sender.id, id);
  return { id, email };
}

async function newContacts(
  sender: Sender,
  prefix: string,
  count: number,
): Promise<Contact[]> {
  const out: Contact[] = [];
  for (let index = 0; index < count; index += 1) {
    out.push(await newContact(sender, `${prefix}-${index}`));
  }
  return out;
}

async function sendAt(sender: Sender, now: number, to: string, canary: string) {
  return callTool(await sender.claude.at(now), "send_message", {
    to,
    ...sampleBrief(canary),
  });
}

// The recipient accepts everything that waits for it.
async function acceptAll(recipientId: string, now: number): Promise<void> {
  const rows = await env.DB.prepare(
    "SELECT id FROM message WHERE recipient_id = ?1 AND state = 'delivered'",
  )
    .bind(recipientId)
    .all<{ id: string }>();
  for (const row of rows.results) {
    await decideMessage(env.DB, row.id, recipientId, "accepted", now);
  }
}

async function bucketCount(key: string, start: number): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT count FROM rate_bucket WHERE key = ?1 AND window_start = ?2",
  )
    .bind(key, start)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

function hourKey(senderId: string): string {
  return `u:${senderId}:send:hour`;
}

function dayKey(senderId: string): string {
  return `u:${senderId}:send:day`;
}

function toKey(senderId: string, recipientId: string): string {
  return `u:${senderId}:to:${recipientId}:day`;
}

// What a refusal must never contain: an argument, a link, a payment or an upgrade wording.
function expectPlain(text: string, canary: string): void {
  expect(text).not.toContain(canary);
  expect(text).not.toMatch(
    /https?:|www\.|crédit|paiement|payer|upgrade|abonnement/i,
  );
}

async function writtenBy(senderId: string) {
  return {
    messages: await countRows("message", "sender_id = ?1", [senderId]),
    keys: await countRows(
      "message_key",
      "message_id IN (SELECT id FROM message WHERE sender_id = ?1)",
      [senderId],
    ),
    ledger: await countRows("credit_ledger", "user_id = ?1", [senderId]),
    notifications: await countRows("notification", "actor_id = ?1", [senderId]),
  };
}

function limitLines(capture: { lines: string[] }): Record<string, unknown>[] {
  return capture.lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(
      (line) => line.event === "rate_limit" || line.event === "tool_outcome",
    );
}

describe("the waiting cap", () => {
  it("refuses the sixth message waiting at one recipient and writes nothing", async () => {
    const a = await newSender("p4-cap-wait");
    const b = await newContact(a, "p4-cap-wait-b");
    const t = DAY0 + 5 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let index = 1; index <= LIMITS.waitingPerRecipient; index += 1) {
      const sent = await sendAt(a, t, b.email, `WAIT-${index}`);
      expect(sent.structured?.status).toBe("sent");
    }
    const before = await writtenBy(a.id);
    expect(before.messages).toBe(5);

    const capture = captureConsole();
    try {
      const refused = await sendAt(a, t, b.email, "WAIT-6-CANARY");
      expect(refused.isError).toBe(true);
      expect(refused.structured).toBeUndefined();
      expect(refused.text).toBe(
        "Envoi refusé (limite_en_attente_destinataire) : 5 messages de ce compte attendent déjà l'acceptation de ce destinataire. Aucun message n'est parti.",
      );
      expectPlain(refused.text, "WAIT-6-CANARY");
      expect(limitLines(capture)).toEqual([
        { event: "rate_limit", limitCode: "limite_en_attente_destinataire" },
        { event: "tool_outcome", tool: "send_message", toolOutcome: "limited" },
      ]);
      expect(capture.text()).not.toContain("WAIT-6-CANARY");
    } finally {
      capture.restore();
    }
    expect(await writtenBy(a.id)).toEqual(before);
    // The slots of the refused attempt were given back.
    expect(await bucketCount(hourKey(a.id), windowStart(t, "hour"))).toBe(5);
    expect(await bucketCount(dayKey(a.id), windowStart(t, "day"))).toBe(5);
    expect(await bucketCount(toKey(a.id, b.id), windowStart(t, "day"))).toBe(5);

    // The recipient accepts: the cap lifts.
    await acceptAll(b.id, t);
    const again = await sendAt(a, t, b.email, "WAIT-7");
    expect(again.structured?.status).toBe("sent");
  });
});

describe("the hourly cap", () => {
  it("refuses the eleventh send of an hour, then accepts one an hour later", async () => {
    const a = await newSender("p4-cap-hour");
    const contacts = await newContacts(a, "p4-cap-hour-c", 10);
    const t = DAY0 + 5 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const [index, contact] of contacts.entries()) {
      const sent = await sendAt(a, t, contact.email, `HOUR-${index}`);
      expect(sent.structured?.status).toBe("sent");
    }
    const before = await writtenBy(a.id);

    const capture = captureConsole();
    try {
      const first = contacts[0] as Contact;
      const refused = await sendAt(a, t, first.email, "HOUR-11-CANARY");
      expect(refused.isError).toBe(true);
      expect(refused.text).toBe(
        `Envoi refusé (limite_envois_heure) : 10 envois par heure pour ce compte. ${NOT_SENT} Nouvel envoi possible à ${clockUtc(nextWindowStart(t, "hour"))} UTC.`,
      );
      expect(refused.text).toMatch(/à \d\d:00 UTC\.$/);
      expectPlain(refused.text, "HOUR-11-CANARY");
      expect(limitLines(capture)).toEqual([
        { event: "rate_limit", limitCode: "limite_envois_heure" },
        { event: "tool_outcome", tool: "send_message", toolOutcome: "limited" },
      ]);
    } finally {
      capture.restore();
    }
    expect(await writtenBy(a.id)).toEqual(before);
    expect(await bucketCount(hourKey(a.id), windowStart(t, "hour"))).toBe(10);
    expect(await bucketCount(dayKey(a.id), windowStart(t, "day"))).toBe(10);

    const later = await sendAt(
      a,
      t + HOUR,
      (contacts[0] as Contact).email,
      "HOUR-12",
    );
    expect(later.structured?.status).toBe("sent");
  });
});

describe("the per-recipient cap", () => {
  it("refuses the eleventh send to one recipient in one UTC day", async () => {
    const a = await newSender("p4-cap-to");
    const b = await newContact(a, "p4-cap-to-b");
    vi.useFakeTimers({ toFake: ["Date"] });
    const hours = [DAY0 + HOUR + 5 * MINUTE, DAY0 + 2 * HOUR + 5 * MINUTE];
    let number = 0;
    for (const hour of hours) {
      for (let index = 0; index < 5; index += 1) {
        number += 1;
        const sent = await sendAt(a, hour, b.email, `TO-${number}`);
        expect(sent.structured?.status).toBe("sent");
      }
      await acceptAll(b.id, hour);
    }
    const third = DAY0 + 3 * HOUR + 5 * MINUTE;
    const before = await writtenBy(a.id);
    const refused = await sendAt(a, third, b.email, "TO-11-CANARY");
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      `Envoi refusé (limite_destinataire) : 10 envois par jour vers ce destinataire. ${NOT_SENT} ${TOMORROW}`,
    );
    expectPlain(refused.text, "TO-11-CANARY");
    expect(await writtenBy(a.id)).toEqual(before);
    // The hour and day slots taken before the recipient check were given back.
    expect(await bucketCount(hourKey(a.id), windowStart(third, "hour"))).toBe(
      0,
    );
    expect(await bucketCount(dayKey(a.id), windowStart(third, "day"))).toBe(10);
    expect(
      await bucketCount(toKey(a.id, b.id), windowStart(third, "day")),
    ).toBe(10);
  });
});

describe("the fan-out cap", () => {
  it("refuses an eleventh distinct recipient in a day and still accepts a known one", async () => {
    const a = await newSender("p4-cap-fan");
    const contacts = await newContacts(a, "p4-cap-fan-c", 11);
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = DAY0 + HOUR + 5 * MINUTE;
    for (const [index, contact] of contacts.slice(0, 10).entries()) {
      const sent = await sendAt(a, first, contact.email, `FAN-${index}`);
      expect(sent.structured?.status).toBe("sent");
    }
    expect(await countRows("send_fanout", "sender = ?1", [a.id])).toBe(10);

    const second = DAY0 + 2 * HOUR + 5 * MINUTE;
    const before = await writtenBy(a.id);
    const refused = await sendAt(
      a,
      second,
      (contacts[10] as Contact).email,
      "FAN-11-CANARY",
    );
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      `Envoi refusé (limite_destinataires_jour) : 10 destinataires différents par jour pour ce compte. ${NOT_SENT} ${TOMORROW}`,
    );
    expectPlain(refused.text, "FAN-11-CANARY");
    expect(await writtenBy(a.id)).toEqual(before);
    expect(await countRows("send_fanout", "sender = ?1", [a.id])).toBe(10);
    expect(await bucketCount(hourKey(a.id), windowStart(second, "hour"))).toBe(
      0,
    );

    const known = await sendAt(
      a,
      second,
      (contacts[3] as Contact).email,
      "FAN-REPEAT",
    );
    expect(known.structured?.status).toBe("sent");
    expect(await countRows("send_fanout", "sender = ?1", [a.id])).toBe(10);
  });
});

describe("the daily cap", () => {
  it("refuses the thirty-first send of a UTC day", async () => {
    const a = await newSender("p4-cap-day");
    const contacts = await newContacts(a, "p4-cap-day-c", 4);
    vi.useFakeTimers({ toFake: ["Date"] });
    let number = 0;
    // Three hours of ten sends: five to each of two contacts, accepted between the halves.
    const plan: [Contact, Contact][] = [
      [contacts[0] as Contact, contacts[1] as Contact],
      [contacts[0] as Contact, contacts[1] as Contact],
      [contacts[2] as Contact, contacts[2] as Contact],
    ];
    for (const [index, [one, two]] of plan.entries()) {
      const hour = DAY0 + (index + 1) * HOUR + 5 * MINUTE;
      for (const target of [one, two]) {
        for (let count = 0; count < 5; count += 1) {
          number += 1;
          const sent = await sendAt(a, hour, target.email, `DAY-${number}`);
          expect(sent.structured?.status).toBe("sent");
        }
        await acceptAll(target.id, hour);
      }
    }
    expect(number).toBe(30);
    const fourth = DAY0 + 4 * HOUR + 5 * MINUTE;
    const before = await writtenBy(a.id);
    const refused = await sendAt(
      a,
      fourth,
      (contacts[3] as Contact).email,
      "DAY-31-CANARY",
    );
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      `Envoi refusé (limite_envois_jour) : 30 envois par jour pour ce compte. ${NOT_SENT} ${TOMORROW}`,
    );
    expectPlain(refused.text, "DAY-31-CANARY");
    expect(await writtenBy(a.id)).toEqual(before);
    expect(await bucketCount(dayKey(a.id), windowStart(fourth, "day"))).toBe(
      30,
    );
    expect(await bucketCount(hourKey(a.id), windowStart(fourth, "hour"))).toBe(
      0,
    );

    // The next UTC day starts afresh.
    const next = await sendAt(
      a,
      DAY0 + DAY + 5 * MINUTE,
      (contacts[3] as Contact).email,
      "DAY-32",
    );
    expect(next.structured?.status).toBe("sent");
  });
});

describe("concurrency", () => {
  it("admits exactly ten of fifteen concurrent sends to distinct contacts", async () => {
    const a = await newSender("p4-cap-conc");
    const contacts = await newContacts(a, "p4-cap-conc-c", 15);
    const t = DAY0 + 5 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    const token = await a.claude.at(t);
    const answers = await Promise.all(
      contacts.map((contact, index) =>
        callTool(token, "send_message", {
          to: contact.email,
          ...sampleBrief(`CONC-${index}`),
        }),
      ),
    );
    const sent = answers.filter(
      (answer) => answer.structured?.status === "sent",
    );
    const refused = answers.filter((answer) => answer.isError);
    expect(sent).toHaveLength(10);
    expect(refused).toHaveLength(5);
    for (const answer of refused) {
      expect(answer.text).toContain("(limite_envois_heure)");
    }
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(10);
    expect(await bucketCount(hourKey(a.id), windowStart(t, "hour"))).toBe(10);
    expect(await bucketCount(dayKey(a.id), windowStart(t, "day"))).toBe(10);
    expect(await countRows("send_fanout", "sender = ?1", [a.id])).toBe(10);
  });

  it("admits at most ten of fourteen concurrent admissions of distinct recipients", async () => {
    const a = await newSender("p4-cap-conc2");
    const contacts = await newContacts(a, "p4-cap-conc2-c", 14);
    const t = DAY0 + 5 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t);
    const results = await Promise.all(
      contacts.map((contact) => admitSend(env.DB, a.id, contact.id, t)),
    );
    // Fourteen concurrent admissions of fourteen distinct recipients: no more than ten are
    // admitted, and the fan-out table never holds more rows than admissions.
    expect(results.filter((result) => result.ok)).toHaveLength(10);
    expect(await countRows("send_fanout", "sender = ?1", [a.id])).toBe(10);
  });
});

describe("a replay", () => {
  it("consumes no quota: the same brief twice raises the hourly count once", async () => {
    const a = await newSender("p4-cap-replay");
    const b = await newContact(a, "p4-cap-replay-b");
    const t = DAY0 + 5 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    const first = await sendAt(a, t, b.email, "REPLAY");
    expect(first.structured?.status).toBe("sent");
    const again = await sendAt(a, t, b.email, "REPLAY");
    expect(again.structured?.status).toBe("duplicate");
    expect(await bucketCount(hourKey(a.id), windowStart(t, "hour"))).toBe(1);
    expect(await bucketCount(dayKey(a.id), windowStart(t, "day"))).toBe(1);
    expect(await bucketCount(toKey(a.id, b.id), windowStart(t, "day"))).toBe(1);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(1);
  });
});

describe("what did not leave gives its slots back", () => {
  it("restores every bucket and the fan-out row when the batch throws", async () => {
    const a = await newSender("p4-cap-release");
    const b = await newContact(a, "p4-cap-release-b");
    const t = DAY0 + 5 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t);
    const ring = await keyringFromEnv(env);
    const deps = { db: env.DB, ring, senderId: a.id };
    const source = sampleBrief("RELEASE");
    const prepared = await prepareSend(deps, {
      to: b.email,
      brief: {
        title: String(source.title),
        objective: String(source.objective),
        context: String(source.context),
        decisions: String(source.decisions),
        constraints: String(source.constraints),
        openQuestions: String(source.open_questions),
      },
    });
    if (!prepared.ok) {
      throw new Error("prepare refused");
    }
    const failing = new Proxy(env.DB, {
      get(target, property) {
        if (property === "batch") {
          return () => Promise.reject(new Error("batch_failed"));
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await expect(
      admitAndCommit({ ...deps, db: failing }, prepared.prepared),
    ).rejects.toThrow("batch_failed");
    expect(await bucketCount(hourKey(a.id), windowStart(t, "hour"))).toBe(0);
    expect(await bucketCount(dayKey(a.id), windowStart(t, "day"))).toBe(0);
    expect(await bucketCount(toKey(a.id, b.id), windowStart(t, "day"))).toBe(0);
    expect(await countRows("send_fanout", "sender = ?1", [a.id])).toBe(0);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(0);

    // The same send then goes through and takes exactly one slot.
    const outcome = await admitAndCommit(deps, prepared.prepared);
    expect(outcome.kind).toBe("committed");
    expect(await bucketCount(hourKey(a.id), windowStart(t, "hour"))).toBe(1);
    expect(await countRows("send_fanout", "sender = ?1", [a.id])).toBe(1);
  });

  it("keeps the fan-out row of a recipient that already has a message that day", async () => {
    const a = await newSender("p4-cap-keep");
    const b = await newContact(a, "p4-cap-keep-b");
    const t = DAY0 + 5 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    const sent = await sendAt(a, t, b.email, "KEEP-1");
    expect(sent.structured?.status).toBe("sent");
    // The row is gone (as after an earlier give-back); a new admission inserts it again, and
    // giving that admission back must not remove a row that a real message of the day needs.
    await env.DB.prepare("DELETE FROM send_fanout WHERE sender = ?1")
      .bind(a.id)
      .run();
    const admitted = await admitSend(env.DB, a.id, b.id, t);
    if (!admitted.ok) {
      throw new Error("not admitted");
    }
    expect(admitted.admitted.fanout).not.toBeNull();
    await releaseSend(env.DB, admitted.admitted);
    expect(await countRows("send_fanout", "sender = ?1", [a.id])).toBe(1);
    expect(await bucketCount(hourKey(a.id), windowStart(t, "hour"))).toBe(1);
  });
});

const CALL_REFUSED =
  /^Appel refusé \(limite_appels\) : trop d'appels en une minute\. Nouvel appel possible dans (\d+) secondes\.$/;

// A tools/call through an in-process handler, the authInfo shape src/mcp/handler.ts builds.
async function callInProcess(
  testEnv: Env,
  grantId: string,
  name: string,
  args: Record<string, unknown>,
  userId = "u-call-rate-0123456789abcdef",
): Promise<{ isError: boolean; text: string }> {
  const handler = createMcpHandler((rc) => {
    const relay = rc.authInfo?.extra?.relay as {
      props: { userId: string; authorizedAt: string };
      env: Env;
      meta: { era: "legacy" | "modern" | undefined; clientCaps: undefined };
      grantId: string;
    };
    relay.meta.era = rc.era;
    return buildMcpServer({
      props: relay.props,
      env: relay.env,
      meta: relay.meta,
      waitUntil: () => {},
      grantId: relay.grantId,
    });
  });
  const response = await handler.fetch(
    new Request("http://localhost:8787/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
    {
      authInfo: {
        token: "test-token",
        clientId: "test-client",
        scopes: ["mcp:tools"],
        extra: {
          relay: {
            props: { userId, authorizedAt: new Date().toISOString() },
            env: testEnv,
            meta: { era: undefined, clientCaps: undefined },
            grantId,
          },
        },
      },
    },
  );
  const raw = await response.text();
  const payload = (response.headers.get("content-type") ?? "").includes(
    "text/event-stream",
  )
    ? raw
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .filter(Boolean)
        .at(-1)
    : raw;
  const result = JSON.parse(payload as string).result as {
    isError?: boolean;
    content?: { text: string }[];
  };
  return {
    isError: result.isError === true,
    text: (result.content ?? []).map((item) => item.text).join("\n"),
  };
}

describe("the call rate of a connected Claude", () => {
  it("answers the sixty-first call of a minute without running the tool, per grant", async () => {
    const email = freshEmail("p4-cap-calls");
    const first = await connectAndGetToken({ email });
    const second = await connectAndGetToken({ email });
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(email)
      .first<{ id: string }>();
    const userId = String(row?.id);
    const contact = await newContact(
      { id: userId, email, claude: new Claude(first) },
      "p4-cap-calls-c",
    );
    // Five seconds into a minute of the real present: the access tokens stay valid.
    const t = windowStart(Date.now(), "minute") + 5 * 1000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t);

    for (let index = 0; index < LIMITS.callsPerMinutePerGrant; index += 1) {
      const pong = await callTool(first.accessToken, "ping", {});
      expect(pong.isError).toBe(false);
    }
    const capture = captureConsole();
    try {
      const refused = await callTool(first.accessToken, "send_message", {
        to: contact.email,
        ...sampleBrief("CALLS-CANARY"),
      });
      expect(refused.isError).toBe(true);
      expect(refused.structured).toBeUndefined();
      const seconds = CALL_REFUSED.exec(refused.text)?.[1];
      expect(Number(seconds)).toBe(55);
      expectPlain(refused.text, "CALLS-CANARY");
      expect(limitLines(capture)).toEqual([
        { event: "rate_limit", limitCode: "limite_appels" },
        { event: "tool_outcome", tool: "send_message", toolOutcome: "limited" },
      ]);
    } finally {
      capture.restore();
    }
    // The tool did not run: no message, no slot taken on the send buckets.
    expect(await countRows("message", "sender_id = ?1", [userId])).toBe(0);
    expect(await bucketCount(hourKey(userId), windowStart(t, "hour"))).toBe(0);

    // Another Claude of the same user keeps its own sixty calls.
    for (let index = 0; index < LIMITS.callsPerMinutePerGrant; index += 1) {
      const pong = await callTool(second.accessToken, "ping", {});
      expect(pong.isError).toBe(false);
    }
    const secondRefused = await callTool(second.accessToken, "ping", {});
    expect(secondRefused.isError).toBe(true);
    expect(secondRefused.text).toMatch(CALL_REFUSED);

    // The next minute: the first Claude is admitted again.
    vi.setSystemTime(t + 60 * 1000);
    const again = await callTool(first.accessToken, "ping", {});
    expect(again.isError).toBe(false);
  });

  it("admits exactly sixty of seventy concurrent calls of one grant", async () => {
    const grantId = `g${crypto.randomUUID().replaceAll("-", "").slice(0, 15)}`;
    const t = Date.now();
    const results = await Promise.all(
      Array.from({ length: 70 }, () => admitCall(env.DB, grantId, t)),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(60);
    const refused = results.filter((result) => !result.ok);
    expect(refused).toHaveLength(10);
    for (const result of refused) {
      if (!result.ok) {
        expect(result.retryInSeconds).toBeGreaterThanOrEqual(1);
        expect(result.retryInSeconds).toBeLessThanOrEqual(60);
      }
    }
    expect(
      await bucketCount(`g:${grantId}:calls:min`, windowStart(t, "minute")),
    ).toBe(60);
  });

  it("fails closed: a failing call bucket answers the fixed failure text and runs no tool", async () => {
    const seen: string[] = [];
    const broken = new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") {
          return (sql: string) => {
            seen.push(sql);
            if (sql.includes("rate_bucket")) {
              throw new Error("bucket_down");
            }
            return target.prepare(sql);
          };
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const capture = captureConsole();
    try {
      const answer = await callInProcess(
        { ...env, DB: broken } as unknown as Env,
        "AbCdEfGhIjKlMnOp",
        "ping",
        {},
      );
      expect(answer.isError).toBe(true);
      expect(answer.text).toBe("L'appel a échoué de notre côté.");
      expect(limitLines(capture)).toEqual([
        { event: "tool_outcome", tool: "ping", toolOutcome: "failed" },
      ]);
      expect(capture.text()).not.toContain("bucket_down");
    } finally {
      capture.restore();
    }
    // Nothing but the bucket statement was prepared: the tool never touched the account.
    expect(seen.every((sql) => sql.includes("rate_bucket"))).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
  });
});
