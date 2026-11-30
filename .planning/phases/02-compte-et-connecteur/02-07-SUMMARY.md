---
phase: 02-compte-et-connecteur
plan: 07
subsystem: auth
tags: [oauth-lifetimes, token-exchange-callback, d1-mirror, revocation-guard, connected-claudes, workers-oauth-provider, hono-jsx]

requires:
  - phase: 02-compte-et-connecteur
    provides: GrantMetadataSchema, AccountPropsSchema, session-aware test helpers, consent that writes grants (02-04); InstallerPage and the install guide (02-05); sign-in and the Google path (02-06); shared UI and the log seam (02-01, 02-02)
provides:
  - provider lifetimes - access tokens 3 600 s, refresh tokens 90 days sliding 90 days, 365-day absolute cap from authorizedAt (AUTH-04)
  - connector_grant D1 mirror (created, last seen, revoked) written by tokenExchangeCallback, with a strongly consistent revocation check on refresh and on every /mcp call
  - src/oauth/grants.ts - ACCESS_TOKEN_TTL, REFRESH_TOKEN_TTL, REFRESH_TOKEN_IDLE_TTL, ABSOLUTE_GRANT_CAP_MS, grantIdFromToken, checkGrantActive, onTokenExchange, listConnectedClaudes, findConnectedClaude, revokeConnectedClaude (AUTH-05)
  - /appareils (UI-SPEC P6), /appareils/:grantId/retirer GET and POST (P7), ListRow component, nav item « Claudes connectés », installer banner « Un Claude est déjà relié à votre compte. »
  - smoke step revoke (real HTTP)
affects: [02-08, phase-3]

actuals:
  tokens: 20000
  tasks: 2
  commits: 3

plan_head_before: 3862034fe39fb8a06c673cccca145035ad76db07
plan_head_after: 9f02f4af3d9cf9a0ebc0c3d1d18140c5d1d808c7

tech-stack:
  added: []
  patterns:
    - "D1 wins over eventually consistent KV: the revoke writes connector_grant.revoked_at first, then calls the library; /mcp and the refresh callback read D1, and the list hides D1-revoked grants that KV still returns"
    - "A D1 failure maps to temporarily_unavailable 503 (callback) and plain 503 (/mcp), never to invalid_grant or 401, so an outage cannot revoke a grant"
    - "The 401 for a revoked grant is the library's own invalid_token Bearer challenge byte for byte (a test compares it with the library's answer to a bogus token)"
    - "User id always comes from the session; the library keys grants by user, and the D1 statements repeat user_id, so a foreign grant id can never match"

key-files:
  created:
    - apps/server/migrations/0003_connector_grant.sql
    - apps/server/src/oauth/grants.ts
    - apps/server/src/pages/appareils.tsx
    - apps/server/test/durability.test.ts
    - apps/server/test/connections.test.ts
  modified:
    - apps/server/src/oauth.ts
    - apps/server/src/mcp/handler.ts
    - apps/server/src/app.ts
    - apps/server/src/pages/installer.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/src/ui/page.tsx
    - apps/server/public/assets/relay.css
    - apps/server/scripts/smoke.ts
    - apps/server/test/whoami.test.ts

key-decisions:
  - "Lifetimes of research A2 adopted as configuration (3 600 s / 90 d sliding 90 d / 365 d cap); reversible, owner to confirm before the first external user"
  - "A grant with no mirror row is refused at /mcp and at refresh: the strict reading of the plan; local grants made before migration 0003 must be reconnected"
  - "The absolute cap is checked before D1 is read, so an expired grant answers invalid_grant even during a D1 outage, and its mirror row is marked revoked (best effort) for the audit trail"
  - "The list is built from listUserGrants (all pages, up to 5 x 1 000) joined with one D1 query per user; revoke and the confirmation page reuse the same active list, so a grant beyond the 50 shown can still be reached by its link"
  - "Deleting a user now cuts its connections (FK cascade removes the mirror rows, /mcp answers 401); the whoami « Compte inconnu » branch stays as defence in depth"

patterns-established:
  - "ListRow inside ul.rows: title, tag, metadata lines, action area; the action carries an sr-only suffix naming the row"
  - "Destructive actions: danger-outline link in a list, solid danger button only on the confirmation page (UI-SPEC Extension rule 3)"

requirements-completed: [AUTH-04, AUTH-05]

coverage:
  - id: D1
    description: "A connected Claude that returns 25 hours later, with every web session deleted and no cookie, refreshes its token and calls tools again with no new consent; the mirror row's last_seen_at moves forward"
    requirement: AUTH-04
    verification:
      - kind: integration
        ref: "apps/server/test/durability.test.ts#refreshes after 25 hours with no web session and calls tools again without consent"
        status: pass
    human_judgment: false
  - id: D2
    description: "Refresh tokens slide 90 days at each refresh (refresh at 80 and 160 days succeed), a grant left 91 days ends with invalid_grant, and the grant is refused with invalid_grant past 365 days after the consent even when refreshed every 80 days (the grant disappears from listUserGrants)"
    requirement: AUTH-04
    verification:
      - kind: integration
        ref: "apps/server/test/durability.test.ts#slides, #ends a grant left untouched for 91 days, #caps a grant at 365 days (fake Date clock); mutation with the cap check disabled fails it"
        status: pass
    human_judgment: false
  - id: D3
    description: "A revoked or missing mirror row stops /mcp (401 with the library's invalid_token Bearer challenge, resource_metadata included) and the refresh (invalid_grant) while KV is untouched; a D1 outage answers temporarily_unavailable 503 on the callback and 503 on /mcp and never touches the grant"
    requirement: AUTH-04
    verification:
      - kind: integration
        ref: "apps/server/test/durability.test.ts (revocation is strongly consistent, a D1 outage never kills a grant); mutation with the /mcp guard disabled fails 5 tests"
        status: pass
    human_judgment: false
  - id: D4
    description: "/appareils lists the account's Claudes by last activity in Paris time (name, surface tag, Connecté le, Dernière activité or Aucune activité, Retirer l'accès with sr-only name), the empty state, same-name rows told apart by date, D1-revoked grants hidden, 50-row cap with its note, another account's grants never shown"
    requirement: AUTH-05
    verification:
      - kind: integration
        ref: "apps/server/test/connections.test.ts (GET /appareils, the 50-row cap)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The confirmation page then the same-origin POST cut one Claude off at once (access 401, refresh invalid_grant, mirror row revoked), the other Claude keeps working, the list returns with the success Alert; foreign origin 403, no session redirect, second revoke, foreign or malformed grant id all end on the 404 « Cet accès n'existe plus »; logs hold no identifier"
    requirement: AUTH-05
    verification:
      - kind: integration
        ref: "apps/server/test/connections.test.ts (GET and POST /appareils/:grantId/retirer); mutation with the origin check disabled fails the foreign-origin test"
        status: pass
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (ok revoke, SMOKE OK) over real HTTP against wrangler dev"
        status: pass
    human_judgment: false
  - id: D6
    description: "/installer shows « Un Claude est déjà relié à votre compte. » with « Voir les Claudes connectés » once an active connection exists (and not after revocation or signed out), with all six steps still rendered"
    requirement: AUTH-05
    verification:
      - kind: integration
        ref: "apps/server/test/connections.test.ts (the connected banner of /installer)"
        status: pass
    human_judgment: false
  - id: D7
    description: "The real 24 hours on each Claude surface (web, Desktop, mobile, Claude Code) and the refresh race of two simultaneous refreshes (research Pitfall 8) cannot be reproduced locally"
    requirement: AUTH-04
    verification: []
    human_judgment: true
    rationale: "Fake-clock tests exercise the library's own expiry checks only; real behaviour on each Claude surface is the end-of-phase human check (02-08)."
  - id: D8
    description: "Layout, contrast, keyboard order and screen-reader reading of the list rows, the empty state and the revoke confirmation on 320 to 768 px screens in light and dark"
    verification: []
    human_judgment: true
    rationale: "Tests assert markup, copy and order; the UI-SPEC lists layout and device checks as the manual end-of-phase checklist, and the accessibility-review and critique gates run at phase level."

duration: 17min
completed: 2026-11-30
status: complete
---

# Phase 2 Plan 07: Durable connection and connected Claudes Summary

**Access tokens last an hour, refresh tokens slide 90 days with a 365-day cap, every grant is mirrored in D1 so a revocation cuts /mcp and the refresh at once, and /appareils lists the account's Claudes and removes one through a confirmation page. Proven with a fake clock in workerd (329 tests) and over real HTTP.**

## Performance

- **Duration:** about 17 min (about 15:14 to 15:31 UTC; the start was not timestamped)
- **Tasks:** 2 (Task 1 tracer, Task 2 TDD)
- **Files:** 14 changed (5 created, 9 modified)

## Accomplishments

- Tracer: migration 0003, `src/oauth/grants.ts`, provider options (`accessTokenTTL` 3 600, `refreshTokenTTL` and `refreshTokenIdleTTL` 7 776 000, `tokenExchangeCallback`) and the `/mcp` guard. The tracer feedback gate was re-run end to end because its `<verify>` is automated-only: durability suite, `wrangler d1 migrations apply` (0003 applied), `smoke-local.sh` (SMOKE OK), full suite, typecheck, Biome, then expansion.
- AUTH-04 proof: 15 durability tests with a fake `Date` clock. 25 hours later with no session and no cookie the old token is 401, the refresh is 200 and `ping` names the account; refreshes at 80 and 160 days work; 91 days idle ends the grant; 365 days after consent ends it even when refreshed every 80 days. Mutations (cap check off, `/mcp` guard off) fail 5 tests, so the proofs bite.
- Revocation: D1 `revoked_at` or a missing mirror row gives a 401 whose `WWW-Authenticate` equals, byte for byte, what the library sends for an invalid token (test compares them); refresh gives `invalid_grant`; a D1 outage gives `temporarily_unavailable` 503 on the callback and 503 on `/mcp`, and the grant survives.
- AUTH-05: `/appareils` (UI-SPEC P6) with empty, one, many and 50-row-cap states in Paris time; `/appareils/:grantId/retirer` (P7) with the consequence copy, `Garder l'accès` first in the DOM and the only solid red button; POST revokes D1 first, then the library, for the session user only. Another account's grant, an unknown or malformed id and a second revoke all land on the 404 « Cet accès n'existe plus ». The installer shows the connected banner above all six steps.
- Smoke: new `revoke` step lists the smoke connection on `/appareils`, opens its confirmation, POSTs it with the base origin, expects 302 to `/appareils?retire=1`, then `/mcp` answers 401 (`ok revoke` in the local run).
- Tests: 23 in `connections.test.ts` (RED commit first: the module did not exist), 15 in `durability.test.ts`; a foreign-origin mutation fails the CSRF test.

## Task Commits

1. **Task 1: tracer, lifetimes, D1 grant mirror, revocation guard** - `ba935b7` (feat)
2. **Task 2 RED: connected Claudes, revoke, banner tests** - `74dc010` (test; failed on the missing `appareils.tsx` module)
3. **Task 2 GREEN: /appareils, confirmation, installer banner, smoke revoke** - `9f02f4a` (feat)

**Plan metadata:** committed with STATE.md and ROADMAP.md (docs commit after this summary).

## Files Created/Modified

- `apps/server/migrations/0003_connector_grant.sql` - STRICT mirror table, FK to user with ON DELETE CASCADE, user index
- `apps/server/src/oauth/grants.ts` - lifetimes, token-exchange callback, guard query, list, find and revoke
- `apps/server/src/oauth.ts`, `apps/server/src/mcp/handler.ts` - provider options; revoked-grant 401 and outage 503 before the MCP server is built
- `apps/server/src/pages/appareils.tsx` - list page, confirmation page, GET and POST handlers
- `apps/server/src/ui/components.tsx`, `page.tsx`, `public/assets/relay.css` - `ListRow`, nav item, StatusPage `copy.action`, row and account-line styles (token-only, 40 rem breakpoint)
- `apps/server/src/app.ts`, `src/pages/installer.tsx` - routes, connected banner
- `apps/server/scripts/smoke.ts` - `revoke` step
- `apps/server/test/durability.test.ts`, `connections.test.ts`, `whoami.test.ts`

## Decisions Made

See `key-decisions`. In short: research A2 lifetimes as reversible configuration; a grant without a mirror row is refused; the cap is checked before D1; the active list drives list, confirmation and revoke; a deleted user now cuts its connections.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] whoami « Compte inconnu » test could no longer reach the tool**
- **Found during:** Task 1 (full suite)
- **Issue:** `test/whoami.test.ts` deleted the user row and expected the tool to answer « Compte inconnu ». The new FK cascade removes the mirror row, so `/mcp` now refuses the token (401) before the tool runs. That is the intended consequence (an account that no longer exists is cut off) and it is stricter than before.
- **Fix:** the test now asserts the cascade outcome (401, `invalid_token`); the tool keeps its « Compte inconnu » answer as defence in depth for a read that races a deletion.
- **Files modified:** `apps/server/test/whoami.test.ts`
- **Verification:** full suite 329 passing.
- **Committed in:** `ba935b7`

### Plan interpretation notes (not failures)

- `findConnectedClaude`, `isGrantId` and `CONNECTED_CLAUDES_LIMIT` were added to `grants.ts` beyond the plan's export list; the confirmation page needs the single active grant and the alphabet check is shared.
- The scope hint of the 401 challenge is hard-coded (`mcp:tools`); the byte-for-byte comparison with the library's own challenge pins it, so a provider scope change fails a test.
- `StatusPage` `copy` gained an optional `action` so the 404 can say « Retour aux Claudes connectés »; `src/ui/page.tsx` was already in the plan's file list.
- Grants created before migration 0003 (for example in a developer's `.wrangler/state`) have no mirror row and are refused until reconnected; nothing is deployed yet, so no real user is affected.

---

**Total deviations:** 1 auto-fixed (Rule 1). **Impact on plan:** none on scope; the changed test follows a deliberate consequence of the mirror's cascade.

## Authentication Gates

None.

## Issues Encountered

- A first test of the confirmation page searched the raw HTML for « Garder l'accès » (the apostrophe is escaped in the markup); it now searches the decoded text.
- `/appareils/%2e%2e/retirer` is normalised by URL parsing to `/retirer` before routing, so the dot-segment id was removed from the grant-id cases (it never reaches the handler).
- `smoke-local.sh` ran twice in total (after Task 1 and after Task 2), within Better Auth's 3-sends-a-minute bucket.

## Known Stubs

None.

## Threat Flags

None beyond the plan register. T-02-SC: no package installed. T-02-36 (D1 written first, `/mcp` and refresh consult D1, KV untouched in the tests), T-02-37 (session user only, foreign and malformed id tests), T-02-38 (POST only, `isSameOriginPost`, confirmation page, foreign-origin mutation test), T-02-39 (90-day idle, 365-day cap, fake-clock tests), T-02-40 (503 on outage, unit and `/mcp` tests), T-02-41 (grant events carry an outcome, route logged as its template, console canaries), T-02-42 (`revoked_at` kept, `grant_revoked` event) are covered.

## User Setup Required

None.

## Next Phase Readiness

Ready for 02-08 (deploy and end-of-phase checks). Carried to the 02-08 human checklist:

- The real 24 hours on each Claude surface (web, Desktop, mobile, Claude Code) and the double-refresh race of research Pitfall 8, neither reproducible locally.
- Owner confirmation of the A2 lifetimes (3 600 s, 90 days sliding, 365 days).
- Visual, contrast, keyboard and screen-reader checks of `/appareils`, the confirmation page and the installer banner, plus the accessibility-review and critique gates (D8).
- KV propagation of a revocation at other edge locations is bounded by the D1 guard for `/mcp` and refresh; the page says « coupée en quelques instants ».

## Self-Check: PASSED

Files found: migration 0003, `grants.ts`, `appareils.tsx`, `durability.test.ts`, `connections.test.ts`, `oauth.ts`, `handler.ts`, `smoke.ts`. Commits found on HEAD: `ba935b7`, `74dc010`, `9f02f4a`. Final run: 329 tests passing, typecheck clean, Biome clean, `SMOKE OK` with `ok revoke`.

---
*Phase: 02-compte-et-connecteur*
*Completed: 2026-11-30*
