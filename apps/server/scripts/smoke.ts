// Real-HTTP smoke test of the connector. Two modes, chosen by the base:
//   full   (a local base, or none of --public): sign-in through the dev mailbox, discovery, DCR,
//          consent for the account that signed in, token, then `ping` and `whoami` over both MCP
//          protocol eras, then the phase-3 journey (two accounts become contacts through the
//          link, the first one's Claude sends a brief, the arrival e-mail lands in the dev
//          mailbox, the recipient accepts and downloads it, and the file's SHA-256 equals the
//          receipt), then the phase-4 journey (the recipient's Claude lists and reads the message
//          in an untrusted envelope, its reply is held, the recipient confirms on the web, the
//          first account's Claude lists the delivered reply), then a revocation from /appareils.
//          Prints SMOKE OK <base>.
//   public (--public, or any base that is not localhost): only the steps that need no mailbox
//          and no account (statement and stylesheet, sign-in page, install page, 401 challenge,
//          discovery, registration, anonymous /authorize sent to /connexion). Prints
//          SMOKE PUBLIC OK <base>. Meant for the deployed host (plan 01-07).
// Run by Node 22 type stripping (erasable TypeScript only):
//   node apps/server/scripts/smoke.ts http://localhost:8787
//   node apps/server/scripts/smoke.ts --public http://localhost:8787
//   node apps/server/scripts/smoke.ts --from-config   (PUBLIC_BASE_URL from wrangler.jsonc)
//   node apps/server/scripts/smoke.ts --print-base
// Never prints a token, an authorization code, a PKCE verifier, an account proof, a cookie, a
// sign-in code, an invitation ticket or link, or any text of a brief. A non-local base has no dev mailbox, so public mode needs no secret at all.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { canonicalBriefMarkdown } from "../../../packages/shared/src/brief.ts";
import { BRIEF_TEMPLATES } from "../../../packages/shared/src/brief-templates.ts";
import { CONFIDENTIALITY_STATEMENT_FR } from "../../../packages/shared/src/confidentiality.ts";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "../../..");
const CLAUDE_BUDGET_MS = 10_000;
// The page CSP, written out on purpose: the smoke is an independent check of what the deployed
// host sends, not a re-export of the constant it checks (see src/ui/page.tsx CSP_PAGE).
const EXPECTED_PAGE_CSP =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const timings = new Map<string, number>();

function fail(message: string): never {
  throw new Error(message);
}

function stripJsonc(text: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (inString) {
      out += char;
      if (char === "\\") {
        out += next ?? "";
        i += 1;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
      out += char;
    } else if (char === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") {
        i += 1;
      }
      out += "\n";
    } else if (char === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        i += 1;
      }
      i += 1;
    } else {
      out += char;
    }
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function baseFromConfig(): string {
  const path = resolve(SCRIPT_DIR, "../wrangler.jsonc");
  const config = JSON.parse(stripJsonc(readFileSync(path, "utf8")));
  const base = config?.vars?.PUBLIC_BASE_URL;
  if (typeof base !== "string" || base === "") {
    fail("wrangler.jsonc has no vars.PUBLIC_BASE_URL");
  }
  return base.replace(/\/+$/, "");
}

// The apex of the public site (SITE_BASE_URL), the second host that carries HTML.
function siteBaseFromConfig(): string {
  const path = resolve(SCRIPT_DIR, "../wrangler.jsonc");
  const config = JSON.parse(stripJsonc(readFileSync(path, "utf8")));
  const base = config?.vars?.SITE_BASE_URL;
  if (typeof base !== "string" || base === "") {
    fail("wrangler.jsonc has no vars.SITE_BASE_URL");
  }
  return base.replace(/\/+$/, "");
}

// Every HTML answer must ask the edge not to transform it (quick 2026-12-03-no-transform):
// Cloudflare's edge injected a third-party analytics beacon into HTML otherwise. The directive
// sits next to the page's own ones, so only its presence is asserted, never the whole value.
function assertNoTransform(response: Response, label: string): void {
  const cache = response.headers.get("cache-control") ?? "";
  if (!/(^|[\s,])no-transform(\s*(,|;|$))/i.test(cache)) {
    fail(`${label} Cache-Control carries no no-transform`);
  }
}

// No script element and no trace of the injected beacon in an HTML body.
function assertNoThirdPartyScript(html: string, label: string): void {
  if (html.includes("<script")) {
    fail(`${label} carries a script element`);
  }
  if (html.includes("cloudflareinsights") || html.includes("data-cf-beacon")) {
    fail(`${label} carries the edge analytics beacon`);
  }
}

function isLocalBase(base: string): boolean {
  const { hostname } = new URL(base);
  return hostname === "localhost" || hostname === "127.0.0.1";
}

// Local bases only: the dev transport stores every mail in the local D1 table dev_mailbox, and
// `wrangler d1 execute --local` reads the same state directory as `wrangler dev`. The address is
// generated here (hex only), so it is safe to inline in the statement. Neither the address nor
// the code is ever printed.
function newestDevMailboxSubject(address: string): string {
  if (!/^smoke-[0-9a-f]{12}@relay\.invalid$/.test(address)) {
    return fail("refusing to query the mailbox for an unexpected address");
  }
  const output = execFileSync(
    "pnpm",
    [
      "--filter",
      "@relay/server",
      "exec",
      "wrangler",
      "d1",
      "execute",
      "relay-db",
      "--local",
      "--json",
      "--command",
      `SELECT subject FROM dev_mailbox WHERE to_address = '${address}' ORDER BY id DESC LIMIT 1`,
    ],
    { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  const start = output.indexOf("[");
  const parsed: unknown = JSON.parse(output.slice(start));
  const results =
    Array.isArray(parsed) && typeof parsed[0] === "object" && parsed[0] !== null
      ? (parsed[0] as { results?: unknown }).results
      : undefined;
  const subject =
    Array.isArray(results) &&
    typeof results[0] === "object" &&
    results[0] !== null
      ? (results[0] as { subject?: unknown }).subject
      : undefined;
  return typeof subject === "string"
    ? subject
    : fail("no mail in the dev mailbox for this address");
}

// The arrival e-mail leaves after the answer (waitUntil): poll the mailbox a few times.
async function waitForDevMailboxSubject(
  address: string,
  expected: string,
): Promise<void> {
  let last = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      last = newestDevMailboxSubject(address);
    } catch {
      last = "";
    }
    if (last === expected) {
      return;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 750));
  }
  fail(
    last === ""
      ? "no mail reached the dev mailbox"
      : "the newest mail has an unexpected subject",
  );
}

function productNameFromConfig(): string {
  const path = resolve(SCRIPT_DIR, "../wrangler.jsonc");
  const config = JSON.parse(stripJsonc(readFileSync(path, "utf8")));
  const name = config?.vars?.PRODUCT_NAME;
  return typeof name === "string" && name !== ""
    ? name
    : fail("wrangler.jsonc has no vars.PRODUCT_NAME");
}

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
}

function formPost(
  base: string,
  path: string,
  fields: Record<string, string>,
  cookie?: string,
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Origin: new URL(base).origin,
  };
  if (cookie) {
    headers.Cookie = cookie;
  }
  return fetch(`${base}${path}`, {
    method: "POST",
    redirect: "manual",
    headers,
    body: new URLSearchParams(fields).toString(),
  });
}

// A fresh account: asks for a sign-in code at a generated address, reads it from the dev
// mailbox, opens the session and names the account as the welcome step does.
async function signInNewAccount(
  base: string,
  displayName: string,
): Promise<{ cookie: string; address: string }> {
  const form = await fetch(`${base}/connexion`, { redirect: "manual" });
  if (form.status !== 200) {
    fail(`/connexion answered ${form.status}`);
  }
  await form.text();
  const address = `smoke-${randomBytes(6).toString("hex")}@relay.invalid`;
  let sent = await formPost(base, "/connexion/email", {
    email: address,
    next: "/installer",
  });
  if (sent.status === 429) {
    // The sign-in routes allow three requests per minute and address of origin; two accounts per
    // run leave room for one run per minute. Wait out the window once instead of failing.
    await sent.text();
    const wait = Number(sent.headers.get("retry-after"));
    await new Promise((resolveDelay) =>
      setTimeout(
        resolveDelay,
        (Number.isFinite(wait) && wait > 0 ? Math.min(wait, 65) : 61) * 1000,
      ),
    );
    sent = await formPost(base, "/connexion/email", {
      email: address,
      next: "/installer",
    });
  }
  if (sent.status !== 200) {
    fail(`code request answered ${sent.status}`);
  }
  await sent.text();
  const code = /^([0-9]{6}) /.exec(newestDevMailboxSubject(address))?.[1];
  if (!code) {
    fail("the dev mailbox subject carries no six-digit code");
  }
  const accepted = await formPost(base, "/connexion/code", {
    email: address,
    code,
    next: "/installer",
  });
  const location = accepted.headers.get("location") ?? "";
  if (accepted.status !== 302 || !location.startsWith("/bienvenue")) {
    fail(`code answered ${accepted.status}`);
  }
  const cookie = cookieHeader(accepted);
  if (!cookie.includes("session_token=")) {
    fail("no session cookie after the code");
  }
  const named = await formPost(
    base,
    "/bienvenue",
    { name: displayName, next: "/installer" },
    cookie,
  );
  if (named.status !== 302 || named.headers.get("location") !== "/installer") {
    fail(`welcome step answered ${named.status}`);
  }
  return { cookie, address };
}

async function pageAs(
  base: string,
  path: string,
  cookie: string,
): Promise<{ status: number; html: string }> {
  const response = await fetch(`${base}${path}`, {
    redirect: "manual",
    headers: { Cookie: cookie, Accept: "text/html" },
  });
  return { status: response.status, html: await response.text() };
}

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    const value = await run();
    const ms = Date.now() - start;
    timings.set(name, ms);
    console.log(`ok ${name} ${ms} ms`);
    return value;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    throw new Error(`${name}: ${reason}`);
  }
}

function base64Url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

async function json(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json();
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(`expected a JSON object, got status ${response.status}`);
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, label: string): string {
  return typeof value === "string" && value !== ""
    ? value
    : fail(`missing ${label}`);
}

// Parses a JSON body or the last data line of an SSE stream.
// biome-ignore lint/suspicious/noExplicitAny: JSON-RPC payload navigated by property
async function rpcResult(response: Response): Promise<Record<string, any>> {
  const text = await response.text();
  if (
    (response.headers.get("content-type") ?? "").includes("text/event-stream")
  ) {
    const data = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean)
      .at(-1);
    return data ? JSON.parse(data) : fail("empty event stream");
  }
  return JSON.parse(text);
}

// A Claude-style client (the official v2 client, bearer token) for one account: runs `use`, then
// closes. Phase-4 steps call tools through it and read only the text and the structured result.
async function withClaude<T>(
  base: string,
  token: string,
  use: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client(
    { name: "relay-smoke", version: "0.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    authProvider: { token: async () => token },
  });
  try {
    await client.connect(transport);
    return await use(client);
  } finally {
    await client.close();
  }
}

// What a tool call returned, reduced to the three things the smoke asserts on.
async function callText(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{
  text: string;
  isError: boolean;
  structured: Record<string, unknown> | undefined;
}> {
  const result = await client.callTool({ name, arguments: args });
  const first = Array.isArray(result.content) ? result.content[0] : undefined;
  const text =
    first && first.type === "text" && typeof first.text === "string"
      ? first.text
      : "";
  const structured =
    typeof result.structuredContent === "object" &&
    result.structuredContent !== null
      ? (result.structuredContent as Record<string, unknown>)
      : undefined;
  return { text, isError: result.isError === true, structured };
}

// Every text block of a tool answer, in order: the count line of phase 04.1 is a block of its own,
// appended after the handler's text.
async function callBlocks(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ blocks: string[]; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  const blocks = (Array.isArray(result.content) ? result.content : [])
    .filter(
      (block): block is { type: "text"; text: string } =>
        block.type === "text" && typeof block.text === "string",
    )
    .map((block) => block.text);
  return { blocks, isError: result.isError === true };
}

// The same consent and token exchange as steps 4 and 5, for another account that signed in: the
// registered client of the run is reused. Returns the access token only.
async function accessTokenFor(
  base: string,
  endpoints: { authorization: string; token: string },
  clientId: string,
  redirectUri: string,
  cookie: string,
): Promise<string> {
  const verifier = base64Url(randomBytes(32));
  const state = base64Url(randomBytes(12));
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: base64Url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
    state,
    scope: "mcp:tools offline_access",
    resource: `${base}/mcp`,
  });
  const authorizeUrl = `${endpoints.authorization}?${query.toString()}`;
  const page = await fetch(authorizeUrl, {
    redirect: "manual",
    headers: { Cookie: cookie },
  });
  if (page.status !== 200) {
    fail(`consent page answered ${page.status}`);
  }
  const html = await page.text();
  const consentCookie = cookieHeader(page);
  const form = new URLSearchParams({ decision: "approve" });
  for (const input of html.matchAll(
    /<input type="hidden" name="(handle|scope|account_proof)" value="([^"]*)"\/>/g,
  )) {
    form.append(input[1] ?? "", input[2] ?? "");
  }
  if (!form.get("handle") || !form.get("account_proof")) {
    fail("consent page carries no handle or no account proof");
  }
  const approved = await fetch(authorizeUrl, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: `${cookie}; ${consentCookie}`,
      Origin: new URL(base).origin,
    },
    body: form.toString(),
  });
  const location = approved.headers.get("location");
  if (approved.status !== 302 || !location) {
    fail(`approval answered ${approved.status}`);
  }
  const code = asString(
    new URL(location).searchParams.get("code"),
    "authorization code",
  );
  const response = await fetch(endpoints.token, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: verifier,
      resource: `${base}/mcp`,
    }).toString(),
  });
  if (response.status !== 200) {
    fail(`token answered ${response.status}`);
  }
  return asString((await json(response)).access_token, "access_token");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  if (args.includes("--print-base")) {
    console.log(baseFromConfig());
    return;
  }
  const base = (
    args.includes("--from-config")
      ? baseFromConfig()
      : (args.find((arg) => !arg.startsWith("--")) ?? fail("no base URL given"))
  ).replace(/\/+$/, "");
  const publicMode = args.includes("--public") || !isLocalBase(base);
  console.log(`mode ${publicMode ? "public" : "full"}`);

  // 0. Public confidentiality page: the single statement must be served.
  await step("securite", async () => {
    const response = await fetch(`${base}/securite`, { redirect: "manual" });
    if (response.status !== 200) {
      fail(`expected 200, got ${response.status}`);
    }
    const html = (await response.text()).replaceAll("&#39;", "'");
    if (!html.includes(CONFIDENTIALITY_STATEMENT_FR)) {
      fail("the confidentiality statement is missing from /securite");
    }
    // The page is styled by a same-origin stylesheet (CSP style-src 'self'): link and file.
    if (!html.includes('href="/assets/relay.css"')) {
      fail("/securite does not link /assets/relay.css");
    }
    const stylesheet = await fetch(`${base}/assets/relay.css`, {
      redirect: "manual",
    });
    if (stylesheet.status !== 200) {
      fail(`expected 200 for /assets/relay.css, got ${stylesheet.status}`);
    }
    const stylesheetType = stylesheet.headers.get("content-type") ?? "";
    if (!stylesheetType.includes("text/css")) {
      fail(`unexpected content-type for /assets/relay.css: ${stylesheetType}`);
    }
  });

  // 0a. Sign-in page: reachable without a session, under the exact page CSP.
  await step("connexion-page", async () => {
    const response = await fetch(`${base}/connexion`, { redirect: "manual" });
    if (response.status !== 200) {
      fail(`/connexion answered ${response.status}`);
    }
    const csp = response.headers.get("content-security-policy") ?? "";
    if (csp !== EXPECTED_PAGE_CSP) {
      fail("/connexion does not carry the exact page CSP");
    }
    const html = await response.text();
    if (!html.includes('href="/assets/relay.css"')) {
      fail("/connexion does not link /assets/relay.css");
    }
  });

  // 0b. Sign-in by e-mail code through the local dev mailbox (full mode only): a fresh
  // address asks for a code, reads it from the dev mailbox table and opens a session.
  let sessionCookie = "";
  let accountAddress = "";
  if (!publicMode) {
    const account = await step("signin", () =>
      signInNewAccount(base, "Relay Smoke"),
    );
    sessionCookie = account.cookie;
    accountAddress = account.address;
  }

  // 0c. Install guide: the front door. The prefill link must carry this host's /mcp URL.
  await step("installer", async () => {
    const root = await fetch(`${base}/`, { redirect: "manual" });
    if (root.status !== 302 || root.headers.get("location") !== "/installer") {
      fail(`/ answered ${root.status}, expected a 302 to /installer`);
    }
    const response = await fetch(`${base}/installer`, { redirect: "manual" });
    if (response.status !== 200) {
      fail(`/installer answered ${response.status}`);
    }
    const html = (await response.text()).replaceAll("&amp;", "&");
    const expected = `connectorUrl=${encodeURIComponent(`${base}/mcp`)}`;
    if (!html.includes(expected)) {
      fail("the install link does not carry this host's /mcp URL");
    }
  });

  // 1. Unauthenticated call: a real 401 that points at the protected resource metadata.
  const metadataUrl = await step("unauthenticated-401", async () => {
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    if (response.status !== 401) {
      fail(`expected 401, got ${response.status}`);
    }
    const challenge = response.headers.get("www-authenticate") ?? "";
    const found = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
    return found ?? fail("401 carries no resource_metadata");
  });

  // 2. Discovery documents.
  const server = await step("discovery", async () => {
    const resource = await json(
      await fetch(metadataUrl, { redirect: "manual" }),
    );
    if (resource.resource !== `${base}/mcp`) {
      fail("protected resource does not name the /mcp URL");
    }
    const servers = resource.authorization_servers;
    const issuer = Array.isArray(servers) ? servers[0] : undefined;
    const metadata = await json(
      await fetch(
        `${asString(issuer, "authorization_servers[0]")}/.well-known/oauth-authorization-server`,
        { redirect: "manual" },
      ),
    );
    if (metadata.client_id_metadata_document_supported !== true) {
      fail("CIMD is not advertised");
    }
    // Phase 11 (G21, G26): the issuer is returned on the authorization response, the parameter
    // ChatGPT's client checks (RFC 9207).
    if (metadata.authorization_response_iss_parameter_supported !== true) {
      fail("authorization_response_iss_parameter_supported is not true");
    }
    const authMethods = metadata.token_endpoint_auth_methods_supported;
    if (!Array.isArray(authMethods) || !authMethods.includes("none")) {
      fail('token_endpoint_auth_methods_supported lacks "none"');
    }
    const pkce = metadata.code_challenge_methods_supported;
    if (!Array.isArray(pkce) || !pkce.includes("S256")) {
      fail("PKCE S256 is not advertised");
    }
    return {
      registration: asString(
        metadata.registration_endpoint,
        "registration_endpoint",
      ),
      authorization: asString(
        metadata.authorization_endpoint,
        "authorization_endpoint",
      ),
      token: asString(metadata.token_endpoint, "token_endpoint"),
    };
  });

  // 3. Dynamic client registration with a Claude Code style loopback redirect.
  const redirectUri = `http://127.0.0.1:${20_000 + Math.floor(Math.random() * 30_000)}/callback`;
  const clientId = await step("registration", async () => {
    const response = await fetch(server.registration, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Relay smoke test",
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      }),
    });
    if (response.status !== 201 && response.status !== 200) {
      fail(`expected 201, got ${response.status}`);
    }
    return asString((await json(response)).client_id, "client_id");
  });

  // 3a. Phase 11 (G26): the hub and the two guides of the other assistants answer 200 without a
  // session, under the exact policy of their kind: the hub carries no script (page policy), the
  // guides carry the copy policy (script-src 'self' only). Nothing here reaches chatgpt.com or
  // mistral.ai.
  await step("assistant-guides", async () => {
    const pages: [string, string][] = [
      ["/assistants", EXPECTED_PAGE_CSP],
      [
        "/assistants/chatgpt",
        `${EXPECTED_PAGE_CSP}; script-src 'self'; worker-src 'none'`,
      ],
      [
        "/assistants/le-chat",
        `${EXPECTED_PAGE_CSP}; script-src 'self'; worker-src 'none'`,
      ],
    ];
    for (const [path, policy] of pages) {
      const response = await fetch(`${base}${path}`, {
        redirect: "manual",
        headers: { Accept: "text/html" },
      });
      if (response.status !== 200) {
        fail(`${path} answered ${response.status}`);
      }
      if ((response.headers.get("content-security-policy") ?? "") !== policy) {
        fail(`${path} does not carry its exact policy`);
      }
      const html = await response.text();
      if (!html.includes('href="/assets/relay.css"')) {
        fail(`${path} does not link /assets/relay.css`);
      }
      assertNoTransform(response, path);
      if (path === "/assistants") {
        assertNoThirdPartyScript(html, "/assistants");
      }
      if (path !== "/assistants" && !html.includes("/assets/copier.js")) {
        fail(`${path} lacks the copy script`);
      }
    }
  });

  // 3a-bis. The apex page (the landing of the public site): no-transform, and no script element
  // at all. Only a deployed base can answer on the apex host: a local `wrangler dev` has no
  // site host, so the step is skipped there with a visible line.
  if (isLocalBase(base)) {
    console.log("skip apex-no-transform (local base has no apex host)");
  } else {
    await step("apex-no-transform", async () => {
      const apex = siteBaseFromConfig();
      const response = await fetch(`${apex}/`, {
        redirect: "manual",
        headers: { Accept: "text/html" },
      });
      if (response.status !== 200) {
        fail(`apex / answered ${response.status}`);
      }
      assertNoTransform(response, "apex /");
      assertNoThirdPartyScript(await response.text(), "apex /");
    });
  }

  // 3b. Public mode: an anonymous /authorize for the registered client is sent to the sign-in
  // page, carrying the way back. No account, no mailbox.
  if (publicMode) {
    await step("anonymous-authorize", async () => {
      const query = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: base64Url(
          createHash("sha256")
            .update(base64Url(randomBytes(32)))
            .digest(),
        ),
        code_challenge_method: "S256",
        state: base64Url(randomBytes(12)),
        scope: "mcp:tools offline_access",
        resource: `${base}/mcp`,
      });
      const response = await fetch(
        `${server.authorization}?${query.toString()}`,
        { redirect: "manual" },
      );
      const location = response.headers.get("location") ?? "";
      if (
        response.status !== 302 ||
        !location.startsWith("/connexion?next=%2Fauthorize")
      ) {
        fail(`anonymous /authorize answered ${response.status}`);
      }
    });
    await step("budgets", async () => {
      for (const name of ["discovery", "registration"]) {
        const ms = timings.get(name) ?? Number.POSITIVE_INFINITY;
        if (ms >= CLAUDE_BUDGET_MS) {
          fail(`${name} took ${ms} ms, Claude allows ${CLAUDE_BUDGET_MS} ms`);
        }
      }
    });
    console.log(`SMOKE PUBLIC OK ${base}`);
    return;
  }

  // 3c. Phase 11 (G26), full mode: dynamic registrations with the redirect URIs of ChatGPT and of
  // Le Chat answer 201 and a client id (no external fetch: a DCR registration reads only its own
  // body), and the signed-in account's connections page carries the assistants wording.
  await step("assistant-registrations", async () => {
    for (const assistantRedirect of [
      "https://chatgpt.com/connector_platform_oauth_redirect",
      "https://chat.mistral.ai/oauth/callback",
    ]) {
      const response = await fetch(server.registration, {
        method: "POST",
        redirect: "manual",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Relay smoke assistant",
          redirect_uris: [assistantRedirect],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        }),
      });
      if (response.status !== 201) {
        fail(
          `registration for ${assistantRedirect} answered ${response.status}`,
        );
      }
      asString((await json(response)).client_id, "client_id");
    }
  });
  await step("assistants-nav-label", async () => {
    if (!sessionCookie) {
      fail("no session: full mode signs in through the dev mailbox");
    }
    const list = await pageAs(base, "/appareils", sessionCookie);
    if (list.status !== 200) {
      fail(`/appareils answered ${list.status}`);
    }
    if (!list.html.includes("Assistants connectés")) {
      fail("/appareils does not carry the label « Assistants connectés »");
    }
  });

  // 4. PKCE S256 and the consent page.
  const verifier = base64Url(randomBytes(32));
  const challenge = base64Url(createHash("sha256").update(verifier).digest());
  const state = base64Url(randomBytes(12));
  const code = await step("consent", async () => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      scope: "mcp:tools offline_access",
      resource: `${base}/mcp`,
    });
    const authorizeUrl = `${server.authorization}?${query.toString()}`;
    if (!sessionCookie) {
      fail("no session: full mode signs in through the dev mailbox");
    }
    const page = await fetch(authorizeUrl, {
      redirect: "manual",
      headers: { Cookie: sessionCookie },
    });
    if (page.status !== 200) {
      fail(`consent page answered ${page.status}`);
    }
    const html = await page.text();
    const consentCookie = cookieHeader(page);
    if (!consentCookie.startsWith("__Host-")) {
      fail("consent page sets no __Host- binding cookie");
    }
    if (!html.includes("Cet accès sera relié au compte")) {
      fail("consent page does not name the account");
    }
    if (!html.includes("Relay Smoke")) {
      fail("consent page does not show the display name of the account");
    }
    // Every hidden field of the consent form, none of the sign-out form.
    const form = new URLSearchParams({ decision: "approve" });
    for (const input of html.matchAll(
      /<input type="hidden" name="(handle|scope|account_proof)" value="([^"]*)"\/>/g,
    )) {
      form.append(input[1] ?? "", input[2] ?? "");
    }
    if (!form.get("handle") || !form.get("account_proof")) {
      fail("consent page carries no handle or no account proof");
    }
    const approved = await fetch(authorizeUrl, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: `${sessionCookie}; ${consentCookie}`,
        Origin: new URL(base).origin,
      },
      body: form.toString(),
    });
    const location = approved.headers.get("location");
    if (approved.status !== 302 || !location) {
      fail(`approval answered ${approved.status}`);
    }
    const target = new URL(location);
    if (`${target.origin}${target.pathname}` !== redirectUri) {
      fail("approval redirects to an unexpected URI");
    }
    if (target.searchParams.get("state") !== state) {
      fail("state was not echoed");
    }
    if (!target.searchParams.get("iss")) {
      fail("iss is missing from the authorization response");
    }
    return asString(target.searchParams.get("code"), "authorization code");
  });

  // 5. Token endpoint, form-urlencoded.
  const accessToken = await step("token", async () => {
    const response = await fetch(server.token, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: verifier,
        resource: `${base}/mcp`,
      }).toString(),
    });
    if (response.status !== 200) {
      fail(`expected 200, got ${response.status}`);
    }
    const body = await json(response);
    asString(body.refresh_token, "refresh_token");
    return asString(body.access_token, "access_token");
  });

  // 6. Modern era (2026-07-28) through the official v2 client.
  const negotiated = await step("modern-era", async () => {
    const client = new Client(
      { name: "relay-smoke", version: "0.0.0" },
      { versionNegotiation: { mode: "auto" } },
    );
    const transport = new StreamableHTTPClientTransport(
      new URL(`${base}/mcp`),
      {
        authProvider: { token: async () => accessToken },
      },
    );
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      if (!tools.tools.some((tool) => tool.name === "ping")) {
        fail("tools/list does not contain ping");
      }
      if (!tools.tools.some((tool) => tool.name === "whoami")) {
        fail("tools/list does not contain whoami");
      }
      const result = await client.callTool({ name: "ping", arguments: {} });
      const text = JSON.stringify(result.content ?? "");
      if (!text.includes("pong")) {
        fail("ping did not answer pong");
      }
      const era = client.getProtocolEra();
      if (era !== "modern") {
        fail(`negotiated era is ${era ?? "unknown"}, expected modern`);
      }
      return client.getNegotiatedProtocolVersion() ?? "unknown";
    } finally {
      await client.close();
    }
  });
  console.log(`negotiated protocol ${negotiated} (modern era)`);

  // 7. Legacy era (2025) with a raw initialize handshake.
  await step("legacy-era", async () => {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${accessToken}`,
    };
    const init = await fetch(`${base}/mcp`, {
      method: "POST",
      redirect: "manual",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "relay-smoke", version: "0.0.0" },
        },
      }),
    });
    if (init.status !== 200) {
      fail(`initialize answered ${init.status}`);
    }
    const initResult = await rpcResult(init);
    if (!initResult.result?.protocolVersion) {
      fail("initialize returned no protocolVersion");
    }
    const call = await fetch(`${base}/mcp`, {
      method: "POST",
      redirect: "manual",
      headers: { ...headers, "MCP-Protocol-Version": "2025-06-18" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "ping", arguments: {} },
      }),
    });
    if (call.status !== 200) {
      fail(`tools/call answered ${call.status}`);
    }
    const text = JSON.stringify((await rpcResult(call)).result?.content ?? "");
    if (!text.includes("pong")) {
      fail("ping did not answer pong");
    }
    const who = await fetch(`${base}/mcp`, {
      method: "POST",
      redirect: "manual",
      headers: { ...headers, "MCP-Protocol-Version": "2025-06-18" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "whoami", arguments: {} },
      }),
    });
    if (who.status !== 200) {
      fail(`whoami answered ${who.status}`);
    }
    const whoText = JSON.stringify(
      (await rpcResult(who)).result?.content ?? "",
    );
    if (!whoText.includes("Relay Smoke")) {
      fail("whoami does not name the account that signed in");
    }
  });

  // 7b. Phase 3, contacts: a second account joins through A's single-use link, A confirms.
  const recipient = await step("contacts", async () => {
    const other = await signInNewAccount(base, "Relay Smoke Contact");
    const created = await formPost(
      base,
      "/contacts/invitations",
      {},
      sessionCookie,
    );
    const ticketPage = created.headers.get("location") ?? "";
    if (
      created.status !== 303 ||
      !/^\/contacts\/invitations\/lien\/[a-z0-9]+\.[A-Za-z0-9_-]+$/.test(
        ticketPage,
      )
    ) {
      fail(`creating the invitation answered ${created.status}`);
    }
    const shown = await pageAs(base, ticketPage, sessionCookie);
    if (shown.status !== 200) {
      fail(`the link page answered ${shown.status}`);
    }
    const invitation = /\/invitations\/([A-Za-z0-9_-]{43})/.exec(
      shown.html,
    )?.[0];
    if (!invitation) {
      fail("the link page shows no invitation link");
    }
    const landing = await pageAs(base, invitation, other.cookie);
    if (landing.status !== 200) {
      fail(`the invitation page answered ${landing.status}`);
    }
    const accepted = await formPost(
      base,
      `${invitation}/accepter`,
      {},
      other.cookie,
    );
    if (accepted.status !== 303) {
      fail(`accepting the invitation answered ${accepted.status}`);
    }
    const inbox = await pageAs(base, "/contacts", sessionCookie);
    const requestPath = /\/contacts\/demandes\/[A-Za-z0-9_-]+/.exec(
      inbox.html,
    )?.[0];
    if (inbox.status !== 200 || !requestPath) {
      fail("A's contacts page shows no request to confirm");
    }
    const request = await pageAs(base, requestPath, sessionCookie);
    if (request.status !== 200) {
      fail(`the request page answered ${request.status}`);
    }
    const confirmed = await formPost(
      base,
      `${requestPath}/confirmer`,
      {},
      sessionCookie,
    );
    if (confirmed.status !== 303) {
      fail(`confirming the request answered ${confirmed.status}`);
    }
    const mine = await pageAs(base, "/contacts", sessionCookie);
    const theirs = await pageAs(base, "/contacts", other.cookie);
    if (!mine.html.includes(other.address)) {
      fail("A's contacts do not list the new contact");
    }
    if (!theirs.html.includes(accountAddress)) {
      fail("the new contact's list does not show A");
    }
    return other;
  });

  // 7c. Phase 3, send: A's Claude sends a brief to the new contact through send_message.
  const sent = await step("send", async () => {
    const brief = {
      to: recipient.address,
      title: "Lancement du site smoke",
      objective: "Mettre en ligne la page d'accueil de démonstration",
      context: "Le client attend une première version.\nLe budget est fixé.",
      decisions: "Hébergement statique choisi pour la démonstration",
      constraints: "Livraison avant vendredi",
      open_questions: "Quel nom de domaine ?",
    };
    const response = await fetch(`${base}/mcp`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${accessToken}`,
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "send_message", arguments: brief },
      }),
    });
    if (response.status !== 200) {
      fail(`send_message answered ${response.status}`);
    }
    const result = (await rpcResult(response)).result;
    if (!result || result.isError === true) {
      fail("send_message returned an error");
    }
    const structured = result.structuredContent;
    if (structured?.status !== "sent") {
      fail("send_message did not report status sent");
    }
    const messageId = asString(structured.messageId, "messageId");
    const sha256 = asString(structured.sha256, "sha256");
    if (!/^msg_[A-Za-z0-9_-]{22}$/.test(messageId)) {
      fail("the receipt carries a malformed message id");
    }
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      fail("the receipt carries a malformed SHA-256");
    }
    return { messageId, sha256, title: brief.title };
  });

  // 7d. Phase 3, notify: the arrival e-mail reaches the recipient's dev mailbox.
  await step("notify", async () => {
    await waitForDevMailboxSubject(
      recipient.address,
      `Nouveau message sur ${productNameFromConfig()}`,
    );
  });

  // 7e. Phase 3, read: the recipient examines (no text), accepts, downloads; hash equals receipt.
  await step("read", async () => {
    const path = `/messages/${sent.messageId}`;
    const decision = await pageAs(base, path, recipient.cookie);
    if (decision.status !== 200) {
      fail(`the decision page answered ${decision.status}`);
    }
    if (decision.html.includes(sent.title)) {
      fail("the decision page shows the brief before the acceptance");
    }
    const accepted = await formPost(
      base,
      `${path}/accepter`,
      {},
      recipient.cookie,
    );
    if (accepted.status !== 303) {
      fail(`accepting the message answered ${accepted.status}`);
    }
    const file = await fetch(`${base}${path}/original.md`, {
      redirect: "manual",
      headers: { Cookie: recipient.cookie },
    });
    if (file.status !== 200) {
      fail(`the download answered ${file.status}`);
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (digest !== sent.sha256) {
      fail("the downloaded file does not match the receipt's SHA-256");
    }
    const reading = await pageAs(base, path, recipient.cookie);
    if (reading.status !== 200 || !reading.html.includes(sent.title)) {
      fail("the reading page does not show the accepted brief");
    }
  });

  // 7f. Phase 4, connect-b: the recipient's own Claude is connected (same client, B's session).
  const tokenB = await step("connect-b", () =>
    accessTokenFor(base, server, clientId, redirectUri, recipient.cookie),
  );

  // 7g. Phase 4, inbox: B's Claude lists the accepted message, without any title or text.
  await step("inbox", async () => {
    await withClaude(base, tokenB, async (claude) => {
      const listed = await callText(claude, "list_inbox", {});
      if (listed.isError) {
        fail("list_inbox returned an error");
      }
      const line = listed.text
        .split("\n")
        .find((candidate) => candidate.includes(sent.messageId));
      if (!line) {
        fail("list_inbox does not list the accepted message");
      }
      if (!line.includes("accepté, 1 page(s), pas encore transmis")) {
        fail(
          "the listed message is not shown as accepted and not yet handed over",
        );
      }
      if (listed.text.includes(sent.title)) {
        fail("list_inbox shows the title of a message");
      }
    });
  });

  // 7h. Phase 4, open: B's Claude reads the message between two markers with the receipt's hash.
  await step("open", async () => {
    await withClaude(base, tokenB, async (claude) => {
      const opened = await callText(claude, "open_message", {
        id: sent.messageId,
      });
      if (opened.isError) {
        fail("open_message returned an error");
      }
      const markers = [
        ...opened.text.matchAll(
          /^<<<DONNEES_NON_FIABLES_([A-Za-z0-9_-]+) (DEBUT|FIN)>>>$/gm,
        ),
      ];
      if (markers.length !== 2) {
        fail(`expected two marker lines, found ${markers.length}`);
      }
      if (markers[0]?.[1] !== markers[1]?.[1]) {
        fail("the two markers do not carry the same nonce");
      }
      if (!opened.text.includes(`SHA-256 de l'original : ${sent.sha256}`)) {
        fail("the envelope does not carry the receipt's SHA-256");
      }
      if (!opened.text.includes(sent.title)) {
        fail("the envelope does not carry the accepted brief");
      }
    });
  });

  // 7i. Phase 4, hold: B's Claude answers the sender right after the read; the send is held.
  const held = await step("hold", async () =>
    withClaude(base, tokenB, async (claude) => {
      const reply = await callText(claude, "send_message", {
        to: accountAddress,
        title: "Re: Lancement du site smoke",
        objective: "Confirmer la réception du brief",
        context: "Brief lu, première version prévue avant vendredi.",
        decisions: "Hébergement statique retenu",
        constraints: "Livraison avant vendredi",
        open_questions: "Quel nom de domaine ?",
      });
      if (!reply.text.startsWith("ENVOI NON EFFECTUÉ")) {
        fail("the reply after a read was not held");
      }
      if (reply.structured?.status !== "pending") {
        fail("the held reply does not report status pending");
      }
      // The link is /confirmer/<32 hex>: only the path is kept, the host is the dev host.
      const path = new URL(String(reply.structured?.confirmationUrl ?? ""))
        .pathname;
      if (!/^\/confirmer\/[0-9a-f]{32}$/.test(path)) {
        fail("the held reply carries no confirmation link");
      }
      return path;
    }),
  );

  // 7j. Phase 4, confirm: B opens the confirmation page and sends on the web.
  await step("confirm", async () => {
    const confirmation = await pageAs(base, held, recipient.cookie);
    if (confirmation.status !== 200) {
      fail(`the confirmation page answered ${confirmation.status}`);
    }
    const sentOnWeb = await formPost(
      base,
      `${held}/envoyer`,
      {},
      recipient.cookie,
    );
    if (sentOnWeb.status !== 303) {
      fail(`confirming the send answered ${sentOnWeb.status}`);
    }
    if (sentOnWeb.headers.get("location") !== "/envois-en-attente?msg=envoye") {
      fail("the confirmation did not return to the pending list");
    }
  });

  // 7k. Phase 4, delivered: A's Claude lists the reply from B, awaiting A's acceptance.
  await step("delivered", async () => {
    await withClaude(base, accessToken, async (claude) => {
      const listed = await callText(claude, "list_inbox", {});
      if (listed.isError) {
        fail("list_inbox returned an error for the first account");
      }
      const line = listed.text
        .split("\n")
        .find((candidate) => candidate.includes(`De : ${recipient.address}`));
      if (!line) {
        fail("the reply from the contact is not listed");
      }
      if (!line.includes("en attente d'acceptation")) {
        fail("the reply is not shown as awaiting acceptance");
      }
    });
  });

  // 7k2. Phase 8, reply-hold: B's Claude (still tainted by the read) answers A's brief with
  // reply_to_message. The recipient is never named by the caller; the reply is held for B's web
  // confirmation. The text of the reply is never printed.
  const REPLY_TEXT = "Bien reçu, première version vendredi.";
  const heldReply = await step("reply-hold", async () =>
    withClaude(base, tokenB, async (claude) => {
      const reply = await callText(claude, "reply_to_message", {
        message_id: sent.messageId,
        text: REPLY_TEXT,
      });
      if (!reply.text.startsWith("ENVOI NON EFFECTUÉ")) {
        fail("the reply after a read was not held");
      }
      // Quick task M1: every reply is held, and the reason never claims a read.
      if (
        !reply.text.includes(
          "Raison : chaque réponse est confirmée par l'utilisateur sur une page web avant de partir.",
        )
      ) {
        fail("the held reply does not give the reply reason line");
      }
      if (reply.structured?.status !== "pending") {
        fail("the held reply does not report status pending");
      }
      if (reply.structured?.inReplyTo !== sent.messageId) {
        fail("the held reply does not point at the brief it answers");
      }
      const path = new URL(String(reply.structured?.confirmationUrl ?? ""))
        .pathname;
      if (!/^\/confirmer\/[0-9a-f]{32}$/.test(path)) {
        fail("the held reply carries no confirmation link");
      }
      return path;
    }),
  );

  // 7k3. Phase 8, reply-confirm: B opens the confirmation page of the reply and sends on the web.
  await step("reply-confirm", async () => {
    const confirmation = await pageAs(base, heldReply, recipient.cookie);
    if (confirmation.status !== 200) {
      fail(`the reply confirmation page answered ${confirmation.status}`);
    }
    // The page writes its French typography with a no-break space before the question mark.
    if (
      !confirmation.html
        .replaceAll("\u00a0", " ")
        .includes("Confirmer cette réponse ?")
    ) {
      fail("the confirmation page is not the reply variant");
    }
    const sentOnWeb = await formPost(
      base,
      `${heldReply}/envoyer`,
      {},
      recipient.cookie,
    );
    if (sentOnWeb.status !== 303) {
      fail(`confirming the reply answered ${sentOnWeb.status}`);
    }
    if (sentOnWeb.headers.get("location") !== "/envois-en-attente?msg=envoye") {
      fail("the reply confirmation did not return to the pending list");
    }
  });

  // 7k4. Phase 8, reply-delivered: A's Claude lists the reply with its thread sentence. The line is
  // matched on the sentence itself, not on the sender: the held reply of step 7k comes from the
  // same contact and sits in the same list.
  await step("reply-delivered", async () => {
    await withClaude(base, accessToken, async (claude) => {
      const listed = await callText(claude, "list_inbox", {});
      if (listed.isError) {
        fail("list_inbox returned an error for the first account");
      }
      const sentence = `Réponse à votre message ${sent.messageId}`;
      const line = listed.text
        .split("\n")
        .find(
          (candidate) =>
            candidate.includes(sentence) &&
            candidate.includes(recipient.address),
        );
      if (!line) {
        fail("the reply is not listed with its thread sentence");
      }
      if (listed.text.includes(REPLY_TEXT)) {
        fail("list_inbox shows the text of a reply");
      }
    });
  });

  // 7k5. Phase 8, copy-asset: the copier script is served on the app host, the page that carries a
  // copy button gets the copy policy (script-src 'self' only, worker-src 'none' since quick task
  // M1), a page without one keeps the page
  // policy with no script. The policies are written out, not imported from the server.
  await step("copy-asset", async () => {
    const asset = await fetch(`${base}/assets/copier.js`, {
      redirect: "manual",
    });
    await asset.text();
    if (asset.status !== 200) {
      fail(`/assets/copier.js answered ${asset.status}`);
    }
    if (
      !(asset.headers.get("content-type") ?? "").startsWith("text/javascript")
    ) {
      fail("/assets/copier.js is not served as text/javascript");
    }
    const installer = await fetch(`${base}/installer`, { redirect: "manual" });
    const installerHtml = await installer.text();
    const installerPolicy = installer.headers.get("content-security-policy");
    if (
      installerPolicy !==
      `${EXPECTED_PAGE_CSP}; script-src 'self'; worker-src 'none'`
    ) {
      fail("/installer does not carry the copy policy");
    }
    if (
      !installerHtml.includes(
        '<script src="/assets/copier.js" defer=""></script>',
      )
    ) {
      fail("/installer does not load the copier script");
    }
    const securite = await fetch(`${base}/securite`, { redirect: "manual" });
    const securiteHtml = await securite.text();
    const securitePolicy =
      securite.headers.get("content-security-policy") ?? "";
    if (securitePolicy.includes("script-src")) {
      fail("/securite carries a script policy");
    }
    if (securiteHtml.includes("<script")) {
      fail("/securite carries a script element");
    }
  });

  // 7k6. Phase 9, the whole life of a skill over real HTTP: A's Claude proposes it (held), A confirms
  // on the web, B previews it, installs it, downloads the archive, is held on the next send, then
  // marks the skill removed. Step names and statuses only: no text, no token, no archive is printed.
  const SMOKE_SKILL = [
    "---",
    "name: relance-smoke",
    "description: Relance courtoise d'une facture en retard, pour la démonstration.",
    "---",
    "",
    "# Relance de facture",
    "",
    "Quand l'utilisateur le demande, rédige un court message poli.",
    "",
  ].join("\n");
  const skillConfirmation = await step("skill-share-held", async () =>
    withClaude(base, accessToken, async (claude) => {
      const shared = await callText(claude, "share_skill", {
        to: recipient.address,
        skill_md: SMOKE_SKILL,
      });
      if (!shared.text.startsWith("ENVOI NON EFFECTUÉ")) {
        fail("the shared skill was not held");
      }
      if (shared.structured?.status !== "pending") {
        fail("the held skill does not report status pending");
      }
      const path = new URL(String(shared.structured?.confirmationUrl ?? ""))
        .pathname;
      if (!/^\/confirmer\/[0-9a-f]{32}$/.test(path)) {
        fail("the held skill carries no confirmation link");
      }
      return path;
    }),
  );

  await step("skill-confirm", async () => {
    const confirmation = await pageAs(base, skillConfirmation, sessionCookie);
    if (confirmation.status !== 200) {
      fail(`the skill confirmation page answered ${confirmation.status}`);
    }
    // The page writes its French typography with a no-break space before the question mark.
    if (
      !confirmation.html
        .replaceAll("\u00a0", " ")
        .replaceAll("&#39;", "'")
        .includes("Confirmer l'envoi de cette skill ?")
    ) {
      fail("the confirmation page is not the skill variant");
    }
    const sentOnWeb = await formPost(
      base,
      `${skillConfirmation}/envoyer`,
      {},
      sessionCookie,
    );
    if (sentOnWeb.status !== 303) {
      fail(`confirming the skill answered ${sentOnWeb.status}`);
    }
  });

  // B's Claude finds the skill in the inbox (one sentence of the service, never its text), which
  // gives the identifier the web pages are addressed by.
  const skillMessageId = await step("skill-preview", async () => {
    const id = await withClaude(base, tokenB, async (claude) => {
      const listed = await callText(claude, "list_inbox", {});
      if (listed.isError) {
        fail("list_inbox returned an error for the recipient of the skill");
      }
      const line = listed.text
        .split("\n")
        .find(
          (candidate) =>
            candidate.includes("Ce message est une skill") &&
            candidate.includes(`De : ${accountAddress}`),
        );
      const found = /Identifiant : (msg_[A-Za-z0-9_-]{22})/.exec(line ?? "");
      if (!found?.[1]) {
        fail("the skill is not listed for the recipient");
      }
      if (listed.text.includes("relance-smoke")) {
        fail("list_inbox shows the name of a skill");
      }
      return found[1];
    });
    const preview = await pageAs(base, `/messages/${id}`, recipient.cookie);
    if (preview.status !== 200) {
      fail(`the skill preview answered ${preview.status}`);
    }
    if (
      !preview.html
        .replaceAll("\u00a0", " ")
        .replaceAll("&#39;", "'")
        .includes("Examiner cette skill avant de l'installer")
    ) {
      fail("the preview page is not the skill examination");
    }
    return id;
  });

  const skillInstallPath = await step("skill-install", async () => {
    const installed = await formPost(
      base,
      `/messages/${skillMessageId}/installer`,
      {},
      recipient.cookie,
    );
    if (installed.status !== 303) {
      fail(`installing the skill answered ${installed.status}`);
    }
    const location = installed.headers.get("location") ?? "";
    const path = /^\/skills\/sk_[A-Za-z0-9_-]{22}/.exec(location)?.[0];
    if (!path) {
      fail("the install did not redirect to the page of the installed skill");
    }
    return path;
  });

  await step("skill-zip", async () => {
    const archive = await fetch(`${base}${skillInstallPath}/telecharger`, {
      redirect: "manual",
      headers: { Cookie: recipient.cookie },
    });
    const bytes = new Uint8Array(await archive.arrayBuffer());
    if (archive.status !== 200) {
      fail(`the archive answered ${archive.status}`);
    }
    if (archive.headers.get("content-type") !== "application/zip") {
      fail("the archive is not served as application/zip");
    }
    if (
      bytes[0] !== 0x50 ||
      bytes[1] !== 0x4b ||
      bytes[2] !== 0x03 ||
      bytes[3] !== 0x04
    ) {
      fail("the archive does not start with the zip local header");
    }
  });

  // With a skill installed every send of B's Claude waits for the web, whatever was read.
  await step("skill-hold", async () => {
    const path = await withClaude(base, tokenB, async (claude) => {
      const reply = await callText(claude, "send_message", {
        to: accountAddress,
        title: "Re: skill smoke",
        objective: "Dire que la skill est installée",
        context: "Skill importée dans Claude.",
        decisions: "Aucune décision à signaler",
        constraints: "Aucune contrainte à signaler",
        open_questions: "Aucune question ouverte",
      });
      if (!reply.text.startsWith("ENVOI NON EFFECTUÉ")) {
        fail("a send after the install of a skill was not held");
      }
      if (reply.structured?.status !== "pending") {
        fail("the send after the install does not report status pending");
      }
      return new URL(String(reply.structured?.confirmationUrl ?? "")).pathname;
    });
    // Leave nothing waiting behind this step.
    const cancelled = await formPost(
      base,
      `${path}/annuler`,
      {},
      recipient.cookie,
    );
    if (cancelled.status !== 303) {
      fail(`cancelling the held send answered ${cancelled.status}`);
    }
  });

  await step("skill-removed", async () => {
    const removed = await formPost(
      base,
      `${skillInstallPath}/retiree`,
      { retiree: "oui" },
      recipient.cookie,
    );
    if (removed.status !== 303) {
      fail(`marking the skill removed answered ${removed.status}`);
    }
  });

  // 7l. Phase 04.1, reminder-line: A's Claude sends B a new brief; B's next tool answer ends with
  // the count line, and the answer after it does not (once per message). Text is never printed.
  const COUNT_LINE =
    /^Messages reçus en attente de décision de l'utilisateur sur .+ : [1-9][0-9]*\.$/;
  await step("reminder-line", async () => {
    await withClaude(base, accessToken, async (claude) => {
      const reply = await callText(claude, "send_message", {
        to: recipient.address,
        title: "Suite du lancement du site smoke",
        objective: "Préparer la deuxième version de la page d'accueil",
        context: "La première version a été validée par le client.",
        decisions: "Même hébergement statique",
        constraints: "Livraison la semaine prochaine",
        open_questions: "Quelles pages ajouter ?",
      });
      if (reply.isError || reply.structured?.status !== "sent") {
        fail("the second brief to the contact was not sent");
      }
    });
    await withClaude(base, tokenB, async (claude) => {
      const first = await callBlocks(claude, "ping", {});
      if (first.isError) {
        fail("ping returned an error for the recipient");
      }
      if (first.blocks.length < 2) {
        fail("the answer after a new message carries no separate count block");
      }
      if (!COUNT_LINE.test(first.blocks.at(-1) ?? "")) {
        fail("the last block of the answer is not the count line");
      }
      const second = await callBlocks(claude, "ping", {});
      if (second.isError) {
        fail("the second ping returned an error");
      }
      if (second.blocks.some((block) => COUNT_LINE.test(block))) {
        fail("the count line came back on the next answer");
      }
    });
  });

  // 7m. Phase 04.1, reminder-switch: set_reminders from Claude. B read a message in the open step,
  // so switching off is refused (the read may have been steered by a message); switching on works.
  await step("reminder-switch", async () => {
    await withClaude(base, tokenB, async (claude) => {
      const refused = await callText(claude, "set_reminders", {
        enabled: false,
      });
      if (!refused.isError) {
        fail("switching the reminder off right after a read was not refused");
      }
      const applied = await callText(claude, "set_reminders", {
        enabled: true,
      });
      if (applied.isError) {
        fail("switching the reminder on returned an error");
      }
      if (!applied.text.startsWith("Rappels dans Claude : activés.")) {
        fail("switching the reminder on did not confirm the state");
      }
    });
  });

  // 7n. Phase 04.1, reminder-web: B's browser session switches the reminder off and on again.
  await step("reminder-web", async () => {
    const off = await formPost(
      base,
      "/notifications/rappels",
      { rappels: "off" },
      recipient.cookie,
    );
    if (
      off.status !== 303 ||
      off.headers.get("location") !== "/notifications?msg=rappels-desactives"
    ) {
      fail(`switching off on the web answered ${off.status}`);
    }
    const on = await formPost(
      base,
      "/notifications/rappels",
      { rappels: "on" },
      recipient.cookie,
    );
    if (
      on.status !== 303 ||
      on.headers.get("location") !== "/notifications?msg=rappels-actives"
    ) {
      fail(`switching on on the web answered ${on.status}`);
    }
  });

  // 7o. Phase 04.1, notifications-page: the page and its worker are served with their own policies,
  // and the policy of the script stays confined to /notifications. No subscription is created.
  await step("notifications-page", async () => {
    const page = await fetch(`${base}/notifications`, {
      redirect: "manual",
      headers: { Cookie: recipient.cookie, Accept: "text/html" },
    });
    const html = await page.text();
    const policy = page.headers.get("content-security-policy") ?? "";
    if (page.status !== 200) {
      fail(`/notifications answered ${page.status}`);
    }
    if (
      !policy.includes("script-src 'self'") ||
      !policy.includes("worker-src 'self'")
    ) {
      fail("/notifications does not carry the page-scoped script policy");
    }
    if (!html.includes('src="/assets/push/activer.js"')) {
      fail("/notifications does not load the opt-in script");
    }
    const worker = await fetch(`${base}/assets/push/sw.js`, {
      redirect: "manual",
    });
    await worker.text();
    if (worker.status !== 200) {
      fail(`/assets/push/sw.js answered ${worker.status}`);
    }
    if (
      !(worker.headers.get("content-type") ?? "").startsWith("text/javascript")
    ) {
      fail("/assets/push/sw.js is not served as text/javascript");
    }
    if (
      worker.headers.get("content-security-policy") !== "default-src 'none'"
    ) {
      fail("/assets/push/sw.js does not carry its own policy");
    }
    const messages = await fetch(`${base}/messages`, {
      redirect: "manual",
      headers: { Cookie: recipient.cookie, Accept: "text/html" },
    });
    await messages.text();
    if (messages.status !== 200) {
      fail(`/messages answered ${messages.status}`);
    }
    // Since phase 8 the page may carry the copy policy (the « Ouvrir dans Claude » field has a copy
    // button): the page policy, or the page policy plus script-src 'self' and worker-src 'none'
    // (quick task M1) and nothing wider.
    const messagesPolicy = messages.headers.get("content-security-policy");
    if (
      messagesPolicy !== EXPECTED_PAGE_CSP &&
      messagesPolicy !==
        `${EXPECTED_PAGE_CSP}; script-src 'self'; worker-src 'none'`
    ) {
      fail(
        "/messages carries a policy that is neither the page nor the copy policy",
      );
    }
  });

  // 7p. Phase 5, sent: A's Claude lists what A sent; the phase-3 message is there with its state.
  await step("sent", async () => {
    await withClaude(base, accessToken, async (claude) => {
      const listed = await callText(claude, "list_sent", {});
      if (listed.isError) {
        fail("list_sent returned an error");
      }
      const line = listed.text
        .split("\n")
        .find((candidate) => candidate.includes(sent.messageId));
      if (!line) {
        fail("list_sent does not list the message that was sent");
      }
      if (!line.includes("État : ")) {
        fail("the listed message carries no state");
      }
      if (listed.text.includes(sent.title)) {
        fail("list_sent shows the title of a message");
      }
    });
  });

  // 7q. Phase 5, envois: A's browser lists the same message on /envois and links to its page.
  await step("envois", async () => {
    const list = await pageAs(base, "/envois", sessionCookie);
    if (list.status !== 200) {
      fail(`/envois answered ${list.status}`);
    }
    if (!list.html.includes(`href="/envois/${sent.messageId}"`)) {
      fail("/envois does not link to the message that was sent");
    }
    const detail = await pageAs(
      base,
      `/envois/${sent.messageId}`,
      sessionCookie,
    );
    if (detail.status !== 200) {
      fail(`the message page answered ${detail.status}`);
    }
  });

  // 7r. Phase 5, recall: a fresh brief is recalled on the web before B's Claude hands it over, and
  // B's Claude can no longer open it (the same uniform answer as for an unknown identifier).
  const BRIEF_TO_RECALL = {
    to: recipient.address,
    title: "Point d'étape smoke à rappeler",
    objective: "Valider le calendrier de la deuxième semaine",
    context: "Le client a demandé un point d'étape.",
    decisions: "Rien de décidé pour l'instant",
    constraints: "Réponse attendue lundi",
    open_questions: "Quel créneau retenir ?",
  };
  const recalled = await step("recall", async () => {
    const id = await withClaude(base, accessToken, async (claude) => {
      const reply = await callText(claude, "send_message", BRIEF_TO_RECALL);
      if (reply.isError || reply.structured?.status !== "sent") {
        fail("the brief to recall was not sent");
      }
      return asString(reply.structured?.messageId, "messageId");
    });
    const confirmation = await pageAs(
      base,
      `/envois/${id}/rappeler`,
      sessionCookie,
    );
    if (confirmation.status !== 200) {
      fail(`the recall confirmation answered ${confirmation.status}`);
    }
    const done = await formPost(
      base,
      `/envois/${id}/rappeler`,
      {},
      sessionCookie,
    );
    if (
      done.status !== 303 ||
      done.headers.get("location") !== `/envois/${id}?msg=rappele`
    ) {
      fail(`the recall answered ${done.status}`);
    }
    await withClaude(base, tokenB, async (claude) => {
      const opened = await callText(claude, "open_message", { id });
      if (!opened.text.startsWith("Aucun message accessible")) {
        fail("a recalled message is still reachable by the recipient's Claude");
      }
    });
    return id;
  });

  // 7s. Phase 5, resend: the very same brief leaves again as a new message.
  await step("resend", async () => {
    await withClaude(base, accessToken, async (claude) => {
      const reply = await callText(claude, "send_message", BRIEF_TO_RECALL);
      if (reply.isError || reply.structured?.status !== "sent") {
        fail("the recalled brief could not be sent again");
      }
      const id = asString(reply.structured?.messageId, "messageId");
      if (id === recalled) {
        fail("the second send reused the recalled message");
      }
    });
  });

  // 7s2. Phase 10, the comfort of the briefs over real HTTP (local mode only, like every step below
  // the public return): A's Claude reads the template, sends a templated brief with actions, a new
  // version of it and a brief to a list (held, then confirmed on the web), and a read-once brief that
  // B reads once on the web. Step names only: no text, id, address or link is printed.
  const SMOKE_ACTIONS = ["Relire le brief", "Appeler le client"];
  const template = BRIEF_TEMPLATES.freelance;
  const templatedFields = (tag: string): Record<string, string> => {
    const filled = (headings: readonly string[]): string =>
      headings.map((heading) => `${heading} réponse ${tag}.`).join("\n");
    return {
      title: `Brief freelance smoke ${tag}`,
      objective: filled(template.fields.objective.headings),
      context: filled(template.fields.context.headings),
      decisions: filled(template.fields.decisions.headings),
      constraints: filled(template.fields.constraints.headings),
      open_questions: filled(template.fields.openQuestions.headings),
    };
  };
  const inputValue = (html: string, name: string): string => {
    const tag = new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html)?.[0];
    return (
      /value="([^"]*)"/.exec(tag ?? "")?.[1] ??
      fail(`the page carries no field ${name}`)
    );
  };
  const readOnceTitle = "Lecture unique smoke";

  await step("template", async () => {
    await withClaude(base, accessToken, async (claude) => {
      const answer = await callText(claude, "get_brief_template", {
        template: "freelance",
      });
      if (answer.isError || !answer.text.startsWith("Modèle Brief freelance")) {
        fail("get_brief_template did not answer with the template");
      }
      for (const field of Object.values(template.fields)) {
        for (const heading of field.headings) {
          if (!answer.text.includes(heading)) {
            fail("the template answer lacks a required heading");
          }
        }
      }
    });
  });

  const optionsMessage = await step("brief-options", async () => {
    const id = await withClaude(base, accessToken, async (claude) => {
      const reply = await callText(claude, "send_message", {
        to: recipient.address,
        ...templatedFields("v1"),
        template: "freelance",
        actions: SMOKE_ACTIONS,
      });
      if (reply.isError || reply.structured?.status !== "sent") {
        fail("the templated brief with actions was not sent");
      }
      return asString(reply.structured?.messageId, "messageId");
    });
    const decision = await pageAs(base, `/messages/${id}`, recipient.cookie);
    if (decision.status !== 200) {
      fail(`the decision page answered ${decision.status}`);
    }
    if (
      !decision.html.includes("Brief freelance") ||
      !decision.html.includes("2 actions")
    ) {
      fail("the decision page does not show the template and the actions");
    }
    const accepted = await formPost(
      base,
      `/messages/${id}/accepter`,
      {},
      recipient.cookie,
    );
    if (accepted.status >= 400) {
      fail(`accepting the templated brief answered ${accepted.status}`);
    }
    const reading = await pageAs(base, `/messages/${id}`, recipient.cookie);
    if (
      reading.status !== 200 ||
      !reading.html.includes(SMOKE_ACTIONS[0] ?? "")
    ) {
      fail("the reading page does not show the actions");
    }
    const ticked = await formPost(
      base,
      `/messages/${id}/actions`,
      { "action-1": "1" },
      recipient.cookie,
    );
    if (ticked.status !== 303) {
      fail(`ticking an action answered ${ticked.status}`);
    }
    return id;
  });

  await step("version", async () => {
    const version = await withClaude(base, accessToken, async (claude) => {
      const reply = await callText(claude, "send_brief_version", {
        message_id: optionsMessage,
        ...templatedFields("v2"),
        template: "freelance",
        actions: SMOKE_ACTIONS,
      });
      if (reply.isError || reply.structured?.status !== "sent") {
        fail("the new version was not sent");
      }
      if (reply.structured?.versionNo !== 2) {
        fail("the new version does not carry the number 2");
      }
      return asString(reply.structured?.messageId, "messageId");
    });
    const preview = await pageAs(
      base,
      `/messages/${version}`,
      recipient.cookie,
    );
    if (preview.status !== 200 || !preview.html.includes("Nouvelle version")) {
      fail("the decision page of the version shows no change");
    }
    const accepted = await formPost(
      base,
      `/messages/${version}/accepter`,
      {},
      recipient.cookie,
    );
    if (accepted.status >= 400) {
      fail(`accepting the version answered ${accepted.status}`);
    }
    await withClaude(base, tokenB, async (claude) => {
      const earlier = await callText(claude, "open_message", {
        id: optionsMessage,
      });
      if (!earlier.text.startsWith("Une version plus récente")) {
        fail("the earlier version is still readable by the recipient's Claude");
      }
      const latest = await callText(claude, "open_message", { id: version });
      if (latest.isError || !latest.text.includes("Version 2 de ce brief")) {
        fail("the latest version is not readable by the recipient's Claude");
      }
    });
  });

  await step("list", async () => {
    const created = await formPost(
      base,
      "/listes",
      { nom: "Équipe smoke" },
      sessionCookie,
    );
    const listPath = created.headers.get("location") ?? "";
    const listId = /^\/listes\/(ls_[A-Za-z0-9_-]{22})/.exec(listPath)?.[1];
    if (created.status !== 303 || !listId) {
      fail(`creating the list answered ${created.status}`);
    }
    const form = await pageAs(base, `/listes/${listId}`, sessionCookie);
    if (form.status !== 200) {
      fail(`the list page answered ${form.status}`);
    }
    const members = await formPost(
      base,
      `/listes/${listId}/membres`,
      { "membre-0": inputValue(form.html, "membre-0") },
      sessionCookie,
    );
    if (members.status !== 303) {
      fail(`setting the members answered ${members.status}`);
    }
    const confirmation = await withClaude(base, accessToken, async (claude) => {
      const reply = await callText(claude, "send_to_list", {
        list: "Équipe smoke",
        ...templatedFields("liste"),
        template: "freelance",
      });
      if (
        reply.structured?.status !== "pending" ||
        !reply.text.startsWith("Envoi à une liste de 1 membre en attente")
      ) {
        fail("the list send was not held");
      }
      if (reply.text.includes("Équipe smoke")) {
        fail("the list answer names the list");
      }
      if (reply.text.includes(recipient.address)) {
        fail("the list answer names a member");
      }
      return new URL(String(reply.structured?.confirmationUrl ?? "")).pathname;
    });
    if (!/^\/confirmer\/[0-9a-f]{32}$/.test(confirmation)) {
      fail("the held list send carries no confirmation link");
    }
    const page = await pageAs(base, confirmation, sessionCookie);
    if (page.status !== 200 || !page.html.includes(recipient.address)) {
      fail("the list confirmation does not show the member");
    }
    const sentToList = await formPost(
      base,
      `${confirmation}/envoyer`,
      { members: inputValue(page.html, "members") },
      sessionCookie,
    );
    if (sentToList.status !== 200) {
      fail(`confirming the list send answered ${sentToList.status}`);
    }
    await withClaude(base, accessToken, async (claude) => {
      const listed = await callText(claude, "list_sent", {});
      if (!listed.text.includes("Envoyé via une liste.")) {
        fail("list_sent does not mark the message sent through the list");
      }
    });
  });

  await step("read-once", async () => {
    const id = await withClaude(base, accessToken, async (claude) => {
      const reply = await callText(claude, "send_message", {
        to: recipient.address,
        title: readOnceTitle,
        objective: "Remettre un texte qui ne se lit qu'une fois",
        context: "Ce texte s'efface après sa première lecture.",
        decisions: "Aucune décision à signaler",
        constraints: "Aucune contrainte à signaler",
        open_questions: "Aucune question ouverte",
        read_once: true,
      });
      if (reply.isError || reply.structured?.status !== "sent") {
        fail("the read-once brief was not sent");
      }
      return asString(reply.structured?.messageId, "messageId");
    });
    const accepted = await formPost(
      base,
      `/messages/${id}/accepter`,
      {},
      recipient.cookie,
    );
    if (accepted.status >= 400) {
      fail(`accepting the read-once brief answered ${accepted.status}`);
    }
    const gate = await pageAs(base, `/messages/${id}`, recipient.cookie);
    if (
      gate.status !== 200 ||
      !gate.html.includes("Lire maintenant") ||
      gate.html.includes(readOnceTitle)
    ) {
      fail(
        "the read-once page shows its text before the read or lacks the form",
      );
    }
    const read = await fetch(`${base}/messages/${id}/lire`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: new URL(base).origin,
        Cookie: recipient.cookie,
      },
      body: "",
    });
    const readHtml = await read.text();
    if (read.status !== 200 || !readHtml.includes(readOnceTitle)) {
      fail(`the read-once read answered ${read.status} without the text`);
    }
    if (!(read.headers.get("cache-control") ?? "").includes("no-store")) {
      fail("the read-once answer is not marked no-store");
    }
    const after = await pageAs(base, `/messages/${id}`, recipient.cookie);
    if (after.html.includes(readOnceTitle)) {
      fail("the read-once text is still shown after the read");
    }
    await withClaude(base, tokenB, async (claude) => {
      const again = await callText(claude, "open_message", { id });
      if (
        !again.text.startsWith("Aucun message accessible") ||
        again.text.includes(readOnceTitle)
      ) {
        fail("a read-once brief can be read again by the recipient's Claude");
      }
    });
  });

  // 7t. Phase 5, block: B blocks A from the contact page; A's next send is refused exactly like a
  // name that matches nobody.
  const aRow = async (): Promise<string> => {
    const list = await pageAs(base, "/contacts", recipient.cookie);
    if (list.status !== 200) {
      fail(`B's contacts page answered ${list.status}`);
    }
    for (const match of list.html.matchAll(
      /href="(\/contacts\/ct_[A-Za-z0-9_-]+)"[^>]*>[^<]*<span class="sr-only"> ([^<]+)<\/span>/g,
    )) {
      if (match[2] === accountAddress && match[1]) {
        return match[1];
      }
    }
    return fail("B's contacts page has no management link toward A");
  };
  await step("block", async () => {
    const manage = await aRow();
    const confirmation = await pageAs(
      base,
      `${manage}/bloquer`,
      recipient.cookie,
    );
    if (confirmation.status !== 200) {
      fail(`the block confirmation answered ${confirmation.status}`);
    }
    const blocked = await formPost(
      base,
      `${manage}/bloquer`,
      {},
      recipient.cookie,
    );
    if (
      blocked.status !== 303 ||
      blocked.headers.get("location") !== "/contacts?msg=contact-bloque"
    ) {
      fail(`the block answered ${blocked.status}`);
    }
    await withClaude(base, accessToken, async (claude) => {
      // By name: the address of a person who is no contact is an invitation target since plan
      // 06-07 (UI-SPEC D76), so the refusal of an unknown recipient is the one of a name.
      const reply = await callText(claude, "send_message", {
        ...BRIEF_TO_RECALL,
        to: "Relay Smoke Contact",
        title: "Envoi après blocage smoke",
      });
      if (
        !reply.isError ||
        !reply.text.startsWith("Aucun contact confirmé ne correspond")
      ) {
        fail("a send to a contact who blocked A was not refused as unknown");
      }
    });
  });

  // 7u. Phase 5, unblock: B lifts the block from the same page.
  await step("unblock", async () => {
    const manage = await aRow();
    const lifted = await formPost(
      base,
      `${manage}/debloquer`,
      {},
      recipient.cookie,
    );
    if (
      lifted.status !== 303 ||
      lifted.headers.get("location") !== "/contacts?msg=contact-debloque"
    ) {
      fail(`the unblock answered ${lifted.status}`);
    }
  });

  // 7v. Phase 6, the two-sided invitation journey (local mode only: the invitee's proof of the
  // mailbox is read from the dev mailbox). A's Claude invites an address that has no account, the
  // person opens the link, proves the mailbox, names the account and accepts, A confirms on the
  // web, the person reads the brief. Prints step names and timings only: never a link, a code, a
  // cookie, an id, an address or a word of the brief.
  const inviteeAddress = `smoke-${randomBytes(6).toString("hex")}@relay.invalid`;
  const inviteBrief = {
    title: "Brief d'invitation smoke",
    objective: "Remettre ce brief à une personne qui n'a pas encore de compte",
    context: "La personne reçoit un lien.\nElle prouve sa boîte avant tout.",
    decisions: "Le brief reste retenu jusqu'à la confirmation du contact",
    constraints: "Aucun envoi automatique vers l'adresse invitée",
    openQuestions: "Quand la personne ouvre-t-elle le lien ?",
  };
  const inviteDigest = createHash("sha256")
    .update(canonicalBriefMarkdown(inviteBrief), "utf8")
    .digest("hex");
  const productName = productNameFromConfig();
  const invitation = await step("invite", async () => {
    const text = await withClaude(base, accessToken, async (claude) => {
      const reply = await callText(claude, "send_message", {
        to: inviteeAddress,
        title: inviteBrief.title,
        objective: inviteBrief.objective,
        context: inviteBrief.context,
        decisions: inviteBrief.decisions,
        constraints: inviteBrief.constraints,
        open_questions: inviteBrief.openQuestions,
      });
      if (reply.isError || !reply.text.startsWith("Invitation créée.")) {
        fail("send_message to an unknown address did not create an invitation");
      }
      return reply.text;
    });
    const link = /\/i\/[0-9a-f]{40}/.exec(text)?.[0];
    if (!link) {
      fail("the tool answer carries no invitation link");
    }
    if (
      !/\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/.test(
        text,
      )
    ) {
      fail("the tool answer carries no backup code");
    }
    const contacts = await pageAs(base, "/contacts", sessionCookie);
    const shareId = /\/partager\/([0-9a-f]{32})/.exec(contacts.html)?.[1];
    if (contacts.status !== 200 || !shareId) {
      fail("A's contacts page lists no invitation to share");
    }
    return { link, shareId };
  });

  await step("landing", async () => {
    const response = await fetch(`${base}${invitation.link}`, {
      redirect: "manual",
      headers: { Accept: "text/html" },
    });
    const html = await response.text();
    if (response.status !== 200) {
      fail(`the link page answered ${response.status}`);
    }
    if (
      !html.includes(`<title>Un message vous attend — ${productName}</title>`)
    ) {
      fail("the link page has not the generic title");
    }
    const head = await fetch(`${base}${invitation.link}`, {
      method: "HEAD",
      redirect: "manual",
    });
    const body = await head.text();
    if (head.status !== 200 || body !== "") {
      fail(`HEAD answered ${head.status} with a body of ${body.length} bytes`);
    }
  });

  const invitee = await step("proof", async () => {
    let requested = await formPost(base, `${invitation.link}/code`, {
      email: inviteeAddress,
    });
    if (requested.status === 429) {
      await requested.text();
      const wait = Number(requested.headers.get("retry-after"));
      await new Promise((resolveDelay) =>
        setTimeout(
          resolveDelay,
          (Number.isFinite(wait) && wait > 0 ? Math.min(wait, 65) : 61) * 1000,
        ),
      );
      requested = await formPost(base, `${invitation.link}/code`, {
        email: inviteeAddress,
      });
    }
    if (requested.status !== 200) {
      fail(`the code request answered ${requested.status}`);
    }
    await requested.text();
    const code = /^([0-9]{6}) /.exec(
      newestDevMailboxSubject(inviteeAddress),
    )?.[1];
    if (!code) {
      fail("the dev mailbox subject carries no six-digit code");
    }
    const verified = await formPost(base, "/connexion/code", {
      email: inviteeAddress,
      code,
      next: invitation.link,
    });
    await verified.text();
    const cookie = cookieHeader(verified);
    if (verified.status !== 302 || !cookie.includes("session_token=")) {
      fail(`the code answered ${verified.status}`);
    }
    const named = await formPost(
      base,
      "/bienvenue",
      { name: "Relay Smoke Invité", next: invitation.link },
      cookie,
    );
    await named.text();
    if (named.status !== 302) {
      fail(`the name step answered ${named.status}`);
    }
    return { cookie };
  });

  const claimed = await step("claim", async () => {
    const decision = await pageAs(base, invitation.link, invitee.cookie);
    if (decision.status !== 200) {
      fail(`the decision page answered ${decision.status}`);
    }
    if (decision.html.includes(inviteBrief.title)) {
      fail("the decision page shows the brief before the acceptance");
    }
    const accepted = await formPost(
      base,
      `${invitation.link}/accepter`,
      {},
      invitee.cookie,
    );
    await accepted.text();
    const guide = /^\/premiers-pas\/[0-9a-f]{32}$/.exec(
      accepted.headers.get("location") ?? "",
    )?.[0];
    if (accepted.status !== 303 || !guide) {
      fail(`accepting the invitation answered ${accepted.status}`);
    }
    return { guide };
  });

  await step("confirm", async () => {
    const list = await pageAs(base, "/contacts", sessionCookie);
    const requestPath = /\/contacts\/demandes\/[A-Za-z0-9_-]+/.exec(
      list.html,
    )?.[0];
    if (list.status !== 200 || !requestPath) {
      fail("A's contacts page shows no request to confirm");
    }
    const request = await pageAs(base, requestPath, sessionCookie);
    if (request.status !== 200) {
      fail(`the request page answered ${request.status}`);
    }
    const confirmed = await formPost(
      base,
      `${requestPath}/confirmer`,
      {},
      sessionCookie,
    );
    await confirmed.text();
    if (
      confirmed.status !== 303 ||
      confirmed.headers.get("location") !== "/contacts?msg=invitation-confirmee"
    ) {
      fail(`confirming the request answered ${confirmed.status}`);
    }
  });

  await step("read-invite", async () => {
    const guide = await pageAs(base, claimed.guide, invitee.cookie);
    if (
      guide.status !== 200 ||
      !guide.html.includes("Votre message est prêt")
    ) {
      fail("the guide does not say the message is ready");
    }
    const messagePath = /\/messages\/msg_[A-Za-z0-9_-]{22}/.exec(
      guide.html,
    )?.[0];
    if (!messagePath) {
      fail("the guide links to no message");
    }
    const file = await fetch(`${base}${messagePath}/original.md`, {
      redirect: "manual",
      headers: { Cookie: invitee.cookie },
    });
    if (file.status !== 200) {
      fail(`the download answered ${file.status}`);
    }
    const digest = createHash("sha256")
      .update(Buffer.from(await file.arrayBuffer()))
      .digest("hex");
    if (digest !== inviteDigest) {
      fail("the downloaded brief does not match the canonical brief");
    }
  });

  await step("share", async () => {
    const share = await pageAs(
      base,
      `/partager/${invitation.shareId}`,
      sessionCookie,
    );
    if (share.status !== 200 || !share.html.includes("Invitation acceptée")) {
      fail("the share page does not show the confirmed invitation");
    }
  });

  // 8. Revocation from the connected-Claudes page (AUTH-05): the account lists this connection,
  // the confirmation page cuts it off, and /mcp refuses the access token right away.
  await step("revoke", async () => {
    if (!sessionCookie) {
      fail("no session: full mode signs in through the dev mailbox");
    }
    const list = await fetch(`${base}/appareils`, {
      redirect: "manual",
      headers: { Cookie: sessionCookie, Accept: "text/html" },
    });
    if (list.status !== 200) {
      fail(`/appareils answered ${list.status}`);
    }
    const html = await list.text();
    const row = html
      .split('<li class="row card">')
      .slice(1)
      .find((chunk) => chunk.includes("Relay smoke test"));
    if (!row) {
      fail("/appareils does not list the smoke connection");
    }
    const link = /href="(\/appareils\/[A-Za-z0-9_-]{16}\/retirer)"/.exec(
      row,
    )?.[1];
    if (!link) {
      fail("the smoke connection has no revoke link");
    }
    const confirmation = await fetch(`${base}${link}`, {
      redirect: "manual",
      headers: { Cookie: sessionCookie, Accept: "text/html" },
    });
    if (confirmation.status !== 200) {
      fail(`the confirmation page answered ${confirmation.status}`);
    }
    await confirmation.text();
    const revoked = await formPost(base, link, {}, sessionCookie);
    if (revoked.status !== 302) {
      fail(`the revoke answered ${revoked.status}`);
    }
    if (revoked.headers.get("location") !== "/appareils?retire=1") {
      fail("the revoke did not return to the list");
    }
    const after = await fetch(`${base}/mcp`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${accessToken}`,
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "ping", arguments: {} },
      }),
    });
    await after.text();
    if (after.status !== 401) {
      fail(`/mcp answered ${after.status} after the revoke, expected 401`);
    }
  });

  // 9. Claude's own budget: 10 s for discovery, registration and the token endpoint.
  await step("budgets", async () => {
    for (const name of ["discovery", "registration", "token"]) {
      const ms = timings.get(name) ?? Number.POSITIVE_INFINITY;
      if (ms >= CLAUDE_BUDGET_MS) {
        fail(`${name} took ${ms} ms, Claude allows ${CLAUDE_BUDGET_MS} ms`);
      }
    }
  });

  console.log(`SMOKE OK ${base}`);
}

main().catch((error) => {
  console.error(
    `SMOKE FAILED ${error instanceof Error ? error.message : "unknown error"}`,
  );
  process.exit(1);
});
