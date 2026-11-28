---
phase: 01-spike-de-plateforme-et-choix-fondateurs
plan: 02
subsystem: auth
tags: [oauth, mcp, cimd, dcr, pkce, cloudflare-workers, workers-oauth-provider, hono, wrangler, smoke-test]

requires:
  - phase: 01-spike-de-plateforme-et-choix-fondateurs
    provides: "plan 01 scaffold: workspace, Worker config with global_fetch_strictly_public, OAUTH_KV binding, log seam with the phase-1 route enum, canary test bindings"
provides:
  - "Single-Worker OAuth 2.1 authorization server (CIMD with DCR fallback, PKCE S256, RFC 8414 / 9728 discovery, form-encoded /token, refresh rotation) in front of /mcp"
  - "French spike consent page on /authorize naming client, redirect host and linked account, gated by the spike access code"
  - "Stateless MCP handler serving the 2025 legacy era and the 2026-07-28 modern era with a read-only ping tool"
  - "Strict grant props { userId, authorizedAt } and request-time account resolution (no personal datum in the global KV)"
  - "Reusable OAuth + MCP test helpers and a real-HTTP smoke script (wrangler dev or deployed host)"
affects: [01-03, 01-04, 01-05, 01-06, 01-07, phase-2-auth]

actuals:
  tokens: 15100
  tasks: 2
  commits: 2

plan_head_before: 5cbef6a312d0971dd85f9c5b09b452936e2b524d
plan_head_after: 0e493ba1f38e0cf7b45c2f09b2eaecd5b2a076cb

tech-stack:
  added: []
  patterns:
    - "Grant props are a zod strictObject parsed at write (authorize.tsx) and at read (handler.ts); the account label is never stored, resolveSpikeAccount recomputes the opaque id from configuration"
    - "Per-request data reaches the module-level createMcpHandler factory through authInfo.extra.relay { props, env, meta }"
    - "Handler logs metadata only (rpc method, tool, argBytes, client name/version, capability key names); every extracted field is pre-sanitised against the log whitelist regexes so one odd value cannot turn the event into log_rejected"
    - "Test helpers drive the Worker through SELF.fetch with redirect manual and parse the consent form like a browser would (same URL, query included)"

key-files:
  created:
    - apps/server/src/oauth.ts
    - apps/server/src/app.ts
    - apps/server/src/authorize.tsx
    - apps/server/src/spike/identity.ts
    - apps/server/src/mcp/handler.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/tools/ping.ts
    - apps/server/test/helpers/oauth-flow.ts
    - apps/server/test/tracer.flow.test.ts
    - apps/server/scripts/smoke.ts
    - apps/server/scripts/smoke-local.sh
    - apps/server/.dev.vars.example
  modified:
    - apps/server/src/index.ts

key-decisions:
  - "Host validation on /mcp uses validateHostHeader on the Host header with a fallback to the request URL host, because the Host header is absent on requests that reach the handler through the provider in workerd tests"
  - "Origin validation allows only the PUBLIC_BASE_URL hostname; an absent Origin passes (Anthropic's cloud sends none)"
  - "The consent form carries the grantable scopes as hidden fields and the server filters posted scopes to mcp:tools and offline_access"
  - "The smoke script asserts the modern era was really negotiated (getProtocolEra() === modern) instead of only printing the version"

patterns-established:
  - "Adding an authenticated tool: register it in src/mcp/server.ts; the handler already supplies props, env and per-request meta"
  - "Suites needing a token call connectAndGetToken() from test/helpers/oauth-flow.ts; suites testing the consent edge cases use startAuthorize + submitConsent with the returned url and cookie"

requirements-completed: [PLAT-01, PLAT-04]

coverage:
  - id: D1
    description: "A DCR client with the https://claude.ai/api/mcp/auth_callback redirect completes consent with the access code, exchanges its code with a form-urlencoded body and reaches pong from the ping tool over the legacy era"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/tracer.flow.test.ts#lets a Claude-style DCR client reach pong over the legacy era"
        status: pass
    human_judgment: false
  - id: D2
    description: "/authorize shows client name, redirect host and the linked account in French plain text and refuses approval with a wrong access code (400, no Location, handle not consumed)"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/tracer.flow.test.ts#lets a Claude-style DCR client reach pong over the legacy era (wrong code, then correct code on the same handle)"
        status: pass
    human_judgment: false
  - id: D3
    description: "OAUTH_KV holds no personal datum: grant props are exactly { userId, authorizedAt } (strict at write and read), userId is an opaque hash"
    requirement: PLAT-04
    verification:
      - kind: integration
        ref: "apps/server/test/tracer.flow.test.ts#keeps every personal datum out of OAUTH_KV (scans every key and value for the canary)"
        status: pass
      - kind: unit
        ref: "apps/server/test/tracer.flow.test.ts#rejects grant props that carry anything but userId and authorizedAt"
        status: pass
    human_judgment: false
  - id: D4
    description: "No console output of the OAuth + ping flow contains the account e-mail, access code, authorization code, PKCE verifier or any token"
    requirement: PLAT-04
    verification:
      - kind: integration
        ref: "apps/server/test/tracer.flow.test.ts#lets a Claude-style DCR client reach pong over the legacy era (console canary assertions)"
        status: pass
      - kind: other
        ref: "grep -rlE 'console\\.(log|info|warn|error|debug)' apps/server/src | grep -vc 'src/log.ts' returns 0"
        status: pass
    human_judgment: false
  - id: D5
    description: "Real wrangler dev process answers the full dance (401 challenge, discovery with CIMD and none, DCR with loopback redirect, consent, token) and ping over both protocol eras within Claude's 10 s budgets"
    requirement: PLAT-01
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK http://localhost:8787, negotiated protocol 2026-07-28 modern era)"
        status: pass
    human_judgment: false
  - id: D6
    description: "The authorization server behaves the same way against a real Claude account (web, desktop, mobile, Claude Code)"
    requirement: PLAT-01
    verification: []
    human_judgment: true
    rationale: "Needs the owner's real Claude accounts and a deployed host; planned in plan 07 with this smoke script and the plan 03 conformance suite"

duration: 6min
completed: 2026-11-28
status: complete
---

# Phase 1 Plan 02: Tracer OAuth + MCP ping Summary

**One Worker that is both the OAuth 2.1 authorization server Claude expects (CIMD with DCR fallback, PKCE S256, form-encoded token endpoint) and a stateless MCP server serving the 2025 and 2026-07-28 eras, proven in workerd and over real HTTP against `wrangler dev`, with only an opaque `{ userId, authorizedAt }` stored in the global KV**

## Performance

- **Duration:** 6 min
- **Started:** 2026-11-28T18:51:35Z
- **Completed:** 2026-11-28T18:57:07Z
- **Tasks:** 2 (Task 1 tracer, Task 2 auto)
- **Files modified:** 13 (12 created, 1 modified)

## Accomplishments

- Authorization server on `@cloudflare/workers-oauth-provider` 1.4.0: `apiRoute /mcp`, CIMD enabled next to DCR, scopes `mcp:tools` and `offline_access`, 900 s access tokens, `onError` routed to the log seam with code, status and reason slug only.
- `/authorize` consent page (French, hono/jsx auto-escaping, CSP without `form-action`, `Referrer-Policy: no-referrer`) that names the application, the redirect host, the loopback warning and the linked account, and refuses approval without the access code (SHA-256 digests compared with `crypto.subtle.timingSafeEqual`, fail-closed under 16 characters).
- Stateless MCP handler: one module-level `createMcpHandler` with the SDK default legacy posture, host and origin checks, strict props parse, metadata-only logging, and a read-only annotated `ping` tool that resolves the account label at request time.
- Tracer test (4 tests) plus the reusable helper module `test/helpers/oauth-flow.ts`; `scripts/smoke.ts` and `scripts/smoke-local.sh` for the real-HTTP run.

## Task Commits

1. **Task 1: Tracer, a Claude-style client registers, consents and gets pong, no e-mail in KV** - `84dce63` (feat)
2. **Task 2: Real-HTTP smoke run against wrangler dev, both MCP eras** - `0e493ba` (feat)

**Plan metadata:** committed with this SUMMARY (docs: complete plan)

## Tracer gate and smoke evidence

After the Task 1 commit the tracer verify was re-run (23 of 23 vitest tests, typecheck and Biome clean), logged `Tracer verified end-to-end — expanding`, then Task 2 started.

Output of `bash apps/server/scripts/smoke-local.sh` (real `wrangler dev` process, started and stopped by the script, no stray workerd left):

```
ok unauthenticated-401 32 ms
ok discovery 13 ms
ok registration 19 ms
ok consent 24 ms
ok token 12 ms
ok modern-era 67 ms
negotiated protocol 2026-07-28 (modern era)
ok legacy-era 18 ms
ok budgets 0 ms
SMOKE OK http://localhost:8787
```

The negotiated modern protocol version printed by step 6 is **2026-07-28**; the script fails if the era is not `modern`. Discovery, registration and token answered in 13, 19 and 12 ms against Claude's 10 000 ms budget.

## Files Created/Modified

- `apps/server/src/oauth.ts` - `getOAuthProvider(env)`: memoised provider (apiRoute, CIMD + DCR, TTL, onError seam)
- `apps/server/src/app.ts` - Hono default handler: status page, `/authorize`, 404
- `apps/server/src/authorize.tsx` - GET/POST consent handlers and page, error mapping per the consent-page doc
- `apps/server/src/spike/identity.ts` - `spikeUserId`, `isAccessCodeValid`, `SpikePropsSchema`, `resolveSpikeAccount`
- `apps/server/src/mcp/handler.ts` - `mcpApiHandler`: host/origin guard, props parse, metadata extraction, `createMcpHandler`
- `apps/server/src/mcp/server.ts` - `buildMcpServer`, `RequestMeta`
- `apps/server/src/mcp/tools/ping.ts` - read-only `ping` tool with `structuredContent`
- `apps/server/src/index.ts` - delegates to the provider, logs `http_request` with `grantType` for `/token`
- `apps/server/test/helpers/oauth-flow.ts` - shared flow helpers for plans 03 to 05
- `apps/server/test/tracer.flow.test.ts` - tracer, KV scan, props strictness, 401 challenge
- `apps/server/scripts/smoke.ts`, `apps/server/scripts/smoke-local.sh`, `apps/server/.dev.vars.example` - real-HTTP smoke tooling

## Decisions Made

- **Host guard source.** The Host header is not exposed on the request the provider hands to `apiHandler` under `SELF.fetch`, so the guard validates the header when present and the request URL host otherwise (a Worker builds that URL from the Host header). Same 403 JSON-RPC answer as the SDK helper.
- **Origin allowlist** is the `PUBLIC_BASE_URL` hostname only; an absent Origin passes. Plan 07 or later must add the extension origin if the extension ever calls `/mcp` from a browser.
- **Scopes.** Hidden `scope` fields on the page carry the requested scopes intersected with `mcp:tools` and `offline_access`; the server filters the posted values to the same two again.
- **Smoke strictness.** The modern step asserts the era instead of trusting the printed version, so a silent fallback to `initialize` would fail the smoke.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Host header absent on requests reaching the /mcp handler**
- **Found during:** Task 1 (first tracer run: every `/mcp` call answered 403 `Missing Host header`)
- **Issue:** `hostHeaderValidationResponse` rejects a request without a Host header, and the request passed by the provider in workerd tests carries none, so no authenticated call could succeed.
- **Fix:** `hostRefusal()` in `handler.ts` calls the SDK `validateHostHeader` on the Host header, falling back to the request URL host; same 403 JSON-RPC body as the SDK helper. Origin validation still uses `originValidationResponse`.
- **Files modified:** `apps/server/src/mcp/handler.ts`
- **Verification:** tracer test passes; smoke passes against real `wrangler dev` (Host present there)
- **Committed in:** `84dce63`

**2. [Rule 3 - Blocking] Biome formatting and `noExplicitAny` warnings, TS2345 on `fileURLToPath(new URL(...))`**
- **Found during:** Tasks 1 and 2 (lint and typecheck gates)
- **Issue:** formatter diffs on new files; two `any` warnings on JSON-RPC payload types; `URL` type mismatch between the global and `node:url` in the smoke script.
- **Fix:** `biome check --write`; scoped `biome-ignore` comments on the JSON-RPC payload types; the smoke script resolves paths with `dirname(fileURLToPath(import.meta.url))` and `node:path`.
- **Files modified:** `apps/server/src/*`, `apps/server/test/helpers/oauth-flow.ts`, `apps/server/scripts/smoke.ts`
- **Verification:** `pnpm exec biome check .` and `pnpm -r run typecheck` exit 0
- **Committed in:** `84dce63`, `0e493ba`

### Interface notes (plan wording vs delivered helpers)

- `startAuthorize` also returns `url` and `location`; `submitConsent({ url, cookie, handle, decision, accessCode })` takes the authorize URL because the wrong-code path re-renders from the query string (a browser posts the form to the same URL). It returns `{ status, location, html }` instead of only the Location. `connectAndGetToken()` takes `{ accessCode, redirectUri? }` with the canary code as default. Plans 03 to 05 should use these shapes.
- The tracer suite carries two extra tests beyond the behavior list (unauthenticated `/mcp` returns a Bearer challenge with `resource_metadata`, props strictness for a non-opaque `userId`).

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking tooling). **Impact:** none on scope; the Host guard fix was required for any `/mcp` call to succeed in tests.

## Issues Encountered

- `process.stdout.write` output from inside a vitest workerd test is not shown by the runner; debugging used a thrown error carrying the response, and the throwaway debug test was deleted before the commit.

## Known Stubs

None. The spike identity (one fixed account, access code) is the plan's intentional phase-1 design; the `resolveSpikeAccount` seam and the access-code gate are replaced by AUTH-03 in phase 2.

## Authentication Gates

None.

## User Setup Required

None. `apps/server/.dev.vars` already existed locally (gitignored); `.dev.vars.example` documents it. Real Claude validation and the deployed host belong to plan 07.

## Threat Flags

None. The surface added (`/authorize`, `/register`, `/token`, `/mcp`, discovery) is covered by the plan's threat model; mitigations applied: T-01-01 (provider bearer and audience validation, smoke step 1), T-01-02 (access code before `approveConsent`, fail-closed), T-01-03 (library consent handle bound to a `__Host-` cookie, CSP `frame-ancestors 'none'`), T-01-33 (metadata-only logs, canary assertions), T-01-06 (hono/jsx escaping, CSP `default-src 'none'`), T-01-07 (strict props, KV scan), T-01-08 (account named on the page and in ping), T-01-09 (host and origin guard), T-01-11 (`authorize_decision` event with decision and clientKind).

## Next Phase Readiness

- Plan 03 can build the Claude conformance suite on `test/helpers/oauth-flow.ts`; the authorization server already advertises CIMD, `none`, S256 and the registration endpoint, and answers the modern and legacy eras.
- Plan 07 runs `node apps/server/scripts/smoke.ts --from-config` against the deployed host once `wrangler.jsonc` carries the final `PUBLIC_BASE_URL`; plan 06 adds a `/securite` step at the front of the script.
- Blocker carried over: the authorization server has still met no real Claude; plan 07 decides.

## Self-Check: PASSED

- Files created exist: apps/server/src/{oauth.ts, app.ts, authorize.tsx}, apps/server/src/spike/identity.ts, apps/server/src/mcp/{handler.ts, server.ts}, apps/server/src/mcp/tools/ping.ts, apps/server/test/helpers/oauth-flow.ts, apps/server/test/tracer.flow.test.ts, apps/server/scripts/{smoke.ts, smoke-local.sh}, apps/server/.dev.vars.example
- Commits are ancestors of HEAD: 84dce63, 0e493ba
- Acceptance criteria re-run green: all nine grep criteria of Task 1, the four of Task 2, `pnpm -r run test` (23 passed, none skipped or todo), `pnpm -r run typecheck`, `pnpm exec biome check .`, `bash apps/server/scripts/smoke-local.sh` (SMOKE OK)

---
*Phase: 01-spike-de-plateforme-et-choix-fondateurs*
*Completed: 2026-11-28*
