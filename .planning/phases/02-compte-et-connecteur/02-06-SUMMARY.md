---
phase: 02-compte-et-connecteur
plan: 06
subsystem: auth
tags: [better-auth, google-oauth, email-otp, hono-jsx, d1, workerd, fetch-spy]

requires:
  - phase: 02-compte-et-connecteur
    provides: createAuth with the Google provider, validateUserInfo and the account token hook (02-01); callAuth, forwardSetCookies, safeNext, trackedMailer, ConnexionPage and CodePage (02-03); /installer destination (02-05)
provides:
  - Google sign-in end to end - GET /connexion/google (start), GET /api/auth/callback/google (the only public Better Auth endpoint), divider and text-only link shown only when both credentials are set
  - Public allow-list of /api/auth - every other method and path answers the 404 page (HTML for browsers, plain text otherwise)
  - Every state of the code page - wrong, locked (403), expired (400), verify rate limit (429 + Retry-After), resend confirmation, send failure (502), prefilled change of address
  - test/auth-google.test.ts - offline Google flow through a fetch spy on the token endpoint
affects: [02-07, 02-08]

actuals:
  tokens: 11000
  tasks: 2
  commits: 3

plan_head_before: 35bf42fc221c04ad0f841f0012d723ba995c4a9a
plan_head_after: 258e27c536f1a31e624a824991c11c944037e953

tech-stack:
  added: []
  patterns:
    - "Google is tested offline: a vi.spyOn(globalThis, 'fetch') answers only https://oauth2.googleapis.com/token with an unsigned id_token (alg none); Better Auth only decodes it"
    - "The OAuth callback is forwarded to the library untouched; the app only reads the Location to log the outcome and to turn an /api/auth/* error destination into /connexion?erreur=google"
    - "Better Auth's answer codes (INVALID_OTP, TOO_MANY_ATTEMPTS, OTP_EXPIRED) are mapped to our own layouts; a wrong code is told apart from an exhausted or vanished one by reading the verification row"

key-files:
  created:
    - apps/server/test/auth-google.test.ts
  modified:
    - apps/server/src/pages/connexion.tsx
    - apps/server/src/app.ts
    - apps/server/src/auth/create-auth.ts
    - apps/server/public/assets/relay.css
    - apps/server/test/auth-signin.test.ts

key-decisions:
  - "The locked layout appears on the THIRD wrong answer, not the fourth: after a wrong code the page reads the verification value (<hash>:<tries>) and shows the locked layout when tries reaches OTP_ALLOWED_ATTEMPTS. An unreadable row falls back to the wrong-code page; the library's own TOO_MANY_ATTEMPTS (fourth try, even with the right code) renders the same locked layout"
  - "A missing verification row after INVALID_OTP renders the expired layout, as UI-SPEC maps 'OTP_EXPIRED or missing verification' to one state"
  - "The Google start and callback use NO_MAIL, not mailerFor: neither path sends mail, and a misconfigured mail transport must not break Google sign-in"
  - "ConnexionPage.google is a required prop, so a future caller cannot forget to hide the Google link"
  - "The locked and expired layouts keep the caption and the h1 « Entrez votre code » and drop the lead that names the address and the 10 minutes (it would contradict the alert)"

patterns-established:
  - "A redirect that Better Auth sends to its own /api/auth/error page (closed to the public) is replaced by /connexion?erreur=google in the callback route"

requirements-completed: [AUTH-01]

coverage:
  - id: D1
    description: "With credentials set, /connexion shows « ou » and a text-only secondary « Continuer avec Google » link (no img) after the e-mail form; without either credential neither exists in the HTML"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-google.test.ts#GET /connexion with Google configured"
        status: pass
    human_judgment: false
  - id: D2
    description: "A verified Google sign-in creates or reuses the account by address, stores no Google token and no avatar (user.image NULL, account accessToken/refreshToken/idToken NULL) and lands on the welcome step then the allow-listed next; an external next becomes /installer"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-google.test.ts#the Google callback"
        status: pass
    human_judgment: false
  - id: D3
    description: "An unverified Google address, a missing state cookie, an unknown state and a refused exchange create nothing and end on /connexion with the right French sentence; the library error text is never echoed"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-google.test.ts#the Google callback"
        status: pass
    human_judgment: false
  - id: D4
    description: "Only GET /api/auth/callback/google is public; every other Better Auth endpoint answers 404"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-google.test.ts#the public surface of /api/auth"
        status: pass
    human_judgment: false
  - id: D5
    description: "The code page covers wrong (400), locked (403, no field), expired (400, no field), verify rate limit (429 with Retry-After, field kept), resend confirmation (status Alert, fresh code verifies), send failure (502, no provider or exception text) and a prefilled change of address"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#code page states and #send failure on the resend path"
        status: pass
    human_judgment: false
  - id: D6
    description: "No Google address (any case), client secret, display name or id_token reaches the console during the Google flow; only google_started, google_accepted and google_refused events are logged"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-google.test.ts#console hygiene of the Google flow"
        status: pass
    human_judgment: false
  - id: D7
    description: "The real Google Cloud client (redirect URI, scopes openid email profile, consent screen, out of Testing) works with a real Google account, and the divider and link render correctly at 320 to 768 px, light and dark"
    verification: []
    human_judgment: true
    rationale: "Tests replace Google with a fetch spy and assert markup, not layout; the owner configures the real client at deploy time (user_setup) and the end-of-phase human check signs in with a real Google account."

duration: 5min
completed: 2026-11-30
status: complete
---

# Phase 2 Plan 06: Google sign-in and every code-page state Summary

**Google sign-in through Better Auth (start route, the only public callback, two French failure sentences, no token or avatar stored) and the locked, expired, rate-limited, resent and send-failure states of the code page, all proven offline in workerd with a fetch spy standing in for Google.**

## Performance

- **Duration:** about 5 min of agent time (Task 1 tracer, Task 2 TDD)
- **Tasks:** 2
- **Files:** 6 changed (1 created, 5 modified), 981 insertions

## Accomplishments

- Tracer: `GET /connexion/google` calls `/sign-in/social` through `callAuth`, relays only a `https://accounts.google.com/` URL with the state cookie, and sends the callback to `/bienvenue?next=…` (so a Google user with a name goes straight to `next`, an unnamed one is asked). The callback `GET /api/auth/callback/google` goes to the library unchanged; every other `/api/auth/*` path is a 404. The tracer feedback gate ran in non-interactive mode: its `<verify>` is automated-only, so it was re-run end to end (new suite, full suite, typecheck, Biome) before expanding.
- After a Google pass `user.image` is NULL (the `{ image: undefined }` of 02-01 does reach D1 as NULL, asserted), and the account row has NULL `accessToken`, `refreshToken`, `idToken`.
- A user first created by e-mail code reaches the same account with a Google address of different case: one user row.
- The error parameter Better Auth adds to the error URL is `error=email_not_verified` (plus `error_description=email_not_verified`), appended after our own `erreur=google&next=…`. The page reads only that value to pick the « Google n'a pas confirmé… » sentence and never echoes a parameter.
- Code page: the third wrong code now renders the locked layout (403, caption and h1 kept, alert with « Trop d'essais : ce code n'est plus valable. » and « Demandez un nouveau code pour continuer. », no code field, primary « Recevoir un nouveau code » posting `resend=1`, link « Changer d'adresse e-mail »); an expired or vanished verification renders the same layout with the expired copy (400). `/connexion?email=` prefills only a valid address.
- `smoke-local.sh` printed `SMOKE OK` (Google disabled locally, `ok signin`).

## Task Commits

1. **Task 1: tracer, Google sign-in and the /api/auth allow-list** - `ecd9eba` (feat)
2. **Task 2 RED: every state of the code page** - `ad05503` (test, 4 failing cases)
3. **Task 2 GREEN: locked and expired layouts, verification state from the row** - `258e27c` (feat)

Task 2 RED note: the wrong-code, 429, resend, send-failure and prefill cases passed on their first run because 02-03 had already built them; the 4 failures were the locked (two cases) and expired (two cases) layouts.

## Decisions Made

See `key-decisions` in the frontmatter.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The library refuses a code on the fourth try, not the third**
- **Found during:** Task 2 (scratch run of the wrong-code sequence)
- **Issue:** the plan expects the third wrong answer to be the locked layout, driven by `TOO_MANY_ATTEMPTS`. In 1.7.28 the first three wrong answers are all `INVALID_OTP` (400); `TOO_MANY_ATTEMPTS` (403) only comes on the fourth try, and the verification row is deleted then, so even the right code afterwards is answered as a vanished verification.
- **Fix:** after `INVALID_OTP`, `verificationState` reads the `verification` row (`<hash>:<tries>` under `sign-in-otp-<email>`): tries at `OTP_ALLOWED_ATTEMPTS` renders locked, no row renders expired, otherwise the wrong-code page. `TOO_MANY_ATTEMPTS` and `OTP_EXPIRED` from the library are mapped directly. An unreadable row degrades to the wrong-code page. The value format is private to Better Auth: the tests pin it, so a library upgrade that changes it fails loudly.
- **Files modified:** `apps/server/src/pages/connexion.tsx`, `apps/server/src/auth/create-auth.ts` (exports `OTP_ALLOWED_ATTEMPTS`, not in the plan's file list)
- **Verification:** third-wrong, fourth-try-with-right-code, expired-by-time and no-verification tests.
- **Committed in:** `258e27c`

**2. [Rule 1 - Bug] An unknown state sends the visitor to a closed page**
- **Found during:** Task 1 (state tests)
- **Issue:** a callback with a state the library cannot find redirects to its own `/api/auth/error`, which the allow-list makes a 404 (a missing cookie with a valid state, by contrast, does honour our error URL).
- **Fix:** the callback route replaces any redirect under `/api/auth/` (and a bare 4xx) with `/connexion?erreur=google`; the outcome is logged as `google_refused`.
- **Files modified:** `apps/server/src/app.ts`
- **Verification:** `ends on the generic Google message for an unknown state`.
- **Committed in:** `ecd9eba`

### Plan interpretation notes (not failures)

- The Google start and callback build the library with `NO_MAIL` rather than `mailerFor(env)` (the plan's key link names `mailerFor`): neither path sends mail, and a mail transport misconfiguration would otherwise take Google sign-in down with it.
- Locked and expired answer 403 and 400. The locked layout keeps the h1 « Entrez votre code » and drops the address lead (UI-SPEC does not fix them; recorded as a decision).
- No attempts counter is shown (UI-SPEC "never invented"), although the row now makes it readable; the plan forbids it.

---

**Total deviations:** 2 auto-fixed (2 Rule 1). **Impact on plan:** none on scope; deviation 1 is what makes the plan's "third wrong code locks" literally true.

## Authentication Gates

None. The real Google client is owner work at deploy time (`user_setup`), not needed to build or test.

## Issues Encountered

- vitest prints nothing from `console.warn` inside a test file here; a failing `expect` was used to read the redirect target.
- Better Auth's unauthenticated limiter is per address: tests use `freshIp()` for every request except where one address is the point.

## Known Stubs

None.

## Threat Flags

None beyond the plan register. T-02-29 (unverified address: no user row, tested), T-02-30 (no token, no avatar: D1 assertions), T-02-31 (lockout, expiry and 429 each tested), T-02-32 (resend uses the same rate-limited route), T-02-33 (404 matrix of 9 requests), T-02-34 (missing and unknown state end on the sign-in page), T-02-35 (console canary) are covered. T-02-SC: no package installed.

## User Setup Required

Google sign-in is optional. To enable it at deploy time: an OAuth client of type Web application with the redirect URI `{PUBLIC_BASE_URL}/api/auth/callback/google`, scopes `openid email profile`, a consent screen with the final product name and the privacy URL `{PUBLIC_BASE_URL}/securite`, published out of « Testing »; `GOOGLE_CLIENT_ID` as a wrangler var and `wrangler secret put GOOGLE_CLIENT_SECRET` (plan 02-08 and 01-07 checklists). Without them the divider and the link do not exist.

## Next Phase Readiness

Ready for 02-07 (durable connection and « Claudes connectés »). Remaining human checks for the end of the phase: a real Google account sign-in, the layout of the divider and the locked and expired pages at 320 to 768 px light and dark, and the real-browser `Origin: null` check (02-03 D8).

## Self-Check: PASSED

Files found: `apps/server/test/auth-google.test.ts`, `apps/server/src/pages/connexion.tsx`, `apps/server/src/app.ts`, `apps/server/src/auth/create-auth.ts`, `apps/server/public/assets/relay.css`, `apps/server/test/auth-signin.test.ts`. Commits found on HEAD: `ecd9eba`, `ad05503`, `258e27c`. Acceptance greps: `callback/google` 1 in app.ts, `sign-in/social` 1, `Continuer avec Google` 1, `accounts.google.com` 1, `TOO_MANY_ATTEMPTS` 1, `Recevoir un nouveau code` 2, `Un nouveau code vient` 1 in connexion.tsx. Final run: 291 tests passing, typecheck clean, Biome clean, `SMOKE OK`.

---
*Phase: 02-compte-et-connecteur*
*Completed: 2026-11-30*
