// Shared OAuth + MCP flow helpers for the Worker test suites (plans 01-02 to 02-04).
// Every call goes through SELF.fetch with redirect "manual": the Worker answers inside workerd
// exactly as it does for a real client, redirects included.
import { SELF } from "cloudflare:test";
import {
  installConsoleGuard,
  setConsoleSink,
} from "../../src/console-guard.ts";
import { testOutbox } from "../../src/email/sender.ts";

export const BASE = "http://localhost:8787";
export const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";

// The canary account of the suites: its address and display name must never reach the console,
// OAUTH_KV or a response other than the consent page and the tools that name the account.
export const TEST_EMAIL = "canary7f3a91@relay.invalid";
export const TEST_NAME = "Canary Test";

function base64Url(bytes: ArrayBuffer | Uint8Array): string {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of array) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function pkcePair(): Promise<{
  verifier: string;
  challenge: string;
}> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return { verifier, challenge: base64Url(digest) };
}

export interface RegisteredClient {
  client_id: string;
  client_name?: string;
  redirect_uris: string[];
  [key: string]: unknown;
}

export async function registerClient(
  redirectUris: string[],
  clientName = "Claude (test)",
): Promise<{ status: number; client: RegisteredClient }> {
  const response = await SELF.fetch(`${BASE}/register`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  return { status: response.status, client: await response.json() };
}

// A random address of the benchmarking range 198.18.0.0/15, so every sign-in has its own
// Better Auth rate-limit bucket.
export function testIp(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  return `198.${18 + ((bytes[0] ?? 0) % 2)}.${bytes[1] ?? 0}.${bytes[2] ?? 0}`;
}

function cookieMap(lines: readonly string[]): Map<string, string> {
  const jar = new Map<string, string>();
  for (const line of lines) {
    const pair = line.split(";")[0] ?? "";
    const at = pair.indexOf("=");
    if (at > 0) {
      jar.set(pair.slice(0, at), pair.slice(at + 1));
    }
  }
  return jar;
}

function jarString(jar: Map<string, string>): string {
  return Array.from(jar, ([name, value]) => `${name}=${value}`).join("; ");
}

async function formPost(
  path: string,
  fields: Record<string, string>,
  ip: string,
  cookie?: string,
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    "CF-Connecting-IP": ip,
    Origin: BASE,
  };
  if (cookie) {
    headers.Cookie = cookie;
  }
  return SELF.fetch(`${BASE}${path}`, {
    method: "POST",
    redirect: "manual",
    headers,
    body: new URLSearchParams(fields).toString(),
  });
}

// Signs the canary account in through the real routes (code request, in-memory outbox, code,
// then the welcome step for a new account) and returns the session cookie string.
export async function signInTestUser(
  email: string = TEST_EMAIL,
  name: string = TEST_NAME,
): Promise<string> {
  const ip = testIp();
  const next = "/installer";
  const sent = await formPost("/connexion/email", { email, next }, ip);
  if (sent.status !== 200) {
    throw new Error(`sign-in code request failed: ${sent.status}`);
  }
  const message = testOutbox()
    .filter((candidate) => candidate.to === email)
    .at(-1);
  const code = /^([0-9]{6}) /.exec(message?.subject ?? "")?.[1];
  if (!code) {
    throw new Error("sign-in mail carried no code");
  }
  const accepted = await formPost("/connexion/code", { email, code, next }, ip);
  if (accepted.status !== 302) {
    throw new Error(`sign-in code refused: ${accepted.status}`);
  }
  const jar = cookieMap(accepted.headers.getSetCookie());
  if ((accepted.headers.get("Location") ?? "").startsWith("/bienvenue")) {
    const named = await formPost(
      "/bienvenue",
      { name, next },
      ip,
      jarString(jar),
    );
    if (named.status !== 302) {
      throw new Error(`welcome step refused: ${named.status}`);
    }
    for (const [key, value] of cookieMap(named.headers.getSetCookie())) {
      jar.set(key, value);
    }
  }
  if (jar.size === 0) {
    throw new Error("sign-in produced no session cookie");
  }
  return jarString(jar);
}

export interface AuthorizeParams {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
  scope?: string;
  resource?: string;
  challengeMethod?: string;
}

export interface AuthorizeStart {
  status: number;
  html: string;
  url: string;
  // The session cookie followed by the consent binding cookie lines of the page.
  cookie: string;
  handle: string;
  accountProof: string;
  location: string | null;
  headers: Headers;
}

// Signs the canary account in by default (`session` undefined); `session: null` stays anonymous
// and a string reuses an existing session cookie.
export async function startAuthorize(
  params: AuthorizeParams,
  options: { session?: string | null } = {},
): Promise<AuthorizeStart> {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    code_challenge: params.challenge,
    code_challenge_method: params.challengeMethod ?? "S256",
    state: params.state,
    scope: params.scope ?? "mcp:tools offline_access",
    resource: params.resource ?? `${BASE}/mcp`,
  });
  const url = `${BASE}/authorize?${query.toString()}`;
  const session =
    options.session === undefined ? await signInTestUser() : options.session;
  const response = await SELF.fetch(url, {
    redirect: "manual",
    headers: session ? { Cookie: session } : {},
  });
  const html = await response.text();
  const consentCookies = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  const cookie = [session, consentCookies].filter(Boolean).join("; ");
  const handle = /name="handle" value="([^"]*)"/.exec(html)?.[1] ?? "";
  const accountProof =
    /name="account_proof" value="([^"]*)"/.exec(html)?.[1] ?? "";
  return {
    status: response.status,
    html,
    url,
    cookie,
    handle,
    accountProof,
    location: response.headers.get("Location"),
    headers: response.headers,
  };
}

export interface ConsentResult {
  status: number;
  location: string | null;
  html: string;
}

// The form has no action attribute, so a browser posts to the same URL, query string included.
// Origin is the service's own by default (a browser form post is same-origin); `origin: null`
// sends none and a string sends that value.
export async function submitConsent(args: {
  url: string;
  cookie: string;
  handle: string;
  decision: "approve" | "deny";
  accountProof?: string;
  origin?: string | null;
}): Promise<ConsentResult> {
  const form = new URLSearchParams({
    handle: args.handle,
    decision: args.decision,
  });
  if (args.accountProof !== undefined) {
    form.append("account_proof", args.accountProof);
  }
  form.append("scope", "mcp:tools");
  form.append("scope", "offline_access");
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Cookie: args.cookie,
  };
  if (args.origin !== null) {
    headers.Origin = args.origin ?? BASE;
  }
  const response = await SELF.fetch(args.url, {
    method: "POST",
    redirect: "manual",
    headers,
    body: form.toString(),
  });
  return {
    status: response.status,
    location: response.headers.get("Location"),
    html: await response.text(),
  };
}

export interface TokenResult {
  status: number;
  json: Record<string, unknown>;
}

async function postToken(form: URLSearchParams): Promise<TokenResult> {
  const response = await SELF.fetch(`${BASE}/token`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  return { status: response.status, json: await response.json() };
}

export function exchangeCode(args: {
  clientId: string;
  code: string;
  verifier: string;
  redirectUri: string;
}): Promise<TokenResult> {
  return postToken(
    new URLSearchParams({
      grant_type: "authorization_code",
      code: args.code,
      redirect_uri: args.redirectUri,
      client_id: args.clientId,
      code_verifier: args.verifier,
      resource: `${BASE}/mcp`,
    }),
  );
}

export function refreshTokens(args: {
  clientId: string;
  refreshToken: string;
}): Promise<TokenResult> {
  return postToken(
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: args.refreshToken,
      client_id: args.clientId,
      resource: `${BASE}/mcp`,
    }),
  );
}

// JSON-RPC payloads are navigated by property in the tests, hence the loose record type.
// biome-ignore lint/suspicious/noExplicitAny: test helper over untyped JSON-RPC payloads
export type RpcBody = Record<string, any>;

export interface RpcResult {
  status: number;
  headers: Headers;
  body: RpcBody | undefined;
}

// Parses either a JSON body or the data lines of an SSE stream (last JSON-RPC message wins).
export async function mcpRpc(
  token: string | undefined,
  body: unknown,
  options: { protocolVersion?: string; headers?: Record<string, string> } = {},
): Promise<RpcResult> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...options.headers,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.protocolVersion) {
    headers["MCP-Protocol-Version"] = options.protocolVersion;
  }
  const response = await SELF.fetch(`${BASE}/mcp`, {
    method: "POST",
    redirect: "manual",
    headers,
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: RpcBody | undefined;
  if (
    (response.headers.get("content-type") ?? "").includes("text/event-stream")
  ) {
    const dataLines = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    const last = dataLines.at(-1);
    parsed = last ? JSON.parse(last) : undefined;
  } else if (text.trim().startsWith("{")) {
    parsed = JSON.parse(text);
  }
  return { status: response.status, headers: response.headers, body: parsed };
}

export interface ConsoleCapture {
  readonly lines: string[];
  text(): string;
  restore(): void;
}

// Reads what the console guard would let reach the platform (research Pitfall 9): a spy on the
// console methods would be overwritten by the guard, or would bypass its filter. Installing the
// guard here makes the capture independent of when the Worker first loads.
export function captureConsole(): ConsoleCapture {
  installConsoleGuard();
  const lines: string[] = [];
  setConsoleSink((line) => {
    lines.push(line);
  });
  return {
    lines,
    text: () => lines.join("\n"),
    restore: () => {
      setConsoleSink(null);
    },
  };
}

export interface ConnectedSession {
  clientId: string;
  redirectUri: string;
  code: string;
  verifier: string;
  accessToken: string;
  refreshToken: string;
}

// Happy path in one call for suites that only need a token. Throws with a step name on failure.
export async function connectAndGetToken(
  options: { redirectUri?: string; email?: string } = {},
): Promise<ConnectedSession> {
  const redirectUri = options.redirectUri ?? CLAUDE_CALLBACK;
  const { status: registerStatus, client } = await registerClient([
    redirectUri,
  ]);
  if (registerStatus !== 201 && registerStatus !== 200) {
    throw new Error(`register failed: ${registerStatus}`);
  }
  const { verifier, challenge } = await pkcePair();
  const state = base64Url(crypto.getRandomValues(new Uint8Array(12)));
  const start = await startAuthorize(
    {
      clientId: client.client_id,
      redirectUri,
      challenge,
      state,
    },
    { session: await signInTestUser(options.email) },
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
  if (consent.status !== 302 || !consent.location) {
    throw new Error(`consent failed: ${consent.status}`);
  }
  const code = new URL(consent.location).searchParams.get("code");
  if (!code) {
    throw new Error("consent redirect carried no code");
  }
  const tokens = await exchangeCode({
    clientId: client.client_id,
    code,
    verifier,
    redirectUri,
  });
  const accessToken = tokens.json.access_token;
  const refreshToken = tokens.json.refresh_token;
  if (
    tokens.status !== 200 ||
    typeof accessToken !== "string" ||
    typeof refreshToken !== "string"
  ) {
    throw new Error(`token exchange failed: ${tokens.status}`);
  }
  return {
    clientId: client.client_id,
    redirectUri,
    code,
    verifier,
    accessToken,
    refreshToken,
  };
}

// ---- Helpers added by plan 03 (additive only; nothing above changes signature) ----

export interface JsonResult {
  status: number;
  headers: Headers;
  json: Record<string, unknown>;
}

export async function getJson(path: string): Promise<JsonResult> {
  const response = await SELF.fetch(`${BASE}${path}`, { redirect: "manual" });
  return {
    status: response.status,
    headers: response.headers,
    json: await response.json(),
  };
}

export interface AuthorizedCode {
  verifier: string;
  code: string;
  state: string;
  location: string;
}

// Runs authorize + approve for an already known client and returns the authorization code.
export async function authorizeAndApprove(args: {
  clientId: string;
  redirectUri: string;
  session?: string | null;
}): Promise<AuthorizedCode> {
  const { verifier, challenge } = await pkcePair();
  const state = base64Url(crypto.getRandomValues(new Uint8Array(12)));
  const start = await startAuthorize(
    {
      clientId: args.clientId,
      redirectUri: args.redirectUri,
      challenge,
      state,
    },
    args.session === undefined ? {} : { session: args.session },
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
  if (consent.status !== 302 || !consent.location) {
    throw new Error(`consent failed: ${consent.status}`);
  }
  const code = new URL(consent.location).searchParams.get("code");
  if (!code) {
    throw new Error("consent redirect carried no code");
  }
  return { verifier, code, state, location: consent.location };
}

// Raw /mcp call with any HTTP method, for the methods mcpRpc does not cover (GET, DELETE).
export async function mcpRaw(
  token: string | undefined,
  method: string,
): Promise<{ status: number; headers: Headers }> {
  const headers: Record<string, string> = {
    Accept: "application/json, text/event-stream",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await SELF.fetch(`${BASE}/mcp`, {
    method,
    redirect: "manual",
    headers,
  });
  await response.text();
  return { status: response.status, headers: response.headers };
}
