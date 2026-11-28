// Claude-specific OAuth + MCP conformance suite (PITFALLS.md Pitfall 8). A server can follow the
// OAuth specs and still fail with Claude: every expectation below comes from the platform table in
// STACK.md. A failing expectation is fixed in src/, never loosened here; an expectation the
// library cannot meet stays a visible failure and is reported as a Claude-compat blocker.
import { SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authorizeAndApprove,
  BASE,
  CLAUDE_CALLBACK,
  exchangeCode,
  getJson,
  mcpRpc,
  pkcePair,
  registerClient,
  startAuthorize,
} from "./helpers/oauth-flow.ts";

const RESOURCE_METADATA_URL = `${BASE}/.well-known/oauth-protected-resource/mcp`;

function initializeBody(protocolVersion = "2025-06-18") {
  return {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion,
      capabilities: {},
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("discovery (RFC 9728 and RFC 8414)", () => {
  it("serves protected resource metadata whose resource is exactly the /mcp URL", async () => {
    const response = await getJson("/.well-known/oauth-protected-resource/mcp");
    expect(response.status).toBe(200);
    expect(response.json.resource).toBe(`${BASE}/mcp`);
    expect((response.json.authorization_servers as string[])[0]).toBe(BASE);
    expect(response.json.scopes_supported).toContain("mcp:tools");
  });

  it("advertises CIMD, none, S256 only, registration and offline_access", async () => {
    const response = await getJson("/.well-known/oauth-authorization-server");
    expect(response.status).toBe(200);
    const meta = response.json;
    expect(meta.issuer).toBe(BASE);
    expect(meta.authorization_endpoint).toBe(`${BASE}/authorize`);
    expect(meta.token_endpoint).toBe(`${BASE}/token`);
    expect(meta.registration_endpoint).toBe(`${BASE}/register`);
    expect(meta.code_challenge_methods_supported).toEqual(["S256"]);
    expect(meta.client_id_metadata_document_supported).toBe(true);
    expect(meta.token_endpoint_auth_methods_supported).toContain("none");
    expect(meta.grant_types_supported).toContain("authorization_code");
    expect(meta.grant_types_supported).toContain("refresh_token");
    expect(meta.scopes_supported).toContain("offline_access");
  });
});

describe("the 401 challenge that starts Claude's connection", () => {
  it("answers POST /mcp without a token with a Bearer challenge naming the resource metadata", async () => {
    const response = await mcpRpc(undefined, initializeBody());
    expect(response.status).toBe(401);
    const challenge = response.headers.get("WWW-Authenticate") ?? "";
    expect(challenge.startsWith("Bearer ")).toBe(true);
    expect(challenge).toContain(`resource_metadata="${RESOURCE_METADATA_URL}"`);
  });

  it("answers a bogus bearer token with 401", async () => {
    const response = await mcpRpc("not-a-real-token", initializeBody());
    expect(response.status).toBe(401);
  });
});

describe("redirect URIs", () => {
  it("completes authorization code + PKCE S256 with the claude.ai callback", async () => {
    // The helper constant must stay the URL Claude's hosted surfaces use (STACK.md).
    expect(CLAUDE_CALLBACK).toBe("https://claude.ai/api/mcp/auth_callback");
    const { client } = await registerClient([CLAUDE_CALLBACK]);
    const authorized = await authorizeAndApprove({
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
    });
    const redirect = new URL(authorized.location);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(CLAUDE_CALLBACK);
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: authorized.code,
      verifier: authorized.verifier,
      redirectUri: CLAUDE_CALLBACK,
    });
    expect(tokens.status).toBe(200);
  });

  it("completes with Claude Code's localhost loopback callback on a port it picks", async () => {
    const { status, client } = await registerClient([
      "http://localhost/callback",
      "http://127.0.0.1/callback",
    ]);
    expect(status).toBe(201);
    const redirectUri = "http://localhost:53682/callback";
    const authorized = await authorizeAndApprove({
      clientId: client.client_id,
      redirectUri,
    });
    const redirect = new URL(authorized.location);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(redirectUri);
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: authorized.code,
      verifier: authorized.verifier,
      redirectUri,
    });
    expect(tokens.status).toBe(200);
  });

  it("completes with Claude Code's 127.0.0.1 loopback callback on a port it picks", async () => {
    const { client } = await registerClient([
      "http://localhost/callback",
      "http://127.0.0.1/callback",
    ]);
    const redirectUri = "http://127.0.0.1:49152/callback";
    const authorized = await authorizeAndApprove({
      clientId: client.client_id,
      redirectUri,
    });
    const redirect = new URL(authorized.location);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(redirectUri);
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: authorized.code,
      verifier: authorized.verifier,
      redirectUri,
    });
    expect(tokens.status).toBe(200);
  });

  it("renders an unregistered redirect locally instead of redirecting to it", async () => {
    const { client } = await registerClient([CLAUDE_CALLBACK]);
    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri: "https://evil.example/steal",
      challenge,
      state: "state-unregistered",
    });
    expect(start.status).toBe(400);
    expect(start.location).toBeNull();
    expect(start.html).not.toContain("handle");
  });
});

describe("PKCE is enforced", () => {
  it("refuses code_challenge_method=plain without ever issuing a code", async () => {
    const { client } = await registerClient([CLAUDE_CALLBACK]);
    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
      challenge,
      state: "state-plain",
      challengeMethod: "plain",
    });
    // The client is registered and its redirect valid, so the refusal goes back to the client.
    expect(start.handle).toBe("");
    expect(start.status).toBe(302);
    const redirect = new URL(start.location as string);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(CLAUDE_CALLBACK);
    expect(redirect.searchParams.get("error")).toBe("invalid_request");
    expect(redirect.searchParams.get("code")).toBeNull();
  });

  it("refuses a public client that sends no code_challenge", async () => {
    const { client } = await registerClient([CLAUDE_CALLBACK]);
    const query = new URLSearchParams({
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: CLAUDE_CALLBACK,
      state: "state-nochallenge",
      scope: "mcp:tools",
      resource: `${BASE}/mcp`,
    });
    const response = await SELF.fetch(`${BASE}/authorize?${query}`, {
      redirect: "manual",
    });
    const html = await response.text();
    expect(html).not.toContain('name="handle"');
    expect(response.status).toBe(302);
    const redirect = new URL(response.headers.get("Location") as string);
    expect(`${redirect.origin}${redirect.pathname}`).toBe(CLAUDE_CALLBACK);
    expect(redirect.searchParams.get("error")).toBe("invalid_request");
    expect(redirect.searchParams.get("code")).toBeNull();
  });

  it("answers a wrong code_verifier with 400 invalid_grant", async () => {
    const { client } = await registerClient([CLAUDE_CALLBACK]);
    const authorized = await authorizeAndApprove({
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
    });
    const other = await pkcePair();
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: authorized.code,
      verifier: other.verifier,
      redirectUri: CLAUDE_CALLBACK,
    });
    expect(tokens.status).toBe(400);
    expect(tokens.json.error).toBe("invalid_grant");
  });
});

describe("the token endpoint", () => {
  it("accepts application/x-www-form-urlencoded and returns a bearer token", async () => {
    const { client } = await registerClient([CLAUDE_CALLBACK]);
    const authorized = await authorizeAndApprove({
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
    });
    // exchangeCode posts a URLSearchParams string with the form-urlencoded content type.
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: authorized.code,
      verifier: authorized.verifier,
      redirectUri: CLAUDE_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    expect(String(tokens.json.token_type).toLowerCase()).toBe("bearer");
    expect(typeof tokens.json.access_token).toBe("string");
    expect(typeof tokens.json.refresh_token).toBe("string");
  });
});

describe("Client ID Metadata Documents (CIMD)", () => {
  const METADATA_URL = "https://client.example/oauth/metadata.json";

  // Interception route 2 of the plan: spy on globalThis.fetch, which the Worker under test shares
  // with the test isolate (SELF runs in the same isolate). Only the metadata URL is answered.
  it("fetches the client's metadata document from its https client_id and names the publishing domain", async () => {
    const original = globalThis.fetch;
    const seen: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          input instanceof Request ? input.url : new URL(input).toString();
        if (url === METADATA_URL) {
          seen.push(url);
          return new Response(
            JSON.stringify({
              client_id: METADATA_URL,
              client_name: "Client Example",
              redirect_uris: [CLAUDE_CALLBACK],
              token_endpoint_auth_method: "none",
              grant_types: ["authorization_code", "refresh_token"],
              response_types: ["code"],
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        return original(input, init);
      },
    );

    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: METADATA_URL,
      redirectUri: CLAUDE_CALLBACK,
      challenge,
      state: "state-cimd",
    });

    expect(seen).toContain(METADATA_URL);
    expect(start.status).toBe(200);
    expect(start.html).toContain("Client Example");
    expect(start.html).toContain("publiée par client.example");
  });
});
