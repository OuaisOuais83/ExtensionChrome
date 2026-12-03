// NOTIF-01 (plan 04.1-01): the count line that ends the answer of any HopBrief tool in the Claude
// of a person who has a message awaiting a decision, once, then silence for 24 hours or until a
// new message arrives (owner « Je l'ai fait »). The line is a fact written by the server, never a
// request; the claim that gates it is one conditional UPDATE, and a failing claim never changes an
// answer.
import { env } from "cloudflare:workers";
import { createMcpHandler } from "@modelcontextprotocol/server";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { windowStart } from "../src/core/policy/limits.ts";
import {
  claimReminder,
  getReminderPref,
  REMIND_INTERVAL_MS,
  setReminderPref,
} from "../src/core/reminders.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import { pendingCountText } from "../src/read/model-text.ts";
import { assertServerAuthoredText } from "./helpers/compromised-model.ts";
import {
  type ConsoleCapture,
  captureConsole,
  mcpRpc,
} from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  markersOf,
  openMessage,
  readerPair,
  type SeedOptions,
  seedAcceptedMessage,
} from "./helpers/phase4.ts";
import { sampleSkill } from "./helpers/phase9.ts";
import { post } from "./helpers/signin.ts";

const FROZEN = Date.now();

function line(n: number): string {
  return `Messages reçus en attente de décision de l'utilisateur sur ${env.PRODUCT_NAME} : ${n}.`;
}

async function send(
  from: ClaudeAccount,
  to: ClaudeAccount,
  canary: string,
): Promise<string> {
  const sent = await callTool(from.token, "send_message", {
    to: to.email,
    ...sampleBrief(canary),
  });
  expect(sent.isError, sent.text).toBe(false);
  expect(sent.structured?.status).toBe("sent");
  return String(sent.structured?.messageId);
}

async function remindedAt(id: string): Promise<number | null> {
  const row = await env.DB.prepare(
    "SELECT reminded_at FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{ reminded_at: number | null }>();
  return row?.reminded_at ?? null;
}

interface InProcessCall {
  isError: boolean;
  blocks: string[];
}

// One tools/call through the real server factory in this isolate, with an env copy: the pattern of
// test/spike-gate.test.ts. Used to inject a D1 that fails on one statement.
async function callInProcess(
  envCopy: Env,
  userId: string,
  tool: string,
  args: Record<string, unknown> = {},
): Promise<InProcessCall> {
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
        params: { name: tool, arguments: args },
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
            env: envCopy,
            meta: { era: undefined, clientCaps: undefined },
            grantId: `AbCdEfGhIjKl${Math.random().toString(36).slice(2, 6)}`,
          },
        },
      },
    },
  );
  expect(response.status).toBe(200);
  const text = await response.text();
  const payload = (response.headers.get("content-type") ?? "").includes(
    "text/event-stream",
  )
    ? text
        .split("\n")
        .filter((entry) => entry.startsWith("data:"))
        .map((entry) => entry.slice(5).trim())
        .filter(Boolean)
        .at(-1)
    : text;
  const result = JSON.parse(payload as string).result as {
    isError?: boolean;
    content: { text: string }[];
  };
  return {
    isError: result.isError === true,
    blocks: result.content.map((item) => item.text),
  };
}

// A D1 whose statements fail to prepare when their text matches: the other statements run as they
// are.
function dbFailingOn(pattern: RegExp): D1Database {
  return new Proxy(env.DB, {
    get(target, prop) {
      if (prop === "prepare") {
        return (sql: string) => {
          if (pattern.test(sql)) {
            throw new Error("injected claim failure");
          }
          return target.prepare(sql);
        };
      }
      const value = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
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

function toolOutcomes(): Array<Record<string, unknown>> {
  return capture.lines
    .filter((entry) => entry.startsWith("{"))
    .map((entry) => JSON.parse(entry) as Record<string, unknown>)
    .filter((entry) => entry.event === "tool_outcome");
}

describe("the count line, tracer", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let first: string;
  let second: string;
  let firstBlock = "";

  beforeAll(async () => {
    a = await accountWithClaude("p41-line-a", "Alice Expéditrice");
    b = await accountWithClaude("p41-line-b", "Bruno Destinataire");
    await insertContactPair(a.id, b.id);
  });

  it("ends the first answer of B with the count line, once", async () => {
    first = await send(a, b, "first");
    const call = await callTool(b.token, "ping", {});
    expect(call.isError).toBe(false);
    expect(call.blocks).toHaveLength(2);
    expect(call.blocks[0]).toMatch(/^pong/);
    expect(call.blocks[1]).toBe(line(1));
    expect(await remindedAt(first)).toBe(FROZEN);
    // The structured answer is the handler's, untouched.
    expect(call.structured?.pong).toBe(true);
    firstBlock = call.blocks[0] as string;
    const outcomes = toolOutcomes();
    expect(outcomes.filter((entry) => entry.tool === "ping")).toHaveLength(1);
    expect(outcomes.find((entry) => entry.tool === "ping")).toMatchObject({
      toolOutcome: "ok",
      reminderLine: "shown",
    });
  });

  it("stays silent on the next call within 24 hours", async () => {
    const call = await callTool(b.token, "ping", {});
    expect(call.blocks).toHaveLength(1);
    expect(call.blocks[0]).toBe(firstBlock);
    expect(await remindedAt(first)).toBe(FROZEN);
    const outcome = toolOutcomes().find((entry) => entry.tool === "ping");
    expect(outcome).toBeDefined();
    expect(outcome).not.toHaveProperty("reminderLine");
  });

  it("brings the line back with the total when a new message arrives", async () => {
    second = await send(a, b, "second");
    const call = await callTool(b.token, "whoami", {});
    expect(call.isError).toBe(false);
    expect(call.blocks).toHaveLength(2);
    expect(call.blocks[1]).toBe(line(2));
    expect(await remindedAt(first)).toBe(FROZEN);
    expect(await remindedAt(second)).toBe(FROZEN);
  });

  it("adds nothing to the answer of a person who has no undecided message", async () => {
    const call = await callTool(a.token, "ping", {});
    expect(call.blocks).toHaveLength(1);
    expect(call.blocks[0]).toMatch(/^pong/);
  });

  it("never changes an answer when the claim fails (fail-soft)", async () => {
    // The answer when nothing is due, then the same call with a message due and a claim that fails.
    const baseline = await callInProcess(env as Env, b.id, "ping");
    expect(baseline.blocks).toHaveLength(1);
    const third = await send(a, b, "third");
    capture.lines.length = 0;
    const failing = {
      ...env,
      DB: dbFailingOn(/SET reminded_at/),
    } as unknown as Env;
    const answer = await callInProcess(failing, b.id, "ping");
    expect(answer).toEqual(baseline);
    expect(await remindedAt(third)).toBeNull();
    const outcomes = toolOutcomes();
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({
      tool: "ping",
      toolOutcome: "ok",
      reminderLine: "failed",
    });
    // Nothing was lost: the next healthy call still brings the line, with the total.
    const healthy = await callTool(b.token, "ping", {});
    expect(healthy.blocks[1]).toBe(line(3));
    expect(await remindedAt(third)).toBe(FROZEN);
  });

  it("logs exactly one tool_outcome line per call", async () => {
    capture.lines.length = 0;
    await callTool(b.token, "ping", {});
    await callTool(b.token, "whoami", {});
    expect(toolOutcomes()).toHaveLength(2);
  });
});

describe("the count text", () => {
  it("is one form for every number, digits only", () => {
    for (const n of [0, 1, 2, 10, 1000]) {
      expect(pendingCountText(n, "HopBrief")).toBe(
        `Messages reçus en attente de décision de l'utilisateur sur HopBrief : ${n}.`,
      );
    }
  });
});

// ---------------------------------------------------------------------------------------------
// « Je l'ai fait » in full (task 3): only undecided messages count, once per 24 hours, off means
// off, every tool carries the line, the envelope and the structured send result stay intact, and
// concurrent calls never show it twice.
// ---------------------------------------------------------------------------------------------

const BASE_URL = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

function isLine(block: string): boolean {
  return /^Messages reçus en attente de décision de l'utilisateur sur /.test(
    block,
  );
}

let seedCounter = 0;

// A delivered message of a for b, inserted directly (the send caps are not under test here).
async function seedDelivered(
  a: ClaudeAccount,
  b: ClaudeAccount,
  options: Partial<SeedOptions> = {},
): Promise<string> {
  seedCounter += 1;
  return seedAcceptedMessage(a.id, b.id, {
    title: `Titre ${seedCounter}`,
    body: `Corps ${seedCounter}`,
    state: "delivered",
    ...options,
  });
}

async function decideOnTheWeb(
  b: ClaudeAccount,
  id: string,
  action: "accepter" | "refuser",
): Promise<void> {
  const response = await post(
    `/messages/${id}/${action}`,
    {},
    { cookie: b.cookie },
  );
  expect(response.status).toBe(303);
}

async function awaitingCount(userId: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM message
      WHERE recipient_id = ?1 AND state = 'delivered' AND expires_at > ?2 AND ciphertext IS NOT NULL`,
  )
    .bind(userId, FROZEN)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function stamps(ids: string[]): Promise<Array<number | null>> {
  const out: Array<number | null> = [];
  for (const id of ids) {
    out.push(await remindedAt(id));
  }
  return out;
}

describe("only undecided messages count", () => {
  it("never counts nor stamps a decided, read, recalled, expired, past-validity or purged message", async () => {
    const { a, b } = await readerPair("p41-states");
    const accepted = await seedDelivered(a, b);
    await decideOnTheWeb(b, accepted, "accepter");
    const refused = await seedDelivered(a, b);
    await decideOnTheWeb(b, refused, "refuser");
    const read = await seedDelivered(a, b);
    await decideOnTheWeb(b, read, "accepter");
    const opened = await openMessage(b.token, read);
    expect(opened.isError).toBe(false);
    // Phase-5 stand-ins: recalled, expired and purged are written directly.
    const recalled = await seedDelivered(a, b);
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = ?2 WHERE id = ?1",
    )
      .bind(recalled, FROZEN)
      .run();
    const expired = await seedDelivered(a, b);
    await env.DB.prepare("UPDATE message SET state = 'expired' WHERE id = ?1")
      .bind(expired)
      .run();
    const pastValidity = await seedDelivered(a, b, { expiresAt: FROZEN - 1 });
    const purged = await seedDelivered(a, b);
    await env.DB.prepare(
      "UPDATE message SET ciphertext = NULL, purged_at = ?2 WHERE id = ?1",
    )
      .bind(purged, FROZEN)
      .run();
    const others = [
      accepted,
      refused,
      read,
      recalled,
      expired,
      pastValidity,
      purged,
    ];
    const states = await env.DB.prepare(
      "SELECT state FROM message WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY state",
    )
      .bind(JSON.stringify(others))
      .all<{ state: string }>();
    expect(states.results.map((row) => row.state)).toEqual([
      "accepted",
      "delivered",
      "delivered",
      "expired",
      "read",
      "recalled",
      "refused",
    ]);

    // Nothing awaits a decision: nothing is counted and nothing is stamped.
    expect(await claimReminder(env.DB, b.id, FROZEN)).toEqual({
      claimed: 0,
      total: 0,
    });
    const quiet = await callTool(b.token, "ping", {});
    expect(quiet.blocks).toHaveLength(1);
    expect(await stamps(others)).toEqual(others.map(() => null));

    // One undecided message: the line counts it alone.
    const due = await seedDelivered(a, b);
    const call = await callTool(b.token, "ping", {});
    expect(call.blocks.at(-1)).toBe(line(1));
    expect(await remindedAt(due)).toBe(FROZEN);
    expect(await stamps(others)).toEqual(others.map(() => null));

    // Two more arrive; B decides one of the three on the web: the next due call counts one less.
    const extra = [await seedDelivered(a, b), await seedDelivered(a, b)];
    const three = await callTool(b.token, "ping", {});
    expect(three.blocks.at(-1)).toBe(line(3));
    await decideOnTheWeb(b, extra[0] as string, "accepter");
    await env.DB.prepare(
      "UPDATE message SET reminded_at = ?2 WHERE recipient_id = ?1 AND reminded_at IS NOT NULL",
    )
      .bind(b.id, FROZEN - REMIND_INTERVAL_MS)
      .run();
    const two = await callTool(b.token, "ping", {});
    expect(two.blocks.at(-1)).toBe(line(2));
  });
});

describe("once per 24 hours, again for a new arrival", () => {
  it("shows it again at exactly reminded_at + 24 h and not one millisecond before", async () => {
    const { a, b } = await readerPair("p41-interval");
    const id = await seedDelivered(a, b);
    const t = FROZEN;
    expect(await claimReminder(env.DB, b.id, t)).toEqual({
      claimed: 1,
      total: 1,
    });
    expect(await remindedAt(id)).toBe(t);
    expect(
      await claimReminder(env.DB, b.id, t + REMIND_INTERVAL_MS - 1),
    ).toEqual({ claimed: 0, total: 1 });
    expect(await remindedAt(id)).toBe(t);
    expect(await claimReminder(env.DB, b.id, t + REMIND_INTERVAL_MS)).toEqual({
      claimed: 1,
      total: 1,
    });
    expect(await remindedAt(id)).toBe(t + REMIND_INTERVAL_MS);
  });

  it("counts all three and stamps only the new one when a third message arrives", async () => {
    const { a, b } = await readerPair("p41-arrival");
    const first = await seedDelivered(a, b);
    const second = await seedDelivered(a, b);
    expect(await claimReminder(env.DB, b.id, FROZEN)).toEqual({
      claimed: 2,
      total: 2,
    });
    const third = await seedDelivered(a, b);
    const call = await callTool(b.token, "ping", {});
    expect(call.blocks.at(-1)).toBe(line(3));
    expect(await stamps([first, second, third])).toEqual([
      FROZEN,
      FROZEN,
      FROZEN,
    ]);
    // The same through the core with distinct times: only the third row moves.
    const fourth = await seedDelivered(a, b);
    expect(await claimReminder(env.DB, b.id, FROZEN + 1000)).toEqual({
      claimed: 1,
      total: 4,
    });
    expect(await stamps([first, second, third, fourth])).toEqual([
      FROZEN,
      FROZEN,
      FROZEN,
      FROZEN + 1000,
    ]);
  });
});

describe("off means off", () => {
  it("shows no line and stamps nothing while reminders are off, and again once back on", async () => {
    const { a, b } = await readerPair("p41-off");
    const id = await seedDelivered(a, b);
    expect(await getReminderPref(env.DB, b.id)).toEqual({
      enabled: true,
      updatedAt: null,
      via: null,
    });
    expect(await setReminderPref(env.DB, b.id, false, "web", FROZEN)).toEqual({
      changed: true,
    });
    expect(await getReminderPref(env.DB, b.id)).toEqual({
      enabled: false,
      updatedAt: FROZEN,
      via: "web",
    });
    for (let index = 0; index < 2; index += 1) {
      const call = await callTool(b.token, "ping", {});
      expect(call.blocks).toHaveLength(1);
    }
    expect(await remindedAt(id)).toBeNull();
    expect(
      await setReminderPref(env.DB, b.id, true, "claude", FROZEN + 5),
    ).toEqual({ changed: true });
    expect(await getReminderPref(env.DB, b.id)).toEqual({
      enabled: true,
      updatedAt: FROZEN + 5,
      via: "claude",
    });
    const back = await callTool(b.token, "ping", {});
    expect(back.blocks.at(-1)).toBe(line(1));
    expect(await remindedAt(id)).toBe(FROZEN);
  });

  it("writes only when the state changes: « on » with no row, or a repeat, writes nothing", async () => {
    const { b } = await readerPair("p41-pref");
    const rows = () =>
      env.DB.prepare("SELECT * FROM reminder_pref WHERE user_id = ?1")
        .bind(b.id)
        .all<Record<string, unknown>>()
        .then((result) => result.results);
    expect(await setReminderPref(env.DB, b.id, true, "web", FROZEN)).toEqual({
      changed: false,
    });
    expect(await rows()).toEqual([]);
    expect(
      await setReminderPref(env.DB, b.id, false, "claude", FROZEN),
    ).toEqual({
      changed: true,
    });
    const afterOff = await rows();
    expect(afterOff).toHaveLength(1);
    expect(
      await setReminderPref(env.DB, b.id, false, "web", FROZEN + 9),
    ).toEqual({
      changed: false,
    });
    expect(await rows()).toEqual(afterOff);
    expect(
      await setReminderPref(env.DB, b.id, true, "web", FROZEN + 10),
    ).toEqual({
      changed: true,
    });
    expect(
      await setReminderPref(env.DB, b.id, true, "claude", FROZEN + 11),
    ).toEqual({
      changed: false,
    });
    const final = await rows();
    expect(final).toHaveLength(1);
    expect(final[0]).toMatchObject({
      enabled: 1,
      updated_at: FROZEN + 10,
      updated_via: "web",
    });
  });
});

describe("rows a tool answer listed", () => {
  it("stamps exactly the listed rows of the caller, whatever their state, and the claim then finds them not due", async () => {
    const { a, b } = await readerPair("p41-listed");
    const c = await accountWithClaude("p41-listed-c", "Carole Tierce");
    await insertContactPair(a.id, c.id);
    const bAccepted = await seedDelivered(a, b, { state: "accepted" });
    const bDelivered = await seedDelivered(a, b);
    const bOther = await seedDelivered(a, b);
    const cMessage = await seedDelivered(a, c);
    const result = await claimReminder(env.DB, b.id, FROZEN, [
      bAccepted,
      bDelivered,
      cMessage,
    ]);
    expect(result).toEqual({ claimed: 1, total: 2 });
    // bOther was due and not listed: the claim took it; the listed delivered row was stamped by the
    // listing, not claimed.
    expect(await stamps([bAccepted, bDelivered, bOther, cMessage])).toEqual([
      FROZEN,
      FROZEN,
      FROZEN,
      null,
    ]);
    // Only the first 50 ids are read.
    const d = await readerPair("p41-listed-cap");
    const late = await seedDelivered(d.a, d.b);
    const fake = Array.from({ length: 50 }, (_, index) => `msg_fake${index}`);
    expect(
      await claimReminder(env.DB, d.b.id, FROZEN + 50, [...fake, late]),
    ).toEqual({ claimed: 1, total: 1 });
    expect(await remindedAt(late)).toBe(FROZEN + 50);
  });
});

describe("every tool carries the line", () => {
  it("ends the answer of each listed tool with the line and leaves the rest of the answer as it is", async () => {
    const { a, b } = await readerPair("p41-every");
    const listed = await mcpRpc(
      b.token,
      { jsonrpc: "2.0", id: 5, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    const spike = ["markdown_image_probe", "measure_text"];
    const names = (
      (listed.body?.result?.tools ?? []) as Array<{ name: string }>
    )
      .map((tool) => tool.name)
      .filter((name) => !spike.includes(name))
      .sort();
    const messageId = await seedDelivered(a, b);
    const table: Record<
      string,
      {
        args: () => Record<string, unknown>;
        repeatable: boolean;
        // The answer lists the undecided messages itself (04.1-02): they are stamped as signalled
        // by that very answer, so nothing is due for the line.
        listsRows?: true;
      }
    > = {
      find_contacts: { args: () => ({ query: "Alice" }), repeatable: true },
      // Phase 10 (plan 10-04, B1): a server-authored answer that reads nothing; a repeat is quiet.
      get_brief_template: {
        args: () => ({ template: "passation" }),
        repeatable: true,
      },
      list_inbox: { args: () => ({}), repeatable: false, listsRows: true },
      // 05-04: lists the user's SENT messages, never the undecided received ones, so the line is
      // due like for any other tool and a second call is quiet.
      list_sent: { args: () => ({}), repeatable: true },
      open_message: { args: () => ({ id: messageId }), repeatable: true },
      ping: { args: () => ({}), repeatable: true },
      set_reminders: { args: () => ({ enabled: true }), repeatable: true },
      whoami: { args: () => ({}), repeatable: true },
      send_message: {
        args: () => ({ to: a.email, ...sampleBrief(`every-${seedCounter}`) }),
        repeatable: false,
      },
      // Phase 8 (plan 08-03): the message is still waiting for b's decision, so the answer is the
      // fixed refusal, the same twice; the line follows it like any other answer.
      reply_to_message: {
        args: () => ({ message_id: messageId, text: "Réponse minimale." }),
        repeatable: true,
      },
      // Phase 10 (plan 10-06, B1): the message is b's own received one, so the answer is the fixed
      // refusal « ne peut plus recevoir de nouvelle version », the same twice; the line follows it.
      send_brief_version: {
        args: () => ({
          message_id: messageId,
          ...sampleBrief("every-version"),
        }),
        repeatable: true,
      },
      // Phase 10 (plan 10-09, B1): an unknown list is the fixed refusal, the same twice; the line
      // follows it like any other answer.
      send_to_list: {
        args: () => ({ list: "Aucune liste", ...sampleBrief("every-list") }),
        repeatable: true,
      },
      // Phase 9 (plan 09-04, B1): a skill is always held, so the answer is the held request; a repeat
      // carries the duplicate line and is not byte-identical to the first answer.
      share_skill: {
        args: () => ({
          to: a.email,
          skill_md: sampleSkill(`every-${seedCounter}`),
        }),
        repeatable: false,
      },
    };
    for (const name of names) {
      expect(
        table[name],
        `no minimal arguments for tool ${name}`,
      ).toBeDefined();
    }
    for (const name of names) {
      const entry = table[name];
      if (!entry) {
        continue;
      }
      await seedDelivered(a, b);
      const total = await awaitingCount(b.id);
      const due = await callTool(b.token, name, entry.args());
      if (entry.listsRows) {
        expect(due.blocks.filter(isLine), name).toHaveLength(0);
        expect(due.blocks, name).toHaveLength(1);
        continue;
      }
      expect(due.blocks.at(-1), name).toBe(line(total));
      expect(due.blocks.filter(isLine), name).toHaveLength(1);
      if (entry.repeatable) {
        const quiet = await callTool(b.token, name, entry.args());
        expect(quiet.isError, name).toBe(due.isError);
        expect(quiet.blocks, name).toEqual(due.blocks.slice(0, -1));
        expect(quiet.structured, name).toEqual(due.structured);
      }
    }
  });

  it("leaves the envelope of open_message intact: content[0], the nonce exactly twice, never in the line", async () => {
    const { a, b } = await readerPair("p41-envelope");
    const accepted = await seedDelivered(a, b);
    await decideOnTheWeb(b, accepted, "accepter");
    await seedDelivered(a, b);
    const opened = await openMessage(b.token, accepted);
    expect(opened.isError).toBe(false);
    expect(opened.blocks).toHaveLength(2);
    const { nonce } = markersOf(opened.blocks[0] as string);
    expect(nonce).toHaveLength(22);
    expect(opened.blocks[0]?.split(nonce)).toHaveLength(3);
    expect(opened.blocks[1]).toBe(line(1));
    expect(opened.blocks[1]).not.toContain(nonce);
  });

  it("leaves the structured result of send_message as it is", async () => {
    const { a, b } = await readerPair("p41-send");
    await seedDelivered(a, b);
    const due = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("send-due"),
    });
    expect(due.isError).toBe(false);
    expect(due.blocks.at(-1)).toBe(line(1));
    expect(due.blocks[0]).toMatch(/^Brief envoyé à /);
    const quiet = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("send-quiet"),
    });
    expect(quiet.blocks).toHaveLength(1);
    expect(Object.keys(due.structured ?? {}).sort()).toEqual(
      Object.keys(quiet.structured ?? {}).sort(),
    );
    expect(due.structured?.status).toBe("sent");
    expect(quiet.structured?.status).toBe("sent");
    expect(due.structured?.recipient).toEqual(quiet.structured?.recipient);
    expect(Number(quiet.structured?.sendsTotal)).toBe(
      Number(due.structured?.sendsTotal) + 1,
    );
    const stored = await env.DB.prepare(
      "SELECT id FROM message WHERE id = ?1 AND sender_id = ?2",
    )
      .bind(String(due.structured?.messageId), b.id)
      .first();
    expect(stored).not.toBeNull();
  });
});

describe("limite_appels", () => {
  it("adds no line and stamps nothing on a refused call", async () => {
    const { a, b } = await readerPair("p41-limit");
    const id = await seedDelivered(a, b);
    await env.DB.prepare(
      `INSERT INTO rate_bucket(key, window_start, count)
       SELECT 'g:' || grant_id || ':calls:min', ?1, 60 FROM connector_grant WHERE user_id = ?2
       ON CONFLICT(key, window_start) DO UPDATE SET count = 60`,
    )
      .bind(windowStart(FROZEN, "minute"), b.id)
      .run();
    capture.lines.length = 0;
    const refused = await callTool(b.token, "ping", {});
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^Appel refusé \(limite_appels\)/);
    expect(refused.blocks).toHaveLength(1);
    expect(await remindedAt(id)).toBeNull();
    const outcome = toolOutcomes().find((entry) => entry.tool === "ping");
    expect(outcome).toMatchObject({ toolOutcome: "limited" });
    expect(outcome).not.toHaveProperty("reminderLine");
    // The message was due all along: once the window has room, the line comes.
    await env.DB.prepare(
      "UPDATE rate_bucket SET count = 0 WHERE key LIKE 'g:%:calls:min' AND window_start = ?1 AND count = 60",
    )
      .bind(windowStart(FROZEN, "minute"))
      .run();
    const back = await callTool(b.token, "ping", {});
    expect(back.blocks.at(-1)).toBe(line(1));
  });
});

describe("concurrency", () => {
  it("shows the line on exactly one of two simultaneous calls", async () => {
    const { a, b } = await readerPair("p41-race");
    for (let round = 0; round < 5; round += 1) {
      await seedDelivered(a, b);
      // Make everything due again so each round has one claim to win.
      await env.DB.prepare(
        "UPDATE message SET reminded_at = NULL WHERE recipient_id = ?1",
      )
        .bind(b.id)
        .run();
      const [one, two] = await Promise.all([
        callTool(b.token, "ping", {}),
        callTool(b.token, "whoami", {}),
      ]);
      const shown = [one, two].filter((call) => call.blocks.some(isLine));
      expect(shown, `round ${round}`).toHaveLength(1);
    }
  });
});

describe("isolation and contract", () => {
  it("counts only the caller's messages and names no id, name or e-mail", async () => {
    const { a, b } = await readerPair("p41-iso");
    const c = await accountWithClaude("p41-iso-c", "Carole Tierce");
    await insertContactPair(a.id, c.id);
    const mine = await seedDelivered(a, b);
    await seedDelivered(a, c);
    await seedDelivered(a, c);
    await seedDelivered(a, c);
    const call = await callTool(b.token, "ping", {});
    const text = call.blocks.at(-1) as string;
    expect(text).toBe(line(1));
    for (const forbidden of [
      mine,
      a.email,
      a.name,
      b.email,
      b.name,
      c.email,
      c.name,
      a.id,
      b.id,
      c.id,
    ]) {
      expect(text).not.toContain(forbidden);
    }
    // C's own count is C's.
    const theirs = await callTool(c.token, "ping", {});
    expect(theirs.blocks.at(-1)).toBe(line(3));
  });

  it("is server-authored text for every number", () => {
    for (const n of [0, 1, 2, 10, 1000]) {
      expect(() =>
        assertServerAuthoredText(pendingCountText(n, env.PRODUCT_NAME), {
          base: BASE_URL,
        }),
      ).not.toThrow();
    }
  });
});
