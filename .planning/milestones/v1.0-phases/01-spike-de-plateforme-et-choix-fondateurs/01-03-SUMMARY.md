---
phase: 01-spike-de-plateforme-et-choix-fondateurs
plan: 03
subsystem: auth
tags: [oauth, mcp, cimd, dcr, pkce, conformance, vitest, workerd, claude-compat]

requires:
  - phase: 01-spike-de-plateforme-et-choix-fondateurs
    provides: "plan 02 tracer: OAuth 2.1 authorization server in front of /mcp, consent page, stateless MCP handler, OAuth/MCP test helpers"
provides:
  - "Claude-specific conformance suite (19 passing tests, none skipped, expected-failed or to-do) against the plan 02 authorization server and MCP handler"
  - "Proof of the CIMD metadata fetch inside workerd by intercepting globalThis.fetch (route 2), with the interception shown to have seen the request"
  - "Additive test helpers getJson, authorizeAndApprove, mcpRaw for plans 04 and later"
  - "Claude-compat findings consumed by plan 07 and by phase 2 planning"
affects: [01-04, 01-05, 01-06, 01-07, phase-2-auth]

actuals:
  tokens: 5000
  tasks: 2
  commits: 2

plan_head_before: c00558de08565ff3ef01d1357844bd826d21cfcc
plan_head_after: 90154ab849a37a66d031f676442e977a8ec84e1d

tech-stack:
  added: []
  patterns:
    - "Conformance expectations live in one suite, apps/server/test/oauth-conformance.test.ts, one test per STACK.md platform-table requirement; a failure is fixed in src/, never in the test"
    - "CIMD is tested by spying on globalThis.fetch (the Worker under SELF shares the test isolate), answering only the metadata URL and delegating everything else, and asserting the spy recorded that exact URL"
    - "The official v2 MCP client runs inside workerd with its fetch option pointed at SELF.fetch, which gives a real modern-era negotiation test without a network"

key-files:
  created:
    - apps/server/test/oauth-conformance.test.ts
  modified:
    - apps/server/test/helpers/oauth-flow.ts

key-decisions:
  - "CIMD interception uses route 2 (vi.spyOn(globalThis, 'fetch')): cloudflare:test in @cloudflare/vitest-plugin 1.9.2 exports no fetch mock (route 1 unavailable), and route 2 reaches the library's fetch, so vitest.config.ts (route 3) stays unchanged"
  - "No change to src/ was needed: every expectation passed against the plan 02 implementation, so oauth.ts, handler.ts and authorize.tsx are untouched"
  - "PKCE refusals are asserted exactly (302 to the registered callback with error=invalid_request and no code), not as 'any 4xx'"

patterns-established:
  - "A new Claude requirement becomes a test here first; if the library cannot meet it, the test stays red and the plan stops with a Claude-compat blocker"
  - "Helpers are extended by addition only (plan 04 relies on the signatures plan 02 left)"

requirements-completed: [PLAT-01]

coverage:
  - id: D1
    description: "Discovery: protected resource metadata resource equals the /mcp URL with authorization_servers[0] the issuer; authorization server metadata advertises CIMD, none, S256 only, registration endpoint and offline_access"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-conformance.test.ts#discovery (RFC 9728 and RFC 8414) (2 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "POST /mcp without a token or with a bogus bearer answers 401 with a Bearer challenge naming resource_metadata"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-conformance.test.ts#the 401 challenge that starts Claude's connection (2 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "claude.ai callback and Claude Code loopback callbacks (localhost:53682, 127.0.0.1:49152) complete authorization code + PKCE S256; an unregistered redirect is rendered as a local 400 and never redirected"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-conformance.test.ts#redirect URIs (4 tests)"
        status: pass
    human_judgment: false
  - id: D4
    description: "PKCE is strict: plain and a missing challenge are refused with error=invalid_request and no code; a wrong verifier returns 400 invalid_grant; /token accepts form-urlencoded and returns a bearer token"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-conformance.test.ts#PKCE is enforced (3 tests) and #the token endpoint"
        status: pass
    human_judgment: false
  - id: D5
    description: "The server fetches a client's CIMD document from its https client_id URL and the consent page names the publishing domain (interception route 2, request recorded)"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-conformance.test.ts#Client ID Metadata Documents (CIMD)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Refresh tokens rotate, the previous one is invalid_grant once its replacement was used, and the refreshed grant still reaches ping with the account label (strict props)"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-conformance.test.ts#a connected Claude stays connected: refresh rotation (2 tests)"
        status: pass
    human_judgment: false
  - id: D7
    description: "Both protocol eras: legacy 2025-06-18 (initialize, annotated tools/list, tools/call) and modern 2026-07-28 negotiated through the official v2 client; GET and DELETE answer 405; the deny path redirects with access_denied"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-conformance.test.ts#both protocol eras and the tool annotations Claude's directory expects (3 tests) and #the deny path"
        status: pass
    human_judgment: false
  - id: D8
    description: "The authorization server behaves the same way against a real Claude account (web, desktop, mobile, Claude Code), including DNS/WAF reachability and the 10 s budgets from Anthropic's network"
    requirement: PLAT-01
    verification: []
    human_judgment: true
    rationale: "Needs the owner's real Claude accounts and a deployed public host; planned in plan 07 with the plan 02 smoke script"

duration: 4min
completed: 2026-11-28
status: complete
---

# Phase 1 Plan 03: Claude-specific conformance suite Summary

**19 conformance tests turn every Claude requirement of STACK.md's platform table that can be checked locally into a passing assertion (discovery, 401 challenge, CIMD advertisement and metadata fetch, DCR, claude.ai and loopback-on-any-port redirects, strict PKCE, form-encoded /token, refresh rotation, both protocol eras, deny path), with no change needed in the authorization server**

## Performance

- **Duration:** 4 min (the start time was not captured at launch; it is estimated from the end of plan 02, 18:57Z, and the first test run, 18:59Z)
- **Completed:** 2026-11-28T19:01:16Z
- **Tasks:** 2 (both `tdd="true"`, type auto)
- **Files modified:** 2 (1 created, 1 modified)

## Accomplishments

- `apps/server/test/oauth-conformance.test.ts` (19 tests, 450 lines) drives the Worker through `SELF.fetch` like a Claude client would: RFC 9728 and RFC 8414 discovery, the 401 challenge, DCR, consent, token, refresh and MCP calls.
- The CIMD path is proven locally. The test answers only `https://client.example/oauth/metadata.json` through a spy on `globalThis.fetch`, asserts the spy recorded exactly that URL, and checks the consent page says « publiée par client.example ». A debugging run without the interception failed with `Network connection failed: failed to lookup address information`, which shows the interception is what makes the test pass.
- The modern era (2026-07-28) is negotiated inside workerd by the official v2 client with `fetch: SELF.fetch`, in addition to the legacy-era raw JSON-RPC test.
- `pnpm -r run test` (42 passed, 0 skipped or todo), `pnpm -r run typecheck` and `pnpm exec biome check .` are green; the guard grep for expected-failure, skip, to-do and focus markers in `apps/server/test` returns 0.

## CIMD interception route

**Route 2 was used**: `vi.spyOn(globalThis, "fetch")` inside the test, answering only the metadata URL and delegating every other URL to the original fetch, restored by `vi.restoreAllMocks()` in `afterEach`. Observed while checking the plan-time reading of the tarballs:

- Route 1 is unavailable: `@cloudflare/vitest-plugin` 1.9.2 `types/cloudflare-test.d.ts` exports no fetch mock.
- Route 2 reaches the library: `fetchCimdOrigin` in `@cloudflare/workers-oauth-provider/dist/oauth-provider.js` calls the global `fetch` at call time, and `SELF` runs the Worker in the test isolate.
- Route 3 (`outboundService` in `vitest.config.ts`) was not needed, so `vitest.config.ts` is unchanged.
- The unique URL `client.example/oauth/metadata.json` is used by no other test, so a copy in the library's Cache API cannot answer in place of the intercepted fetch (the test also asserts the spy recorded the URL).

## Task Commits

1. **Task 1: Discovery, 401 challenge, redirects (claude.ai and loopback on any port), PKCE, token endpoint, CIMD** - `cf23d79` (test)
2. **Task 2: Refresh rotation, both protocol eras, annotated tools, GET/DELETE 405, deny path** - `90154ab` (test)

**Plan metadata:** committed with this SUMMARY (docs: complete plan)

## Claude-compat findings

No Claude requirement from STACK.md's platform table is unmet by the library (no Claude-compat blocker). Behaviours observed that differ from, or add detail to, the table but still satisfy Claude:

1. **Refresh rotation is lazy.** After a refresh, the previous refresh token is still accepted (a second refresh with it returned 200) until its replacement has been used; only then does it return 400 `invalid_grant`. This is the library's grace window for a response lost in transit. It still meets Claude's requirement (rotation for public clients, `invalid_grant` for an invalid token) and the test asserts the strict part (replay after the replacement was used).
2. **Loopback port flexibility works for both hosts.** A client registered with `http://localhost/callback` and `http://127.0.0.1/callback` is accepted with `http://localhost:53682/callback` and `http://127.0.0.1:49152/callback`; no library option was needed.
3. **PKCE refusals are redirects, not 400 pages.** For a registered client and valid redirect, `code_challenge_method=plain` and a missing `code_challenge` return 302 to the client callback with `error=invalid_request` (descriptions « The plain PKCE method is not allowed. Use S256 instead. » and « Public clients must use PKCE with the authorization code flow. »); only an unregistered redirect gets the local 400 page with no Location.
4. **GET and DELETE on /mcp answer 405** with a valid token (the SDK's stateless legacy leg), and an old access token keeps answering the same way; never a 5xx.
5. **Access token lifetime** returned by the refresh grant is 900 s (`expires_in`), as configured in `oauth.ts`.
6. **CIMD without interception fails fast** with a network error and the library logs `CIMD fetch failed for <url>` through `console.warn` inside the library (outside the `src/log.ts` seam). Plan 06 should keep this in mind: the library's own `console.warn` for CIMD can carry the client's metadata URL, which is client-supplied and not personal data, but it is a log line the whitelist does not govern.

Out of scope here and left to plan 07 (real Claude): behind-the-WAF reachability from `160.79.104.0/21`, public DNS with an A record, no cross-host redirect, and the 10 s latency budgets from Anthropic's network.

## Files Created/Modified

- `apps/server/test/oauth-conformance.test.ts` - the 19-test conformance suite
- `apps/server/test/helpers/oauth-flow.ts` - additive helpers `getJson`, `authorizeAndApprove`, `mcpRaw` (no existing signature changed)

## Decisions Made

- CIMD interception through `vi.spyOn(globalThis, "fetch")` (route 2); no change to `vitest.config.ts`.
- `src/oauth.ts`, `src/mcp/handler.ts` and `src/authorize.tsx` stayed untouched because every assertion held on first run; the plan's rule (fix the implementation, never loosen the assertion) was therefore never exercised.
- The PKCE assertions were tightened after observing the real behaviour (exact 302 plus `error=invalid_request`) instead of keeping a permissive "400 or 302" check.
- The literal callback URL is asserted once against `CLAUDE_CALLBACK`, so the helper constant cannot drift from the URL STACK.md names.

## TDD note

Both tasks are `tdd="true"` but the plan type is `execute`: the suite validates behaviour built in plan 02, so there is no failing-first phase and no RED evidence to classify. Each task is one `test(01-03)` commit; the first run of each new group was green. To avoid false greens, the CIMD test was checked without the interception (it failed on the network lookup), the PKCE tests were checked against the real responses before tightening, and the guard grep confirms no expected-failure, skip, to-do or focus marker.

## Deviations from Plan

None - plan executed exactly as written. Two small additions inside the plan's intent: a modern-era (2026-07-28) negotiation test through the official client (the plan's objective says "both protocol eras" while its behaviour list names only the legacy leg), and the `auth_callback` literal assertion required by the acceptance criteria.

**Total deviations:** 0 auto-fixed. **Impact:** none on scope.

## Issues Encountered

- A throwaway debug test (to read real responses) was created and deleted before each commit; none is committed.
- Test output prints one JSON log line per request (the log seam); this is expected and not a failure.

## Known Stubs

None.

## Authentication Gates

None.

## User Setup Required

None.

## Threat Flags

None. Mitigations of the plan's threat register now have tests: T-01-31 (401 challenge and bogus-bearer tests), T-01-32 (exact redirect validation with loopback port flexibility only, plain and missing challenge refused, wrong verifier `invalid_grant`, unregistered redirect rendered locally), T-01-27 (guard grep returns 0, CIMD test shown to depend on the interception, no blocker was hidden).

## Next Phase Readiness

- Plan 04 can reuse `test/helpers/oauth-flow.ts` (now with `getJson`, `authorizeAndApprove`, `mcpRaw`) and `vitest.config.ts` unchanged.
- Plan 07 carries the remaining blocker: the authorization server still has not met a real Claude; the local conformance suite is now as complete as it can be without one.
- Phase 2 note: refresh rotation is lazy (finding 1); the phase-2 fallback (Better Auth alone, then a hosted CIMD provider) is not triggered by anything seen here.

## Self-Check: PASSED

- Files exist: apps/server/test/oauth-conformance.test.ts, apps/server/test/helpers/oauth-flow.ts
- Commits are ancestors of HEAD: cf23d79, 90154ab
- Acceptance criteria re-run green: `auth_callback` 1, `127.0.0.1:port/callback` 1, `client_id_metadata_document_supported` 1, `resource_metadata` 1, `client.example/oauth/metadata.json` 1, `publiée par client.example` 1, `invalid_grant` 4, `access_denied` 2, `2025-06-18` 5, guard grep 0; `pnpm --filter @relay/server exec vitest run test/oauth-conformance.test.ts` (19 passed), `pnpm -r run test` (42 passed, none skipped or todo), `pnpm -r run typecheck`, `pnpm exec biome check .`

---
*Phase: 01-spike-de-plateforme-et-choix-fondateurs*
*Completed: 2026-11-28*
