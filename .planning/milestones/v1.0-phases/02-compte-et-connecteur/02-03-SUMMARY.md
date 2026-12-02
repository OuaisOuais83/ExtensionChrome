---
phase: 02-compte-et-connecteur
plan: 03
subsystem: auth
tags: [better-auth, email-otp, hono-jsx, csrf, open-redirect, resend, d1, wrangler-smoke]

requires:
  - phase: 02-compte-et-connecteur
    provides: createAuth, AuthMailer, NO_MAIL and the log seam (02-01); Page, Field, Alert, Button, renderPage, renderStatus and relay.css (02-02)
provides:
  - E-mail code sign-in without a password, account created at the first sign-in (GET /connexion, POST /connexion/email, GET and POST /connexion/code)
  - src/auth/internal.ts - callAuth (internal Request to Better Auth's handler), forwardSetCookies, readSession, isSameOriginPost, SessionUser
  - src/auth/next-url.ts - safeNext allow-list (open-redirect guard)
  - src/email/sender.ts - EmailSender, selectSender (fail closed), buildSignInMail, mailerFor, trackedMailer, testOutbox, dev mailbox, Resend over fetch
  - /bienvenue display-name step and POST /deconnexion; navigation that follows the session (Se connecter or a POST Se déconnecter form)
  - test/helpers/signin.ts - post, page, signIn, codeSentTo, freshEmail, freshIp, decode for later suites
  - smoke step signin (local bases): code read from the local dev mailbox, account named before the OAuth steps; smoke-local completes .dev.vars and applies local migrations
affects: [02-04, 02-05, 02-06, 02-07, 02-08]

actuals:
  tokens: 19000
  tasks: 2
  commits: 4

plan_head_before: 463dfb78b8a57fcd47d6cbb9a7f73ff759137662
plan_head_after: 5501cfb890a0a1a9636bfcb5a7c8645d89596b70

tech-stack:
  added: []
  patterns:
    - "Every sign-in write is an internal JSON Request to auth.handler (callAuth), never auth.api: the handler path applies the rate limiter"
    - "State-changing form routes check isSameOriginPost first: Sec-Fetch-Site decides when present, else Origin must equal PUBLIC_BASE_URL"
    - "The send outcome is read from a per-request tracked mailer, because Better Auth swallows sender errors and answers 200"
    - "Transport selection fails closed: test and dev-mailbox only on http://localhost or http://127.0.0.1"
    - "Redirect targets are rebuilt from safeNext, an allow-list, never from raw input"

key-files:
  created:
    - apps/server/src/auth/internal.ts
    - apps/server/src/auth/next-url.ts
    - apps/server/src/email/sender.ts
    - apps/server/src/pages/connexion.tsx
    - apps/server/src/pages/bienvenue.tsx
    - apps/server/test/auth-signin.test.ts
    - apps/server/test/next-url.test.ts
    - apps/server/test/helpers/signin.ts
  modified:
    - apps/server/src/app.ts
    - apps/server/src/ui/page.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/src/pages/securite.tsx
    - apps/server/public/assets/relay.css
    - apps/server/scripts/smoke.ts
    - apps/server/scripts/smoke-local.sh

key-decisions:
  - "isSameOriginPost lets Sec-Fetch-Site decide whenever the header is present (same-origin passes, anything else refuses, even with a matching Origin); only without it must Origin equal the public origin. Origin: null alone is refused"
  - "safeNext refuses //, backslash-encoded and %2f/%5c forms in the path part only; the query of /authorize legitimately carries URL-encoded slashes (redirect_uri, resource, a CIMD client_id) and rejecting them would have sent every real consent flow to /installer"
  - "A tracked mailer decides between the code page and the 502: Better Auth awaits sendVerificationOTP but swallows its error and answers 200"
  - "A user who already has a name and posts /bienvenue is passed on to next without a write: the step is for new accounts only"
  - "Locked-out and expired codes share the generic sentence for now (plan scope); 02-06 gives them their screens. A 429 on the code step already uses the UI-SPEC sentence"

patterns-established:
  - "Pages that fail a submit render one error summary Alert (tabindex -1, autofocus) with a link to the field, plus the inline field error; the field then does not autofocus"
  - "Test suites sign in through the real routes with test/helpers/signin.ts and a unique CF-Connecting-IP per call"

requirements-completed: [AUTH-01]

coverage:
  - id: D1
    description: "A visitor enters an e-mail address on /connexion, receives a six-digit code (subject « {code} est votre code de connexion Relay »), types it and gets a session cookie; the account is created at the first sign-in and every Set-Cookie line is forwarded"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#POST /connexion/code signs a new visitor in, forwarding every Set-Cookie of Better Auth"
        status: pass
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (ok signin, SMOKE OK) over real HTTP against wrangler dev"
        status: pass
    human_judgment: false
  - id: D2
    description: "A fourth code request from one address within a minute answers 429 with Retry-After and the rate-limit sentence, the field keeping its value; no sign-in write bypasses auth.handler"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#POST /connexion/email answers 429 with Retry-After on the fourth request"
        status: pass
      - kind: other
        ref: "grep -rhoE 'auth\\.api\\.(signInEmailOTP|sendVerificationOTP)' apps/server/src returns 0 matches"
        status: pass
    human_judgment: false
  - id: D3
    description: "POST /connexion/email, /connexion/code, /bienvenue and /deconnexion are accepted only when Sec-Fetch-Site is same-origin or Origin equals PUBLIC_BASE_URL; anything else gets the French 403 page"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts (refuses a post that is neither same-origin nor from our origin; accepts Origin null with Sec-Fetch-Site same-origin; cross-origin 403 on code, bienvenue, deconnexion)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The answer to a code request is identical for a known and an unknown address, and no address, code or secret reaches the console"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#answers a known and an unknown address identically"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#console hygiene never logs an address, a code or a secret during a whole sign-in"
        status: pass
    human_judgment: false
  - id: D5
    description: "The e-mail transport fails closed: test and dev-mailbox refuse a deployed base, an unknown value and an unconfigured resend throw, resend posts to api.resend.com with a bearer key and a failure carries no provider text, the dev mailbox table is created on first use"
    requirement: AUTH-01
    verification:
      - kind: unit
        ref: "apps/server/test/auth-signin.test.ts#selectSender"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#send failure answers 502 with the French sentence and no provider text"
        status: pass
    human_judgment: false
  - id: D6
    description: "After the first sign-in the user names the account on /bienvenue (2 to 80 characters), written through update-user; the next destination is always allow-listed; /bienvenue without a session goes to /connexion?next=%2Fbienvenue"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#GET /bienvenue and #POST /bienvenue"
        status: pass
      - kind: unit
        ref: "apps/server/test/next-url.test.ts"
        status: pass
    human_judgment: false
  - id: D7
    description: "A signed-in user signs out from the navigation (POST /deconnexion), the cookie is cleared, the old cookie opens nothing, and « Vous êtes déconnecté. » is shown"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#POST /deconnexion and #navigation follows the session"
        status: pass
    human_judgment: false
  - id: D8
    description: "Browsers send Origin: null on a form POST under Referrer-Policy no-referrer while Sec-Fetch-Site stays same-origin; the rule relies on that behaviour in real Chrome, Safari and Firefox"
    verification: []
    human_judgment: true
    rationale: "The Fetch standard says so and the test sends exactly those headers, but no real browser is available to the executor; the end-of-phase human check signs in from a real browser."
  - id: D9
    description: "Layout and wording of /connexion, the code page and /bienvenue at 320 to 768 px, light and dark, with the summary focus and keyboard order"
    verification: []
    human_judgment: true
    rationale: "The UI-SPEC lists these as a manual phase-gate checklist; tests assert markup and copy, not rendered layout."

duration: 10min
completed: 2026-11-30
status: complete
---

# Phase 2 Plan 03: E-mail code sign-in Summary

**A visitor creates an account with a six-digit e-mailed code, names it on `/bienvenue`, signs back in and out, through plain forms that call Better Auth's own handler (rate limit kept), behind a same-origin rule, an allow-listed `next` and a fail-closed mail transport; proven in workerd and over real HTTP through the local dev mailbox.**

## Performance

- **Duration:** about 10 min (14:44 to 14:54 UTC)
- **Tasks:** 2 (Task 1 tracer, Task 2 TDD)
- **Files:** 15 changed (8 created, 7 modified)

## Accomplishments

- Tracer: `/connexion` and the code page (UI-SPEC P1, P2) in the focus shell, `POST /connexion/email` and `POST /connexion/code` through `callAuth`, the three-transport sender, `safeNext`, the smoke step. The tracer feedback gate ran in non-interactive mode: its `<verify>` is automated-only, so it was re-run end to end (vitest, `smoke-local.sh` with `ok signin` and `SMOKE OK`, full suite, typecheck, Biome) before expanding.
- `callAuth` builds a JSON POST to `{base}/api/auth{path}`, copies only the cookie and `cf-connecting-ip`, sets `Origin` to the public origin after our own check, and returns `auth.handler(request)`. The fourth send inside a minute is a 429 in workerd.
- The mail follows the UI-SPEC copy exactly (subject digits and product name only, plain-text and HTML parts with the same sentences, light-theme hex values, no link, no image, no `http`). The `dev_mailbox` D1 table exists only where the dev transport ran, never through a migration.
- `/bienvenue` (research A4) writes the name through `/update-user` with the user's own cookie; `POST /deconnexion` signs out through `/sign-out`, forwards the clearing cookies and keeps `next` only when allow-listed. `NAV_ITEMS` gains « Se connecter » (signed out) and a POST « Se déconnecter » form (signed in); `/securite`, `/security` and the HTML 404 page compute the state from the session.
- `smoke-local.sh` completes `.dev.vars` from the example and applies the local D1 migrations before wrangler dev starts; `smoke.ts` signs a fresh `smoke-<hex>@relay.invalid` in through the dev mailbox read with `wrangler d1 execute --local --json`, names it, and never prints an address, code or cookie.

## Task Commits

1. **Task 1: tracer, e-mail code sign-in** - `8f93247` (feat)
2. **Task 2 RED: welcome step, sign-out, navigation, next corpus** - `7af2162` (test, 16 failing tests)
3. **Task 2 GREEN: /bienvenue, /deconnexion, session-aware navigation** - `b4f1681` (feat)
4. **Follow-up: library refuses a foreign Origin on a cookie-bearing request** - `5501cfb` (test)

Task 2 RED note: the `next-url` corpus passed on its first run because `safeNext` was already written in Task 1 (the plan places it in the tracer); the 16 failures were the `/bienvenue`, `/deconnexion` and navigation behaviours.

## Decisions Made

See `key-decisions` in the frontmatter. In short: `Sec-Fetch-Site` decides when present; the encoded-slash refusal in `safeNext` applies to the path only; a tracked mailer reports the send outcome; the name step is for new accounts only.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Better Auth swallows sender errors and answers 200**
- **Found during:** Task 1 (the 502 tests)
- **Issue:** research Pitfall 10 says an awaited `sendVerificationOTP` that throws surfaces as an error. In 1.7.28 `runInBackgroundOrAwait` wraps the await in a try/catch that only logs, so `send-verification-otp` returns 200 even when the mail never left; the user would wait for a code that never arrives.
- **Fix:** `trackedMailer(env)` records per request whether a send was delivered; `connexionEmailPost` shows the code page only when the response is 2xx and a send was delivered, otherwise the 502 page with the French sentence.
- **Files modified:** `apps/server/src/email/sender.ts`, `apps/server/src/pages/connexion.tsx`
- **Verification:** two 502 tests (Resend answering 500 with provider text, and an unknown transport); the provider text never reaches the page.
- **Committed in:** `8f93247`

**2. [Rule 1 - Bug] safeNext as written would break the consent flow of 02-04**
- **Found during:** Task 1 (writing the corpus)
- **Issue:** the plan says `safeNext` refuses any `//`, `%2f` and `%5c` in the value. A real `/authorize` query carries `redirect_uri=https%3A%2F%2Fclaude.ai%2F...`, `resource=...` and a CIMD `client_id` URL, all URL-encoded, so every real sign-in before consent would have fallen back to `/installer`. 02-04 states that `safeNext` must accept the original authorize URL.
- **Fix:** the `//` and encoded-slash/backslash checks apply to the path part (before the `?`), a raw backslash or any control character is refused everywhere, and the leading allow-list is unchanged. Every corpus entry of the plan still falls back, and a realistic encoded authorize query is added as an accepted case.
- **Files modified:** `apps/server/src/auth/next-url.ts`, `apps/server/test/next-url.test.ts`
- **Committed in:** `8f93247`, `7af2162`

**3. [Rule 2 - Missing critical] Sec-Fetch-Site is decisive when present**
- **Found during:** Task 1
- **Issue:** the plan accepts `Sec-Fetch-Site: same-origin` "or else" a matching Origin. A request carrying `Sec-Fetch-Site: cross-site` together with a forged matching `Origin` would pass the second branch.
- **Fix:** when the header is present only `same-origin` passes; the Origin comparison applies only when it is absent. Tested (cross-site with matching Origin gives 403).
- **Files modified:** `apps/server/src/auth/internal.ts`
- **Committed in:** `8f93247`

**4. [Rule 3 - Blocking] Missing building blocks**
- **Found during:** Task 1
- **Issue:** `Field` had no `placeholder` prop (UI-SPEC P1 requires `prenom@societe.fr`), `relay.css` had no layout class for a form page, the caption, or a form inside the navigation, and Biome refuses an export from a test file and a control character in a regex.
- **Fix:** `placeholder` prop on `Field`; `.form-page`, `.caption`, `.nav form` and `.nav .btn--link` rules using tokens only (the token-rule test still passes); a character-code loop instead of a control-character regex; shared helpers moved to `test/helpers/signin.ts`.
- **Files modified:** `apps/server/src/ui/components.tsx`, `apps/server/public/assets/relay.css`, `apps/server/src/auth/next-url.ts`, `apps/server/test/helpers/signin.ts`
- **Committed in:** `8f93247`

### Plan interpretation notes (not failures)

- `/connexion/code` already answers a 429 with the UI-SPEC verify sentence and `Retry-After`; locked-out and expired codes use the generic sentence as the plan states, with the log steps `code_locked` and `code_expired` recorded. 02-06 owns their screens.
- The error summary of a wrong code lists the field error as a link (`#code`), per the UI-SPEC summary rule.
- Better Auth checks the origin only on requests that carry a cookie, and the library skips that check when `NODE_ENV` is `test`; the foreign-Origin test therefore sends a cookie, and our own `isSameOriginPost` is what the suites exercise for cookie-less posts.

---

**Total deviations:** 4 auto-fixed (2 Rule 1, 1 Rule 2, 1 Rule 3). **Impact on plan:** none on scope; two corrections (1, 2) would otherwise have broken the send-failure page and the 02-04 consent hand-off.

## Authentication Gates

None.

## Issues Encountered

- `wrangler d1 migrations apply --local` runs non-interactively (no prompt) with stdin closed; `smoke-local.sh` relies on that.
- wrangler prints a proxy warning on every invocation; it is harmless and the smoke output filters nothing.
- Running the smoke twice within a minute from one machine shares Better Auth's per-address bucket (3 sends a minute): a fourth run in the same minute would hit the 429. One run sends one code.

## Known Stubs

None. Deliberate forward references, not stubs:

- Locked-out and expired code screens, and the Google row: 02-06.
- The default destination `/installer` exists only from 02-05; until then it answers the French 404 page (tests assert the Location header only, as the plan says).

## Threat Flags

None beyond the plan register. T-02-11 (same-origin rule, 403 tests), T-02-12 (`safeNext` corpus), T-02-13 (handler-only writes, 4th send 429, guard grep 0), T-02-14 (known and unknown identical), T-02-15 (console canary test), T-02-16 (fail-closed transports, unit tests), T-02-17 (fixed subject, validated recipient), T-02-18 (no pre-sign-in session, sign-out clears and invalidates, tested) are covered. T-02-SC: no package installed.

## User Setup Required

None for local work. A deployed host needs `EMAIL_TRANSPORT=resend`, `RESEND_API_KEY` and a real `EMAIL_FROM` (plan 02-08 and 01-07).

## Next Phase Readiness

Ready for 02-04 (consent page): `readSession`, `isSameOriginPost`, `safeNext` (accepts the encoded `/authorize?...` query), `testOutbox`, `test/helpers/signin.ts` and the `POST /deconnexion` route with an allow-listed `next` exist. The real-browser check of `Origin: null` under no-referrer (D8) and the UI-SPEC layout checklist (D9) remain for the end of the phase.

## Self-Check: PASSED

Files found: `internal.ts`, `next-url.ts`, `sender.ts`, `connexion.tsx`, `bienvenue.tsx`, `auth-signin.test.ts`, `next-url.test.ts`, `helpers/signin.ts`. Commits found on HEAD: `8f93247`, `7af2162`, `b4f1681`, `5501cfb`. Final run: 225 tests passing, typecheck clean, Biome clean, `SMOKE OK` with `ok signin`.

---
*Phase: 02-compte-et-connecteur*
*Completed: 2026-11-30*
