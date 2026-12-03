// OAuth conformance of the assistants phase 11 adds (plan 11-02, G21): a ChatGPT-shaped CIMD
// client, a ChatGPT-shaped public DCR client and a Le Chat-shaped confidential DCR client, each
// through authorization code + PKCE S256, the iss parameter (RFC 9207) and refresh rotation; a
// scope-less request; a resource that is not /mcp; the assistant kind stored at consent. The
// Claude suite (oauth-conformance.test.ts) stays untouched: this file only adds clients.
import { SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BASE,
  CLAUDE_CALLBACK,
  exchangeCode,
  mcpRpc,
  pkcePair,
  refreshTokens,
  registerClient,
  signInTestUser,
  startAuthorize,
  submitConsent,
} from "./helpers/oauth-flow.ts";
import {
  accountWithAssistant,
  approveAsBrowser,
  CHATGPT_CALLBACK,
  CHATGPT_CALLBACK_ID_URI,
  CHATGPT_CIMD_ID,
  chatgptCimdSpy,
  grantBehind,
  grantMetadataOf,
  LECHAT_CALLBACK,
  LOCAL_CALLBACK,
  OTHER_CALLBACK,
  postedScopes,
  registerConfidentialClient,
  startAuthorizeRaw,
  tokenWithBasic,
  userIdOf,
} from "./helpers/phase11.ts";
import { decode, freshEmail } from "./helpers/signin.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

const SCOPE = "mcp:tools offline_access";

function stateOf(): string {
  return `state-p11-${crypto.randomUUID().slice(0, 12)}`;
}

function pingBody() {
  return {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "ping", arguments: {} },
  };
}

async function ping(accessToken: string) {
  return mcpRpc(accessToken, pingBody(), { protocolVersion: "2025-06-18" });
}

// authorize + approve through the page for a known client; returns the redirect parameters.
async function authorizeAndApproveFor(args: {
  clientId: string;
  redirectUri: string;
  scope?: string;
}) {
  const { verifier, challenge } = await pkcePair();
  const state = stateOf();
  const start = await startAuthorize({
    clientId: args.clientId,
    redirectUri: args.redirectUri,
    challenge,
    state,
    ...(args.scope === undefined ? {} : { scope: args.scope }),
  });
  expect(start.status).toBe(200);
  const consent = await submitConsent({
    url: start.url,
    cookie: start.cookie,
    handle: start.handle,
    decision: "approve",
    accountProof: start.accountProof,
  });
  expect(consent.status).toBe(302);
  const location = new URL(consent.location ?? "");
  return { verifier, state, start, location };
}

describe("ChatGPT-shaped CIMD client", () => {
  it("shows the consent page naming the publishing domain, then redirects to the stable callback with code, state and iss", async () => {
    const spy = chatgptCimdSpy(vi);
    const { verifier, challenge } = await pkcePair();
    const state = stateOf();
    const start = await startAuthorize({
      clientId: CHATGPT_CIMD_ID,
      redirectUri: CHATGPT_CALLBACK,
      challenge,
      state,
      scope: SCOPE,
    });
    expect(spy.seen).toContain(CHATGPT_CIMD_ID);
    expect(start.status).toBe(200);
    expect(decode(start.html)).toContain("publiée par chatgpt.com");

    const consent = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(consent.status).toBe(302);
    const location = new URL(consent.location ?? "");
    expect(`${location.origin}${location.pathname}`).toBe(CHATGPT_CALLBACK);
    expect(location.searchParams.get("state")).toBe(state);
    expect(location.searchParams.get("iss")).toBe(BASE);
    const code = location.searchParams.get("code") ?? "";
    expect(code).not.toBe("");

    const tokens = await exchangeCode({
      clientId: CHATGPT_CIMD_ID,
      code,
      verifier,
      redirectUri: CHATGPT_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    expect(String(tokens.json.token_type).toLowerCase()).toBe("bearer");
    expect(tokens.json.scope).toBe(SCOPE);
    expect(typeof tokens.json.refresh_token).toBe("string");
    const answer = await ping(String(tokens.json.access_token));
    expect(answer.status).toBe(200);
    expect(answer.body?.result?.structuredContent?.pong).toBe(true);
  });

  it("rotates the refresh token and refuses the previous one with invalid_grant once the replacement is used", async () => {
    chatgptCimdSpy(vi);
    const { verifier, state, location } = await authorizeAndApproveFor({
      clientId: CHATGPT_CIMD_ID,
      redirectUri: CHATGPT_CALLBACK,
      scope: SCOPE,
    });
    expect(location.searchParams.get("state")).toBe(state);
    const tokens = await exchangeCode({
      clientId: CHATGPT_CIMD_ID,
      code: location.searchParams.get("code") ?? "",
      verifier,
      redirectUri: CHATGPT_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    const original = String(tokens.json.refresh_token);

    const first = await refreshTokens({
      clientId: CHATGPT_CIMD_ID,
      refreshToken: original,
    });
    expect(first.status).toBe(200);
    const rotated = String(first.json.refresh_token);
    expect(rotated).not.toBe(original);
    expect((await ping(String(first.json.access_token))).status).toBe(200);

    const second = await refreshTokens({
      clientId: CHATGPT_CIMD_ID,
      refreshToken: rotated,
    });
    expect(second.status).toBe(200);
    const replay = await refreshTokens({
      clientId: CHATGPT_CIMD_ID,
      refreshToken: original,
    });
    expect(replay.status).toBe(400);
    expect(replay.json.error).toBe("invalid_grant");
  });

  it("completes on the callback-id URI of the same document too", async () => {
    chatgptCimdSpy(vi);
    const { verifier, location } = await authorizeAndApproveFor({
      clientId: CHATGPT_CIMD_ID,
      redirectUri: CHATGPT_CALLBACK_ID_URI,
      scope: SCOPE,
    });
    expect(`${location.origin}${location.pathname}`).toBe(
      CHATGPT_CALLBACK_ID_URI,
    );
    expect(location.searchParams.get("iss")).toBe(BASE);
    const tokens = await exchangeCode({
      clientId: CHATGPT_CIMD_ID,
      code: location.searchParams.get("code") ?? "",
      verifier,
      redirectUri: CHATGPT_CALLBACK_ID_URI,
    });
    expect(tokens.status).toBe(200);
    expect((await ping(String(tokens.json.access_token))).status).toBe(200);
  });

  it("answers a refusal with access_denied, the state and iss on the stable callback", async () => {
    chatgptCimdSpy(vi);
    const { challenge } = await pkcePair();
    const state = stateOf();
    const start = await startAuthorize({
      clientId: CHATGPT_CIMD_ID,
      redirectUri: CHATGPT_CALLBACK,
      challenge,
      state,
      scope: SCOPE,
    });
    expect(start.status).toBe(200);
    const denied = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "deny",
      accountProof: start.accountProof,
    });
    expect(denied.status).toBe(302);
    const location = new URL(denied.location ?? "");
    expect(`${location.origin}${location.pathname}`).toBe(CHATGPT_CALLBACK);
    expect(location.searchParams.get("error")).toBe("access_denied");
    expect(location.searchParams.get("state")).toBe(state);
    expect(location.searchParams.get("iss")).toBe(BASE);
    expect(location.searchParams.get("code")).toBeNull();
  });
});

describe("ChatGPT-shaped public DCR client", () => {
  it("completes code + PKCE on the stable callback and refreshes", async () => {
    const { status, client } = await registerClient(
      [CHATGPT_CALLBACK],
      "ChatGPT (test)",
    );
    expect(status).toBe(201);
    const { verifier, location } = await authorizeAndApproveFor({
      clientId: client.client_id,
      redirectUri: CHATGPT_CALLBACK,
      scope: SCOPE,
    });
    expect(`${location.origin}${location.pathname}`).toBe(CHATGPT_CALLBACK);
    expect(location.searchParams.get("iss")).toBe(BASE);
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: location.searchParams.get("code") ?? "",
      verifier,
      redirectUri: CHATGPT_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    expect((await ping(String(tokens.json.access_token))).status).toBe(200);
    const refreshed = await refreshTokens({
      clientId: client.client_id,
      refreshToken: String(tokens.json.refresh_token),
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.json.refresh_token).not.toBe(tokens.json.refresh_token);
  });
});

describe("Le Chat-shaped confidential DCR client", () => {
  async function codeFor(clientId: string) {
    const { verifier, location } = await authorizeAndApproveFor({
      clientId,
      redirectUri: LECHAT_CALLBACK,
      scope: SCOPE,
    });
    return { verifier, code: location.searchParams.get("code") ?? "" };
  }

  it("returns the client secret at registration and completes code + PKCE with HTTP Basic client authentication", async () => {
    const confidential = await registerConfidentialClient([LECHAT_CALLBACK]);
    expect(confidential.status).toBe(201);
    expect(confidential.clientSecret).not.toBe("");
    expect(confidential.client.token_endpoint_auth_method).toBe(
      "client_secret_basic",
    );
    const { verifier, code } = await codeFor(confidential.clientId);
    const tokens = await tokenWithBasic(
      {
        grant_type: "authorization_code",
        code,
        redirect_uri: LECHAT_CALLBACK,
        code_verifier: verifier,
        resource: `${BASE}/mcp`,
      },
      confidential.clientId,
      confidential.clientSecret,
    );
    expect(tokens.status).toBe(200);
    expect((await ping(String(tokens.json.access_token))).status).toBe(200);

    const refreshed = await tokenWithBasic(
      {
        grant_type: "refresh_token",
        refresh_token: String(tokens.json.refresh_token),
        resource: `${BASE}/mcp`,
      },
      confidential.clientId,
      confidential.clientSecret,
    );
    expect(refreshed.status).toBe(200);
    expect(refreshed.json.refresh_token).not.toBe(tokens.json.refresh_token);
    expect((await ping(String(refreshed.json.access_token))).status).toBe(200);
  });

  it("refuses a wrong client secret with invalid_client", async () => {
    const confidential = await registerConfidentialClient([LECHAT_CALLBACK]);
    const { verifier, code } = await codeFor(confidential.clientId);
    const refused = await tokenWithBasic(
      {
        grant_type: "authorization_code",
        code,
        redirect_uri: LECHAT_CALLBACK,
        code_verifier: verifier,
        resource: `${BASE}/mcp`,
      },
      confidential.clientId,
      `${confidential.clientSecret}-wrong`,
    );
    expect(refused.status).toBe(401);
    expect(refused.json.error).toBe("invalid_client");
    expect(refused.json.access_token).toBeUndefined();
  });
});

describe("a request that names nothing grantable gets mcp:tools, shown before approval (G4)", () => {
  async function scopeLessFlow(scope: string | null) {
    const { client } = await registerClient(
      [LECHAT_CALLBACK],
      "Le Chat (test)",
    );
    const { verifier, challenge } = await pkcePair();
    const session = await signInTestUser(freshEmail("scopeless"));
    const start = await startAuthorizeRaw(
      {
        clientId: client.client_id,
        redirectUri: LECHAT_CALLBACK,
        challenge,
        state: stateOf(),
        scope,
      },
      session,
    );
    return { client, verifier, start };
  }

  for (const [label, scope] of [
    ["an empty scope", ""],
    ["no scope parameter", null],
  ] as const) {
    it(`${label}: the page lists the mcp:tools line and not offline_access, and the approval yields a token that pings`, async () => {
      const { client, verifier, start } = await scopeLessFlow(scope);
      expect(start.status).toBe(200);
      const text = decode(start.html);
      expect(text).toContain("en votre nom");
      expect(text).not.toContain("Rester connectée");
      expect(postedScopes(start.html)).toEqual(["mcp:tools"]);

      const approved = await approveAsBrowser(start);
      expect(approved.status).toBe(302);
      const code = new URL(approved.location ?? "").searchParams.get("code");
      expect(code).toBeTruthy();
      const tokens = await exchangeCode({
        clientId: client.client_id,
        code: String(code),
        verifier,
        redirectUri: LECHAT_CALLBACK,
      });
      expect(tokens.status).toBe(200);
      expect(tokens.json.scope).toBe("mcp:tools");
      const answer = await ping(String(tokens.json.access_token));
      expect(answer.status).toBe(200);
      expect(answer.body?.result?.structuredContent?.pong).toBe(true);
    });
  }

  it("a request naming both scopes keeps both lines, unchanged", async () => {
    const { start } = await scopeLessFlow(SCOPE);
    const text = decode(start.html);
    expect(text).toContain("en votre nom");
    expect(text).toContain("Rester connectée");
    expect(postedScopes(start.html)).toEqual(["mcp:tools", "offline_access"]);
  });

  it("offline_access alone keeps today's intersection: that line only, no default (pinned, not fixed)", async () => {
    const { start } = await scopeLessFlow("offline_access");
    const text = decode(start.html);
    expect(text).toContain("Rester connectée");
    expect(text).not.toContain("en votre nom");
    expect(postedScopes(start.html)).toEqual(["offline_access"]);
  });

  it("an unknown scope alone counts as nothing grantable: the default applies", async () => {
    const { start } = await scopeLessFlow("openid profile");
    expect(postedScopes(start.html)).toEqual(["mcp:tools"]);
  });
});

describe("the resource is bound to the /mcp URL", () => {
  it("refuses a request whose resource is another URL before any consent, and issues nothing", async () => {
    const { client } = await registerClient(
      [LECHAT_CALLBACK],
      "Le Chat (test)",
    );
    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri: LECHAT_CALLBACK,
      challenge,
      state: stateOf(),
      scope: SCOPE,
      resource: "https://app.example/other",
    });
    expect(start.handle).toBe("");
    const redirected = start.location
      ? new URL(start.location, BASE).searchParams
      : null;
    // Either the French failure page (400) or a protocol error redirect: never a code.
    expect([302, 400]).toContain(start.status);
    expect(redirected?.get("code") ?? null).toBeNull();
    if (start.status === 302) {
      expect(redirected?.get("error")).toBe("invalid_target");
    }
  });

  it("refuses a token request whose resource is another URL", async () => {
    const { client } = await registerClient(
      [LECHAT_CALLBACK],
      "Le Chat (test)",
    );
    const { verifier, location } = await authorizeAndApproveFor({
      clientId: client.client_id,
      redirectUri: LECHAT_CALLBACK,
      scope: SCOPE,
    });
    const response = await SELF.fetch(`${BASE}/token`, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: location.searchParams.get("code") ?? "",
        redirect_uri: LECHAT_CALLBACK,
        client_id: client.client_id,
        code_verifier: verifier,
        resource: "https://app.example/other",
      }).toString(),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(body.access_token).toBeUndefined();
  });
});

describe("the assistant kind is stored at consent (G1, G3)", () => {
  const KINDS = ["claude", "chatgpt", "lechat", "other", "local"] as const;

  for (const kind of KINDS) {
    it(`${kind}: the props carry the kind${kind === "claude" ? ", the metadata stays as before (an absent kind reads as Claude)" : " and the grant listing carries the same metadata.assistant"}`, async () => {
      const account = await accountWithAssistant(`kind-${kind}`, kind);
      const metadata = await grantMetadataOf(account.id);
      expect(metadata).toHaveLength(1);
      const stored = (metadata[0] as { assistant?: string }).assistant;
      // Claude grants keep the metadata keys of 58b2066 (tracer.flow.test.ts pins them).
      expect(stored).toBe(kind === "claude" ? undefined : kind);
      const behind = await grantBehind(account.token);
      expect(behind?.props.assistant).toBe(kind);
      expect(behind?.props.userId).toBe(account.id);
      // The connector keeps working with the stored kind.
      const answer = await ping(account.token);
      expect(answer.status).toBe(200);
      expect(answer.body?.result?.structuredContent?.pong).toBe(true);
    });
  }

  it("the ChatGPT CIMD grant is stored as chatgpt although the client is identified by its document URL", async () => {
    chatgptCimdSpy(vi);
    const email = freshEmail("kind-cimd");
    const session = await signInTestUser(email);
    const { verifier, challenge } = await pkcePair();
    const start = await startAuthorizeRaw(
      {
        clientId: CHATGPT_CIMD_ID,
        redirectUri: CHATGPT_CALLBACK,
        challenge,
        state: stateOf(),
        scope: SCOPE,
      },
      session,
    );
    const approved = await approveAsBrowser(start);
    const code = new URL(approved.location ?? "").searchParams.get("code");
    const tokens = await exchangeCode({
      clientId: CHATGPT_CIMD_ID,
      code: String(code),
      verifier,
      redirectUri: CHATGPT_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    const metadata = await grantMetadataOf(await userIdOf(email));
    expect((metadata[0] as { assistant?: string }).assistant).toBe("chatgpt");
    expect(metadata[0]).toMatchObject({
      v: 1,
      client: "ChatGPT",
      domain: "chatgpt.com",
      surface: "hosted",
    });
  });
});

// UI-SPEC D170 (11-02): the page names what is being linked, from the verified redirect host
// only. Declared client names never decide (T-11-01, T-11-06).
describe("the consent page names the assistant being linked (D170)", () => {
  async function pageFor(redirectUri: string, clientName: string) {
    const { client } = await registerClient([redirectUri], clientName);
    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri,
      challenge,
      state: stateOf(),
      scope: SCOPE,
    });
    expect(start.status).toBe(200);
    return decode(start.html);
  }

  const REMOVAL = "Vous pourrez retirer cet accès à tout moment depuis";
  const ROWS = [
    {
      label: "chatgpt.com",
      uri: CHATGPT_CALLBACK,
      h1: "Relier ChatGPT à votre compte",
      with: "depuis vos conversations avec ChatGPT.",
    },
    {
      label: "chat.mistral.ai",
      uri: LECHAT_CALLBACK,
      h1: "Relier Le Chat à votre compte",
      with: "depuis vos conversations avec Le Chat.",
    },
    {
      label: "any other https host",
      uri: OTHER_CALLBACK,
      h1: "Relier un assistant à votre compte",
      with: "depuis vos conversations avec cet assistant.",
    },
    {
      label: "claude.ai",
      uri: CLAUDE_CALLBACK,
      h1: "Relier un Claude à votre compte",
      with: "depuis vos conversations avec Claude.",
    },
    {
      label: "a loopback application",
      uri: LOCAL_CALLBACK,
      h1: "Relier un Claude à votre compte",
      with: "depuis vos conversations avec Claude.",
    },
    // Phase-11 review F1: a custom GPT Action callback is on chatgpt.com but anyone can register
    // one through open DCR; only the two ChatGPT connector callbacks name ChatGPT.
    {
      label: "a custom GPT Action callback on chatgpt.com",
      uri: "https://chatgpt.com/aip/g-0123456789abcdef/oauth/callback",
      h1: "Relier un assistant à votre compte",
      with: "depuis vos conversations avec cet assistant.",
    },
  ] as const;

  for (const row of ROWS) {
    it(`${row.label}: heading, scope line and removal line`, async () => {
      const text = await pageFor(row.uri, "Client Example");
      expect(text).toContain(`<h1>${row.h1}</h1>`);
      expect(text).toContain(row.with);
      expect(text).toContain(`${REMOVAL} « Assistants connectés ».`);
      expect(text).not.toContain("Claudes connectés");
      // Exactly one heading names the assistant: the others are not shown for this host.
      const others = ROWS.map((other) => other.h1).filter(
        (h1) => h1 !== row.h1,
      );
      for (const h1 of others) {
        expect(text).not.toContain(`<h1>${h1}</h1>`);
      }
    });
  }

  it("a declared client name « ChatGPT » on another host still gets the generic heading, and the name stays unverified", async () => {
    const text = await pageFor(OTHER_CALLBACK, "ChatGPT");
    expect(text).toContain("<h1>Relier un assistant à votre compte</h1>");
    expect(text).not.toContain("<h1>Relier ChatGPT à votre compte</h1>");
    expect(text).toContain("nom déclaré par l'application, non vérifié");
  });

  it("a declared client name « Claude » on a ChatGPT host gets the ChatGPT heading", async () => {
    const text = await pageFor(CHATGPT_CALLBACK, "Claude");
    expect(text).toContain("<h1>Relier ChatGPT à votre compte</h1>");
  });

  it("the ChatGPT CIMD client gets the ChatGPT heading and its verified publisher", async () => {
    chatgptCimdSpy(vi);
    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: CHATGPT_CIMD_ID,
      redirectUri: CHATGPT_CALLBACK,
      challenge,
      state: stateOf(),
      scope: SCOPE,
    });
    const text = decode(start.html);
    expect(text).toContain("<h1>Relier ChatGPT à votre compte</h1>");
    expect(text).toContain("publiée par chatgpt.com");
    expect(text).not.toContain("nom déclaré par l'application, non vérifié");
  });

  it("the refused-account page keeps the heading of the assistant", async () => {
    const { client } = await registerClient([CHATGPT_CALLBACK], "ChatGPT");
    const { challenge } = await pkcePair();
    const sessionA = await signInTestUser(freshEmail("account-a"));
    const start = await startAuthorize(
      {
        clientId: client.client_id,
        redirectUri: CHATGPT_CALLBACK,
        challenge,
        state: stateOf(),
        scope: SCOPE,
      },
      { session: sessionA },
    );
    const consentCookies = start.cookie.slice(sessionA.length + 2);
    const other = await signInTestUser(freshEmail("other-account"));
    const refused = await submitConsent({
      url: start.url,
      cookie: `${other}; ${consentCookies}`,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(refused.status).toBe(400);
    expect(decode(refused.html)).toContain(
      "<h1>Relier ChatGPT à votre compte</h1>",
    );
  });
});
