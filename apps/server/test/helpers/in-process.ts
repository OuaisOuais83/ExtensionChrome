// One tools/call through the real server factory in this isolate, with an env copy: the pattern of
// test/spike-gate.test.ts and test/pending-line.test.ts. It lets a test hand the tool a D1 that
// fails on one statement (plan 04.1-02: a taint that cannot be read). Test-only.
import { env } from "cloudflare:workers";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { expect } from "vitest";
import { buildMcpServer } from "../../src/mcp/server.ts";
import type { AssistantKind } from "../../src/oauth/assistant.ts";

export interface InProcessCall {
  isError: boolean;
  blocks: string[];
}

// A D1 whose statements fail to prepare when their text matches: the other statements run as they
// are.
export function dbFailingOn(pattern: RegExp): D1Database {
  return new Proxy(env.DB, {
    get(target, prop) {
      if (prop === "prepare") {
        return (sql: string) => {
          if (pattern.test(sql)) {
            throw new Error("injected failure");
          }
          return target.prepare(sql);
        };
      }
      const value = Reflect.get(target, prop);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

async function rpcInProcess(
  envCopy: Env,
  userId: string,
  method: string,
  params: Record<string, unknown>,
  assistant?: AssistantKind,
): Promise<{ result: Record<string, unknown> }> {
  const handler = createMcpHandler((rc) => {
    const relay = rc.authInfo?.extra?.relay as {
      props: {
        userId: string;
        authorizedAt: string;
        assistant?: AssistantKind;
      };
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
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    {
      authInfo: {
        token: "test-token",
        clientId: "test-client",
        scopes: ["mcp:tools"],
        extra: {
          relay: {
            // No kind unless the test names one: a grant written before phase 11 (11-CONTEXT G6).
            props: {
              userId,
              authorizedAt: new Date().toISOString(),
              ...(assistant === undefined ? {} : { assistant }),
            },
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
  return JSON.parse(payload as string) as { result: Record<string, unknown> };
}

export async function callInProcess(
  envCopy: Env,
  userId: string,
  tool: string,
  args: Record<string, unknown> = {},
  assistant?: AssistantKind,
): Promise<InProcessCall> {
  const result = (
    await rpcInProcess(
      envCopy,
      userId,
      "tools/call",
      {
        name: tool,
        arguments: args,
      },
      assistant,
    )
  ).result as {
    isError?: boolean;
    content: { text: string }[];
  };
  return {
    isError: result.isError === true,
    blocks: result.content.map((item) => item.text),
  };
}

// The tools/list of the real server factory for an env copy (the flag, the spike tools): what the
// connector would list to this account under that configuration.
export async function listToolsInProcess(
  envCopy: Env,
  userId: string,
  assistant?: AssistantKind,
): Promise<unknown[]> {
  const result = (
    await rpcInProcess(envCopy, userId, "tools/list", {}, assistant)
  ).result as { tools: unknown[] };
  return result.tools;
}
