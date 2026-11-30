---
phase: 02-compte-et-connecteur
plan: 01
subsystem: auth
tags: [better-auth, emailOTP, cloudflare-d1, workerd, vitest, structured-logging]

requires:
  - phase: 01-spike-de-plateforme-et-choix-fondateurs
    provides: Worker with OAuth provider, D1 binding, log seam (log.ts), vitest-in-workerd harness
provides:
  - better-auth 1.7.28 pinned exactly and locked (owner-approved legitimacy gate)
  - migration 0002_auth.sql (user, session, account, verification, rateLimit + 3 indexes)
  - createAuth(env, mailer, options) per-request factory, AuthMailer, NO_MAIL, AUTH_BASE_PATH, Auth type
  - phase-2 configuration declared once (wrangler vars, .dev.vars.example, vitest bindings, generated Env types, setupFiles)
  - schema contract test and e-mail-code sign-in round trip on D1 inside workerd
  - log seam complete for the phase (10 route templates, 5 events, 4 metadata fields, 2 decisions)
affects: [02-02, 02-03, 02-04, 02-05, 02-06, 02-07, 02-08]

actuals:
  tokens: 6900
  tasks: 3
  commits: 3

plan_head_before: aff609a8798f68f6c7e5904d1f43f44b313eff05
plan_head_after: 1d654a34ecc2f4039cba834ecf4e7f5e9f419ba7

tech-stack:
  added: [better-auth 1.7.28 (exact), kysely 0.29.9 (transitive), "@better-auth/* 1.7.28 (transitive)"]
  patterns:
    - "Per-request Better Auth instance on the D1 binding, never memoised"
    - "validateSchema off in production, on in one contract test"
    - "Third-party logger rerouted through the whitelist log seam, level only"
    - "vitest setupFiles applies all D1 migrations before every test file"

key-files:
  created:
    - apps/server/migrations/0002_auth.sql
    - apps/server/src/auth/create-auth.ts
    - apps/server/test/apply-migrations.ts
    - apps/server/test/auth-schema.test.ts
  modified:
    - apps/server/package.json
    - pnpm-lock.yaml
    - apps/server/wrangler.jsonc
    - apps/server/vitest.config.ts
    - apps/server/worker-configuration.d.ts
    - apps/server/.dev.vars.example
    - apps/server/src/log.ts
    - apps/server/test/log.test.ts

key-decisions:
  - "Owner approved better-auth 1.7.28, kysely 0.29.9 and its @better-auth/* 1.7.28 packages, and the geist 1.9.2 font tarball, on 2026-11-30"
  - "No Drizzle and no Better Auth CLI: built-in D1 (Kysely) dialect with a hand-pasted raw SQL migration (research A6)"
  - "Google mapProfileToUser returns { image: undefined } because the installed type is string | undefined"
  - "Better Auth logger rerouted to logEvent with the level only; message and arguments are dropped"

patterns-established:
  - "Factory fails closed (auth_secret_missing) on a secret shorter than 32 characters"
  - "Tests use unique e-mails and distinct CF-Connecting-IP values because storage is shared inside a test file"
  - "Probe D1 through a forwarding Proxy plus a positive control, so a count of zero is meaningful"

requirements-completed: [AUTH-01]

coverage:
  - id: D1
    description: "Owner approval of better-auth 1.7.28 (with kysely and @better-auth/*) and the geist 1.9.2 tarball, recorded before any install"
    verification: []
    human_judgment: true
    rationale: "A legitimacy decision by the owner: no automated test can assert that a human approved a package. Answer recorded in this SUMMARY."
  - id: D2
    description: "Better Auth runs in workerd on D1: a six-digit code is delivered to the injected mailer, stored hashed, and verifying it creates an emailVerified user and a readable session; a wrong code gives 400 INVALID_OTP without a cookie"
    requirement: AUTH-01
    verification:
      - kind: integration
        ref: "apps/server/test/auth-schema.test.ts#delivers a hashed six-digit code and signs a new user in"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-schema.test.ts#refuses a wrong code without issuing a cookie"
        status: pass
    human_judgment: false
  - id: D3
    description: "Migration 0002_auth.sql matches Better Auth 1.7.28 (validation on starts clean) and the production factory issues no sqlite_master query, with a positive control"
    verification:
      - kind: integration
        ref: "apps/server/test/auth-schema.test.ts#starts with schema validation on and answers a session lookup"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-schema.test.ts#issues no schema introspection query by default"
        status: pass
      - kind: integration
        ref: "wrangler d1 migrations apply relay-db --local"
        status: pass
    human_judgment: false
  - id: D4
    description: "createAuth fails closed on a missing or short BETTER_AUTH_SECRET"
    verification:
      - kind: unit
        ref: "apps/server/test/auth-schema.test.ts#fails closed when BETTER_AUTH_SECRET is shorter than 32 characters"
        status: pass
    human_judgment: false
  - id: D5
    description: "Log whitelist accepts every phase-2 route template and event, rejects unknown shapes, and Better Auth's logger reaches the console only as auth_log with the level"
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#maps every phase-2 path to its own template"
        status: pass
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent phase-2 events"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-schema.test.ts#reaches the console as auth_log with the level only"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-11-30
status: complete
---

# Phase 2 Plan 01: Identity tracer and phase-2 log seam Summary

**Better Auth 1.7.28 running on the D1 binding inside workerd: an e-mail code (6 digits, hashed, 3 attempts, 10 minutes) signs a new user in, backed by hand-written migration 0002, a fail-closed per-request factory and a log seam that already knows every phase-2 route and event.**

## Performance

- **Duration:** about 8 min after the checkpoint answer (start time not recorded at the second spawn; commits span 14:31 to 14:32 UTC)
- **Completed:** 2026-11-30T14:32Z
- **Tasks:** 3 (Task 1 checkpoint, no code commit; Task 2 tracer; Task 3 TDD)
- **Files modified:** 12 (plus the gitignored local `apps/server/.dev.vars`, never committed)

## Owner gate (Task 1, answered 2026-11-30)

The owner answered « approuvé » and approved every item, none dropped:

- **better-auth 1.7.28** (published 2026-11-24T15:16Z, github.com/better-auth/better-auth, MIT, no install script), with its transitive **kysely 0.29.9** (2026-11-12T16:48Z, github.com/kysely-org/kysely, MIT, no install script) and its own **@better-auth/\*** 1.7.28 packages.
- **geist 1.9.2 font tarball** (2026-11-06T10:18Z, github.com/vercel/geist-font, SIL OFL 1.1, no install script): **explicitly approved**. This is the explicit geist approval that plan 02-02's vendoring task asserts as a precondition. It is vendored by 02-02 with `npm pack --ignore-scripts` in an isolated scratch directory, integrity and SHA-256 checked; nothing of geist is installed by this plan.

Precondition acceptance criterion checked at execution: `apps/server/node_modules/better-auth` was **absent** before the install (printed `absent`). The orchestrator pre-check of the npm registry was shown to the owner before the answer. No code commit for Task 1.

## Accomplishments

- `better-auth@1.7.28` installed with `--save-exact`; lockfile pins `kysely@0.29.9` and `@better-auth/core@1.7.28`; `minimumReleaseAge` untouched, no `minimumReleaseAgeExclude` entry needed, `onlyBuiltDependencies` unchanged, no ORM and no Better Auth CLI installed.
- `0002_auth.sql` creates `user`, `session`, `account`, `verification`, `rateLimit` and three indexes (camelCase, no table-level type enforcement); applied through `applyD1Migrations` in tests and through `wrangler d1 migrations apply relay-db --local` (9 commands, OK).
- `createAuth(env, mailer, options)`: emailOTP (6 digits, 600 s, 3 attempts, hashed), optional Google (only with both id and secret, no avatar, no stored Google tokens, unverified Google e-mail refused), 30-day session sliding daily, D1 rate limit keyed on `cf-connecting-ip`, `validateSchema` false by default, telemetry off, fail-closed secret check.
- Phase-2 configuration declared once: vars `EMAIL_TRANSPORT` (`dev-mailbox`), `EMAIL_FROM`, `GOOGLE_CLIENT_ID`; secrets `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `GOOGLE_CLIENT_SECRET`; vitest bindings and `setupFiles`; regenerated `worker-configuration.d.ts`.
- `log.ts` accepts the ten phase-2 route templates (grant id and `/api/auth/*` sub-paths folded into the template), the events `auth_log`, `signin`, `email_send`, `grant_refresh`, `grant_revoked`, the fields `authLevel`, `signinStep`, `emailTransport`, `grantOutcome` and the decisions `account_changed`, `no_session` (`bad_code` kept until 02-08).
- Better Auth's logger now prints only `{"event":"auth_log","authLevel":...}`; proven with an `Origin: https://evil.example` request that leaks neither the origin nor the e-mail.

## Task Commits

1. **Task 1: package legitimacy gate** - no commit (checkpoint answered « approuvé »)
2. **Task 2: identity tracer** - `d718bb6` (feat)
3. **Task 3: log seam and logger reroute (TDD)** - `9166f4f` (test, RED: 9 failing tests) then `1d654a3` (feat, GREEN)

**Plan metadata:** committed with the state files after this summary (docs commit).

## Files Created/Modified

- `apps/server/migrations/0002_auth.sql` - Better Auth tables, with the regeneration rule in its header
- `apps/server/src/auth/create-auth.ts` - per-request factory, `AuthMailer`, `NO_MAIL`, `AUTH_BASE_PATH`, `Auth`
- `apps/server/test/apply-migrations.ts` - setup file applying every D1 migration before each test file
- `apps/server/test/auth-schema.test.ts` - schema contract, OTP round trip, logger leak test, production defaults (7 tests)
- `apps/server/src/log.ts`, `apps/server/test/log.test.ts` - phase-2 routes and events (+25 tests)
- `apps/server/wrangler.jsonc`, `vitest.config.ts`, `.dev.vars.example`, `worker-configuration.d.ts`, `package.json`, `pnpm-lock.yaml` - configuration and dependency

## Decisions Made

- Drizzle and `@better-auth/cli` stay out (research A6); the migration is pasted from research Code Example 7, verified by the contract test rather than regenerated.
- The tracer test drives `auth.handler` directly with a recording mailer; HTML pages start in 02-03.
- `SPIKE_ACCESS_CODE` and `SPIKE_ACCOUNT_EMAIL` stay declared until 02-08 as the plan states.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `mapProfileToUser` cannot return `image: null`**
- **Found during:** Task 2 (typecheck of `create-auth.ts`)
- **Issue:** the research example returns `{ image: null }`, but the installed `OAuthMappedUser` type is `image?: string | undefined`; `tsc` failed with TS2322.
- **Fix:** return `{ image: undefined }`. The Google provider spreads the mapped value after its own `image: user.picture`, so an explicit `undefined` overrides the picture. The Google flow test in 02-06 must assert the `user.image` column is NULL (T-02-02 related); only the type was checked here, no Google round trip exists yet.
- **Files modified:** `apps/server/src/auth/create-auth.ts`
- **Verification:** `pnpm -r run typecheck` clean.
- **Committed in:** `d718bb6`

**2. [Rule 2 - Missing critical] Positive control for the no-introspection assertion**
- **Found during:** Task 2
- **Issue:** a `getSession` call without a cookie may issue no query at all, so "zero introspection queries" would pass vacuously.
- **Fix:** the same Proxy probe is also run against an instance with `validateSchema: true` and must see `sqlite_master`/`pragma_table_info`.
- **Files modified:** `apps/server/test/auth-schema.test.ts`
- **Committed in:** `d718bb6`

**3. [Rule 1 - Wording] Migration header avoids the word "strict"**
- **Found during:** Task 2
- **Issue:** the acceptance criterion `grep -ci 'strict'` must equal 0, so the header comment describes the absence of table-level typing without that word.
- **Committed in:** `d718bb6`

---

**Total deviations:** 3 auto-fixed (2 Rule 1, 1 Rule 2). **Impact on plan:** none on scope; every behavior of the plan is delivered.

## Issues Encountered

- One installed option name differed from research (the `image: null` typing above); every other option name was confirmed against the installed declarations (`advanced.database.validateSchema`, `advanced.ipAddress.ipAddressHeaders`, `user.validateUserInfo`, `emailOTP` options, `logger.log`).
- The orchestrator's `--is-protected` false positive for `claude/friendly-wright-4kg7lv` was handled as the instruction says: committed on that branch, no config or ref touched.

## Known Stubs

None. `NO_MAIL` is a deliberate fail-loud sentinel, not a stub.

## Threat Flags

None beyond the plan's register: T-02-SC (gate answered, exact pin, lockfile), T-02-01 (logger level only, tested), T-02-03 (contract test), T-02-04 (hashed codes asserted; lockout and 429 proven in 02-03/02-06), T-02-05 (introspection query count asserted), T-02-06 (`.dev.vars` untracked, verified `git ls-files --error-unmatch` exit 1; factory fails closed).

## User Setup Required

None for this plan. Deploy-time items (secrets, Google client, Resend domain) are recorded in 02-RESEARCH.md "Deploy-time owner setup" and surfaced by 02-06 and 02-08.

## Verification Run

- `pnpm install --frozen-lockfile`: OK (lockfile up to date).
- `pnpm -r run test`: 112 passed (7 files). `pnpm -r run typecheck`: clean. `pnpm exec biome check .`: no errors.
- `wrangler d1 migrations apply relay-db --local`: `0002_auth.sql` applied.
- `bash apps/server/scripts/smoke-local.sh`: `SMOKE OK http://localhost:8787`.
- All plan acceptance greps pass (Task 2: 14 criteria; Task 3: 5 criteria).

## Next Phase Readiness

Ready for 02-02 (design system foundation). Its vendoring task may assert the explicit geist 1.9.2 approval recorded above. Later plans reuse `createAuth`, `AuthMailer`, `NO_MAIL`, `AUTH_BASE_PATH` and call `logEvent` with the already-declared routes and events without touching `log.ts`.

## Self-Check: PASSED

Files found: `0002_auth.sql`, `create-auth.ts`, `apply-migrations.ts`, `auth-schema.test.ts`. Commits found on HEAD: `d718bb6`, `9166f4f`, `1d654a3`.

---
*Phase: 02-compte-et-connecteur*
*Completed: 2026-11-30*
