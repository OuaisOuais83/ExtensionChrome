import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SpikePropsSchema } from "../src/spike/identity.ts";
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
} from "./helpers/oauth-flow.ts";

const ACCESS_CODE = "test-access-code-CANARY7F3A91";
const ACCOUNT = "canary7f3a91@relay.invalid";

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

function pingBody() {
  return {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "ping", arguments: {} },
  };
}

describe("tracer: register, consent, token, ping", () => {
  it("lets a Claude-style DCR client reach pong over the legacy era", async () => {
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
    expect(start.html).toContain('<html lang="fr">');
    expect(start.html).toContain("Claude (test)");
    expect(start.html).toContain("claude.ai");
    expect(start.html).toContain(ACCOUNT);
    expect(start.handle).not.toBe("");

    // A wrong access code re-renders the page and does not consume the handle.
    const wrong = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accessCode: "not-the-access-code-at-all",
    });
    expect(wrong.status).toBe(400);
    expect(wrong.location).toBeNull();
    expect(wrong.html).toContain("incorrect");

    const approved = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accessCode: ACCESS_CODE,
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

    const ping = await mcpRpc(accessToken, pingBody(), {
      protocolVersion: "2025-06-18",
    });
    expect(ping.status).toBe(200);
    const text = ping.body?.result?.content?.[0]?.text as string;
    expect(text).toContain("pong");
    expect(text).toContain(ACCOUNT);
    expect(text).toContain("protocole : legacy");
    expect(ping.body?.result?.structuredContent?.pong).toBe(true);

    // The whole flow, wrong code included, left no secret or account value in the console.
    const output = capture.text();
    const lowered = output.toLowerCase();
    expect(lowered).not.toContain("canary7f3a91");
    expect(output).not.toContain(ACCESS_CODE);
    expect(output).not.toContain("not-the-access-code-at-all");
    expect(output).not.toContain(code as string);
    expect(output).not.toContain(verifier);
    expect(output).not.toContain(accessToken);
    expect(output).not.toContain(refreshToken);
    expect(capture.lines.length).toBeGreaterThan(0);
  });

  it("keeps every personal datum out of OAUTH_KV", async () => {
    const session = await connectAndGetToken();
    // Make sure props are read back at least once before scanning.
    const ping = await mcpRpc(session.accessToken, pingBody());
    expect(ping.status).toBe(200);

    let scanned = 0;
    let cursor: string | undefined;
    do {
      const page = await env.OAUTH_KV.list({ cursor });
      for (const key of page.keys) {
        expect(key.name.toLowerCase()).not.toContain("canary7f3a91");
        const value = await env.OAUTH_KV.get(key.name, "text");
        if (value !== null) {
          expect(value.toLowerCase()).not.toContain("canary7f3a91");
        }
        scanned += 1;
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    expect(scanned).toBeGreaterThan(0);
  });

  it("rejects grant props that carry anything but userId and authorizedAt", () => {
    const valid = {
      userId: `spike_${"a".repeat(24)}`,
      authorizedAt: new Date().toISOString(),
    };
    expect(SpikePropsSchema.safeParse(valid).success).toBe(true);
    expect(
      SpikePropsSchema.safeParse({ ...valid, email: ACCOUNT }).success,
    ).toBe(false);
    expect(
      SpikePropsSchema.safeParse({ ...valid, userId: ACCOUNT }).success,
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
