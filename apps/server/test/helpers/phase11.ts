// Shared helpers of the phase-11 suites (plan 11-02): the callbacks and the CIMD id of the new
// assistants, a spy that serves ChatGPT's client metadata document, a confidential DCR client, a
// raw consent post (no scope field), a grant reader and one account per assistant kind. Test-only:
// nothing here is imported by src/. The URIs are placeholders (11-CONTEXT « Specific Ideas »): the
// real ones are owner checks, and the server holds no allow-list of redirect URIs.
import { env, SELF } from "cloudflare:test";
import type { AssistantKind } from "../../src/oauth/assistant.ts";
import {
  BASE,
  CLAUDE_CALLBACK,
  connectAndGetToken,
  pkcePair,
  type RegisteredClient,
  signInTestUser,
  startAuthorize,
  submitConsent,
  type TokenResult,
} from "./oauth-flow.ts";
import type { ClaudeAccount } from "./phase3.ts";
import { freshEmail, post } from "./signin.ts";

export const CHATGPT_CALLBACK =
  "https://chatgpt.com/connector_platform_oauth_redirect";
export const CHATGPT_CALLBACK_ID_URI =
  "https://chatgpt.com/connector/oauth/test-callback-id";
export const CHATGPT_CIMD_ID = "https://chatgpt.com/oauth/client.json";
export const LECHAT_CALLBACK = "https://chat.mistral.ai/oauth/callback";
export const OTHER_CALLBACK = "https://assistant.example/callback";
export const LOCAL_CALLBACK = "http://127.0.0.1:4567/callback";

// What ChatGPT serves at its client_id (draft-ietf-oauth-client-id-metadata-document): both
// callbacks of the stable callback family, no secret.
export function chatgptCimdDocument(): Record<string, unknown> {
  return {
    client_id: CHATGPT_CIMD_ID,
    client_name: "ChatGPT",
    redirect_uris: [CHATGPT_CALLBACK, CHATGPT_CALLBACK_ID_URI],
    token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  };
}

// Answers only CHATGPT_CIMD_ID: the Worker under test shares globalThis.fetch with the test
// isolate (SELF runs in the same isolate). Every other URL goes to the original fetch. The caller
// restores it with vi.restoreAllMocks().
export function chatgptCimdSpy(vi: typeof import("vitest").vi): {
  seen: string[];
} {
  const original = globalThis.fetch;
  const seen: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        input instanceof Request ? input.url : new URL(input).toString();
      if (url === CHATGPT_CIMD_ID) {
        seen.push(url);
        return new Response(JSON.stringify(chatgptCimdDocument()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return original(input, init);
    },
  );
  return { seen };
}

export interface ConfidentialClient {
  status: number;
  client: RegisteredClient;
  clientId: string;
  clientSecret: string;
}

// A confidential DCR client (HTTP Basic client authentication), the shape Le Chat registers.
// helpers/oauth-flow.ts registerClient sends « none » only and stays untouched.
export async function registerConfidentialClient(
  redirectUris: string[],
  clientName = "Le Chat (test)",
): Promise<ConfidentialClient> {
  const response = await SELF.fetch(`${BASE}/register`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "client_secret_basic",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  const client = (await response.json()) as RegisteredClient;
  return {
    status: response.status,
    client,
    clientId: client.client_id,
    clientSecret: String(client.client_secret ?? ""),
  };
}

function basicHeader(clientId: string, clientSecret: string): string {
  return `Basic ${btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`)}`;
}

// Token endpoint call with HTTP Basic client authentication (client_id stays out of the body).
export async function tokenWithBasic(
  form: Record<string, string>,
  clientId: string,
  clientSecret: string,
): Promise<TokenResult> {
  const response = await SELF.fetch(`${BASE}/token`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: basicHeader(clientId, clientSecret),
    },
    body: new URLSearchParams(form).toString(),
  });
  return { status: response.status, json: await response.json() };
}

export interface RawStart {
  status: number;
  html: string;
  url: string;
  cookie: string;
  handle: string;
  accountProof: string;
  location: string | null;
}

// Like startAuthorize, but the scope parameter can be omitted altogether (a client that does not
// send one) and the resource can be chosen. Signs the canary account in unless a session is given.
export async function startAuthorizeRaw(
  params: {
    clientId: string;
    redirectUri: string;
    challenge: string;
    state: string;
    scope: string | null;
    resource?: string;
  },
  session: string,
): Promise<RawStart> {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    code_challenge: params.challenge,
    code_challenge_method: "S256",
    state: params.state,
    resource: params.resource ?? `${BASE}/mcp`,
  });
  if (params.scope !== null) {
    query.set("scope", params.scope);
  }
  const url = `${BASE}/authorize?${query.toString()}`;
  const response = await SELF.fetch(url, {
    redirect: "manual",
    headers: { Cookie: session },
  });
  const html = await response.text();
  const consentCookies = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  return {
    status: response.status,
    html,
    url,
    cookie: [session, consentCookies].filter(Boolean).join("; "),
    handle: /name="handle" value="([^"]*)"/.exec(html)?.[1] ?? "",
    accountProof: /name="account_proof" value="([^"]*)"/.exec(html)?.[1] ?? "",
    location: response.headers.get("Location"),
  };
}

// The scopes a browser would post, read from the hidden inputs of the page it just rendered.
export function postedScopes(html: string): string[] {
  return Array.from(
    html.matchAll(/<input type="hidden" name="scope" value="([^"]*)"/g),
    (match) => match[1] ?? "",
  );
}

// Approves exactly what the page offered: the hidden scope fields of the page, nothing more.
export async function approveAsBrowser(
  start: RawStart,
): Promise<{ status: number; location: string | null }> {
  const form = new URLSearchParams({
    handle: start.handle,
    decision: "approve",
    account_proof: start.accountProof,
  });
  for (const scope of postedScopes(start.html)) {
    form.append("scope", scope);
  }
  const response = await SELF.fetch(start.url, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: start.cookie,
      Origin: BASE,
    },
    body: form.toString(),
  });
  await response.text();
  return {
    status: response.status,
    location: response.headers.get("Location"),
  };
}

// The slice of the library's helpers the tests read back (attached to env at runtime).
interface GrantApi {
  listUserGrants(userId: string): Promise<{
    items: { id: string; clientId: string; metadata: unknown }[];
  }>;
  unwrapToken(token: string): Promise<{
    grantId: string;
    grant: { scope: string[]; props: Record<string, unknown> };
  } | null>;
}

function grantApi(): GrantApi {
  return (env as unknown as { OAUTH_PROVIDER: GrantApi }).OAUTH_PROVIDER;
}

export async function userIdOf(email: string): Promise<string> {
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("test user missing");
  }
  return row.id;
}

// The metadata the library lists for the grants of an account (the unencrypted side).
export async function grantMetadataOf(userId: string): Promise<unknown[]> {
  const { items } = await grantApi().listUserGrants(userId);
  return items.map((item) => item.metadata);
}

// The decrypted props and scope behind an access token (the library's own unwrapToken).
export async function grantBehind(accessToken: string): Promise<{
  scope: string[];
  props: Record<string, unknown>;
} | null> {
  const unwrapped = await grantApi().unwrapToken(accessToken);
  return unwrapped ? unwrapped.grant : null;
}

export function redirectUriOf(kind: AssistantKind): string {
  switch (kind) {
    case "claude":
      return CLAUDE_CALLBACK;
    case "chatgpt":
      return CHATGPT_CALLBACK;
    case "lechat":
      return LECHAT_CALLBACK;
    case "other":
      return OTHER_CALLBACK;
    case "local":
      return LOCAL_CALLBACK;
  }
}

// accountWithClaude with the redirect URI of the kind: a named account whose connector grant was
// given through that assistant's callback (public DCR client), so the grant carries that kind.
export async function accountWithAssistant(
  prefix: string,
  kind: AssistantKind,
  name = "Personne Test",
): Promise<ClaudeAccount> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  const id = await userIdOf(email);
  const { accessToken } = await connectAndGetToken({
    email,
    redirectUri: redirectUriOf(kind),
  });
  return { id, email, name, cookie, token: accessToken };
}

// The access token of one more grant for an account that already exists: a second connector
// connection of the same person, through the callback of the kind (public DCR client). The
// account keeps its first token; this one is the other grant (11-06, taint per account).
export async function addGrantFor(
  account: ClaudeAccount,
  kind: AssistantKind,
): Promise<string> {
  const { accessToken } = await connectAndGetToken({
    email: account.email,
    redirectUri: redirectUriOf(kind),
  });
  return accessToken;
}

// An account whose connector grant is the confidential DCR client of Le Chat (HTTP Basic client
// authentication at the token endpoint), through the real authorization code + PKCE flow. The
// grant carries the kind of its callback host, like the public clients above.
export async function accountWithConfidentialLeChat(
  prefix: string,
  name = "Personne Test",
): Promise<ClaudeAccount> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  const id = await userIdOf(email);
  const confidential = await registerConfidentialClient([LECHAT_CALLBACK]);
  if (confidential.status !== 201) {
    throw new Error(`confidential registration failed: ${confidential.status}`);
  }
  const { verifier, challenge } = await pkcePair();
  const start = await startAuthorize(
    {
      clientId: confidential.clientId,
      redirectUri: LECHAT_CALLBACK,
      challenge,
      state: `state-p11-${crypto.randomUUID().slice(0, 12)}`,
    },
    { session: cookie },
  );
  if (start.status !== 200 || !start.handle) {
    throw new Error(`authorize failed: ${start.status}`);
  }
  const consent = await submitConsent({
    url: start.url,
    cookie: start.cookie,
    handle: start.handle,
    decision: "approve",
    accountProof: start.accountProof,
  });
  const code = new URL(
    consent.location ?? "http://invalid.test",
  ).searchParams.get("code");
  if (consent.status !== 302 || !code) {
    throw new Error(`consent failed: ${consent.status}`);
  }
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
  const accessToken = tokens.json.access_token;
  if (tokens.status !== 200 || typeof accessToken !== "string") {
    throw new Error(`token exchange failed: ${tokens.status}`);
  }
  return { id, email, name, cookie, token: accessToken };
}

// The recipient's decision on the web: the cookie session posts the acceptance of a received
// message, same-origin like the button of the page. The only way in; no tool does it.
export async function acceptOnWeb(
  account: { cookie: string },
  messageId: string,
): Promise<void> {
  const accepted = await post(
    `/messages/${messageId}/accepter`,
    {},
    { cookie: account.cookie },
  );
  if (accepted.status !== 303) {
    throw new Error(`acceptance answered ${accepted.status}`);
  }
}
