---
phase: 02-compte-et-connecteur
plan: 04
subsystem: auth
tags: [oauth-consent, hmac-proof, whoami, workers-oauth-provider, hono-jsx, mcp, d1]

requires:
  - phase: 02-compte-et-connecteur
    provides: readSession, isSameOriginPost, safeNext, test sign-in helpers (02-03); Page, Card, DefinitionList, Alert, Button, renderPage, renderStatus (02-02); createAuth and the D1 auth tables (02-01)
provides:
  - /authorize as a session-gated consent page (UI-SPEC P4) that names the account (display name + e-mail) before the application, the publisher and the destination
  - src/auth/account.ts - AccountPropsSchema, GrantMetadataSchema, grantMetadataFor, resolveAccount, signAccountProof, verifyAccountProof
  - whoami MCP tool (read-only, identity resolved from D1 at call time); ping and /mcp moved to the real account
  - French status pages for malformed request, unverifiable client, expired handle and refused origin (library wording never rendered)
  - test helpers TEST_EMAIL, TEST_NAME, testIp, signInTestUser and session-aware startAuthorize / submitConsent / connectAndGetToken / authorizeAndApprove
  - smoke consent step on the account the smoke signed in, whoami asserted in both protocol eras
affects: [02-05, 02-06, 02-07, 02-08]

actuals:
  tokens: 20000
  tasks: 2
  commits: 2

plan_head_before: 8a30fdb986c870e66ba3d6fe5bccf978dbb153bd
plan_head_after: bd0288dac0a76e15622dd6fdfecaabfb9ee80556

tech-stack:
  added: []
  patterns:
    - "Consent approval is bound to the displayed account by an HMAC proof of handle + userId, sub-keyed from BETTER_AUTH_SECRET over a fixed label, verified in constant time BEFORE approveConsent so a refused approval does not consume the handle"
    - "Grants carry only { userId, authorizedAt } (strict schema at write and read) and metadata { v, client <= 64, domain?, surface }; the e-mail and the name are read from the EU D1 at tool-call time"
    - "Library errors are mapped to fixed French status pages through StatusPage copy overrides; the library description is never rendered"
    - "Gate order of the consent route: parseAuthRequest (library routing kept) -> session -> emailVerified -> display name -> describeConsent / beginConsent"

key-files:
  created:
    - apps/server/src/auth/account.ts
    - apps/server/src/mcp/tools/whoami.ts
    - apps/server/test/authorize-consent.test.ts
    - apps/server/test/whoami.test.ts
  modified:
    - apps/server/src/authorize.tsx
    - apps/server/src/mcp/handler.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/tools/ping.ts
    - apps/server/src/ui/page.tsx
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/oauth-flow.ts
    - apps/server/test/tracer.flow.test.ts
    - apps/server/scripts/smoke.ts
  deleted:
    - apps/server/src/spike/identity.ts

key-decisions:
  - "The POST gates repeat the GET gates (unverified e-mail -> 403, empty display name -> /bienvenue) so a stale form cannot approve for an account the page could not have named"
  - "Deny needs no session and no proof (declining is always safe); only approval is bound to the account"
  - "A decision-phase AuthorizationError (missing, unbound, expired or consumed handle) always maps to the expired page, whether or not the library supplied a redirect target"
  - "The sign-in redirect keeps the original query as the allow-listed next; a query that safeNext refuses (over 2048 characters) answers the invalid-request page instead of losing the request"
  - "Non-local smoke runs take an existing session from SMOKE_SESSION_COOKIE (never printed); local runs sign in through the dev mailbox as before"

patterns-established:
  - "Test suites reach the consent page through startAuthorize (signed in by default, session: null for anonymous) and submitConsent (account_proof, Origin overridable)"
  - "Hidden form fields of the consent form are exactly handle, scope (one per granted scope) and account_proof"

requirements-completed: [AUTH-03]

coverage:
  - id: D1
    description: "A signed-in user opening /authorize sees « Relier un Claude à votre compte », the account card first (« Cet accès sera relié au compte », display name, e-mail), then application, publisher, destination, the scopes, the verification sentence and two equal buttons; CSP has no form-action, X-Frame-Options DENY"
    requirement: AUTH-03
    verification:
      - kind: integration
        ref: "apps/server/test/tracer.flow.test.ts#connects a Claude-style DCR client to the signed-in account and names it"
        status: pass
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (ok consent, SMOKE OK) over real HTTP against wrangler dev"
        status: pass
    human_judgment: false
  - id: D2
    description: "Approval binds the grant to the account the page named: a tampered proof or a changed session is refused with « Votre compte a changé… », the handle is not consumed, the page is shown again for the current account with a fresh proof, and the grant then names that account"
    requirement: AUTH-03
    verification:
      - kind: integration
        ref: "apps/server/test/authorize-consent.test.ts#refuses A's proof under B's session, re-renders for B, and grants B"
        status: pass
      - kind: integration
        ref: "apps/server/test/tracer.flow.test.ts (tampered proof 400, genuine proof 302); guard mutation (proof check disabled) fails both tests"
        status: pass
    human_judgment: false
  - id: D3
    description: "The connected Claude gets « Ce Claude est relié au compte de {nom} ({e-mail}) sur Relay. » from whoami, resolved from D1 at call time: a rename shows up, an empty name changes the sentence, a deleted account answers « Compte inconnu : reconnectez ce Claude. »"
    requirement: AUTH-03
    verification:
      - kind: integration
        ref: "apps/server/test/whoami.test.ts"
        status: pass
      - kind: other
        ref: "smoke legacy-era step calls whoami and expects the signed-in display name; modern-era step expects whoami in tools/list"
        status: pass
    human_judgment: false
  - id: D4
    description: "Grant props stay { userId, authorizedAt } with a Better Auth id, grant metadata holds only { v, client, domain?, surface }, and a scan of OAUTH_KV after a full connection finds neither the e-mail nor the display name; the console holds no e-mail, name, proof, code, token or secret"
    requirement: AUTH-03
    verification:
      - kind: integration
        ref: "apps/server/test/tracer.flow.test.ts#keeps every personal datum out of OAUTH_KV, #rejects grant props that carry anything but userId and authorizedAt, and the console assertions of the first test"
        status: pass
    human_judgment: false
  - id: D5
    description: "The spike identity (fixed account, access code) no longer exists in code, helpers or smoke; the shared helpers sign a real account in and the 19 conformance tests, image-probe, measure-text, securite and log suites pass without edits"
    requirement: AUTH-03
    verification:
      - kind: other
        ref: "test ! -f apps/server/src/spike/identity.ts; grep for spike/identity, access_code, SPIKE_ACCESS_CODE, accessCode, SPIKE_ACCOUNT_EMAIL in the plan's files returns 0"
        status: pass
      - kind: integration
        ref: "apps/server/test/oauth-conformance.test.ts (19 tests, unchanged) and the full suite, 241 passing"
        status: pass
    human_judgment: false
  - id: D6
    description: "Failure pages: a malformed request, an unverifiable client, an expired handle and a refused origin each get a French status page under the consent CSP, never the library's English text; a foreign origin does not spend the handle; signed-out and nameless users are routed to /connexion and /bienvenue with the allow-listed next"
    requirement: AUTH-03
    verification:
      - kind: integration
        ref: "apps/server/test/authorize-consent.test.ts#gates before the consent page, #French failure pages, never the library's words"
        status: pass
    human_judgment: false
  - id: D7
    description: "A hostile 95-character client name containing <script> is escaped, wraps whole on the page and is cut to 64 characters in the grant label; the loopback warning shows for a 127.0.0.1 redirect; an empty display name still renders the e-mail"
    requirement: AUTH-03
    verification:
      - kind: integration
        ref: "apps/server/test/authorize-consent.test.ts#hostile and unusual client data"
        status: pass
    human_judgment: false
  - id: D8
    description: "The consent page reads as the heaviest, unmistakable account block on 320 to 768 px screens in light and dark, with keyboard order, VoiceOver or TalkBack reading and the equal-size stacked buttons"
    verification: []
    human_judgment: true
    rationale: "Tests assert markup, copy and order; the UI-SPEC lists layout, contrast, screen-reader and device checks as the manual end-of-phase checklist, and the accessibility-review and critique gates run at phase level."

duration: 8min
completed: 2026-11-30
status: complete
---

# Phase 2 Plan 04: Consent that names the account Summary

**`/authorize` is now a session-gated consent page that names the user's account first and binds the approval to it with an HMAC proof; the grant carries only a Better Auth id, `whoami` names the account from D1, and the spike identity is gone from code, helpers and smoke. Proven in workerd (241 tests) and over real HTTP.**

## Performance

- **Duration:** about 8 min (14:57 to 15:05 UTC)
- **Tasks:** 2 (Task 1 tracer, Task 2 TDD)
- **Files:** 14 changed (4 created, 9 modified, 1 deleted)

## Accomplishments

- Tracer: `src/auth/account.ts` (strict props and metadata schemas, `resolveAccount` on D1, `signAccountProof` / `verifyAccountProof`), the rewritten consent page in the focus shell (UI-SPEC P4 order: account card, application facts, loopback warning, consequences, verification sentence, two equal buttons), `whoami`, `ping` and `/mcp` on the real account, `src/spike/identity.ts` deleted, helpers and smoke rewritten. The tracer feedback gate ran in non-interactive mode: its `<verify>` is automated-only, so it was re-run end to end (vitest on tracer and conformance, `smoke-local.sh` with `ok signin`, `ok consent`, `SMOKE OK`, full suite, typecheck, Biome) before expanding.
- Account binding: the proof is computed on GET from the handle and the session user, checked on POST against the current session before `approveConsent`. A mismatch re-renders the page for the current account with a fresh proof and the French « Votre compte a changé… » alert, and the handle stays usable. A guard mutation (proof check forced off) fails two tests, so the account-switch case is not vacuous.
- The 19 conformance tests, image-probe, measure-text, securite and log suites pass with the new helpers and no edit to those files; the consent routing keeps `parseAuthRequest` first, so PKCE and unregistered-redirect refusals still precede any session check.
- Task 2 added 12 consent cases and 4 whoami cases (gates, four French failure pages, expired handle, foreign origin keeping the handle, no-session approval, account switch end to end, hostile client name, loopback warning, empty-name card, rename, empty name, deleted account). They passed on their first run because Task 1's implementation already covered them (no RED failure, as in 02-03), and the mutation above confirmed they bite.

## Task Commits

1. **Task 1: tracer, consent naming the account, account proof, whoami, spike identity removed** - `898811e` (feat)
2. **Task 2: consent edge cases and whoami follow-the-account tests** - `bd0288d` (test; no source change was needed)

## Decisions Made

See `key-decisions` in the frontmatter. In short: POST repeats the GET gates; deny needs neither session nor proof; any decision-phase library error is the expired page; a too-long query answers the invalid-request page; non-local smoke takes `SMOKE_SESSION_COOKIE`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Shared UI needed two small extensions the plan did not list**
- **Found during:** Task 1
- **Issue:** `renderStatus` could not carry fixed per-flow copy or the consent CSP (no `form-action`), and `relay.css` had no classes for the account card, the scope list or the verification sentence. The plan's file list names neither `src/ui/page.tsx` nor `relay.css`.
- **Fix:** optional `copy` and `csp` on `StatusPage` / `renderStatus` (defaults unchanged, the UI contract tests still pass); eight token-only rules under a consent section of `relay.css` (the token-rule test still passes).
- **Files modified:** `apps/server/src/ui/page.tsx`, `apps/server/public/assets/relay.css`
- **Verification:** `ui-contract.test.ts` and the full suite pass.
- **Committed in:** `898811e`

**2. [Rule 2 - Missing critical] POST repeats the verified-e-mail and display-name gates**
- **Found during:** Task 1
- **Issue:** the plan states the gates for GET only. A form rendered before an account change could be posted by a session that the GET would have turned away (e-mail no longer verified, name emptied).
- **Fix:** shared `gateFor` used by both handlers: unverified e-mail answers the 403 page, an empty name redirects to `/bienvenue?next=`.
- **Files modified:** `apps/server/src/authorize.tsx`
- **Committed in:** `898811e`

**3. [Rule 2 - Missing critical] Smoke on a non-local base had no way to hold a session**
- **Found during:** Task 1
- **Issue:** with the access code gone, the consent step needs a signed-in session, and only local bases have the dev mailbox the signin step reads. A deployed-base run (plan 02-08) would have failed with an unclear message.
- **Fix:** `SMOKE_SESSION_COOKIE` is read for non-local bases and never printed; without it the consent step fails with an explicit message.
- **Files modified:** `apps/server/scripts/smoke.ts`
- **Committed in:** `898811e`

### Plan interpretation notes (not failures)

- The vitest bindings `SPIKE_ACCESS_CODE` and `SPIKE_ACCOUNT_EMAIL`, the `Env` typings and the wrangler `SPIKE_ACCOUNT_EMAIL` var remain: the plan says the remaining spike configuration keys disappear in 02-08. No source file reads them any more. The `bad_code` value of the log enum also stays (`log.test.ts` still asserts it) until 02-08.
- The failure pages keep the default action button « Retour à l'installation » toward `/installer`, which only exists from 02-05; until then it answers the French 404 page.
- The consent page shows the e-mail as the heavy line when the display name is empty (defence in depth), and no other placeholder.

---

**Total deviations:** 3 auto-fixed (1 Rule 3, 2 Rule 2). **Impact on plan:** none on scope; two close real gaps (stale form after an account change, smoke on a deployed base), one is an enabling extension of shared UI.

## Authentication Gates

None.

## Issues Encountered

- A first assertion compared the e-mail's position against the first « Autoriser l'accès », which is in `<title>`; the test now measures inside `<main>`.
- `smoke-local.sh` ran once (first attempt passed); it was not repeated to stay clear of Better Auth's 3-sends-a-minute bucket.

## Known Stubs

None. Deliberate forward references, not stubs:

- « Claudes connectés » named in the removal sentence and the action of the failure pages toward `/installer`: both pages arrive in 02-05 and 02-07.
- Grant props `authorizedAt` and the D1 mirror of grants for the connected-Claudes list: 02-07.

## Threat Flags

None beyond the plan register. T-02-19 (account proof, emailVerified gate, account-switch test), T-02-20 (library handle and `__Host-` cookie, `isSameOriginPost` first, foreign-origin test keeps the handle), T-02-21 (hono/jsx escaping, hostile-name test, metadata cut to 64), T-02-22 (strict props, metadata schema, KV scan), T-02-23 (French pages, library text asserted absent), T-02-24 (identity from D1 at call time, rename and delete tests) are covered. T-02-SC: no package installed.

Open owner item carried to the 02-08 checklist (SKELETON.md "Identity" row): global OAUTH_KV grant keys now carry the pseudonymous Better Auth user id (random; its link to an e-mail exists only in the EU D1). The /securite sentence about KV stays true; the owner confirms the PLAT-04 reading before the first external user.

## User Setup Required

None.

## Next Phase Readiness

Ready for 02-05 (install guide): the consent route, the account proof, `whoami` and the sign-in helpers are in place, and `/installer` is the destination the sign-in and failure pages already point to. The real-browser checks (D8 here, D8 and D9 of 02-03) and the accessibility-review and critique gates stay for the end of the phase.

## Self-Check: PASSED

Files found: `account.ts`, `whoami.ts`, `authorize.tsx`, `authorize-consent.test.ts`, `whoami.test.ts`, `oauth-flow.ts`, `smoke.ts`; `src/spike/identity.ts` absent. Commits found on HEAD: `898811e`, `bd0288d`. Final run: 241 tests passing, typecheck clean, Biome clean, `SMOKE OK` with `ok signin` and `ok consent`.

---
*Phase: 02-compte-et-connecteur*
*Completed: 2026-11-30*
