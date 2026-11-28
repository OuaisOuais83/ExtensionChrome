// Shared OAuth + MCP flow helpers for the Worker test suites (plans 02-05).
// Every call goes through SELF.fetch with redirect "manual": the Worker answers inside workerd
// exactly as it does for a real client, redirects included.
import { SELF } from "cloudflare:test";
import { vi } from "vitest";

export const BASE = "http://localhost:8787";
export const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;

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
  cookie: string;
  handle: string;
  location: string | null;
}

export async function startAuthorize(
  params: AuthorizeParams,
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
  const response = await SELF.fetch(url, { redirect: "manual" });
  const html = await response.text();
  const cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  const handle = /name="handle" value="([^"]*)"/.exec(html)?.[1] ?? "";
  return {
    status: response.status,
    html,
    url,
    cookie,
    handle,
    location: response.headers.get("Location"),
  };
}

export interface ConsentResult {
  status: number;
  location: string | null;
  html: string;
}

// The form has no action attribute, so a browser posts to the same URL, query string included.
export async function submitConsent(args: {
  url: string;
  cookie: string;
  handle: string;
  decision: "approve" | "deny";
  accessCode?: string;
}): Promise<ConsentResult> {
  const form = new URLSearchParams({
    handle: args.handle,
    decision: args.decision,
    access_code: args.accessCode ?? "",
  });
  form.append("scope", "mcp:tools");
  form.append("scope", "offline_access");
  const response = await SELF.fetch(args.url, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: args.cookie,
    },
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

export function captureConsole(): ConsoleCapture {
  const lines: string[] = [];
  const spies = CONSOLE_METHODS.map((method) =>
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    }),
  );
  return {
    lines,
    text: () => lines.join("\n"),
    restore: () => {
      for (const spy of spies) {
        spy.mockRestore();
      }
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
  options: { accessCode: string; redirectUri?: string } = {
    accessCode: "test-access-code-CANARY7F3A91",
  },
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
  const start = await startAuthorize({
    clientId: client.client_id,
    redirectUri,
    challenge,
    state,
  });
  if (start.status !== 200 || !start.handle) {
    throw new Error(`authorize failed: ${start.status}`);
  }
  const consent = await submitConsent({
    url: start.url,
    cookie: start.cookie,
    handle: start.handle,
    decision: "approve",
    accessCode: options.accessCode,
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
  accessCode?: string;
}): Promise<AuthorizedCode> {
  const { verifier, challenge } = await pkcePair();
  const state = base64Url(crypto.getRandomValues(new Uint8Array(12)));
  const start = await startAuthorize({
    clientId: args.clientId,
    redirectUri: args.redirectUri,
    challenge,
    state,
  });
  if (start.status !== 200 || !start.handle) {
    throw new Error(`authorize failed: ${start.status}`);
  }
  const consent = await submitConsent({
    url: start.url,
    cookie: start.cookie,
    handle: start.handle,
    decision: "approve",
    accessCode: args.accessCode ?? "test-access-code-CANARY7F3A91",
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
