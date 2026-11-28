---
phase: 01-spike-de-plateforme-et-choix-fondateurs
plan: 04
subsystem: database
tags: [d1, r2, eu-jurisdiction, mcp-tool, markdown-image, probe, hono-jsx, vitest, workerd]

requires:
  - phase: 01-spike-de-plateforme-et-choix-fondateurs
    provides: "plans 02-03: OAuth + stateless MCP tracer, log seam with /p/:file and /spike/sonde/:id route templates, OAuth/MCP test helpers"
provides:
  - "D1 binding DB (relay-db, migrations_dir migrations) and R2 binding CONTENT (relay-content, jurisdiction eu) declared in wrangler.jsonc"
  - "Migration 0001_image_probe.sql: STRICT table image_probe (counters and timestamps only, no identity column)"
  - "MCP tool markdown_image_probe (write, non-destructive) returning a Markdown image on our own host"
  - "Public GET /p/:file (1x1 PNG, counts fetches by origin class 160.79.104.0/21 vs other) and French status page GET /spike/sonde/:id"
  - "vitest binding TEST_MIGRATIONS plus the pattern applyD1Migrations(env.DB, env.TEST_MIGRATIONS) in a suite beforeAll"
affects: [01-05, 01-06, 01-07, phase-2-storage, phase-2-cron-purge]

actuals:
  tokens: 6000
  tasks: 2
  commits: 3

plan_head_before: 2ef4f25d4dcac9909d626dd3c02364ba18db1a8e
plan_head_after: 8d5f22825426568287162a10060bf2c153df0375

tech-stack:
  added: []
  patterns:
    - "D1 migrations applied per suite through readD1Migrations in vitest.config.ts and applyD1Migrations in beforeAll"
    - "Origin reduced to a boolean class (isAnthropicEgress) before it reaches storage; no address, header or client identity persisted"
    - "Public spike routes validate the id by regex before any D1 lookup and rely on route templates for logging"

key-files:
  created:
    - apps/server/migrations/0001_image_probe.sql
    - apps/server/src/spike/image-probe.ts
    - apps/server/src/mcp/tools/image-probe.ts
    - apps/server/src/pages/sonde.tsx
    - apps/server/test/image-probe.test.ts
  modified:
    - apps/server/wrangler.jsonc
    - apps/server/worker-configuration.d.ts
    - apps/server/vitest.config.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/app.ts

key-decisions:
  - "D1 database_id is a local-only placeholder; plan 07 creates the real database with --jurisdiction=eu (flag exists only at creation) and replaces it"
  - "Image endpoint serves the PNG (200) for any well-formed id, known or not, and only UPDATEs existing rows, so a stranger cannot create rows or learn which ids exist"
  - "Status page and image route are not authenticated: the 128-bit random id is the only capability, accepted for a spike-only diagnostic (T-01-16)"

patterns-established:
  - "Schema changes go through numbered SQL files in apps/server/migrations, applied locally with wrangler d1 migrations apply relay-db --local"
  - "No new console usage outside src/log.ts; the new routes are observable only through existing route templates"

requirements-completed: [PLAT-01, PLAT-04]

coverage:
  - id: D1
    description: "markdown_image_probe is listed as a write, non-destructive annotated tool and returns a Markdown image on our host plus a status URL, creating a D1 row with both counters at 0"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/image-probe.test.ts#markdown_image_probe tool"
        status: pass
    human_judgment: false
  - id: D2
    description: "GET /p/:file returns a constant 1x1 PNG, counts fetches split between 160.79.104.0/21 and other, never creates a row, 404 on invalid names, no id or address in logs"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/image-probe.test.ts#GET /p/:file"
        status: pass
      - kind: unit
        ref: "apps/server/test/image-probe.test.ts#isAnthropicEgress"
        status: pass
    human_judgment: false
  - id: D3
    description: "French status page /spike/sonde/:id reads both counters back from D1 with CSP default-src 'none', nosniff, 404 for unknown or malformed ids, route-template logging"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/image-probe.test.ts#GET /spike/sonde/:id"
        status: pass
    human_judgment: false
  - id: D4
    description: "wrangler.jsonc declares D1 DB (relay-db, migrations_dir) and R2 CONTENT with jurisdiction eu; migration applies locally; persisted Workers Logs stay off"
    requirement: PLAT-04
    verification:
      - kind: other
        ref: "pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local"
        status: pass
      - kind: other
        ref: "grep -c '\"jurisdiction\": \"eu\"' apps/server/wrangler.jsonc (equals 1)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Whether a real Claude surface auto-loads the Markdown image, and from which origin class, is measured on live surfaces in a later plan (this plan only provides the instrument)"
    requirement: PLAT-01
    verification: []
    human_judgment: true
    rationale: "Behavior of claude.ai, Desktop, mobile and Claude Code can only be observed on the real surfaces by the owner; the tests prove the instrument, not the platform"

duration: 5min
completed: 2026-11-28
status: complete
---

# Phase 1 Plan 04: Markdown image probe and EU data stores Summary

**`markdown_image_probe` MCP tool backed by a real D1 write/update/read (counters split between Anthropic's 160.79.104.0/21 egress and everything else, no identity stored), a French status page, and R2 bound in the EU jurisdiction.**

## Performance

- **Duration:** 5 min
- **Started:** 2026-11-28T19:02:30Z
- **Completed:** 2026-11-28T19:05:30Z
- **Tasks:** 2
- **Files modified:** 10

## Accomplishments
- First spike instrument for PLAT-01: the tool creates a probe row and returns `![sonde-relay]({BASE}/p/<32 hex>.png)` plus a status URL; each image fetch increments `hits_anthropic` or `hits_other` and sets first/last hit times.
- Skeleton now has one real D1 write (tool), update (image route) and read (status page), tested inside workerd with migrations applied per suite.
- PLAT-04: R2 `CONTENT` bound with `jurisdiction: eu`; D1 binding declared with migrations dir; observability stays disabled. The migration holds no column able to identify a person, a device or a network address (grep gate returns 0).

## Task Commits

1. **Task 1: Tracer, markdown_image_probe writes a probe to D1 and image fetches update counters by origin class only** - `b5cabbe` (feat)
2. **Task 2 (TDD): French status page served from D1**
   - RED: `2ab2b63` (test)
   - GREEN: `8d5f228` (feat)
   - REFACTOR: none needed

**Plan metadata:** committed with this SUMMARY (docs: complete plan)

## TDD Gate Compliance

- RED: the status-page tests were added to `apps/server/test/image-probe.test.ts` and run with the `tap-flat` reporter. Target test `GET /spike/sonde/:id > shows both counters read back from D1 in French` failed on the planned assertion (`expected 404 to be 200`, the route did not exist). `gsd_run check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`). Semantic assessment: the target executed and failed for the intended reason, with no setup, import or syntax fault. (Two sibling tests also failed for the same reason; the logging test already passed because the generic 404 logs the route template.)
- GREEN: `sonde.tsx` and the route made all 11 probe tests pass; full suite 53/53.
- REFACTOR: no change.

## Files Created/Modified
- `apps/server/wrangler.jsonc` - D1 `DB` (relay-db, migrations_dir) and R2 `CONTENT` (relay-content, jurisdiction eu)
- `apps/server/worker-configuration.d.ts` - regenerated by `wrangler types` (DB, CONTENT, mainModule)
- `apps/server/vitest.config.ts` - `readD1Migrations` exposed as miniflare binding `TEST_MIGRATIONS` (existing bindings untouched)
- `apps/server/migrations/0001_image_probe.sql` - STRICT `image_probe` table
- `apps/server/src/spike/image-probe.ts` - `createProbe`, `recordHit`, `getProbe`, `isAnthropicEgress`, `PROBE_ID_PATTERN`
- `apps/server/src/mcp/tools/image-probe.ts` - `registerImageProbeTool`
- `apps/server/src/mcp/server.ts` - registers the new tool
- `apps/server/src/app.ts` - `GET /p/:file` and `GET /spike/sonde/:id`
- `apps/server/src/pages/sonde.tsx` - French status page (hono/jsx, CSP, nosniff, no-referrer)
- `apps/server/test/image-probe.test.ts` - 11 tests (egress classification, tool, image route, status page, log hygiene)

## Decisions Made
- D1 `database_id` is a local-only placeholder; plan 07 creates the production database with `--jurisdiction=eu` (settable only at creation).
- The image route answers a well-formed unknown id with the PNG and never inserts, so it neither creates rows nor reveals which ids exist.
- Probe routes are public with a 128-bit random id as the only capability (T-01-16 accepted for the spike).

## Deviations from Plan

None - plan executed exactly as written. (A first version of one test used a mis-escaped regex; it was a test-authoring error fixed before the first commit, not a code deviation.)

## Issues Encountered
- `readD1Migrations` is awaited at the top level of `vitest.config.ts` (ESM config); it works with `import.meta.dirname`, no extra setup file needed.
- The `TEST_MIGRATIONS` binding type is declared in the test file through `declare global { namespace Cloudflare { interface Env } }` so the generated `worker-configuration.d.ts` stays untouched by test-only concerns.

## Known Stubs

None. The 1x1 PNG is the intended constant response, not a placeholder.

## Threat Flags

None beyond the plan's threat model: the two new public routes (`/p/:file`, `/spike/sonde/:id`) and the D1/R2 bindings are the surfaces T-01-12, T-01-16, T-01-17 and T-01-35 cover.

## User Setup Required

None - no external service configuration required in this plan. Plan 07 must create the D1 database with `--jurisdiction=eu` and replace the placeholder `database_id`.

## Next Phase Readiness
- The instrument is ready for the live-surface measurement: call `markdown_image_probe` from each Claude surface and open the returned status URL.
- Remaining Phase 1 plans can reuse `TEST_MIGRATIONS`/`applyD1Migrations` and the `migrations/` folder.

## Self-Check: PASSED

---
*Phase: 01-spike-de-plateforme-et-choix-fondateurs*
*Completed: 2026-11-28*
