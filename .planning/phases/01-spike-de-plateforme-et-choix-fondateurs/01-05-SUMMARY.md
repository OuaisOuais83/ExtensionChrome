---
phase: 01-spike-de-plateforme-et-choix-fondateurs
plan: 05
subsystem: testing
tags: [mcp-tool, argument-fidelity, sha256, deterministic-corpus, workspace-package, vitest, workerd, node-type-stripping]

requires:
  - phase: 01-spike-de-plateforme-et-choix-fondateurs
    provides: "plans 02-04: stateless MCP server factory, mcp_request logging with argBytes only, route templates in log.ts (including /spike/corpus/:size), OAuth/MCP test helpers"
provides:
  - "@relay/shared workspace package (packages/shared): measureText, generateSpikeCorpus, findLastMarker, SPIKE_CORPUS_SIZES, SPIKE_CORPUS_SEED"
  - "MCP tool measure_text (read-only): measures the received text and answers IDENTIQUE or DIFFERENT versus the 5 000 / 20 000 / 50 000 reference corpora, with the last [[jalon i/N]] marker seen"
  - "Public GET /spike/corpus/:size (text/plain, three pinned sizes, 404 otherwise) for copy-paste from a phone"
  - "fixtures/spike/expected.json and node scripts/spike/generate-fixtures.ts [--check] (drift detection)"
affects: [01-06, 01-07, phase-2-brief-size-budget]

actuals:
  tokens: 5000
  tasks: 2
  commits: 3

plan_head_before: 53766871c8643f202e512bbb53e7ab5091c9e47d
plan_head_after: e2a52faa4ee2adb9fa91dd27243bdda6ddb06030

tech-stack:
  added: []
  patterns:
    - "Shared code lives in packages/shared as erasable TypeScript with explicit .ts imports, so Node 22 type-stripping runs it directly from scripts and workerd bundles it from the Worker"
    - "Diagnostic tools report measurements, never a slice of the received text; the only trace in logs is argBytes (canary test enforces it)"
    - "Reference corpora are generated, not committed: a seeded mulberry32 generator plus pinned expected measurements checked by --check"

key-files:
  created:
    - packages/shared/package.json
    - packages/shared/tsconfig.json
    - packages/shared/src/index.ts
    - packages/shared/src/measure.ts
    - packages/shared/src/spike-corpus.ts
    - apps/server/src/mcp/tools/measure-text.ts
    - apps/server/test/measure-text.test.ts
    - scripts/spike/generate-fixtures.ts
    - fixtures/spike/expected.json
  modified:
    - apps/server/package.json
    - pnpm-lock.yaml
    - apps/server/src/mcp/server.ts
    - apps/server/src/app.ts

key-decisions:
  - "Each 1 000-code-point block of a corpus is built to exactly 1 000 code points (marker, Markdown mix, filler, truncated by code points), so a text cut at any point reveals its block through the last marker"
  - "Corpus size labels use a plain ASCII space (20 000), not a locale formatter, so the IDENTIQUE sentence is identical in every runtime"
  - "generate-fixtures.ts accepts an optional --file <path> so the failure path of --check can be proven on an altered copy without touching the committed file"

patterns-established:
  - "New workspace packages expose ./src/index.ts directly (no build step) and are consumed as workspace:*"
  - "TDD evidence for workerd tests is captured with `pnpm --silent exec vitest run --reporter=tap-flat` from apps/server so the TAP report carries no package-manager banner"

requirements-completed: [PLAT-01]

coverage:
  - id: D1
    description: "measure_text returns code points, UTF-16 length, UTF-8 bytes, line count, SHA-256 and last jalon marker, and says IDENTIQUE to the 20 000 corpus or DIFFERENT (cut at 19 500, last marker 20/20)"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/measure-text.test.ts#measure_text tool"
        status: pass
    human_judgment: false
  - id: D2
    description: "The corpus is deterministic: exact sizes, identical on every call, accented French, headings, list, table, code fence, emoji, one marker per block; expected.json equals the workerd measurements and the bytes served by /spike/corpus/20000"
    requirement: PLAT-01
    verification:
      - kind: unit
        ref: "apps/server/test/measure-text.test.ts#generateSpikeCorpus"
        status: pass
      - kind: integration
        ref: "apps/server/test/measure-text.test.ts#fixtures/spike/expected.json"
        status: pass
      - kind: other
        ref: "node scripts/spike/generate-fixtures.ts --check (exit 0; exit 1 naming 5000.sha256 on an altered copy)"
        status: pass
    human_judgment: false
  - id: D3
    description: "GET /spike/corpus/:size answers 200 text/plain with the corpus for 5000, 20000, 50000 and 404 for anything else"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/measure-text.test.ts#GET /spike/corpus/:size"
        status: pass
    human_judgment: false
  - id: D4
    description: "measure_text arguments never reach the console; only argBytes is logged"
    requirement: PLAT-01
    verification:
      - kind: integration
        ref: "apps/server/test/measure-text.test.ts#measure_text tool > never lets the received text reach the console"
        status: pass
    human_judgment: false
  - id: D5
    description: "Whether a real Claude surface transmits a 5 000 / 20 000 / 50 000 character argument intact is measured live by the owner with this instrument in a later plan"
    requirement: PLAT-01
    verification: []
    human_judgment: true
    rationale: "Argument fidelity through claude.ai, Desktop, mobile and Claude Code can only be observed on the real surfaces; the tests prove the instrument, not the platform"

duration: 3min
completed: 2026-11-28
status: complete
---

# Phase 1 Plan 05: measure_text and deterministic reference corpora Summary

**`measure_text` read-only MCP tool that compares a pasted argument to seeded 5 000 / 20 000 / 50 000 code-point corpora by SHA-256 and reports where a truncated text stopped, backed by a new `@relay/shared` package, a public `/spike/corpus/:size` route and Node-generated pinned measurements proven identical in workerd.**

## Performance

- **Duration:** 3 min
- **Started:** 2026-11-28T19:06:41Z
- **Completed:** 2026-11-28T19:09:30Z
- **Tasks:** 2
- **Files modified:** 13

## Accomplishments
- Second PLAT-01 spike instrument: the owner opens `/spike/corpus/20000` on a phone, copies it, pastes it into Claude and asks it to call `measure_text`. The answer is `IDENTIQUE au corpus de référence 20 000` or `DIFFÉRENT de tous les corpus de référence`, with code points, UTF-16 length, UTF-8 bytes, lines, SHA-256 and the last `[[jalon i/N]]` received.
- One generator, one measurement function, three consumers (Worker tool, Worker route, Node fixture script) through the new `@relay/shared` workspace package; the lockfile diff is the workspace entry only (no external package added).
- `expected.json` generated in Node equals the measurements computed in workerd for all three sizes, the sha256 reported by `measure_text` and the sha256 of the bytes served over HTTP. `generate-fixtures.ts --check` exits 1 naming the drifted key (`5000.sha256` on an altered copy).
- T-01-13 mitigated: the canary `CANARY7F3A91` sent as argument appears neither in the tool result, the structured content nor any console line; the `mcp_request` line carries `measure_text` and a positive `argBytes` only.

## Task Commits

1. **Task 1: Tracer, measure_text answers IDENTIQUE or DIFFÉRENT with the last marker** - `4776914` (feat)
   - Tracer gate: `HUMAN_VERIFY_MODE` end-of-phase with an automated-only verify, so the verify was re-run (9/9 tests, both typechecks) before expansion: "Tracer verified end-to-end, expanding".
2. **Task 2 (TDD): public corpus route and pinned expected measurements**
   - RED: `fdb8d4b` (test)
   - GREEN: `e2a52fa` (feat)
   - REFACTOR: none needed

**Plan metadata:** committed with this SUMMARY (docs: complete plan)

## TDD Gate Compliance

- RED: the `GET /spike/corpus/:size` tests were added to `apps/server/test/measure-text.test.ts` and run with the `tap-flat` reporter from `apps/server`. Target test `GET /spike/corpus/:size > serves the 20 000 corpus as text/plain whose body measures to the same SHA-256 and starts at jalon 1/20` failed on `expected 404 to be 200`; `gsd_run check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`). Semantic assessment: the target executed and failed on the planned status assertion because the route did not exist, with no setup, import or syntax fault. (A first evidence record captured through `pnpm` without `--silent` was rejected as `invalid_record` because of the package-manager banner; it was re-captured from the runner's own stdout, which is the documented procedure.) The `404 for other sizes` test passed at RED because the generic catch-all already answers 404.
- The `expected.json` cross-checks are not part of RED: they import a fixture that the generator script produces, so they were added with the GREEN commit once the fixture existed.
- GREEN: the route, the generator script and `expected.json` made all 17 tests of the file pass; full suite 70/70.
- REFACTOR: none.

## Files Created/Modified
- `packages/shared/src/measure.ts` - `measureText` (code points, UTF-16, UTF-8 bytes, lines, SHA-256 hex)
- `packages/shared/src/spike-corpus.ts` - seeded corpus generator, sizes, seed, `findLastMarker`
- `packages/shared/src/index.ts`, `package.json`, `tsconfig.json` - package surface (`@relay/shared`, exports `./src/index.ts`)
- `apps/server/src/mcp/tools/measure-text.ts` - `registerMeasureTextTool` (read-only, memoized reference measurements per isolate)
- `apps/server/src/mcp/server.ts` - registers the tool
- `apps/server/src/app.ts` - `GET /spike/corpus/:size`
- `apps/server/package.json`, `pnpm-lock.yaml` - `@relay/shared: workspace:*`
- `scripts/spike/generate-fixtures.ts` - writes or `--check`s `fixtures/spike/expected.json`
- `fixtures/spike/expected.json` - pinned measurements (3 sizes, seed, generatedBy)
- `apps/server/test/measure-text.test.ts` - 17 tests (corpus, measurement, tool, route, fixtures)

## Decisions Made
- Blocks are exactly 1 000 code points each so the last marker locates a truncation to within a block (cut at 19 500 reports `20/20`).
- Size labels in the verdict sentence are formatted with a plain space, independent of ICU data in workerd.
- `--file <path>` option on the fixtures script exists only to prove the failure path of `--check`.

## Deviations from Plan

None - plan executed exactly as written. (Formatting fixes by Biome on files created in this plan were applied before the commits that carry them, except an import-order fix on the test file that landed with the GREEN commit; no behavior change.)

## Issues Encountered
- Node prints a `MODULE_TYPELESS_PACKAGE_JSON` warning when running `scripts/spike/generate-fixtures.ts` (the root `package.json` has no `"type": "module"`). It is harmless, exit codes are correct, and fixing it would touch a file outside this plan; left as is. Adding `"type": "module"` to the root package.json or a `scripts/package.json` would silence it.
- `biome check .` had not been run on the RED commit; the import-order lint on the test file was fixed in the GREEN commit.

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat model. The new public route `/spike/corpus/:size` serves generated, constant text for three fixed sizes and takes no other input; T-01-18 (large input) remains accepted (zod max 400 000, SDK body cap).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Plan 06 can add `confidentiality.ts` to `@relay/shared`.
- Live measurement is ready: open `{PUBLIC_BASE_URL}/spike/corpus/{5000|20000|50000}` on each surface, paste into Claude and call `measure_text`.

## Self-Check: PASSED

- Files present: packages/shared/src/{measure,spike-corpus,index}.ts, apps/server/src/mcp/tools/measure-text.ts, scripts/spike/generate-fixtures.ts, fixtures/spike/expected.json.
- Commits `4776914`, `fdb8d4b`, `e2a52fa` are ancestors of HEAD.
- `pnpm -r run test` 70/70, `pnpm -r run typecheck`, `pnpm exec biome check .`, `node scripts/spike/generate-fixtures.ts --check` all exit 0.

---
*Phase: 01-spike-de-plateforme-et-choix-fondateurs*
*Completed: 2026-11-28*
