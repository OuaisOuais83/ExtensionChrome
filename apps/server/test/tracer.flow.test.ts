import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AccountPropsSchema } from "../src/auth/account.ts";
import { CSP_AUTHORIZE } from "../src/ui/page.tsx";
import {
  BASE,
  CLAUDE_CALLBACK,
  type ConsoleCapture,
  captureConsole,
  connectAndGetToken,
  exchangeCode,
  mcpRpc,
  pkcePair,
  registerClient,
  startAuthorize,
  submitConsent,
  TEST_EMAIL,
  TEST_NAME,
} from "./helpers/oauth-flow.ts";
import { decode } from "./helpers/signin.ts";

const BETTER_AUTH_SECRET = "test-secret-CANARY7F3A91-0123456789abcdef";

let capture: ConsoleCapture;

beforeEach(() => {
  capture = captureConsole();
});

afterEach(() => {
  capture.restore();
});

function initializeBody() {
  return {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: { elicitation: {} },
      clientInfo: { name: "claude-ai", version: "0.1.0" },
    },
  };
}

function toolCall(id: number, name: string) {
  return {
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name, arguments: {} },
  };
}

describe("tracer: sign in, consent naming the account, token, ping, whoami", () => {
  it("connects a Claude-style DCR client to the signed-in account and names it", async () => {
    const { status, client } = await registerClient([CLAUDE_CALLBACK]);
    expect(status).toBe(201);

    const { verifier, challenge } = await pkcePair();
    const state = "state-0123456789";
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
      challenge,
      state,
    });
    expect(start.status).toBe(200);
    expect(start.html).toMatch(
      /<html lang="fr" data-theme="(?:sombre|clair|systeme)">/,
    );
    const text = decode(start.html);
    expect(text).toContain("Relier un Claude à votre compte");
    expect(text).toContain("Cet accès sera relié au compte");
    expect(text).toContain(TEST_NAME);
    expect(text).toContain(TEST_EMAIL);
    expect(text).toContain("Claude (test)");
    expect(text).toContain("claude.ai");
    expect(text).toContain("Autoriser l'accès");
    expect(text).toContain("Refuser l'accès");
    expect(start.handle).not.toBe("");
    expect(start.accountProof).not.toBe("");
    // The account is named before the application and before the buttons.
    const body = text.slice(text.indexOf("<main"));
    expect(body.indexOf(TEST_EMAIL)).toBeLessThan(
      body.indexOf("Claude (test)"),
    );
    expect(body.indexOf(TEST_EMAIL)).toBeLessThan(
      body.indexOf("Autoriser l'accès"),
    );
    expect(start.headers.get("content-security-policy")).toBe(CSP_AUTHORIZE);
    expect(start.headers.get("content-security-policy")).not.toContain(
      "form-action",
    );
    expect(start.headers.get("x-frame-options")).toBe("DENY");

    // A tampered proof is refused, the page is shown again, the handle is not consumed.
    const tampered = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: `${start.accountProof}x`,
    });
    expect(tampered.status).toBe(400);
    expect(tampered.location).toBeNull();
    expect(decode(tampered.html)).toContain("Votre compte a changé");

    const approved = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(approved.status).toBe(302);
    expect(approved.location).not.toBeNull();
    const redirect = new URL(approved.location as string);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(CLAUDE_CALLBACK);
    const code = redirect.searchParams.get("code");
    expect(code).toBeTruthy();
    expect(redirect.searchParams.get("state")).toBe(state);
    expect(redirect.searchParams.get("iss")).toBe(BASE);

    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: code as string,
      verifier,
      redirectUri: CLAUDE_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    const accessToken = tokens.json.access_token as string;
    const refreshToken = tokens.json.refresh_token as string;
    expect(accessToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();

    const init = await mcpRpc(accessToken, initializeBody());
    expect(init.status).toBe(200);
    expect(init.body?.result?.protocolVersion).toBeTruthy();

    const options = { protocolVersion: "2025-06-18" };
    const ping = await mcpRpc(accessToken, toolCall(2, "ping"), options);
    expect(ping.status).toBe(200);
    const pingText = ping.body?.result?.content?.[0]?.text as string;
    expect(pingText).toContain("pong");
    expect(pingText).toContain(TEST_EMAIL);
    expect(pingText).toContain("protocole : legacy");
    expect(ping.body?.result?.structuredContent?.pong).toBe(true);

    const whoami = await mcpRpc(accessToken, toolCall(3, "whoami"), options);
    expect(whoami.status).toBe(200);
    expect(whoami.body?.result?.content?.[0]?.text).toBe(
      `Ce Claude est relié au compte de ${TEST_NAME} (${TEST_EMAIL}) sur HopBrief.`,
    );

    const list = await mcpRpc(
      accessToken,
      { jsonrpc: "2.0", id: 4, method: "tools/list" },
      options,
    );
    const tools = list.body?.result?.tools as {
      name: string;
      title?: string;
      annotations?: Record<string, unknown>;
    }[];
    const tool = tools.find((candidate) => candidate.name === "whoami");
    expect(tool?.title).toBeTruthy();
    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });

    // The whole flow left no secret or account value in the console.
    const output = capture.text();
    expect(output.toLowerCase()).not.toContain("canary7f3a91");
    expect(output).not.toContain(TEST_NAME);
    expect(output).not.toContain(BETTER_AUTH_SECRET);
    expect(output).not.toContain(code as string);
    expect(output).not.toContain(verifier);
    expect(output).not.toContain(accessToken);
    expect(output).not.toContain(refreshToken);
    expect(output).not.toContain(start.accountProof);
    expect(capture.lines.length).toBeGreaterThan(0);
  });

  it("keeps every personal datum out of OAUTH_KV", async () => {
    const session = await connectAndGetToken();
    // Make sure props are read back at least once before scanning.
    const ping = await mcpRpc(session.accessToken, toolCall(2, "ping"));
    expect(ping.status).toBe(200);

    let scanned = 0;
    let grants = 0;
    let cursor: string | undefined;
    do {
      const page = await env.OAUTH_KV.list({ cursor });
      for (const key of page.keys) {
        expect(key.name.toLowerCase()).not.toContain("canary7f3a91");
        expect(key.name).not.toContain(TEST_NAME);
        const value = await env.OAUTH_KV.get(key.name, "text");
        if (value !== null) {
          expect(value.toLowerCase()).not.toContain("canary7f3a91");
          expect(value).not.toContain(TEST_NAME);
          if (key.name.startsWith("grant:")) {
            grants += 1;
            const record = JSON.parse(value) as {
              metadata?: Record<string, unknown>;
            };
            const keys = Object.keys(record.metadata ?? {});
            expect(keys.length).toBeGreaterThan(0);
            for (const metadataKey of keys) {
              expect([
                "v",
                "client",
                "domain",
                "surface",
                "assistant",
              ]).toContain(metadataKey);
            }
          }
        }
        scanned += 1;
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    expect(scanned).toBeGreaterThan(0);
    expect(grants).toBeGreaterThan(0);
  });

  it("rejects grant props that carry anything but userId and authorizedAt", async () => {
    await connectAndGetToken();
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(TEST_EMAIL)
      .first<{ id: string }>();
    expect(row?.id).toBeTruthy();
    const valid = {
      userId: row?.id as string,
      authorizedAt: new Date().toISOString(),
    };
    expect(AccountPropsSchema.safeParse(valid).success).toBe(true);
    expect(
      AccountPropsSchema.safeParse({ ...valid, email: TEST_EMAIL }).success,
    ).toBe(false);
    expect(
      AccountPropsSchema.safeParse({ ...valid, userId: TEST_EMAIL }).success,
    ).toBe(false);
  });

  it("answers an unauthenticated /mcp call with a Bearer challenge", async () => {
    const response = await mcpRpc(undefined, initializeBody());
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      "resource_metadata=",
    );
  });
});
