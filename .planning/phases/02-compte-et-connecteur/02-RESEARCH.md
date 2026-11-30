# Phase 2: Compte et connecteur - Research

**Researched:** 2026-11-30
**Domain:** passwordless account (Better Auth on Workers + D1) wired in front of the existing `@cloudflare/workers-oauth-provider` authorization server; guided install page; durable, revocable connector grants
**Confidence:** HIGH on the Better Auth / D1 / OAuth-provider wiring (every load-bearing claim below was executed in a scratch copy of the repo inside workerd, see "Verification method"); MEDIUM on Claude-side behaviour that cannot be exercised without a real Claude (refresh race, `private_key_jwt` path, step count)

## Verification method (read this first)

The scratch copy of the repo lives in the session scratchpad (`.../scratchpad/proj`, a copy of the workspace with `pnpm install --frozen-lockfile`, then `pnpm add --save-exact better-auth@1.7.28`). Nothing was changed in `/home/user/ExtensionChrome`: `git status --short` is empty. The Phase 1 suite ran 82/82 in the scratch copy before any change. Experiments were throw-away vitest files run with the project's own `vitest` 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (real workerd 1.20261123.1, D1/KV isolated). Results are quoted verbatim below and tagged `[VERIFIED: scratch workerd run]`.

<user_constraints>
## User Constraints (from CONTEXT.md)

No CONTEXT.md exists for this phase: the owner asked to proceed straight to code without `/gsd-discuss-phase`. The constraints below are therefore taken from the orchestrator brief, `.planning/STATE.md`, `.planning/phases/01-.../SKELETON.md` and `.claude/CLAUDE.md`. Treat them as locked.

### Locked Decisions
- Phase 2 must be fully buildable and verifiable locally (vitest in workerd + `wrangler dev` smoke) with NO Cloudflare account, NO real Google OAuth client, NO real Resend key and NO real Claude. Every external dependency is injectable or mockable. Owner-provided deploy-time items are listed explicitly (section "Deploy-time owner setup").
- OAuth grant props stay strictly `{ userId, authorizedAt }` (Phase 1 `SpikePropsSchema`, generalised in this phase). `OAUTH_KV` is global (cannot be restricted to the EU, PLAT-04): NO personal data in KV. The display identity is resolved per request from the EU D1 store (the `resolveSpikeAccount(env, userId)` seam becomes a D1 read).
- Logs are metadata-only through `apps/server/src/log.ts` (`ROUTE_TEMPLATES` enum). No `console.*` anywhere else (the OAuth library's own `console.warn("CIMD fetch failed")` is the one known exception). Observability stays disabled (`observability.enabled: false`).
- `PUBLIC_BASE_URL` comes from configuration; no host is ever hardcoded.
- The Phase 1 `/authorize` page (fixed placeholder account + `SPIKE_ACCESS_CODE`) is replaced by real accounts.
- Claude-compat findings from plan 01-03 hold: refresh-token rotation is lazy (the old refresh token keeps working until its replacement is used), loopback variable ports work, PKCE refusals are `302` to the callback with `error=invalid_request`.
- (CLAUDE.md) Security: contacts validated only, preview before reading, content labelled untrusted, zero automatic action. Official channel only (remote MCP + non-intrusive extension). Name: avoid "Claude" in the commercial name (applies to the Google consent-screen app name and e-mail sender name too). UX: usable by a non-technical person without terminal or GitHub.
- (CLAUDE.md) `/gsd-*` workflow enforcement: no direct repo edits outside a GSD workflow.

### Claude's Discretion
Everything not listed above, notably: OTP-vs-magic-link choice, Drizzle-or-not, grant-mirror table design, session and refresh lifetimes, pages' markup, test-seam design. Recommendations are made below.

### Deferred Ideas (OUT OF SCOPE)
Contacts, briefs, inbox, Vault encryption, credits ledger, e-mail notifications (phases 3-5); untrusted-content envelope, egress confirmation, send caps (phase 4); magic-link invitations (phase 6); Chrome extension, web SPA, file pipeline, Stripe, MCP Apps, directory listing (milestone 2); persisted logs; "remember consent" cookie skipping the consent screen (AUTH-03 wants the screen shown).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUTH-01 | Create an account without a password (Google or e-mail code/link) | Better Auth 1.7.28 `emailOTP` + `socialProviders.google`, native D1 binding, server-rendered forms that call `auth.handler()` internally (keeps rate limit + Origin check); Google path testable through a `globalThis.fetch` spy on `https://oauth2.googleapis.com/token`; e-mail via an `EmailSender` interface with Resend / dev-mailbox / in-memory test doubles |
| AUTH-02 | Guided install page (official prefill link, screenshots, honest step count) | Official link format quoted from claude.com docs; Claude Code command; step list as data so the count is computed; screenshots dropped into `public/installer/` and detected at render time through the `ASSETS` binding (verified in vitest) |
| AUTH-03 | Consent screen naming the account in plain words | `/authorize` rewrite: `parseAuthRequest` -> session check (redirect to `/connexion` with an allow-listed `next`) -> `describeConsent` + `beginConsent` -> consent page naming display name + e-mail; HMAC account-proof field closes the switch-account-between-GET-and-POST race; `whoami` tool resolves the account from D1 at call time |
| AUTH-04 | Connection persists >= 24 h and across restarts | Library defaults (`accessTokenTTL` 3 600 s, `refreshTokenTTL` 30 days) plus recommended `refreshTokenIdleTTL`; deterministic "25 hours later" test with `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` (verified); `/mcp` never depends on the Better Auth web session |
| AUTH-05 | List connected Claudes and revoke one | `listUserGrants` + `revokeGrant` (verified: access token `401` immediately, refresh `invalid_grant "Grant not found"`, sibling grant untouched); label from grant `metadata`; optional D1 mirror for last-seen and a strongly consistent revocation guard |
</phase_requirements>

## Summary

Better Auth 1.7.28 runs unchanged inside workerd with the D1 binding passed straight in (`database: env.DB`): its Kysely adapter detects a D1 object by `batch` + `exec` + `prepare` and disables transactions itself. No Drizzle is needed (this deviates from STACK.md, which assumed a Drizzle adapter). A fresh Better Auth instance per request works. The `emailOTP` plugin (6-digit code, hashed at rest, 3 attempts, D1-backed rate limit) is the right sign-in method: Better Auth's `magicLink` verification is a `GET` that consumes the token atomically on first hit, so mail scanners burn it (PITFALLS P10). Google sign-in is fully testable offline because Better Auth only *decodes* the id_token returned by the token endpoint, so a `fetch` spy on `https://oauth2.googleapis.com/token` is enough.

Three non-obvious facts drive the plan. (1) Better Auth validates its schema against the database on every instance creation: about 11 D1 queries per request in the experiment, 0 with `advanced.database.validateSchema: false`. Production must disable it; one dedicated contract test keeps it enabled so the hand-written migration cannot drift. (2) Direct `auth.api.*` calls bypass Better Auth's rate limiter (6 sends in a row all returned 200), while `auth.handler(request)` limits at the 4th call (429). Server-rendered forms must therefore call `auth.handler()` with a synthesised internal `Request`, not `auth.api`. (3) The library's `revokeGrant` deletes the token records, so a revoked access token is `401` at once and the refresh token is `invalid_grant`; in production KV propagation can add "up to 60 seconds or more" at other edge locations, which a D1-side guard closes.

All five requirements are buildable and verifiable locally. The one mechanical cost to budget: every existing suite goes through `connectAndGetToken()`, which today posts `SPIKE_ACCESS_CODE`; the helper must become a real e-mail-code sign-in against the in-memory test mailbox.

**Primary recommendation:** Use `better-auth@1.7.28` with `emailOTP` (+ optional Google), D1 binding direct, `validateSchema: false` in production, forms that call `auth.handler()` internally; rewrite `/authorize` to require a Better Auth session and show an account-naming consent page protected by the library's handle/cookie binding plus an HMAC account-proof; keep OAuth props `{ userId, authorizedAt }`; add a `whoami` tool; list/revoke with `listUserGrants`/`revokeGrant`; prove AUTH-04 with a fake-clock test.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| E-mail code / Google sign-in, sessions | API / Backend (Worker, Better Auth) | Database (D1 `user`, `session`, `account`, `verification`, `rateLimit`) | Credentials, OTP verification and cookies must be server-side; D1 is EU-jurisdiction |
| Login / consent / install / account pages | Frontend Server (SSR, `hono/jsx`) | — | No SPA in milestone 1; strict CSP, no client JS needed (plain HTML forms) |
| OAuth authorization server (CIMD/DCR, PKCE, tokens, rotation) | API / Backend (`workers-oauth-provider`) | KV (`OAUTH_KV`, opaque grants only) | Library owns it; KV is global, holds no personal datum |
| Display identity (name, e-mail) for consent and `whoami` | Database (D1) | API / Backend | Resolved per request from D1, never from props or KV |
| Connected-Claude list and revoke | API / Backend (`listUserGrants`, `revokeGrant`) | Database (optional `connector_grant` mirror) | Grants live in KV (library); D1 mirror gives last-seen and a strongly consistent guard |
| Outbound e-mail (sign-in code) | API / Backend (`EmailSender` seam) | External (Resend) | Provider behind an interface so tests/dev never need a key |
| Install page screenshots | CDN / Static (Workers static assets, `ASSETS`) | Frontend Server (existence check at render) | Drop-in files, no code change |
| Rate limiting of sign-in endpoints | API / Backend (Better Auth, D1 storage) | — | `memory` storage is per-isolate and useless on Workers |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `better-auth` | 1.7.28 (published 2026-11-24; 1.7.29 exists, 2026-11-28, not used: pinned per STACK.md and all `@better-auth/*` peers are 1.7.28) | Identity: `emailOTP`, Google, sessions, D1 via built-in Kysely | `[VERIFIED: scratch workerd run]` works in workerd + D1, TS 7.0.2 typechecks it, installs under the repo's `minimumReleaseAge: 1440` with no exclusion; bundle `Total Upload: 3303.89 KiB / gzip: 591.06 KiB` (`wrangler deploy --dry-run`), far under the Workers size limits |
| `@cloudflare/workers-oauth-provider` | 1.4.0 (already installed) | OAuth 2.1 AS for Claude; grant listing and revocation | Phase 1 decision; `listUserGrants`, `revokeGrant`, `tokenExchangeCallback`, `refreshTokenIdleTTL` all present in 1.4.0 `[VERIFIED: dist/oauth-provider.d.ts + docs/advanced-configuration.md read this session]` |
| `hono` 4.13.23, `zod` 4.6.7, `@modelcontextprotocol/server` 2.4.0 | already installed | Routing, JSX pages, validation, MCP | unchanged from Phase 1 |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `kysely` | 0.29.9 (transitive of `better-auth`) | Used internally by Better Auth's D1 dialect | Do not import it directly in app code |
| (none new) | — | Resend is called with `fetch` (`POST https://api.resend.com/emails`) | One endpoint, one function; the `resend` SDK and `react-email` (STACK.md) add React for a single plain-text/HTML OTP mail. Revisit in phase 3 when notification templates arrive |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Better Auth D1 binding (Kysely, built in) | `drizzle-orm` 0.45.4 + `drizzle-kit` 0.31.11 (STACK.md, SKELETON.md "decided in phase 2") | Not needed: BA wraps D1 natively, Phase 1 already uses raw SQL migrations, phase 2 app queries are a handful of prepared statements. Skipping removes two dependencies and a schema-generation pipeline. Revisit only if phases 3-5 want a typed query layer; `db.batch()` credit debits (phase 3) are as easy raw |
| `emailOTP` | `magicLink` plugin | `GET /magic-link/verify` consumes the token atomically on first call `[VERIFIED: source, better-auth/dist/plugins/magic-link/index.mjs: method "GET", consumeVerificationValue]` -> scanner prefetch burns it. Use only later, behind a button page, if wanted |
| Fetch-based Resend sender | `resend` SDK 6.40.1 + `react-email` 6.11.17 | SDK/React only pay off once several templates exist (phase 3+) |
| `workers-oauth-provider` + Better Auth | Better Auth `@better-auth/mcp` + `cimd` as AS | Phase 1 spike result did not trigger the fallback; conformance suite (19 tests) is green |

**Installation:**
```bash
pnpm --filter @relay/server add --save-exact better-auth@1.7.28
pnpm --filter @relay/server run types      # regenerate worker-configuration.d.ts after adding vars/secrets/assets
```
**Version verification:** `npm view better-auth version` -> `1.7.29` (latest, 2026-11-28); `npm view better-auth@1.7.28 time` -> `2026-11-24T15:16:40.837Z`; `drizzle-orm` latest 0.45.4, `drizzle-kit` 0.31.11 (not installed). `npm view better-auth@1.7.28 scripts` shows no `postinstall`.

## Package Legitimacy Audit

Command run: `node .claude/gsd-core/bin/gsd-tools.cjs query package-legitimacy check --ecosystem npm better-auth drizzle-orm drizzle-kit kysely kysely-d1 @better-auth/cli`

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| better-auth | npm | latest published 2026-11-28 (1.7.29); pinned 1.7.28 is 6 days old; project is multi-year | 19 010 552 / wk | github.com/better-auth/better-auth | SUS (`too-new`) | Flagged - planner adds a `checkpoint:human-verify` before the install task. No postinstall, MIT, already named in STACK.md (owner-reviewed) |
| kysely (transitive) | npm | 0.29.9 published 2026-11-12 | 29 980 409 / wk | github.com/kysely-org/kysely | SUS (`too-new`) | Transitive of better-auth; covered by the same checkpoint; not a direct dependency |
| drizzle-orm / drizzle-kit | npm | 2026-10-08 / 2026-09-21 | 45 M / 38 M per wk | drizzle-team/drizzle-orm | OK | Not installed (not recommended in this phase) |
| @better-auth/cli | npm | 1.4.21 (2026-08-19) | — | — | SUS | Not needed: the schema is generated once with `getMigrations()` (see "Code Examples") |

**Packages removed due to SLOP verdict:** none.
**Packages flagged as suspicious [SUS]:** `better-auth`, `kysely` (transitive) - the planner inserts one `checkpoint:human-verify` before the install task; the owner has already named `better-auth` in the project research.

## Architecture Patterns

### System Architecture Diagram

```
 Claude (hosted: claude.ai web/Desktop/mobile)            Claude Code (loopback)
        |  GET /authorize?client_id&redirect_uri&code_challenge&state&resource   (top-level nav)
        v
 +-------------------------------------------------------------- one Worker -----------+
 | index.ts -> OAuthProvider (defaultHandler = Hono app)                                |
 |                                                                                      |
 |  GET /authorize ──► parseAuthRequest ─ error ─► 302 to client (with redirectUri)     |
 |        |                                         or local 400 page (no redirectUri)  |
 |        ├─ no Better Auth session ──► 302 /connexion?next=/authorize?<same query>      |
 |        └─ session ok ──► describeConsent ─► beginConsent ─► consent page             |
 |                           (names "Nom <e-mail>", client, redirect host, HMAC proof)  |
 |  POST /authorize ─► Origin check ─► session ─► verify HMAC proof ─► approveConsent   |
 |        ─► completeAuthorization({userId, props:{userId,authorizedAt}, metadata})     |
 |        ─► 302 to client callback ?code=userId:grantId:secret                         |
 |                                                                                      |
 |  /connexion (page) ─► POST /connexion/email ─┐   internal Request                    |
 |  /connexion/code  ◄─ POST /connexion/code ───┼─► auth.handler(/api/auth/...)         |
 |  GET /connexion/google ──────────────────────┘   (rate limit + Origin check + D1)    |
 |  GET /api/auth/callback/google  (public allow-list: this + POST /api/auth/sign-out)  |
 |        EmailSender ──► Resend | dev mailbox (D1, localhost only) | test outbox        |
 |                                                                                      |
 |  /installer (public) ─► prefill link + steps (+ ASSETS HEAD check for screenshots)   |
 |  /compte (session) ─► listUserGrants + D1 mirror ─► POST revoke ─► revokeGrant       |
 |                                                                                      |
 |  /token (library) ─► tokenExchangeCallback ─► D1 connector_grant (insert / last_seen)|
 |  /mcp  (library validates bearer) ─► mcpApiHandler ─► props strict ─► D1 account +   |
 |        grant guard ─► tools: ping, whoami, measure_text, markdown_image_probe        |
 +--------------------------------------------------------------------------------------+
   D1 (EU): user session account verification rateLimit connector_grant image_probe
   KV (global): grant:<userId>:<grantId>  token:<userId>:<grantId>:<hash>  client:<id>   (opaque only)
```

### Recommended Project Structure
```
apps/server/
├── migrations/
│   ├── 0001_image_probe.sql            # exists
│   ├── 0002_auth.sql                   # Better Auth tables, generated once (verbatim SQL below)
│   └── 0003_connector_grant.sql        # optional mirror: last_seen + revocation guard
├── public/installer/                   # drop etape-1.png ... here later; no code change
├── src/
│   ├── auth/
│   │   ├── create-auth.ts              # per-request betterAuth() factory (all options in one place)
│   │   ├── internal.ts                 # callAuth(env, ctx, path, init): builds internal Request -> auth.handler
│   │   ├── session.ts                  # getSessionUser(c) via auth.api.getSession (read-only is fine)
│   │   ├── next-url.ts                 # allow-listed `next` validation (open-redirect guard)
│   │   └── account.ts                  # resolveAccount(env.DB, userId) replaces resolveSpikeAccount
│   ├── email/
│   │   ├── sender.ts                   # interface EmailSender + selectSender(env) (fail closed)
│   │   ├── resend.ts  dev-mailbox.ts  test-outbox.ts
│   │   └── templates.ts                # French OTP mail (text + html strings)
│   ├── oauth/                          # (oauth.ts stays) grants.ts: label/metadata/mirror helpers, token callback
│   ├── pages/  connexion.tsx  installer.tsx  compte.tsx  bienvenue.tsx  (+ layout/headers helper)
│   ├── authorize.tsx                   # rewritten consent flow
│   └── mcp/tools/whoami.ts  (ping.ts updated)
├── test/  helpers/oauth-flow.ts (signInTestUser, connectAndGetToken rewritten)  auth-*.test.ts  durability.test.ts ...
└── scripts/smoke.ts smoke-local.sh     # sign-in step replaces SPIKE_ACCESS_CODE
```

### Pattern 1: Per-request Better Auth instance, D1 binding direct
**What:** `betterAuth({ database: env.DB, ... })` created inside the request (bindings exist only per request). **When:** every handler that needs sessions.
**Example:** see "Code Examples" 1. Verified: three consecutive instances in one test (send, sign-in, getSession) share state through D1 only.

### Pattern 2: HTML forms -> internal `auth.handler()`
**What:** Pages are plain forms posting `application/x-www-form-urlencoded` to our routes (`/connexion/email`, `/connexion/code`); the route builds a JSON `Request` to `/api/auth/...` with `Origin: PUBLIC_BASE_URL` and `CF-Connecting-IP` copied from the incoming request, calls `auth.handler(req)`, and re-emits the response (status mapping + **every** `Set-Cookie`). **Why:** `auth.api.*` skips the rate limiter and path-based rules `[VERIFIED: scratch workerd run: direct 6x200 vs handler 200,200,200,429,429]`; the handler path also applies the Origin check (`https://evil.example` -> `403 INVALID_ORIGIN`). No client JS means the strict CSP of the Phase 1 pages is kept.

### Pattern 3: `/authorize` as session-gated consent (re-parse, do not seal)
**What:** On `GET /authorize` without a session, redirect to `/connexion?next=<"/authorize" + original query>`; after sign-in the browser returns to the same URL and `parseAuthRequest` re-validates everything. **Why no sealed cookie / KV handle:** nothing in the carried query is trusted: the library re-validates client, exact redirect URI and PKCE from scratch; tampering only yields an authorize URL an attacker could already craft; consent still names client + redirect host. `next` itself is allow-listed (Pitfall 6). The consent `handle` and its `__Host-` binding cookie are created only **after** authentication, so a pre-login handle never exists.

### Pattern 4: Account-proof field on the consent form
**What:** hidden `account_proof = base64url(HMAC-SHA256(key, handle + ":" + userId))`; POST recomputes it from the *current* session user and refuses on mismatch (before `approveConsent`, which consumes the handle). **Why:** the page said "Compte : A"; if the browser session changed to B in another tab, the click must not grant B. Key = a sub-key derived from `BETTER_AUTH_SECRET` (e.g. HMAC of a fixed label) so no new secret is required.

### Pattern 5: Grant labelling without personal data in KV
`completeAuthorization({ metadata: { v: 1, client: <clientName <= 64 chars>, domain?: <clientDomain>, surface: "hosted" | "local" } })`. `surface` = `describeConsent().redirectIsLoopback ? "local" : "hosted"`. Metadata is stored unencrypted in KV (library docs: "Grant `userId` and `metadata` are not encrypted") but contains only client-supplied names and a class: no e-mail, no name. Props stay `{ userId, authorizedAt }`.

### Pattern 6: D1 mirror driven by `tokenExchangeCallback` (optional but recommended)
The callback receives `grantType`, `userId`, `grantId`, `props`, `env`. On `authorization_code`: `INSERT OR IGNORE INTO connector_grant`. On `refresh_token`: `UPDATE ... SET last_seen_at`, refuse (`OAuthError("invalid_grant")`, which makes the library revoke the grant) when the row is `revoked_at IS NOT NULL` or `now - props.authorizedAt` exceeds the absolute cap; map D1 outage to `OAuthError("temporarily_unavailable", { statusCode: 503 })` so the grant survives. `last_seen_at` therefore means "last token refresh" (<= access TTL granularity), costs zero writes per MCP call, and uses `props.authorizedAt` for its natural purpose. The `/mcp` handler already needs a D1 read per request to resolve the account; the same query can join `connector_grant.revoked_at` for a strongly consistent revocation guard (grantId parsed from `ctx.auth.token`, format `{userId}:{grantId}:{random-secret}` per the library's own type comment; pin the format with a test).

### Anti-Patterns to Avoid
- **`auth.api.sendVerificationOTP` / `signInEmailOTP` from route handlers** - bypasses rate limiting.
- **Leaving Better Auth schema validation on in production** - ~11 extra D1 queries per instance.
- **`rateLimit` left at defaults** - disabled outside production mode, and `memory` storage is per isolate. Set `enabled: true, storage: "database"`.
- **Redirecting to a client-supplied `next`/`callbackURL` unchecked** - allow-list only.
- **Storing Google tokens** - Better Auth stores `accessToken/refreshToken/idToken` in `account` in plain text by default; the app never calls Google again.
- **A "remember consent" cookie** - AUTH-03 wants the screen each time; it also hides the account-naming.
- **Reading identity from `props`** - props are `{ userId, authorizedAt }` only.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| OTP generation, hashing, attempt counting, expiry | own code table | `emailOTP({ storeOTP: "hashed", allowedAttempts: 3, expiresIn: 600 })` | Atomic consume-and-restore logic (`atomicVerifyOTP`) handles races; lockout verified: 3 wrong -> `403 TOO_MANY_ATTEMPTS`, then even the right code is `400 INVALID_OTP` |
| Sessions, cookies | own session table/cookie | Better Auth (`__Secure-better-auth.session_token`, HttpOnly, Secure, SameSite=Lax) | Verified attributes below |
| Google OIDC | own code exchange | `socialProviders.google` | PKCE + state cookie + account linking handled |
| Rate limiting of sign-in | own counters | Better Auth `rateLimit` (D1) | Per-IP+path rows in `rateLimit`; 3 per 60 s |
| OAuth consent safety (handle, binding cookie, no framing, single use) | own CSRF token | `beginConsent` / `approveConsent` / `denyConsent` | `__Host-` cookie + `frame-ancestors 'none'` + `X-Frame-Options: DENY` built in |
| Grant listing, revocation | KV scans | `listUserGrants`, `revokeGrant` | Revocation deletes `token:<userId>:<grantId>:*` and the grant `[VERIFIED: dist/oauth-provider.js revokeGrant + scratch run]` |
| Refresh rotation, token TTL | custom token endpoint | library options | Do not touch `/token` |
| HMAC for the account-proof | custom crypto | WebCrypto `crypto.subtle` HMAC-SHA256 (already used in `spike/identity.ts` for SHA-256 + `timingSafeEqual`) | no new dependency |

**Key insight:** the risk in this phase is wiring (cookies, redirects, rate limit path, schema drift), not algorithms. Each wiring risk below has a test that fails when it regresses.

## Runtime State Inventory

Not a rename/refactor phase, but the spike identity is being replaced. Answered explicitly:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Local-only `.wrangler/state` KV/D1 from Phase 1 tests/smoke may hold spike grants with `userId` `spike_...`; nothing is deployed (plan 01-07 not run) | None for production. Props schema change invalidates those local grants: delete `apps/server/.wrangler/state` once, document it |
| Live service config | None - no Cloudflare account, no Google client, no Resend account yet | None (see "Deploy-time owner setup") |
| OS-registered state | None | None |
| Secrets / env vars | `SPIKE_ACCESS_CODE` (secret), `SPIKE_ACCOUNT_EMAIL` (var in `wrangler.jsonc`), `.dev.vars` copies, vitest bindings in `vitest.config.ts` | Remove after the rewrite; add `BETTER_AUTH_SECRET`, `EMAIL_TRANSPORT`, `EMAIL_FROM`, `RESEND_API_KEY`, optional `GOOGLE_CLIENT_ID/SECRET`; regenerate `worker-configuration.d.ts`. **Plan 01-07 (unexecuted) and `scripts/smoke.ts` still reference `SPIKE_ACCESS_CODE`** - update before the deploy plan runs (Open Question 1) |
| Build artifacts | `worker-configuration.d.ts` is generated | `pnpm --filter @relay/server run types` after config changes |

## Common Pitfalls

### Pitfall 1: Schema validation turns every auth request into ~11 D1 queries
**What goes wrong:** per-request `betterAuth()` runs `sqlite_master` + `pragma_table_info` checks each time. **Evidence:** `getSession` x3 with validation on: 33 queries (11 per call, first being `select "name", "type" from "sqlite_master"...`); with `advanced.database.validateSchema: false`: 0. `[VERIFIED: scratch workerd run]`. **Avoid:** `validateSchema: false` in `createAuth` (production + normal tests); one contract test (`auth-schema.test.ts`) builds an instance with validation **on** after applying migrations: it fails with `Database schema mismatch ... Missing tables rateLimit` style errors (observed) when `0002_auth.sql` drifts from what Better Auth expects after an upgrade. **Warning sign:** slow `/connexion`.

### Pitfall 2: Rate limiting silently absent or bypassed
Default is "enabled only in production" and `memory`. Set `rateLimit: { enabled: true, storage: "database" }` (needs the `rateLimit` table) and `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]`. Direct `auth.api.*` bypasses it. Observed key: `203.0.113.77|/email-otp/send-verification-otp`, `count 3`, 4th call `429`. Without any IP header the limiter still limited (shared bucket), so tests must use distinct `CF-Connecting-IP` values or clear the `rateLimit` table: **storage is shared between tests of one file** (`[VERIFIED: scratch workerd run]`: a KV key and a D1 row written in test A were visible in test B), so unique e-mails/IPs or `DELETE FROM` in `beforeEach`.

### Pitfall 3: Lost `Set-Cookie` headers
A response built from `auth.handler()` carries several `Set-Cookie` lines (state clear + session). Copy them with `headers.append("Set-Cookie", c)` for each of `res.headers.getSetCookie()`; `new Response(body, { headers: { "Set-Cookie": ... } })` keeps only one. Test: after OTP sign-in the next request with the forwarded cookie is a valid session.

### Pitfall 4: Open redirect through `next`
Accept only values matching `^/(authorize\?|compte$|installer$|bienvenue$)` (extend by allow-list, never by pattern widening), reject any `//`, `\`, `%2f%2f`, CR/LF, length > 2 048, and rebuild the redirect from the validated string. Better Auth's `callbackURL`/`errorCallbackURL` accept relative paths (`/authorize?client_id=x&state=y` returned as a relative `Location`, verified) and reject untrusted origins, but our own `/connexion/code` redirect is ours to guard.

### Pitfall 5: Switching accounts between consent GET and POST
See Pattern 4. Also require `session.user.emailVerified === true` at consent (OTP and Google sign-ins both produce verified users; defence in depth for "verified e-mail ownership before any inbox is bound", PITFALLS P8).

### Pitfall 6: Unverified Google e-mail, stored Google tokens, avatar
Verified fixes: `user.validateUserInfo` returning `{ error: "email_not_verified" }` for `source.oauth.providerId === "google"` when `profile.email_verified !== true` -> redirect to `errorCallbackURL` with `error=email_not_verified`, no user row created. `databaseHooks.account.create.before` returning the account with `accessToken/refreshToken/idToken: null` -> `account` row has nulls `[VERIFIED: scratch workerd run]`. `mapProfileToUser: () => ({ image: null })`, `includeGrantedScopes: false`. Implicit linking: a Google sign-in with the same verified e-mail as an OTP account reaches the same user (verified: `count(*) from user` stayed 1) - desired, and the default `requireLocalEmailVerified: true` blocks pre-registration takeover.

### Pitfall 7: KV propagation vs "revoked immediately"
`[CITED: developers.cloudflare.com/kv/concepts/how-kv-works/]` "Changes may take up to 60 seconds or more to be visible in other global network locations." and the page says immediate visibility in the writing location is "not guaranteed". Local/test behaviour is immediate (verified); production worst case is ~60 s+ at other POPs. Honest wording on the account page ("coupée en quelques instants"), plus the D1 guard (Pattern 6) makes the cut-off immediate for `/mcp` and refresh. `listUserGrants` is a KV `list()` and may lag too; hide D1-revoked ids from the page.

### Pitfall 8: Refresh race on a shared grant (cannot be tested locally)
KV is not atomic: two simultaneous refreshes presenting the same current token each write a new grant record; the last write wins and the loser's refresh token is neither current nor previous -> its next refresh is `invalid_grant` -> reconnect prompt. Claude "refreshes tokens reactively on a `401` response, and proactively up to five minutes before the stored expiry" `[CITED: claude.com/docs/connectors/building/authentication]`. Hosted surfaces share one connection, so exposure is low, but PITFALLS P8 flags it. Mitigation here: none beyond the library's lazy-rotation grace; measure in the end-of-phase real-account check (24 h on web, Desktop, mobile, Claude Code) and consider `accessTokenTTL` 3 600 s (fewer refreshes than Phase 1's 900 s).

### Pitfall 9: Duplicate grants after reconnecting
`completeAuthorization` revokes the user's earlier grant for the same client+resource by default, **except** CIMD clients where it defaults to `false` (shared client_id across devices) `[CITED: docs/authorization-server.md]`. Claude uses CIMD against us (we advertise it), so a user who removes and re-adds the connector sees two "Claude" rows. Accepted behaviour: label includes created date, last seen, surface; user revokes the stale one. Do **not** pass `revokeExistingGrants: true` (would sign out the user's other installations, e.g. Claude Code vs web, or two Claude accounts linked to one Relay account).

### Pitfall 10: Sign-in e-mail failures are invisible if sent in the background
`runInBackgroundOrAwait` + `waitUntil` swallows Resend errors and the user waits for a code that never arrives. For `type: "sign-in"` (sign-up allowed) the plugin always sends, so awaiting leaks no existence timing. Leave `advanced.backgroundTasks` unset (await), map a thrown sender error to a friendly page ("Nous n'avons pas pu envoyer l'e-mail. Réessayez dans un instant."), never echo the provider message. Only `type === "sign-in"` is allowed; throw for other types.

### Pitfall 11: Better Auth logs to the console
Its logger prints e.g. `ERROR [Better Auth]: Invalid origin: https://evil.example` (seen in test output). Configure `logger: { log: (level) => logEvent({ event: "auth_log", ... }) }` with the level only (add the event/field to `LogEventSchema`; messages may carry e-mails). The log tests with canary strings must also cover the canary e-mail and OTP.

### Pitfall 12: Resend free tier = 100 mails/day (STACK.md, single source)
One mail per login attempt; a viral loop or brute-force of "send code" hits the cap and blocks every login. The D1 rate limit (3/min/IP) helps; add an owner note: paid tier before public launch. `[ASSUMED]` figure (STACK.md `LOW`, not re-verified).

### Pitfall 13: Test-suite fallout
`connectAndGetToken`, `startAuthorize`, `submitConsent`, `authorizeAndApprove` (all in `test/helpers/oauth-flow.ts`) post `access_code`; tracer, conformance (19), image-probe, measure-text and log suites depend on them. Rewrite the helpers once (additive where possible): `signInTestUser(email)` -> session cookie via the in-memory outbox; `startAuthorize` sends `Cookie: <session>`; `submitConsent` posts `handle`, `decision`, `account_proof`, scopes. Keep the canary account `canary7f3a91@relay.invalid` as the test user's e-mail so existing `ACCOUNT` assertions survive (a valid-syntax address; confirm Better Auth accepts `.invalid` in the first test).

## Code Examples

### 1. Per-request factory (every option exercised in the scratch runs except where marked)
```ts
// apps/server/src/auth/create-auth.ts  (shape verified; adapt names)
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";

export function createAuth(env: Env, mailer: EmailSender) {
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        includeGrantedScopes: false,
        mapProfileToUser: () => ({ image: null }),
      } }
    : {};
  return betterAuth({
    database: env.DB,                       // D1 binding detected by batch+exec+prepare
    baseURL: base,
    secret: env.BETTER_AUTH_SECRET,         // >= 32 random chars (secret)
    trustedOrigins: [base],
    emailAndPassword: { enabled: false },
    socialProviders: google,
    plugins: [emailOTP({
      otpLength: 6,                          // default 6
      expiresIn: 600,                        // default 300
      allowedAttempts: 3,                    // default 3
      storeOTP: "hashed",                    // default "plain"
      async sendVerificationOTP({ email, otp, type }) {
        if (type !== "sign-in") throw new Error("unsupported_otp_type");
        await mailer.send(buildOtpMail(env.PRODUCT_NAME, email, otp));
      },
    })],
    user: { validateUserInfo: ({ source }) => {
      if (source.oauth?.providerId === "google" && source.oauth.profile?.email_verified !== true)
        return { error: "email_not_verified", errorDescription: "E-mail Google non vérifié" };
    } },
    databaseHooks: { account: { create: { before: async (a) =>
      ({ data: { ...a, accessToken: null, refreshToken: null, idToken: null } }) } } },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },   // [ASSUMED] 30 d (default verified: 7 d)
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { validateSchema: false },   // production; the contract test builds one with true
    },
    logger: { log: (level) => logEvent({ event: "auth_log", authLevel: level }) },
    telemetry: { enabled: false },           // already the default
  });
}
```

### 2. Internal call that keeps rate limit + Origin check (pattern 2)
```ts
// Source: scratch experiment; handler path returned 429 on the 4th call, direct api never did.
export async function callAuth(env: Env, auth: ReturnType<typeof createAuth>, req: Request,
                               path: string, body: unknown): Promise<Response> {
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  const headers = new Headers({ "content-type": "application/json", origin: base });
  const ip = req.headers.get("cf-connecting-ip");
  if (ip) headers.set("cf-connecting-ip", ip);
  const cookie = req.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  return auth.handler(new Request(`${base}/api/auth${path}`, {
    method: "POST", headers, body: JSON.stringify(body) }));
}
// forward: for (const c of res.headers.getSetCookie()) out.headers.append("Set-Cookie", c);
```
Error mapping seen on the wire: `400 {"code":"INVALID_OTP"}`, `403 {"code":"TOO_MANY_ATTEMPTS"}`, `429` (rate limit), `403 {"code":"INVALID_ORIGIN"}`; map to French messages, never show raw codes.

### 3. Google sign-in start (HTML-only) and offline test
```ts
// GET /connexion/google?next=...  (next validated)
const r = await callAuth(env, auth, c.req.raw, "/sign-in/social",
  { provider: "google", callbackURL: next, errorCallbackURL: "/connexion?erreur=google" });
const { url } = await r.json();                   // https://accounts.google.com/o/oauth2/v2/auth?... + state cookie
// 302 to `url`, forwarding Set-Cookie  (cookie: __Secure-better-auth.state=...; Max-Age=300; ... on https)

// Test (verified): spy on fetch, answer ONLY the token URL with an unsigned id_token
vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === "https://oauth2.googleapis.com/token") {
    const idToken = `${b64({alg:"none"})}.${b64({ sub:"g-123", email:"Erin@Example.com",
      email_verified:true, name:"Erin Test", picture:"https://x/y.png" })}.sig`;
    return new Response(JSON.stringify({ access_token:"at", refresh_token:"rt", id_token:idToken,
      expires_in:3600, token_type:"Bearer" }), { headers:{ "content-type":"application/json" } });
  }
  return original(input, init);
});
// callback: GET /api/auth/callback/google?code=abc&state=<state> with the state cookie
//   -> 302 Location: <callbackURL>, Set-Cookie: state cleared + __Secure-better-auth.session_token
```
The callback path only `decodeJwt`s the id_token (`getUserInfo` in `@better-auth/core` google provider, read this session), so no JWKS fetch is needed offline.

### 4. AUTH-04 deterministic time travel (verified)
```ts
const s = await connectAndGetToken();
const now = Date.now();
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(now + 25 * 3600 * 1000);
(await mcpRpc(s.accessToken, ping(), { protocolVersion: "2025-06-18" })).status;   // 401 (token_expired)
const r = await refreshTokens({ clientId: s.clientId, refreshToken: s.refreshToken }); // 200
(await mcpRpc(r.json.access_token as string, ping(), {...})).status;                 // 200
vi.setSystemTime(now + 31 * 86400 * 1000);
await refreshTokens({ ..., refreshToken: r.json.refresh_token });                    // 400 invalid_grant "Refresh token has expired" (30 d default)
```
Only `Date` is faked; the library reads `Date.now()` for expiry and SELF.fetch shares the test isolate. Miniflare's KV TTL uses the real clock, so the *library's* expiry checks (not KV eviction) are what the test exercises: that is exactly the behaviour a late-returning Claude depends on. Add `afterEach(() => vi.useRealTimers())`.

### 5. Revocation proof (verified)
```ts
const api = (env as any).OAUTH_PROVIDER;  // populated on the env after the first provider request
const { grantId } = (await api.unwrapToken(s.accessToken))!;
await api.revokeGrant(grantId, userId);
// access token -> 401; refresh -> 400 {"error":"invalid_grant","error_description":"Grant not found"};
// the user's other grant still answers 200; listUserGrants(userId).items.length dropped 2 -> 1.
```
In app code use `c.env.OAUTH_PROVIDER` (the Hono `Bindings` type already declares it, see `authorize.tsx`).

### 6. Official prefill link (builder + unit test)
```ts
// Source: https://claude.com/docs/connectors/building/directory-vs-custom
export function installLink(env: Pick<Env,"PUBLIC_BASE_URL"|"PRODUCT_NAME">): string {
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  return "https://claude.ai/customize/connectors?modal=add-custom-connector"
    + `&connectorName=${encodeURIComponent(env.PRODUCT_NAME)}`
    + `&connectorUrl=${encodeURIComponent(`${base}/mcp`)}`;
}
// Claude Code: claude mcp add --transport http <name-lowercase> <base>/mcp   then  /mcp  (or: claude mcp login <name>)
// Org Owners: https://claude.ai/admin-settings/connectors?modal=add-custom-connector&connectorName=..&connectorUrl=..
```
`connectorUrl` must equal the OAuth `resource` exactly (`${base}/mcp`); test asserts equality with the protected-resource metadata `resource`.

### 7. Better Auth tables (generated, verbatim) - `0002_auth.sql`
Generated with `getMigrations(config)` from `better-auth/db/migration` against an in-memory `node:sqlite` database, `emailOTP` + `google` + `rateLimit: { enabled: true, storage: "database" }`, then `compileMigrations()`. `[VERIFIED: ran getMigrations 1.7.28]`:
```sql
create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);
create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);
create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);
create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);
create index "session_userId_idx" on "session" ("userId");
create index "account_userId_idx" on "account" ("userId");
create index "verification_identifier_idx" on "verification" ("identifier");
create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
```
Do **not** add `STRICT` to these tables (Better Auth writes `date` columns itself). Keep Better Auth's camelCase table/column names (no `modelName`/`fields` remapping: zero mapping risk); own tables are snake_case like `image_probe`. The migration applied cleanly through `applyD1Migrations` and the whole OTP/Google/session flow ran on it. Re-run the generation script when upgrading Better Auth; the schema contract test is the safety net. If the planner removes the `rateLimit` table, the contract test fails with `Missing tables rateLimit` (observed).

### 8. Optional mirror table - `0003_connector_grant.sql` (design, not executed)
```sql
CREATE TABLE connector_grant (
  grant_id     TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at   INTEGER
) STRICT;
CREATE INDEX connector_grant_user_idx ON connector_grant(user_id);
```
Names/labels stay in KV grant metadata (single source for the label); D1 holds only what KV cannot give (last seen, strongly consistent revocation).

### 9. Provider options change (`oauth.ts`)
Current file (read this session, line 35): `accessTokenTTL: 900,` with the comment "Short access tokens so a real Claude refreshes during a spike session." Library defaults (docs/advanced-configuration.md "Token and client lifetimes"): `accessTokenTTL` 3,600 seconds; `refreshTokenTTL` 2,592,000 seconds (30 days, fixed from code exchange); `refreshTokenIdleTTL` unset. Recommended: remove the 900 override (-> 3 600), set `refreshTokenTTL: 90 * 86400` and `refreshTokenIdleTTL: 90 * 86400` (sliding: each successful refresh pushes expiry to now + 90 d; the access token is capped at the remaining refresh lifetime), plus an absolute cap in `tokenExchangeCallback` using `props.authorizedAt` (e.g. 365 d -> `OAuthError("invalid_grant")`). All three numbers are `[ASSUMED]` product choices for the owner to confirm; any value >= 24 h satisfies AUTH-04.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Better Auth needs Drizzle/Prisma adapter | Built-in Kysely adapter accepts a D1 binding directly | present in 1.7.28 `[VERIFIED: kysely-adapter dist]` | STACK.md's Drizzle line is superseded for phase 2 |
| Fixed 30-day refresh lifetime | `refreshTokenIdleTTL` sliding expiry | workers-oauth-provider 1.x | Connector survives as long as it is used |
| Revocation = `unwrapToken` + manual KV deletes | `listUserGrants` / `revokeGrant` | stable in 1.4.0 | one call per revoke |
| `@cloudflare/vitest-pool-workers` | `@cloudflare/vitest-plugin` 1.9.2 | already adopted in Phase 1 | tests as in Phase 1 |

**Deprecated/outdated:** Better Auth `GET /magic-link/verify` as a login primitive for non-technical users (scanner-burnable); DCR as the preferred registration (MCP 2026-07-28 deprecates it; library already prefers CIMD).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Web session length 30 days (`expiresIn` 2 592 000, `updateAge` 86 400); default is 7 days (verified) | Code Examples 1 | Low: users re-login sooner/later; owner product preference |
| A2 | `accessTokenTTL` 3 600 s, `refreshTokenTTL` = `refreshTokenIdleTTL` = 90 days, absolute cap 365 days | Code Examples 9 | Medium: too short = more reconnect prompts; absolute cap forces annual re-consent. Owner to confirm |
| A3 | OTP: 6 digits, 10 min, 3 attempts, hashed | Code Examples 1 | Low |
| A4 | Collecting a display name right after the first sign-in (`/bienvenue`) because OTP creates users with `name: ""` (verified) and phase 3 resolves contacts by name | Architecture | Medium: if skipped, phase 3 must do it; owner may prefer asking later |
| A5 | Resend free tier 100 mails/day and the `resend.com/pricing` figures (STACK.md `LOW`, single source) | Pitfall 12 | Medium: affects launch, not this phase |
| A6 | Skipping Drizzle in phase 2 (deviation from STACK.md / SKELETON "decided in phase 2") | Alternatives | Low: reversible; raw SQL migrations already the convention |
| A7 | Claude does not need `private_key_jwt`; if Claude picks the `/confidential_client` CIMD document (docs say "on other sign-ins only for some servers") the library supports it, untested here | Pitfall 8 / Open Q | Medium: only a real Claude can show it |
| A8 | The install flow is "5 to 6 steps", with an "unverified service" warning | Install page | Medium: PITFALLS says 4-6 steps + warning; the exact count must come from the Phase 1 real-account measurement (`SPIKE-LOG.md` section 2, not yet filled). Page computes the number from its step list |
| A9 | `.invalid` addresses pass Better Auth's `z.email()` check (test user `canary7f3a91@relay.invalid`) | Pitfall 13 | Low: use another canary domain if refused |
| A10 | Free-plan note "un seul connecteur personnalisé" on the install page | Install page | Low-Medium: STACK.md MEDIUM (two official pages, not re-fetched) |
| A11 | Cloudflare D1 enforces `FOREIGN KEY ... ON DELETE CASCADE` from the Better Auth tables (relied on for user deletion later) | Code Examples 7-8 | Low in this phase (no deletion yet) |

**Nothing else is `[ASSUMED]`:** the other claims carry `[VERIFIED]` (scratch run, source read) or `[CITED]` tags.

## Open Questions (RESOLVED)

Resolved at planning time (2026-11-30); each item names the plan that carries it.

1. **Plan 01-07 / smoke scripts still need `SPIKE_ACCESS_CODE`.** — RESOLVED: 02-03 adds the local dev-mailbox sign-in to the smoke run, 02-04 removes the access code from the smoke script and the test helpers, 02-08 adds the public smoke mode for the deployed host (`SMOKE PUBLIC OK`), removes the remaining spike configuration keys and patches plan 01-07 inside phase 2 (authenticated checks on the deployed host become owner steps in 01-07's real-account task).
   - Known: `apps/server/scripts/smoke.ts` (lines 71-87, 278) and the unexecuted 01-07 plan use the access code; deployment is deferred by the owner.
   - Unclear: how the deployed-host smoke signs in once the access code is gone (a real mailbox cannot be read by a script).
   - Recommendation: locally, smoke signs in through the dev mailbox (`wrangler d1 execute relay-db --local --json --command "select ..."`); for the deployed smoke, run only the unauthenticated discovery/401 checks automatically and make the authenticated part a human step (owner signs in, runs `ping`/`whoami`), and update 01-07 accordingly before executing it. Planner decides whether to patch 01-07 inside phase 2 or in the deploy plan.
2. **`wrangler dev` smoke needs migrations applied locally.** Phase 1 `smoke-local.sh` applies none (probe tests ran only in vitest). Add `wrangler d1 migrations apply relay-db --local` to the dev/smoke script and verify the local `wrangler dev` run of OTP sign-in end to end (not exercised here; vitest ran the same workerd). — RESOLVED: 02-03 Task 1 makes `smoke-local.sh` complete `.dev.vars` and apply local migrations, and the smoke step `signin` proves the OTP sign-in against `wrangler dev`.
3. **Real-Claude items only measurable later** (end-of-phase human check, SPIKE-LOG style): 24 h survival on each surface, refresh race, `private_key_jwt` document path, the real install step count and warning texts, how Claude displays the `whoami` answer. — RESOLVED (carried): 02-08 hands the owner the local checklist (real browser + Claude Code against `wrangler dev`) and patches plan 01-07 so its real-account task records the surface-dependent items; phase 2 verification closes only after those results are recorded (02-08 « Phase closure order »).
4. **Product name/domain are provisional (PLAT-02)**: Google consent-screen name and authorized domain, Resend sender domain and e-mail subject depend on plan 01-07's owner decision. Code reads `PRODUCT_NAME`; nothing is hardcoded. — RESOLVED for phase 2, dependent on 01-07: every name, sender and host is read from configuration (`PRODUCT_NAME`, `EMAIL_FROM`, `PUBLIC_BASE_URL`, placeholders on `.invalid`); the final values still depend on the owner's naming and domain decision in plan 01-07, which 02-08's patch and the 02-06/02-08 `user_setup` entries point to.
5. **Google "Testing" vs "In production" publishing status** (Google Cloud) - outside code; listed in owner setup. — RESOLVED: 02-06 `user_setup` (Google Cloud) and the 02-08 end-of-phase owner checklist; Google sign-in stays hidden while credentials are absent.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | scripts, vitest | ✓ | v22.23.5 | — |
| pnpm | workspace | ✓ | 10.28.0 | — |
| wrangler / workerd (local) | `wrangler dev`, vitest | ✓ | wrangler 4.168.0, workerd 1.20261123.1 | — |
| `node:sqlite` | schema generation script | ✓ | Node 22.23 (ExperimentalWarning only) | run generation in vitest instead |
| npm registry access | install `better-auth` | ✓ | via proxy (`npm view`, `pnpm add` worked) | — |
| Cloudflare account / real D1, KV, R2 | deploy | ✗ | — | local emulation (vitest, `wrangler dev`); deploy deferred (plan 01-07) |
| Google OAuth client | real Google sign-in | ✗ | — | button hidden when `GOOGLE_CLIENT_ID/SECRET` unset; path tested with fetch spy |
| Resend API key + verified domain | real e-mail | ✗ | — | `EmailSender` doubles: in-memory (tests), D1 dev mailbox (local) |
| Real Claude (web/Desktop/mobile/Code) | final proofs | ✗ | — | conformance suite + fake-clock tests; human end-of-phase check |

**Missing dependencies with no fallback:** none for building and verifying locally.
**Missing dependencies with fallback:** all external services above.

### Deploy-time owner setup (explicit `user_setup` items, none needed to build)
- **Cloudflare:** the plan 01-07 resources (EU D1 `relay-db`, KV `OAUTH_KV`, R2); then `wrangler d1 migrations apply relay-db --remote` for 0002/0003; secrets via `wrangler secret put BETTER_AUTH_SECRET` (>= 32 random chars), `RESEND_API_KEY`, `GOOGLE_CLIENT_SECRET`; vars `GOOGLE_CLIENT_ID`, `EMAIL_FROM`, `EMAIL_TRANSPORT=resend`. No WAF/bot rule in front of `/mcp`, `/token`, `/register`, `/authorize`, `/.well-known/*`, `/api/auth/*`.
- **Google Cloud Console:** OAuth client type "Web application"; authorized redirect URI exactly `${PUBLIC_BASE_URL}/api/auth/callback/google` (verified from the authorization URL the library built: `redirect_uri=https%3A%2F%2Frelay.example%2Fapi%2Fauth%2Fcallback%2Fgoogle`); scopes `openid email profile` only (default scopes sent: `scope=email+profile+openid`); consent screen with the final product name (no "Claude"), authorized domain, privacy-policy URL = `/securite`; publish out of "Testing" before external users.
- **Resend:** verified sending domain (SPF + DKIM DNS records), sender such as `Relay <connexion@<domain>>`, API key with sending access; PITFALLS P10 recommends a separate sending subdomain for invitation mail later (phase 6) so sign-in mail keeps its reputation.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd; storage observed **shared between the tests of one file** `[VERIFIED: scratch workerd run]`; isolation between files is the plugin's documented design, not re-tested here) |
| Config file | `apps/server/vitest.config.ts` (miniflare bindings: `PUBLIC_BASE_URL`, `TEST_MIGRATIONS`, add `BETTER_AUTH_SECRET`, `EMAIL_TRANSPORT: "test"`, fake `GOOGLE_CLIENT_ID/SECRET`; remove `SPIKE_*`) |
| Quick run command | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` (about 4-7 s per file in the scratch run) |
| Full suite command | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AUTH-01 | OTP sign-in creates user + verified session; wrong code x3 locks; 4th send in 60 s is 429; Google callback (fetch spy) creates the same user as OTP for the same e-mail; unverified Google e-mail refused; no Google tokens stored | integration | `vitest run test/auth-signin.test.ts` | ❌ Wave 0 |
| AUTH-01 | schema contract: instance with `validateSchema: true` passes on the migrated DB | integration | `vitest run test/auth-schema.test.ts` | ❌ Wave 0 |
| AUTH-01 | no e-mail / OTP / client secret in captured console output (canary) | integration | `vitest run test/log.test.ts` (extend) | ✅ extend |
| AUTH-02 | prefill link equals the documented format and `connectorUrl` equals metadata `resource`; step count in the page equals the step list; screenshot `<img>` appears only when `ASSETS` HEAD is 200 | unit + integration | `vitest run test/installer.test.ts` | ❌ Wave 0 |
| AUTH-03 | `/authorize` without session -> 302 `/connexion?next=` (allow-listed); with session -> page contains display name + e-mail + client name + redirect host; HMAC proof mismatch refused with handle not consumed; foreign Origin on POST refused; `whoami` returns name + e-mail resolved from D1 (not props) | integration | `vitest run test/authorize-consent.test.ts test/whoami.test.ts` | ❌ Wave 0 |
| AUTH-03 | `next` open-redirect corpus (`//evil`, `https://evil`, `\\`, `%2f%2f`, CRLF) all rejected | unit | `vitest run test/next-url.test.ts` | ❌ Wave 0 |
| AUTH-04 | after +25 h access token 401 then refresh 200 then tool call 200, with no web session; +31 d refresh `invalid_grant` under default TTL (and still valid under the chosen idle TTL up to its limit) | integration | `vitest run test/durability.test.ts` | ❌ Wave 0 |
| AUTH-05 | list shows label/created/last seen, ignores D1-revoked ids; revoke: access 401, refresh `invalid_grant`, sibling grant 200; another user cannot revoke (userId from session); POST without same-origin refused | integration | `vitest run test/connections.test.ts` | ❌ Wave 0 |
| all | props strictness: `{ userId, authorizedAt }` only; KV scan after a full connect contains no e-mail/name | integration | `vitest run test/kv-no-pii.test.ts` | ❌ Wave 0 (adapt `tracer.flow.test.ts`) |
| smoke | `bash apps/server/scripts/smoke-local.sh` completes sign-in + OAuth + `whoami` against `wrangler dev` | e2e (local HTTP) | `bash apps/server/scripts/smoke-local.sh` | ✅ update |

### Sampling Rate
- **Per task commit:** the single test file touched (`vitest run test/<file>.test.ts`).
- **Per wave merge:** `pnpm -r run test` + `pnpm -r run typecheck` + `pnpm exec biome check .`.
- **Phase gate:** full suite green, `smoke-local.sh` green, then human check on a real Claude (24 h, revoke, whoami) before `/gsd-verify-work`.

### Wave 0 Gaps
- [ ] `test/helpers/oauth-flow.ts` rewrite (`signInTestUser`, session-aware `startAuthorize`/`submitConsent`/`connectAndGetToken`/`authorizeAndApprove`) before any auth test; every Phase 1 suite depends on it.
- [ ] `src/email/test-outbox.ts` (module-level array readable from tests: `SELF.fetch` runs in the test isolate, same mechanism as the Phase 1 `globalThis.fetch` spy).
- [ ] vitest bindings and `.dev.vars.example` for the new variables; `pnpm --filter @relay/server run types`.
- [ ] Test hygiene: unique e-mail and `CF-Connecting-IP` per test (storage is shared within a file) or `DELETE FROM` of `rateLimit`/`verification` in `beforeEach`.

## Security Domain

### Applicable ASVS Categories (`security_asvs_level: 1`, `security_enforcement: true`)

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Better Auth `emailOTP` (hashed OTP, 3 attempts, 10 min), Google OIDC with verified-e-mail gate, D1 rate limit; no passwords |
| V3 Session Management | yes | Better Auth session: random token, `HttpOnly`, `Secure`, `SameSite=Lax`, fresh token at sign-in (no pre-login session exists -> no fixation); POST sign-out; consent handle bound by `__Host-` cookie |
| V4 Access Control | yes | Revoke keyed by `(grantId, session userId)` (IDOR-safe by construction: KV key `grant:<userId>:<grantId>`); `/compte` and `/authorize` POST require session; `/mcp` requires bearer |
| V5 Input Validation | yes | zod for e-mail, OTP (`^[0-9]{6}$`), `next`, `grantId` (`^[A-Za-z0-9_-]{16}$`); `hono/jsx` auto-escaping for client-controlled names (library docs: client name, URIs, scopes are attacker-chosen) |
| V6 Cryptography | yes | WebCrypto HMAC-SHA256 for the account proof, constant-time compare; OTP hashing and cookie signing inside Better Auth; no custom crypto |
| V7 Error handling / logging | yes | metadata-only `logEvent`; Better Auth logger rerouted; generic user-facing errors |
| V14 Config | yes | `BETTER_AUTH_SECRET` secret, `trustedOrigins` = `PUBLIC_BASE_URL` only, telemetry off, security headers + CSP on every page |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Account-binding / account confusion (victim connects Claude to attacker-controlled inbox) | Spoofing / Elevation | Consent names account in plain words; only sessions from verified e-mail ownership; a sign-in token is never an OAuth credential (OAuth codes/tokens are issued only by `completeAuthorization`) |
| Open redirect via `next` / `callbackURL` | Tampering | allow-list regex + rebuild; Better Auth `trustedOrigins` |
| CSRF on consent / revoke / sign-out | Tampering | library handle + `__Host-` binding cookie; `SameSite=Lax`; explicit `Origin === PUBLIC_BASE_URL` check on our POSTs; sign-out and revoke are POST |
| Clickjacking of consent/revoke | Tampering | `frame-ancestors 'none'` (+ `X-Frame-Options: DENY`) on every page (library sets both on consent) |
| Consent confused-deputy / session switch between GET and POST | Spoofing | HMAC account-proof (Pattern 4) |
| OTP brute force / mail bombing | DoS / Elevation | 3 attempts, 3 sends/min/IP (D1), 6 digits, 10 min; Resend daily cap noted |
| E-mail enumeration | Info disclosure | `sign-in` OTP always answers `{ success: true }` and always sends; same UI response for unknown/known |
| XSS via client-supplied name/URI | Tampering | `hono/jsx` escaping, CSP `default-src 'none'`, no inline scripts |
| SSRF via CIMD | Elevation | library + `global_fetch_strictly_public` (Phase 1) |
| PII in KV / logs | Info disclosure | strict props schema; metadata contains no e-mail/name; logger rerouted; canary tests |
| Stolen refresh token | Elevation | rotation (lazy), revoke, optional absolute cap via `authorizedAt`, idle expiry |
| Header injection in mail | Tampering | single validated recipient (`z.email()`), fixed subject template, no user text in headers |

## Sources

### Primary (HIGH confidence)
- Scratch workerd runs this session (Better Auth 1.7.28 + project vitest): OTP sign-in on D1, per-request instances, https cookie attributes, rate limit and lockout, Google flow with fetch spy, hooks, schema validation cost, direct-API bypass, fake-clock durability, grant list/revoke, `ASSETS` HEAD, storage sharing within a test file, TS 7.0.2 typecheck, dry-run bundle size.
- `apps/server/node_modules/@cloudflare/workers-oauth-provider` 1.4.0: `docs/consent-page.md`, `docs/upstream-sign-in.md`, `docs/authorization-server.md`, `docs/advanced-configuration.md`, `dist/oauth-provider.d.ts`, `dist/oauth-provider.js` (`completeAuthorization`, `listUserGrants`, `revokeGrant`, refresh path, `handleApiRequest`).
- `better-auth@1.7.28`, `@better-auth/core`, `@better-auth/kysely-adapter` tarballs (read: email-otp routes/types, magic-link verify, google provider, init-options, kysely D1 detection, schema-check).
- Repo files read: `.planning/{REQUIREMENTS,STATE,ROADMAP}.md`, `research/{STACK,PITFALLS}.md`, Phase 1 `SKELETON.md`, `01-03-SUMMARY.md`, `SPIKE-LOG.md`; `apps/server/{wrangler.jsonc,vitest.config.ts,package.json,src/*,test/helpers/oauth-flow.ts,test/oauth-conformance.test.ts,migrations/0001_image_probe.sql}`.
- https://claude.com/docs/connectors/building/directory-vs-custom (install link, external-link notice, Free-plan context)
- https://claude.com/docs/connectors/building/authentication (CIMD/DCR selection, callback URLs, refresh behaviour, 10 s / 30 s limits, `private_key_jwt` note)
- https://code.claude.com/docs/en/mcp (`claude mcp add --transport http`, `/mcp`, `claude mcp login`)
- https://developers.cloudflare.com/kv/concepts/how-kv-works/ (eventual consistency, "up to 60 seconds or more")
- https://resend.com/docs/api-reference/emails/send-email (`POST https://api.resend.com/emails`, `from`/`to`/`subject`, `Idempotency-Key`)

### Secondary (MEDIUM confidence)
- STACK.md statements not re-fetched this session (Free plan = one custom connector; Resend 100/day; D1 limits).

### Tertiary (LOW confidence)
- Step-count estimate "4 to 6" (PITFALLS.md) pending the Phase 1 real-account measurement.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - installed, typechecked, bundled and exercised in workerd.
- Architecture (auth wiring, consent, revoke, durability): HIGH for library and Better Auth behaviour; MEDIUM for how real Claude surfaces behave (refresh race, CIMD confidential path).
- Pitfalls: HIGH for items with an observed reproduction (1, 2, 3 via code path, 6, 7 by doc, 13); MEDIUM for 8, 9, 12.

**Research date:** 2026-11-30
**Valid until:** 2026-12-14 (Better Auth ships a patch roughly every 3-4 days; re-check `npm view better-auth version` and re-run `getMigrations` if the pin moves; library 1.4.0 line is newer than most of the stack, `too-new` signals already noted)
