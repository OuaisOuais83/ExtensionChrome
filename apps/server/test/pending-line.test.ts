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
import { buildMcpServer } from "../src/mcp/server.ts";
import { pendingCountText } from "../src/read/model-text.ts";
import { type ConsoleCapture, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";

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
