// One tools/call through the real server factory in this isolate, with an env copy: the pattern of
// test/spike-gate.test.ts and test/pending-line.test.ts. It lets a test hand the tool a D1 that
// fails on one statement (plan 04.1-02: a taint that cannot be read). Test-only.
import { env } from "cloudflare:workers";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { expect } from "vitest";
import { buildMcpServer } from "../../src/mcp/server.ts";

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

export async function callInProcess(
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
