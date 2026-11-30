// SEC-01, log half (plan 03-02): only logEvent output leaves the Worker. The guard turns every
// other console call into a level-only line, and the tests read the guard's sink (what the
// platform would receive), each with a positive control so none can pass on zero captured lines.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installConsoleGuard } from "../src/console-guard.ts";
import { logEvent } from "../src/log.ts";
import {
  type ConsoleCapture,
  captureConsole,
  connectAndGetToken,
  mcpRpc,
  pkcePair,
  signInTestUser,
  startAuthorize,
} from "./helpers/oauth-flow.ts";
import { freshEmail, page, post } from "./helpers/signin.ts";

const CANARY = "CANARY-03-LOG";
const LEVELS = [
  "log",
  "info",
  "warn",
  "error",
  "debug",
  "trace",
  "dir",
  "table",
] as const;

let capture: ConsoleCapture | null = null;

afterEach(() => {
  capture?.restore();
  capture = null;
  vi.restoreAllMocks();
});

function parsed(lines: string[]): Array<Record<string, unknown>> {
  return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("console guard per level", () => {
  const payloads: Array<[string, () => unknown]> = [
    ["a string", () => CANARY],
    ["an Error", () => new Error(CANARY)],
    ["an object", () => ({ body: CANARY })],
  ];

  for (const level of LEVELS) {
    for (const [label, make] of payloads) {
      it(`${level} with ${label} leaves only the level`, () => {
        capture = captureConsole();
        // biome-ignore lint/suspicious/noExplicitAny: dynamic console method
        (console as any)[level](make());
        expect(capture.lines).toEqual([
          JSON.stringify({ event: "console_suppressed", consoleLevel: level }),
        ]);
        expect(capture.text()).not.toContain(CANARY);
      });
    }
  }

  it("suppresses a call with several arguments or a non-string argument", () => {
    capture = captureConsole();
    console.log("a", CANARY);
    console.log(42);
    expect(capture.lines).toEqual([
      '{"event":"console_suppressed","consoleLevel":"log"}',
      '{"event":"console_suppressed","consoleLevel":"log"}',
    ]);
  });

  it("lets a logEvent line through, unchanged (positive control)", () => {
    capture = captureConsole();
    logEvent({
      event: "http_request",
      method: "GET",
      route: "/messages",
      status: 200,
      ms: 1,
    });
    expect(parsed(capture.lines)).toEqual([
      {
        event: "http_request",
        method: "GET",
        route: "/messages",
        status: 200,
        ms: 1,
      },
    ]);
  });

  it("still prints only log_rejected for a rejected event", () => {
    capture = captureConsole();
    logEvent({ event: "http_request", email: CANARY } as never);
    expect(capture.lines).toEqual(['{"event":"log_rejected"}']);
  });

  it("does not double-wrap when installed twice", () => {
    capture = captureConsole();
    installConsoleGuard();
    installConsoleGuard();
    console.warn(CANARY);
    expect(capture.lines).toHaveLength(1);
  });

  it("a plain console.log is suppressed even right after a logEvent", () => {
    capture = captureConsole();
    logEvent({ event: "grant_revoked" });
    console.log(CANARY);
    expect(capture.lines).toEqual([
      '{"event":"grant_revoked"}',
      '{"event":"console_suppressed","consoleLevel":"log"}',
    ]);
  });
});

describe("a real library warning", () => {
  it("leaves no trace of the CIMD client id host", async () => {
    capture = captureConsole();
    const original = globalThis.fetch;
    const metadataUrl = "https://canary03log.example/oauth/metadata.json";
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          input instanceof Request ? input.url : new URL(input).toString();
        if (url.includes("canary03log")) {
          throw new TypeError(`network down for ${url}`);
        }
        return original(input, init);
      },
    );

    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: metadataUrl,
      redirectUri: "https://claude.ai/api/mcp/auth_callback",
      challenge,
      state: "state-guard",
    });
    expect(start.status).not.toBe(200);

    const lines = parsed(capture.lines);
    expect(
      lines.some((line) => line.event === "console_suppressed"),
    ).toBe(true);
    expect(
      lines.some(
        (line) => line.event === "http_request" && line.route === "/authorize",
      ),
    ).toBe(true);
    expect(capture.text()).not.toContain("canary03log");
  });
});

describe("a brief carrying a canary through the real send path", () => {
  const BRIEF = {
    title: `Titre ${CANARY}`,
    objective: `Objectif ${CANARY}`,
    context: `Contexte ${CANARY}`,
    decisions: `Décisions ${CANARY}`,
    constraints: `Contraintes ${CANARY}`,
    open_questions: `Questions ${CANARY}`,
  };

  async function accountId(email: string): Promise<string> {
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(email)
      .first<{ id: string }>();
    if (!row) {
      throw new Error("account not created");
    }
    return row.id;
  }

  function id22(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  }

  it("is sent, accepted and read without the canary reaching the log stream", async () => {
    capture = captureConsole();
    const senderEmail = freshEmail("alice-guard");
    const recipientEmail = freshEmail("bruno-guard");
    await signInTestUser(senderEmail, "Alice Guard");
    const recipientCookie = await signInTestUser(recipientEmail, "Bruno Guard");
    const senderId = await accountId(senderEmail);
    const recipientId = await accountId(recipientEmail);
    for (const [owner, other] of [
      [senderId, recipientId],
      [recipientId, senderId],
    ] as const) {
      await env.DB.prepare(
        `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at)
         VALUES (?1, ?2, ?3, 'active', ?4)`,
      )
        .bind(`ct_${id22()}`, owner, other, Date.now())
        .run();
    }
    const { accessToken } = await connectAndGetToken({ email: senderEmail });

    const sent = await mcpRpc(
      accessToken,
      {
        jsonrpc: "2.0",
        id: 31,
        method: "tools/call",
        params: {
          name: "send_message",
          arguments: { to: recipientEmail, ...BRIEF },
        },
      },
      { protocolVersion: "2025-06-18" },
    );
    expect(sent.status).toBe(200);
    const result = sent.body?.result as {
      isError?: boolean;
      structuredContent?: { messageId: string };
    };
    expect(result.isError).toBeFalsy();
    const path = `/messages/${result.structuredContent?.messageId}`;

    const accepted = await post(
      `${path}/accepter`,
      {},
      { cookie: recipientCookie },
    );
    expect(accepted.status).toBe(303);
    const read = await page(path, recipientCookie);
    expect(read.response.status).toBe(200);
    expect(read.text).toContain(CANARY);

    const lines = parsed(capture.lines);
    // Positive controls: the expected request lines exist.
    expect(
      lines.some(
        (line) =>
          line.event === "mcp_request" && line.tool === "send_message",
      ),
    ).toBe(true);
    for (const route of ["/messages/:id", "/messages/:id/:action"]) {
      expect(
        lines.some(
          (line) => line.event === "http_request" && line.route === route,
        ),
      ).toBe(true);
    }
    const text = capture.text();
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain("msg_");
    expect(text).not.toContain(senderEmail);
    expect(text).not.toContain(recipientEmail);
  });
});
