# Phase 2: Compte et connecteur - Pattern Map

**Mapped:** 2026-11-30
**Files analyzed:** 41 new/modified
**Analogs found:** 36 / 41 (all analog paths verified git-tracked via `git ls-files apps packages`; no mirror paths)

Scope searched: `apps/server/src/**`, `apps/server/test/**`, `apps/server/migrations/**`, `apps/server/scripts/**`, `packages/shared/**`. The repo is small (Phase 1 only); every analog below is in `apps/server`. Paths are relative to `/home/user/ExtensionChrome`.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `apps/server/migrations/0002_auth.sql` | migration | CRUD | `apps/server/migrations/0001_image_probe.sql` (verbatim SQL is in RESEARCH Code Example 7; no `STRICT`) | role-match |
| `apps/server/migrations/0003_connector_grant.sql` | migration | CRUD | `apps/server/migrations/0001_image_probe.sql` | exact (STRICT, INTEGER epoch ms) |
| `apps/server/src/auth/create-auth.ts` | service (factory) | request-response | `apps/server/src/oauth.ts` (`getOAuthProvider(env)`, options object, `logEvent` hook) | role-match |
| `apps/server/src/auth/internal.ts` (`callAuth`) | utility | request-response | RESEARCH Code Example 2 (no codebase analog); header-forwarding style from `apps/server/src/index.ts` | no analog |
| `apps/server/src/auth/session.ts` | utility | request-response | `apps/server/src/authorize.tsx` `AuthorizeContext` typing | partial |
| `apps/server/src/auth/next-url.ts` | utility | transform | `apps/server/src/mcp/handler.ts` `keep()` + regex allow-lists (lines 19-25, 49-51) | role-match |
| `apps/server/src/auth/account.ts` (`resolveAccount`) | service | CRUD (D1 read) | `apps/server/src/spike/identity.ts` `resolveSpikeAccount` (replaces it) + `spike/image-probe.ts` `getProbe` | exact |
| `apps/server/src/auth/props.ts` (generalised props schema; or keep in `identity.ts`) | model | transform | `apps/server/src/spike/identity.ts` `SpikePropsSchema` (lines 44-49) | exact |
| `apps/server/src/auth/proof.ts` (HMAC account-proof) | utility | transform | `apps/server/src/spike/identity.ts` lines 9-17, 35-39 (sha256, `timingSafeEqual`) | role-match |
| `apps/server/src/email/sender.ts` (+ `resend.ts`, `dev-mailbox.ts`, `test-outbox.ts`, `templates.ts`) | service | request-response | `apps/server/src/spike/image-probe.ts` (small functions taking an injected binding) | partial |
| `apps/server/src/oauth/grants.ts` (label metadata, `tokenExchangeCallback`, D1 mirror) | service | event-driven + CRUD | `apps/server/src/oauth.ts` (provider options, `onError`) + `spike/image-probe.ts` (prepared statements) | role-match |
| `apps/server/src/oauth.ts` (modify) | config | request-response | itself (lines 18-45) | exact |
| `apps/server/src/authorize.tsx` (rewrite) | controller | request-response | itself (Phase 1 consent flow) | exact |
| `apps/server/src/pages/connexion.tsx` (+ `/connexion/code`, `/connexion/email`, `/connexion/google`) | controller + view | request-response | `apps/server/src/pages/securite.tsx` (view) + `authorize.tsx` (form POST handlers) | role-match |
| `apps/server/src/pages/bienvenue.tsx` | controller + view | CRUD | `authorize.tsx` (form page) | role-match |
| `apps/server/src/pages/installer.tsx` | view | request-response | `apps/server/src/pages/securite.tsx` (data-driven sections list rendered by `.map`) | exact |
| `apps/server/src/pages/appareils.tsx` (+ revoke confirm) | controller + view | CRUD | `authorize.tsx` + `securite.tsx` | role-match |
| `apps/server/src/pages/securite.tsx` (restyle) | view | request-response | itself | exact |
| `apps/server/src/pages/sonde.tsx` (restyle) | view | request-response | itself (not read; inline `<style>` per UI-SPEC pre-flight) | exact |
| `apps/server/src/ui/*.tsx` (Page, Button, Field, Alert, Card, Steps, CommandBlock, Figure, Details, ListRow, Tag, DefinitionList, Icon, StatusPage) | component | transform | `securite.tsx` `SecuritePage` / `authorize.tsx` `ConsentPage` (hono/jsx function components, `<!doctype html>` prefix) | role-match |
| `apps/server/src/ui/headers.ts` (page headers + CSP constants) | utility | transform | `authorize.tsx` `pageHeaders` (lines 112-120) + `securite.tsx` `renderSecuritePage` headers | exact |
| `apps/server/src/ui/fr.ts` (`fr()` helper) | utility | transform | `authorize.tsx` `escapeText` (lines 36-38) | partial |
| `apps/server/public/assets/relay.css`, `fonts/*`, `favicon.svg`, `_headers`, `public/installer/` | config/static | file-I/O | none (first static assets) | no analog |
| `apps/server/src/app.ts` (modify: routes, `/` redirect, 404 StatusPage) | route | request-response | itself (lines 31-91) | exact |
| `apps/server/src/log.ts` (modify: routes, events) | utility | event-driven | itself | exact |
| `apps/server/src/mcp/tools/whoami.ts` | controller (tool) | request-response | `apps/server/src/mcp/tools/ping.ts` | exact |
| `apps/server/src/mcp/tools/ping.ts` (modify) | controller (tool) | request-response | itself | exact |
| `apps/server/src/mcp/server.ts` (modify: register whoami) | config | request-response | itself | exact |
| `apps/server/src/mcp/handler.ts` (modify: props schema, D1 guard) | middleware | request-response | itself (lines 131-135, 200-217) | exact |
| `apps/server/wrangler.jsonc` (modify: `assets`, drop `SPIKE_*`, add vars) | config | n/a | itself | exact |
| `apps/server/vitest.config.ts` (modify bindings) | config | n/a | itself (lines 13-19) | exact |
| `apps/server/.dev.vars.example`, `worker-configuration.d.ts` (regenerate) | config | n/a | themselves | exact |
| `apps/server/test/helpers/oauth-flow.ts` (modify: `signInTestUser`, `connectAndGetToken`, `startAuthorize`, `submitConsent`) | test helper | request-response | itself (lines 81-147, 281-341, 368-399) | exact |
| `apps/server/test/auth-*.test.ts` (otp, google, ratelimit, schema contract) | test | request-response | `apps/server/test/image-probe.test.ts` (D1 migrations + `captureConsole`) | role-match |
| `apps/server/test/authorize.test.ts` / `consent` | test | request-response | `apps/server/test/oauth-conformance.test.ts` (not read) + `oauth-flow.ts` | role-match |
| `apps/server/test/durability.test.ts` (fake clock) | test | request-response | `apps/server/test/tracer.flow.test.ts` + RESEARCH Code Example 4 | role-match |
| `apps/server/test/appareils.test.ts` (list/revoke) | test | CRUD | `tracer.flow.test.ts` + RESEARCH Code Example 5 | role-match |
| `apps/server/test/ui-*.test.ts` (CSP, no style/script, token/contrast) | test | transform | `apps/server/test/securite.test.ts` (`getPage`, `decodeEntities`, header asserts) | exact |
| `apps/server/test/log.test.ts` (extend canaries) | test | event-driven | itself | exact |
| `apps/server/test/securite.test.ts` (keep green after restyle) | test | request-response | itself | exact |
| `apps/server/scripts/smoke.ts`, `smoke-local.sh` (modify) | script | request-response | themselves | exact |

## Pattern Assignments

### `apps/server/migrations/0003_connector_grant.sql` (migration, CRUD)

**Analog:** `apps/server/migrations/0001_image_probe.sql` (whole file, lines 1-9)

```sql
CREATE TABLE image_probe (
  probe_id TEXT PRIMARY KEY CHECK (length(probe_id) = 32),
  created_at INTEGER NOT NULL,
  hits_anthropic INTEGER NOT NULL DEFAULT 0,
  ...
) STRICT;
```
Convention: snake_case, `INTEGER` epoch ms, `STRICT`. RESEARCH Code Example 8 gives the `connector_grant` DDL in this style. `0002_auth.sql` is the opposite on purpose: Better Auth camelCase tables, **no STRICT** (RESEARCH Code Example 7, paste verbatim). Migrations are auto-applied in tests: `vitest.config.ts` lines 5-8 `readD1Migrations(...)` and `TEST_MIGRATIONS` binding, then `applyD1Migrations(env.DB, env.TEST_MIGRATIONS)` in `beforeAll` (`test/image-probe.test.ts` lines 13-28).

---

### `apps/server/src/auth/account.ts` (service, D1 read) and props schema

**Analog:** `apps/server/src/spike/identity.ts` (the seam to replace) and `apps/server/src/spike/image-probe.ts` (D1 style)

**Props schema to generalise** (identity.ts lines 44-49):
```typescript
export const SpikePropsSchema = z.strictObject({
  userId: z.string().regex(/^spike_[0-9a-f]{24}$/),
  authorizedAt: z.iso.datetime(),
});
export type SpikeProps = z.infer<typeof SpikePropsSchema>;
```
Keep `z.strictObject` and exactly `{ userId, authorizedAt }`; only loosen the `userId` regex to Better Auth ids (not an e-mail). Importers to update: `authorize.tsx`, `mcp/handler.ts` (lines 16, 30, 201), `mcp/server.ts` (line 2), `mcp/tools/ping.ts` (line 3).

**Seam to replace** (identity.ts lines 51-65): `resolveSpikeAccount(env, userId): Promise<{userId,label}|null>` becomes `resolveAccount(env.DB, userId)` returning `{ userId, name, email } | null`.

**D1 prepared-statement style** (image-probe.ts lines 85-95):
```typescript
return db
  .prepare("SELECT probe_id, ... FROM image_probe WHERE probe_id = ?1")
  .bind(probeId)
  .first<ProbeRow>();
```
Numbered `?1` placeholders, `db: D1Database` passed as a parameter (not the whole env), typed `.first<Row>()`, epoch ms via `Date.now()`.

---

### `apps/server/src/auth/proof.ts` (utility, HMAC account-proof)

**Analog:** `apps/server/src/spike/identity.ts` lines 7-17 and 35-39

```typescript
const encoder = new TextEncoder();
async function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", encoder.encode(text));
}
...
const [inputDigest, expectedDigest] = await Promise.all([sha256(input), sha256(expected)]);
return crypto.subtle.timingSafeEqual(inputDigest, expectedDigest);
```
Copy the WebCrypto + `timingSafeEqual` comparison idiom (hash both sides, then compare equal-length digests); swap the digest for `crypto.subtle.sign("HMAC", key, ...)` with a sub-key derived from `BETTER_AUTH_SECRET`. Keep the "fail-closed on missing/short secret" guard (lines 32-34).

---

### `apps/server/src/auth/next-url.ts` (utility, allow-list validation)

**Analog:** `apps/server/src/mcp/handler.ts` lines 19-25 and 49-51

```typescript
const TOOL_NAME = /^[a-z0-9_]{1,64}$/;
function keep(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}
```
Same shape: module-level anchored regex constants + a tiny pure function returning the validated value or a safe default. Use the allow-list from RESEARCH Pitfall 4 (`^/(authorize\?|appareils$|installer$|bienvenue$)`; note UI-SPEC D6 renamed `/compte` to `/appareils`), reject `//`, `\`, `%2f`, CR/LF, length > 2048.

---

### `apps/server/src/auth/create-auth.ts` (service factory)

**Analog:** `apps/server/src/oauth.ts` lines 9-48 (per-env factory, `PUBLIC_BASE_URL` normalisation, `logEvent` in a hook)

```typescript
const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
...
onError: ({ code, status, internal }) => {
  // Code, status and reason slug only: never description, detail, headers or request.
  logEvent({ event: "oauth_error", oauthCode: code, status, oauthReason: internal.reason });
},
```
Copy: base-URL normalisation, "never hardcode a host", and the metadata-only logging hook (Better Auth `logger.log` -> `logEvent({ event: "auth_log", authLevel })`; add `auth_log` and `authLevel` to `LogEventSchema`). Unlike `getOAuthProvider`, do NOT memoize: Better Auth must be built per request (D1 binding only lives during a request, STACK.md compat table). Full option set: RESEARCH Code Example 1. `callAuth` (Code Example 2) has no analog; copy it from RESEARCH.

---

### `apps/server/src/oauth.ts` (modify)

**Analog:** itself. Changes: line 35 `accessTokenTTL: 900,` removed (library default 3600) with its "spike session" comment; add `refreshTokenTTL`, `refreshTokenIdleTTL`, `tokenExchangeCallback` (from `oauth/grants.ts`). Keep `onError` block (lines 36-44) and the memo key (line 13); extend the key only if new env values shape the options.

---

### `apps/server/src/authorize.tsx` (controller, rewrite)

**Analog:** itself (the consent skeleton survives, the access-code gate is replaced by session + account-proof).

**Keep as is** (lines 4-9 imports, 18-34 types/scopes/`clientKindOf`, 144-161 `mapError`, 163-183 GET order `parseAuthRequest -> describeConsent -> beginConsent`, 226-248 approve path):
```typescript
const authRequest = await oauth.parseAuthRequest(c.req.raw);
// describeConsent first: a failed client lookup leaves nothing in KV.
const details = await oauth.describeConsent(authRequest);
const consent = await oauth.beginConsent(authRequest);
return await renderPage({ ..., handle: consent.handle }, 200, consent.headers);
```
```typescript
const approved = await oauth.approveConsent(request, handle, { scope });
const { redirectTo } = await oauth.completeAuthorization({
  request: approved.request, userId, metadata: {...}, scope: approved.request.scope,
  props: SpikePropsSchema.parse({ userId, authorizedAt: new Date().toISOString() }),
});
approved.headers.set("Location", redirectTo);
return new Response(null, { status: 302, headers: approved.headers });
```
**Replace:**
- `metadata: { kind: "spike" }` (line 235) -> `{ v: 1, client: <clientName<=64>, domain?, surface: details.redirectIsLoopback ? "local" : "hosted" }` (RESEARCH Pattern 5; no e-mail/name).
- `spikeUserId(c.env.SPIKE_ACCOUNT_EMAIL)` (line 231) -> `session.user.id`.
- Access-code block (lines 203-224) -> check HMAC `account_proof` against the current session user BEFORE `approveConsent` (a failed check must not consume the handle; same ordering rationale as the existing comment on lines 203-204). Re-render with HTTP 400 and fresh proof, as lines 214-223 do for `bad_code`. Log decision `"bad_code"` becomes e.g. `"account_changed"` (extend the `decision` enum in `log.ts` line 75).
- Deny path (lines 193-201) stays; the UI-SPEC wants it a real equal-size button, `name="decision" value="deny" formnovalidate` (already so on lines 102-104).
- Add gates before `describeConsent`: no session -> 302 `/connexion?next=` (validated), empty `user.name` -> 302 `/bienvenue?next=`, `emailVerified !== true` -> refuse.
- `mapError` must stop showing `error.description` (line 154: UI-SPEC forbids library text); render French `StatusPage` instead of `textError`.
- CSP: keep the "no form-action" rule and its comment (lines 23-26) but change `style-src 'unsafe-inline'` to `style-src 'self'; font-src 'self'; img-src 'self'` (UI-SPEC exact string). Reuse the shared header helper instead of local `pageHeaders` (lines 112-120).
- Inline `<style>` (lines 58-62) and `class="err"` go away; use the `ui/` components.

---

### `apps/server/src/ui/headers.ts` and `ui/Page.tsx` (utility, component)

**Analog:** `apps/server/src/authorize.tsx` lines 112-132 and `apps/server/src/pages/securite.tsx` lines 91-105

```typescript
function pageHeaders(base?: Headers): Headers {
  const headers = new Headers(base);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Content-Security-Policy", CSP);
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "no-store");
  return headers;
}
async function renderPage(props, status, base?) {
  const html = await Promise.resolve(ConsentPage(props).toString());
  return new Response(`<!doctype html>${html}`, { status, headers: pageHeaders(base) });
}
```
Make this the ONE shared implementation: two CSP constants (UI-SPEC "exact strings": with `form-action 'self'` and without), add `X-Frame-Options: DENY`, accept a `base` Headers (the library's consent cookie headers must be merged, as `consent.headers` is on line 177), optional `Retry-After`. `securite.tsx` and `sonde.tsx` then call it. hono/jsx function components with `<!doctype html>` string prefix is the existing render idiom; never pass a `style` prop, never emit `<script>` (UI-SPEC test list).

---

### `apps/server/src/pages/installer.tsx` (view, data-driven)

**Analog:** `apps/server/src/pages/securite.tsx` lines 12-61 (data list) and 76-85 (render by `.map`)

```typescript
interface Section { title: string; paragraphs: string[]; quote?: true; }
function sections(productName: string): Section[] { return [ {...}, ... ]; }
...
{sections(productName).map((section) => (<section><h2>{section.title}</h2>...</section>))}
```
Same pattern for `INSTALL_STEPS` (UI-SPEC D7: step count is `INSTALL_STEPS.length`, never literal 6; copy table in UI-SPEC "installer"). Export a pure `installLink(env)` (RESEARCH Code Example 6) so a unit test can compare `connectorUrl` with the protected-resource `resource` (`oauth.ts` line 27: `${base}/mcp`). Screenshots: `env.ASSETS.fetch(HEAD)` existence check at render; render nothing when absent.

---

### `apps/server/src/pages/securite.tsx` (restyle only)

**Analog:** itself. Keep `sections()` text byte-identical (lines 18-61) and the shared-constant import (line 5); delete `CSP`/`STYLE` (lines 7-10), render inside `Page` shell `app`, quote in a `Card` (still `<blockquote>`). Protected by `test/securite.test.ts` (checks `CONFIDENTIALITY_STATEMENT_FR`, "n'est pas affilié à Anthropic", `content-security-policy` contains `default-src 'none'`, nosniff, no-referrer). The new footer repeats the affiliation line; the test's `toContain` still passes.

---

### `apps/server/src/app.ts` (route, modify)

**Analog:** itself.

```typescript
export const app = new Hono<{ Bindings: AuthorizeBindings }>();
app.get("/securite", (c) => renderSecuritePage(c.env.PRODUCT_NAME));
app.get("/authorize", authorizeGet);
app.post("/authorize", authorizePost);
...
app.all("*", (c) => c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN }));
```
Add `/connexion*`, `/bienvenue`, `/installer`, `/appareils`, `/appareils/:grantId/retirer`, `/deconnexion`, `/api/auth/*` (public allow-list: only the Google callback and sign-out per RESEARCH architecture diagram). `GET /` (lines 33-39) becomes redirect to `/installer` (UI-SPEC D5): **this breaks `test/securite.test.ts` "GET /" (lines 87-96), which expects text/plain**; update that test in the same plan. 404 fallback: HTML `StatusPage` when `Accept` contains `text/html`, otherwise keep the plain-text body (also keep `/p/:file` lines 47-65 and `/spike/*` handlers untouched). Bindings type `AuthorizeBindings` (authorize.tsx line 18) is where `OAUTH_PROVIDER` is typed.

---

### `apps/server/src/log.ts` (modify)

**Analog:** itself. Rule from lines 6-7: "A later plan that adds a route adds its template here and in routeTemplate(), nowhere else."

- Add to `ROUTE_TEMPLATES` (lines 8-22) and `STATIC_TEMPLATES` (lines 90-100): `/connexion`, `/connexion/code`, `/connexion/email`, `/connexion/google`, `/bienvenue`, `/installer`, `/appareils`, `/deconnexion`, `/api/auth/*`.
- `/appareils/:grantId/retirer` goes in `PARAMETRISED_TEMPLATES` (lines 102-107) with a `^\/appareils\/[^/]+\/retirer$` regex, so grant ids never reach logs.
- Extend `event` enum (lines 27-33) with `auth_log`; add `authLevel` enum field; extend `decision` enum (line 75). Schema is `z.strictObject`: unknown fields yield `log_rejected`, so every new field must be declared. Never log e-mail, OTP or `next`.

---

### `apps/server/src/mcp/tools/whoami.ts` (tool, request-response)

**Analog:** `apps/server/src/mcp/tools/ping.ts` (whole file, lines 1-71)

```typescript
export interface PingDeps { props: SpikeProps; env: Pick<Env, "SPIKE_ACCOUNT_EMAIL">; meta: RequestMeta; }
export function registerPingTool(server: McpServer, deps: PingDeps): void {
  server.registerTool("ping", {
    title: "Ping",
    description: "...",
    outputSchema: PingOutputSchema,
    annotations: { title: "Ping", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async () => {
    const account = await resolveSpikeAccount(deps.env, deps.props.userId);
    if (!account) {
      return { isError: true, content: [{ type: "text" as const, text: "Compte inconnu : reconnectez ce Claude." }] };
    }
    ...
```
Copy exactly: `register<X>Tool(server, deps)` signature, annotations block (required by directory policy), "resolved at request time, grant stores opaque id only" comment, `isError` result for unknown account. Swap `resolveSpikeAccount` for `resolveAccount(deps.env.DB, deps.props.userId)`; text from UI-SPEC: « Ce Claude est relié au compte de {name} ({email}) sur {PRODUCT_NAME}. » (plain text, no Markdown/link/image). Register it in `mcp/server.ts` after line 32 (`registerPingTool(server, { props, env, meta })`). `ping.ts` itself: change `env` pick to `Pick<Env, "DB">` and `account.label` to the e-mail.

---

### `apps/server/src/mcp/handler.ts` (modify)

**Analog:** itself. Only these seams change:
- Line 16/30/201: `SpikePropsSchema` -> generalised props schema (keep `safeParse` and the `internalError()` fail-closed branch on lines 203-205).
- Optional D1 revocation guard (RESEARCH Pattern 6): after props parse, one D1 read joining `connector_grant.revoked_at`, parse `grantId` from `auth.token` (`{userId}:{grantId}:{secret}`; pin the format with a test). Return 401, not 200+`isError`. Map a D1 outage to 503 so the grant survives.
- Keep `finish()` metadata-only logging (lines 178-189) and `extra: { relay: { props, env, meta } }` (line 215).

---

### `apps/server/test/helpers/oauth-flow.ts` (test helper, modify)

**Analog:** itself. Additive where possible (the file header says plans 02-05 reuse it; Phase 1 suites depend on it).

- `startAuthorize` (lines 81-110): add optional `cookie` param sent as `Cookie` header on `SELF.fetch(url, { redirect: "manual" })`; it already collects `Set-Cookie` -> `cookie` (lines 97-100) and extracts `handle` via `/name="handle" value="([^"]*)"/` (line 101); add `/name="account_proof" value="([^"]*)"/` the same way.
- `submitConsent` (lines 119-147): replace `accessCode` (lines 124, 129) with `accountProof`; merge the session cookie with the consent binding cookie (`Cookie: args.cookie`, line 138). Keep `form.append("scope", ...)` lines 131-132.
- `connectAndGetToken` (lines 281-341) and `authorizeAndApprove` (368-399): default options change from `{ accessCode: "test-access-code-CANARY7F3A91" }` (lines 282-285, 389) to a `signInTestUser(email)` step using the in-memory outbox. Keep the return type `ConnectedSession` (lines 271-278) unchanged so tracer/conformance/image-probe/measure-text/log suites compile untouched. `securite.test.ts` line 108 calls `connectAndGetToken()` with no args: keep that working.
- Keep canary account `canary7f3a91@relay.invalid` as the test user (RESEARCH Pitfall 13 / A9).
- `captureConsole()` (lines 253-269) is the helper for every no-leak assertion; reuse for the OTP/e-mail canaries in `log.test.ts`.

---

### `apps/server/test/auth-*.test.ts`, `durability.test.ts`, `appareils.test.ts` (tests)

**Analog:** `apps/server/test/image-probe.test.ts` lines 1-36

```typescript
import { applyD1Migrations, type D1Migration, SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
declare global { namespace Cloudflare { interface Env { TEST_MIGRATIONS: D1Migration[]; } } }
beforeAll(async () => { await applyD1Migrations(env.DB, env.TEST_MIGRATIONS); });
beforeEach(() => { capture = captureConsole(); });
afterEach(() => { capture.restore(); });
```
Copy this scaffold per file (D1 and KV state is shared between tests of one file: use unique e-mails/IPs or `DELETE FROM rateLimit` in `beforeEach`, RESEARCH Pitfall 2). Fake-clock and revocation bodies: RESEARCH Code Examples 4 and 5 (`vi.useFakeTimers({ toFake: ["Date"] })`, `afterEach(() => vi.useRealTimers())`; `env.OAUTH_PROVIDER.revokeGrant`). Google offline test: Code Example 3 (`vi.spyOn(globalThis, "fetch")` answering only `https://oauth2.googleapis.com/token`). Schema contract test builds Better Auth with `validateSchema: true` after `applyD1Migrations`.

---

### `apps/server/test/ui-*.test.ts` (page contract tests)

**Analog:** `apps/server/test/securite.test.ts` lines 17-34 and 76-84

```typescript
function decodeEntities(html: string): string { return html.replaceAll("&#39;", "'")... }
async function getPage(path) {
  const response = await SELF.fetch(`${BASE}${path}`, { redirect: "manual" });
  const html = await response.text();
  return { response, html, text: decodeEntities(html) };
}
expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
```
Reuse `getPage` + `decodeEntities` (move to `test/helpers/` rather than copy a third time). Assertions per UI-SPEC: exact CSP string per page type, no `<style`, ` style=`, `<script`, no cross-origin `src`/`href`; `relay.css` has no color literal outside token blocks; contrast test parsing tokens. Brand test (securite.test.ts lines 98-123) must keep passing: `PRODUCT_NAME` and `resource_name` free of "claude|anthropic".

---

### `apps/server/wrangler.jsonc` and `vitest.config.ts` (config)

**Analog:** themselves.
- `wrangler.jsonc` `vars` (lines 13-18): remove `SPIKE_ACCOUNT_EMAIL` (and its `.invalid` comment); add `EMAIL_TRANSPORT`, `EMAIL_FROM`; add `"assets": { "directory": "./public", "binding": "ASSETS" }`. Keep `observability.enabled: false` with its PLAT-04 comment (lines 8-12), `global_fetch_strictly_public` (line 6), `OAUTH_KV` (lines 19-25), D1 `migrations_dir` (line 33).
- `vitest.config.ts` miniflare `bindings` (lines 14-18): drop `SPIKE_ACCESS_CODE`/`SPIKE_ACCOUNT_EMAIL`; add `BETTER_AUTH_SECRET` (>= 32 chars), `EMAIL_TRANSPORT: "test"`, keep `PUBLIC_BASE_URL` and `TEST_MIGRATIONS`. Secrets are not in `vars`: `.dev.vars.example` lists them; regenerate `worker-configuration.d.ts` with `pnpm --filter @relay/server run types`.

---

## Shared Patterns

### Metadata-only logging
**Source:** `apps/server/src/log.ts` lines 80-88 (`logEvent` whitelist; only module allowed to call `console`)
**Apply to:** every new handler, the Better Auth `logger.log`, the email sender (log "sent/failed" only), the token callback.
```typescript
export function logEvent(event: LogEvent): void {
  const parsed = LogEventSchema.safeParse(event);
  if (parsed.success) console.log(JSON.stringify(parsed.data));
  else console.log('{"event":"log_rejected"}');   // never echo the rejected payload
}
```

### Per-response page headers and escaping
**Source:** `apps/server/src/authorize.tsx` lines 112-120; hono/jsx auto-escapes interpolations (comment line 48). Never build HTML by string concatenation of user/client data.
**Apply to:** all `pages/*` and `ui/*`.

### Fail-closed config and opaque identifiers in KV
**Source:** `apps/server/src/spike/identity.ts` lines 25-34 (reject on missing/short secret), lines 19-23 and 42-49 (strict props, no personal data in global KV).
**Apply to:** `selectSender(env)` (unknown `EMAIL_TRANSPORT` throws), HMAC proof key, props schema, grant `metadata`.

### OAuth error handling at the HTTP edge
**Source:** `apps/server/src/authorize.tsx` lines 144-161 (`AuthorizationError` with `redirectTo` -> 302; without -> local 400; `CimdFetchError` -> 400; else rethrow). Keep the structure; change bodies to French `StatusPage`s and never echo `error.description`.

### Request-edge ordering (host/origin before work, 401/500 fail-closed)
**Source:** `apps/server/src/mcp/handler.ts` lines 191-205. New POST routes (`/connexion/*`, `/appareils/*/retirer`, `/deconnexion`) should check `Origin` equals `PUBLIC_BASE_URL` before any state change, in the same early-return style.

### Router-level wiring
**Source:** `apps/server/src/index.ts` lines 33-51 (single `fetch`, `getOAuthProvider(env).fetch(...)`, one `http_request` log with `routeTemplate(pathname)`). Do not add redirects (comment line 39). New routes plug into `app.ts` only; `index.ts` stays unchanged except possibly `ctx` pass-through.

### D1 access
**Source:** `apps/server/src/spike/image-probe.ts` lines 63-95: `db: D1Database` param, `prepare(...).bind(...)`, `?1` placeholders, `Date.now()` epoch ms, one statement per function. Use `db.batch([...])`, never `db.transaction()` (STACK.md).

## No Analog Found

| File | Role | Data Flow | Reason / source to use instead |
|---|---|---|---|
| `src/auth/internal.ts` (`callAuth`) | utility | request-response | No Better Auth code yet; RESEARCH Code Example 2 (forward all `Set-Cookie` via `getSetCookie()`, Pitfall 3) |
| `src/email/{sender,resend,dev-mailbox,test-outbox,templates}.ts` | service | request-response | No outbound HTTP or e-mail yet; RESEARCH "Standard Stack" (Resend via `fetch`, `POST https://api.resend.com/emails`), UI-SPEC "Sign-in e-mail" copy; interface + three implementations, selected by `env.EMAIL_TRANSPORT`, fail closed |
| `public/assets/relay.css`, fonts, `_headers`, `favicon.svg` | static | file-I/O | No static assets exist; UI-SPEC token block (verbatim), font vendoring table with SHA-256, `_headers` table |
| `src/ui/Icon.tsx` | component | transform | Lucide paths per UI-SPEC |
| `src/oauth/grants.ts` `tokenExchangeCallback` | service | event-driven | Only `onError` exists in `oauth.ts`; library docs (`docs/advanced-configuration.md`) and RESEARCH Pattern 6 |
| Google sign-in test double | test | request-response | RESEARCH Code Example 3 |

## Metadata

**Analog search scope:** `apps/server/{src,test,migrations,scripts}`, `packages/shared/src` (only `confidentiality.ts`, `measure.ts`, `spike-corpus.ts`, `index.ts`; nothing relevant to auth/UI beyond the `CONFIDENTIALITY_STATEMENT_FR` constant).
**Files read in full:** authorize.tsx, app.ts, oauth.ts, index.ts, log.ts, spike/identity.ts, spike/image-probe.ts, pages/securite.tsx, mcp/handler.ts, mcp/server.ts, mcp/tools/ping.ts, test/helpers/oauth-flow.ts, test/securite.test.ts, vitest.config.ts, wrangler.jsonc, migrations/0001; `test/image-probe.test.ts` lines 1-60.
**Not read (assumed same pattern, flagged):** `pages/sonde.tsx`, `test/tracer.flow.test.ts`, `test/oauth-conformance.test.ts`, `test/log.test.ts`, `scripts/smoke.ts`.
**Tracked-source gate:** `git ls-files apps packages` listed every analog above; no `.gsd/capabilities` mirror paths involved.
**Pattern extraction date:** 2026-11-30
