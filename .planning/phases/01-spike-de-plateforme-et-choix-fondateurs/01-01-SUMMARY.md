---
phase: 01-spike-de-plateforme-et-choix-fondateurs
plan: 01
subsystem: infra
tags: [pnpm, cloudflare-workers, wrangler, vitest, workerd, zod, biome, typescript, logging]

requires: []
provides:
  - pnpm workspace (root `relay`, `@relay/server`) installed from a committed lockfile with exact pins and minimumReleaseAge 1440
  - apps/server Worker configuration with nodejs_compat, global_fetch_strictly_public, observability disabled and the OAUTH_KV binding
  - generated Env types declaring OAUTH_KV, PUBLIC_BASE_URL, PRODUCT_NAME, SPIKE_ACCOUNT_EMAIL and SPIKE_ACCESS_CODE
  - Worker entry point answering GET / (French status page) and 404 elsewhere
  - single metadata-only log seam (src/log.ts) whose route enum and matcher share one ROUTE_TEMPLATES array
  - vitest + cloudflareTest pool config with the canary bindings reused by every later suite
affects: [01-02, 01-03, 01-04, 01-05, 01-06, 01-07]

actuals:
  tokens: 3200
  tasks: 3
  commits: 3

plan_head_before: 2775b77babe26c2c3aebcda91d612181b9d7c743
plan_head_after: 6278d8e0117ddf46f44809884381181bde63bdda

tech-stack:
  added:
    - "typescript 7.0.2"
    - "@biomejs/biome 2.6.9"
    - "@types/node 24.19.4"
    - "wrangler 4.168.0"
    - "vitest 5.1.2"
    - "@cloudflare/vitest-plugin 1.9.2"
    - "hono 4.13.23"
    - "zod 4.6.7"
    - "@cloudflare/workers-oauth-provider 1.4.0"
    - "@modelcontextprotocol/server 2.4.0"
    - "@modelcontextprotocol/client 2.4.0"
  patterns:
    - "One log seam: console.* only in apps/server/src/log.ts, strict zod whitelist, rejected event prints only {\"event\":\"log_rejected\"}"
    - "Route enum derived from the ROUTE_TEMPLATES tuple that routeTemplate() also returns from"
    - "Tests run inside workerd through cloudflareTest with canary bindings"

key-files:
  created:
    - package.json
    - pnpm-workspace.yaml
    - pnpm-lock.yaml
    - .gitignore
    - biome.json
    - tsconfig.base.json
    - apps/server/package.json
    - apps/server/tsconfig.json
    - apps/server/wrangler.jsonc
    - apps/server/worker-configuration.d.ts
    - apps/server/vitest.config.ts
    - apps/server/src/index.ts
    - apps/server/src/log.ts
    - apps/server/test/log.test.ts
  modified: []

key-decisions:
  - "TypeScript 7.0.2 typechecks the setup as is; the 6.0.3 fallback was not needed"
  - "Only hono is listed in minimumReleaseAgeExclude (pinned version 45.4 h old at install, under the 48 h threshold); every other direct dependency was older than 48 h"
  - "Biome 2.6.9 is configured with linter.rules.preset = recommended (the `recommended` boolean is deprecated in this version) and the `!fixtures` ignore form"
  - "The `.gsd/tdd-evidence/` directory is self-ignored so RED evidence never reaches git"

patterns-established:
  - "Adding a route means adding its template to ROUTE_TEMPLATES and to routeTemplate(), nowhere else; the test iterates ROUTE_TEMPLATES itself"
  - "Local secrets live in the gitignored apps/server/.dev.vars; test canaries live in vitest.config.ts miniflare bindings"

requirements-completed: [PLAT-01, PLAT-04]

coverage:
  - id: D1
    description: "Workspace installs from the committed lockfile with every direct dependency pinned to an exact version"
    requirement: PLAT-01
    verification:
      - kind: other
        ref: "pnpm install --frozen-lockfile (exit 0); grep -cE '\": \"[~^]' package.json apps/server/package.json (0 and 0)"
        status: pass
    human_judgment: false
  - id: D2
    description: "GET / returns the French status page, any other path returns 404, inside workerd"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/log.test.ts#GET / on the Worker (2 tests)"
        status: pass
      - kind: other
        ref: "wrangler dev --port 8787 then fetch: 200 text/plain 'Relay — service en cours de test.', 404 on /nope"
        status: pass
    human_judgment: false
  - id: D3
    description: "Every phase-1 route template is accepted by the log schema; the matcher only returns members of ROUTE_TEMPLATES"
    requirement: PLAT-04
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#ROUTE_TEMPLATES (15 tests, iterating the array itself)"
        status: pass
    human_judgment: false
  - id: D4
    description: "A query string, an unknown field or a value outside the whitelist never reaches the console; only {\"event\":\"log_rejected\"} is printed"
    requirement: PLAT-04
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent whitelist + 404 canary assertion"
        status: pass
      - kind: other
        ref: "grep -rlE 'console\\.(log|info|warn|error|debug)' apps/server/src returns only src/log.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "wrangler.jsonc declares nodejs_compat, global_fetch_strictly_public and observability.enabled false from the first commit"
    requirement: PLAT-04
    verification:
      - kind: other
        ref: "grep -c on wrangler.jsonc: global_fetch_strictly_public=1, nodejs_compat=1, \"enabled\": false=1"
        status: pass
    human_judgment: false
  - id: D6
    description: "The owner approved the seven too-new packages before the first install"
    verification: []
    human_judgment: true
    rationale: "Package legitimacy is a human trust decision (blocking-human gate); the owner's answer is the evidence, not an automated check"

duration: 4min
completed: 2026-11-28
status: complete
---

# Phase 1 Plan 01: Scaffold et sonde de journalisation Summary

**pnpm workspace with exact pins and a committed lockfile, a Cloudflare Worker that boots in workerd answering GET / behind a single zod-whitelisted log seam whose route enum is derived from one ROUTE_TEMPLATES array, with Workers Logs disabled from the first commit**

## Performance

- **Duration:** 4 min
- **Started:** 2026-11-28T18:46:19Z
- **Completed:** 2026-11-28T18:50:00Z
- **Tasks:** 3 (Task 1 checkpoint answered by the owner, Task 2 auto, Task 3 TDD)
- **Files modified:** 14 (all created; 2 of them generated or lock files)

## Accomplishments

- Owner-approved install of the whole phase dependency set, written once into `pnpm-lock.yaml` (pnpm 10.28.0, `minimumReleaseAge: 1440`, `onlyBuiltDependencies: [esbuild, workerd]`).
- `apps/server/wrangler.jsonc` carries `nodejs_compat`, `global_fetch_strictly_public`, `observability.enabled: false`, the `OAUTH_KV` binding and the three vars; `wrangler types` generated `worker-configuration.d.ts` with `SPIKE_ACCESS_CODE` from the gitignored `.dev.vars`.
- The Worker answers `GET /` with « Relay — service en cours de test. » and 404 elsewhere, verified both inside workerd (19 vitest tests) and through a real `wrangler dev` run.
- `apps/server/src/log.ts` is the only console caller; `LogEventSchema`'s route enum is `z.enum(ROUTE_TEMPLATES)`, so `routeTemplate()` cannot return a value the schema rejects, and the test iterates the array itself.

## Task Commits

1. **Task 1: Package legitimacy gate before the first install** - no code commit (checkpoint, see "Task 1 evidence")
2. **Task 2: Workspace, lockfile and Worker configuration** - `558ef81` (chore)
3. **Task 3 RED: failing test for the status page and the log seam** - `44e96a2` (test)
4. **Task 3 GREEN: Worker status page and log seam** - `6278d8e` (feat)

**Plan metadata:** committed with this SUMMARY (docs: complete plan)

_TDD task: RED then GREEN, no REFACTOR commit needed._

## Task 1 evidence

Owner answer: « approuvé » on 2026-11-28, all seven too-new packages approved, none dropped, no substitution. `node_modules` was absent at the moment of the answer (the orchestrator confirmed it before any executor ran, and I confirmed it again with `test -d node_modules` before the first install).

Orchestrator pre-check shown to the owner (npm registry, 2026-11-28):

| Package | Version | Published (UTC) | Source repo | postinstall |
|---------|---------|-----------------|-------------|-------------|
| @cloudflare/workers-oauth-provider | 1.4.0 | 2026-11-25T21:55Z | cloudflare/workers-oauth-provider | none |
| hono | 4.13.23 | 2026-11-26T21:23Z | honojs/hono | none |
| wrangler | 4.168.0 | 2026-11-24T13:46Z | cloudflare/workers-sdk | none |
| vitest | 5.1.2 | 2026-11-25T11:52Z | vitest-dev/vitest | none |
| @cloudflare/vitest-plugin | 1.9.2 | 2026-11-24T13:34Z | cloudflare/workers-sdk | none |
| @types/node | 24.19.4 | 2026-11-25T11:36Z | DefinitelyTyped/DefinitelyTyped | none |
| @biomejs/biome | 2.6.9 | 2026-11-24T15:13Z | biomejs/biome | none |

The Inspector 2.17.0 stays removed (replaced by the plan 02 smoke script). The install ran only the `esbuild` and `workerd` postinstall scripts, as allowed by `onlyBuiltDependencies`.

## Horodatages de publication

Measured on 2026-11-28T18:46Z with `npm view <pkg> time --json` for every direct dependency of the root and `apps/server` (pinned version key read, age computed at install time). Only the dependencies published less than 48 h before the install are listed:

| Package | Version | Publication (ISO) | Age at install | Listed in minimumReleaseAgeExclude |
|---------|---------|-------------------|----------------|------------------------------------|
| hono | 4.13.23 | 2026-11-26T21:23:43.162Z | about 45.4 h | yes |

The other direct dependencies were all older than 48 h and are not listed: @types/node 24.19.4 (2026-11-25T11:36Z, about 79 h), @cloudflare/workers-oauth-provider 1.4.0 (2026-11-25T21:55Z, about 69 h), vitest 5.1.2 (2026-11-25T11:52Z, about 79 h), wrangler 4.168.0 (2026-11-24T13:46Z, about 101 h), @cloudflare/vitest-plugin 1.9.2 (2026-11-24T13:34Z, about 101 h), @biomejs/biome 2.6.9 (2026-11-24T15:13Z, about 100 h), @modelcontextprotocol/server and client 2.4.0 (2026-10-23), zod 4.6.7 (2026-10-12), typescript 7.0.2 (2026-07-08). This differs from the plan-time table, where @types/node was assumed young: the measurement at install decided. No transitive pin forced an extra exclusion.

## TDD Gate Compliance

- **RED** (`44e96a2`): `test(01-01)` commit with the 19-test suite and compile-only stubs of `src/log.ts` and `src/index.ts`. The full-suite TAP report (17 of 19 tests failing on behavior assertions, kept under `.gsd/tdd-evidence/01-01/red.tap`, gitignored) was refused by `gsd_run check tdd-red-evidence` as `INVALID_RED / invalid_record` because the multi-line expected-value diagnostics of two tests are not parseable TAP. Following the reference, the real command was rerun on the target test only (`vitest run test/log.test.ts -t "returns the French status page" --reporter=tap-flat`), which returned `RED_EVIDENCE_OK / target_test_failed`. Semantic assessment: the target executed in workerd through `SELF.fetch` and failed on the planned assertion (expected 200, got 500 from the stub), with no load, import or fixture fault.
- **GREEN** (`6278d8e`): `feat(01-01)` commit, 19 of 19 tests pass, typecheck and Biome clean.
- **REFACTOR:** none needed.

## Files Created/Modified

- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.gitignore` - workspace root, supply-chain settings, ignores
- `biome.json`, `tsconfig.base.json` - lint/format and shared TypeScript configuration
- `apps/server/package.json`, `apps/server/tsconfig.json` - server package, exact pins, scripts
- `apps/server/wrangler.jsonc` - Worker config: flags, vars, OAUTH_KV, observability disabled
- `apps/server/worker-configuration.d.ts` - generated Env types (committed)
- `apps/server/vitest.config.ts` - `cloudflareTest` pool with the canary bindings
- `apps/server/src/log.ts` - ROUTE_TEMPLATES, LogEventSchema, logEvent, routeTemplate; only console caller
- `apps/server/src/index.ts` - Worker default export with one `http_request` log line per request
- `apps/server/test/log.test.ts` - 19 tests, including the canary query-string assertion

## Decisions Made

- TypeScript 7.0.2 typechecks the whole setup (workers types, vitest plugin types, `cloudflare:test`), so the 6.0.3 fallback was not used.
- Only hono enters `minimumReleaseAgeExclude`, following the measured publication times instead of the plan-time guess.
- Biome 2.6.9 deprecates `linter.rules.recommended`; the config uses `linter.rules.preset: "recommended"` and the `!fixtures` ignore form.
- `index.ts` casts `request.method` to the logged method type on purpose: the whitelist validates it at runtime, so an unusual verb yields `log_rejected` instead of leaking into a log line.
- `SELF` from `cloudflare:test` is used as the plan specifies; the plugin types mark it deprecated in favour of `exports.default.fetch()`, a later plan may switch.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Biome 2.6.9 configuration forms**
- **Found during:** Task 2 (verify `biome check .`)
- **Issue:** `"!fixtures/**"` is flagged as a bug pattern since Biome 2.2, `linter.rules.recommended` is deprecated, and Biome's default tab indentation conflicted with the 2-space files.
- **Fix:** `"!fixtures"`, `"preset": "recommended"`, `indentStyle: "space"`, `indentWidth: 2`; `biome check --write` reformatted `apps/server/tsconfig.json`.
- **Files modified:** biome.json, apps/server/tsconfig.json
- **Verification:** `pnpm exec biome check .` exits 0 with no diagnostics
- **Committed in:** 558ef81

**2. [Rule 3 - Blocking] RED evidence not parseable from the full-suite report**
- **Found during:** Task 3 RED
- **Issue:** The classifier refused the full-suite TAP report (`invalid_record`, non-TAP data) because two failing tests print multi-line expected values.
- **Fix:** Reran the real command on the target test only, as tdd.md prescribes; recorded both runs.
- **Files modified:** none (evidence is gitignored under `.gsd/tdd-evidence/`)
- **Verification:** `gsd_run check tdd-red-evidence` returned `RED_EVIDENCE_OK`
- **Committed in:** 44e96a2 (RED commit)

### Commit guard observation (not a code deviation)

`gsd_run query git.base-branch --is-protected` returned `true` for `claude/friendly-wright-4kg7lv`. The repository has no `origin/HEAD`, so the resolver falls back to the current branch as the "default" branch. This is the harness session branch the orchestrator already committed the planning documents to (HEAD never moved), and the guard's own five-name fallback (`main|master|develop|trunk|release/*`) reports it as not protected. I committed on it under the orchestrator's `<sequential_execution>` dispatch, did not touch `git.allow_default_branch_commits`, and did not rewrite any ref. Flagging it so the owner can set `origin/HEAD` or the config key if the resolver should stop treating the session branch as protected.

---

**Total deviations:** 2 auto-fixed (2 blocking, both tooling-configuration)
**Impact on plan:** No scope change; no code behavior differs from the plan.

## Issues Encountered

- `pnpm` warns about one deprecated transitive dependency (`node-domexception@1.0.0`), pre-existing in the dependency tree and out of scope.
- The `wrangler dev` smoke emitted a warning about proxy environment variables (the container's agent proxy); it does not affect the local run.

## Known Stubs

None. The RED stubs of `src/log.ts` and `src/index.ts` were replaced in the GREEN commit; the status page text is the final text.

## Authentication Gates

None.

## User Setup Required

None - no external service configuration required. `apps/server/.dev.vars` was written locally (gitignored, values `PUBLIC_BASE_URL` and a development `SPIKE_ACCESS_CODE`); `.dev.vars.example` arrives with the smoke script in plan 02.

## Threat Flags

None. No network endpoint, auth path or trust-boundary file access beyond the plan's threat model (T-01-05, T-01-14, T-01-SC) was introduced. Mitigations applied: strict whitelist and pathname-only matcher with a console guard grep (T-01-05), `observability.enabled: false` from the first commit (T-01-14), owner gate, exact pins, committed lockfile, `minimumReleaseAge` and `onlyBuiltDependencies` (T-01-SC).

## Next Phase Readiness

- Plan 02 can replace the routing body of `src/index.ts` with the OAuth provider delegation and keep the `http_request` logging shape; every phase-1 route template is already accepted by the log schema.
- Every external package of the phase is installed and locked; plans 02-07 add none.
- Blocker carried over unchanged: the real-Claude validation of `workers-oauth-provider` still waits for plans 02, 03 and 07.

## Self-Check: PASSED

- Files created exist: package.json, pnpm-workspace.yaml, pnpm-lock.yaml, .gitignore, biome.json, tsconfig.base.json, apps/server/{package.json, tsconfig.json, wrangler.jsonc, worker-configuration.d.ts, vitest.config.ts, src/index.ts, src/log.ts, test/log.test.ts}
- Commits are ancestors of HEAD: 558ef81, 44e96a2, 6278d8e
- Acceptance criteria and plan-level verification re-run green: `pnpm install --frozen-lockfile`, `vitest run test/log.test.ts` (19 passed), `pnpm -r run typecheck`, `pnpm exec biome check .`

---
*Phase: 01-spike-de-plateforme-et-choix-fondateurs*
*Completed: 2026-11-28*
