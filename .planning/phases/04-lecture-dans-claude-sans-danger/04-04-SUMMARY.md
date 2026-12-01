---
phase: 04-lecture-dans-claude-sans-danger
plan: 04
subsystem: logging-and-tool-surface
tags: [log-seam, route-templates, enums, spike-gate, SPIKE_TOOLS, mcp, fail-closed]
status: complete

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: open_message, list_inbox, held sends and /confirmer pages (04-01 to 04-03), log seam of phases 2 and 3
provides:
  - "log.ts: route templates /confirmer/:id, /confirmer/:id/:action, /envois-en-attente; events tool_outcome, rate_limit, pending_decision; closed enums toolOutcome, limitCode, pendingDecision; notifyKind send_pending"
  - "spikeToolsEnabled(env) in src/mcp/server.ts: true only for the exact value « on », gating markdown_image_probe, measure_text, /p/:file, /spike/sonde/:id, /spike/corpus/:size"
  - "SPIKE_TOOLS var (wrangler.jsonc, vitest binding, generated Env type)"
  - "test/spike-gate.test.ts: in-process production tool list and route behaviour for off, absent, other values and on"
affects: [04-05, 04-07, 04-08, 04-09, 04-12]

actuals:
  tokens: 5800
  tasks: 2
  commits: 5
plan_head_before: 74ae1f86438aff504db326ff9ab43fd81a63f696
plan_head_after: 00caa947c500fbf252a97a06677288142fbbe8a7
commits: 5

tech-stack:
  added: []
  patterns:
    - "Fail-closed feature flag: only the exact string « on » enables; absent, empty, « ON », « true » are off"
    - "A gated Hono route calls next() into the catch-all, so a disabled route is indistinguishable from an unknown path"
    - "In-process production surface test: createMcpHandler + buildMcpServer with an env copy and a hand-built authInfo, independent of the test binding"

key-files:
  created:
    - apps/server/test/spike-gate.test.ts
  modified:
    - apps/server/src/log.ts
    - apps/server/test/log.test.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/app.ts
    - apps/server/wrangler.jsonc
    - apps/server/vitest.config.ts
    - apps/server/worker-configuration.d.ts

key-decisions:
  - "Every path under /confirmer/ with one segment folds to /confirmer/:id and with two to /confirmer/:id/:action whatever the segment; three segments or none fall to « other » (no raw id can reach a line)"
  - "Production SPIKE_TOOLS is « on » for now (orchestrator instruction): production already runs with the spike tools for the owner's measurement window; the real-account measures (measure_text, markdown_image_probe) are not done yet"
  - "The 01-07 edit was skipped by the plan's own rule because 01-07-SUMMARY.md exists"

requirements-completed: [RECV-03, SEC-02]

coverage:
  - id: D1
    description: "Phase-4 routes log as templates (id folded) and phase-4 outcomes as closed enum values; out-of-enum values and extra fields emit log_rejected only, never the canary"
    requirement: SEC-02
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#phase-4 routes"
        status: pass
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent phase-4 events"
        status: pass
    human_judgment: false
  - id: D2
    description: "With SPIKE_TOOLS off or absent, tools/list holds exactly ping, whoami, find_contacts, send_message, list_inbox, open_message; with on, plus the two spike tools"
    requirement: RECV-03
    verification:
      - kind: integration
        ref: "apps/server/test/spike-gate.test.ts#tools/list"
        status: pass
    human_judgment: false
  - id: D3
    description: "With SPIKE_TOOLS off or absent, /p/:file, /spike/sonde/:id and /spike/corpus/:size answer the catch-all 404 and write no probe row; with on they answer as in phase 1 and the phase-1 tests pass unchanged"
    requirement: RECV-03
    verification:
      - kind: integration
        ref: "apps/server/test/spike-gate.test.ts#spike routes"
        status: pass
      - kind: integration
        ref: "apps/server/test/image-probe.test.ts, measure-text.test.ts, tool-surface.test.ts (unchanged)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Production configuration keeps the spike tools off at the end of the owner's measurements"
    requirement: RECV-03
    verification: []
    human_judgment: true
    rationale: "wrangler.jsonc still carries SPIKE_TOOLS « on » until the owner's real-account measurements are done; the switch to « off », the redeploy and the tools/list check from Claude Code are a pending owner and orchestrator action"

duration: 12min
completed: 2026-12-01
---

# Phase 4 Plan 04: Log seam for phase-4 outcomes and the SPIKE_TOOLS gate Summary

**Phase-4 routes and outcomes loggable as metadata only (route templates plus closed enums, canary-tested), and the phase-1 spike tools and routes put behind a fail-closed SPIKE_TOOLS flag that is « on » only while the owner's measurements are pending.**

## Performance

- **Duration:** about 12 min
- **Completed:** 2026-12-01
- **Tasks:** 2
- **Files modified:** 8 (1 created, 7 modified)

## Accomplishments

- `log.ts` gains `/confirmer/:id`, `/confirmer/:id/:action`, `/envois-en-attente`, the events `tool_outcome`, `rate_limit`, `pending_decision` with enums `toolOutcome` (11 values), `limitCode` (8) and `pendingDecision` (10), and `send_pending` in `notifyKind`. This is the phase-4 log seam that 04-03 noted as missing; emitters arrive with their code paths (04-05 tool_outcome, 04-07 pending_decision, 04-08 rate_limit, 04-09 notification).
- `spikeToolsEnabled(env)` gates the two spike tools and the three spike routes (plain catch-all 404 before any D1 access).
- `spike-gate.test.ts` proves the production tool list in-process, independent of the test binding.

## Task Commits

1. **Task 1: loggable phase-4 routes and outcomes** - `8047318` (test, RED), `86ac987` (feat)
2. **Task 2: spike gate** - `4fc708d` (test, RED), `00caa94` (feat)

The measured range also contains `0e59aec docs(design)`, a commit by the orchestrator made while this plan ran; it is not part of this plan's work (own commits: 4).

**Plan metadata:** see the docs commit that follows this file.

## Files Created/Modified

- `apps/server/src/log.ts`, `apps/server/test/log.test.ts` - route templates, events, enums, canary tests
- `apps/server/src/mcp/server.ts` - `spikeToolsEnabled`, conditional registration
- `apps/server/src/app.ts` - the three spike routes call `next()` when off
- `apps/server/wrangler.jsonc` - `SPIKE_TOOLS` var (« on », with the pending-switch comment); every other production value untouched
- `apps/server/vitest.config.ts` - `SPIKE_TOOLS: "on"` test binding
- `apps/server/worker-configuration.d.ts` - regenerated by `pnpm --filter @relay/server run types`
- `apps/server/test/spike-gate.test.ts` - new

## Decisions Made

- `/confirmer` paths with a different shape (none, trailing slash, three segments) map to « other »: only the two documented shapes get a template.
- Production `SPIKE_TOOLS` is « on » at the orchestrator's instruction (see Deviations). The code default is fail closed regardless: a missing or malformed value is off.

## Deviations from Plan

### Instructed deviations

**1. [Orchestrator instruction] 01-07 plan edit skipped**
- **Found during:** Task 2
- **Issue:** the plan edits `01-07-PLAN.md` only while `01-07-SUMMARY.md` does not exist. It exists (plan 01-07 completed 2026-12-01, commit 531fb26).
- **Fix:** no edit of 01-07-PLAN.md (the three replacements: `--var SPIKE_TOOLS:on` deploy, image measurement without the copy instruction, closing redeploy and tools/list check, were not applied). The deploy already happened with the spike tools on, for the owner's measurement window.
- **Consequence:** acceptance criterion « SPIKE_TOOLS in 01-07-PLAN.md at least 1 » does not apply (its own « unless 01-07-SUMMARY.md exists » clause). The plan-structure check on 01-07 was not run since the file is unchanged. Research Pitfall 12 (image measurement without the copy instruction) is therefore not added to 01-07; the owner can still run the second request by hand during the window.

**2. [Orchestrator instruction] wrangler.jsonc `SPIKE_TOOLS` is « on », not « off »**
- **Found during:** Task 2
- **Issue:** the plan sets the production value to « off ». The owner has not yet done the real-account measurements, which need `measure_text` and `markdown_image_probe`.
- **Fix:** the var is « on » with a comment naming the pending switch. Tests are unaffected (binding « on », production list tested in-process with « off »).
- **Threat model check:** T-04-19 (high) targets the spike tools being exposed in production. The threat model does not make « on » unacceptable for this window: production already serves these tools (deployed from 0a2e7c4), the flag adds no exposure that the live deployment does not already have, and T-04-20 expects the window to end with a switch back and a recorded tools/list check. The risk is real the moment a redeploy ships the phase-4 tools (open_message) next to markdown_image_probe: the orchestrator should redeploy with « on » only if the owner's measurements still need it.
- **Pending (recorded in STATE.md and `.planning/WINDOWS.md`):** passer SPIKE_TOOLS à off et redéployer après les mesures du porteur, then check from Claude Code that tools/list holds neither `markdown_image_probe` nor `measure_text`.

---

**Total deviations:** 2 instructed (0 auto-fixed)
**Impact on plan:** no code scope change; the production state keeps its current spike surface until the owner's measurements end. SEC-02 (log seam) is fully delivered. RECV-03 is delivered in code (fail-closed gate, tested) and completes in production only after the pending switch.

## Issues Encountered

- A first run of the gate test with a PNG body read through `.text()` produced a workerd warning; fixed by decoding the array buffer.
- Biome reformatted one expression in `spike-gate.test.ts`; applied with `biome check --write`.

## Verification

- `vitest run test/log.test.ts test/spike-gate.test.ts test/image-probe.test.ts test/measure-text.test.ts test/tool-surface.test.ts`: 146 passed.
- `pnpm -r run test`: 861 passed (42 files); `pnpm -r run typecheck` and `pnpm exec biome check .` clean.
- `bash apps/server/scripts/smoke-local.sh`: SMOKE OK and SMOKE PUBLIC OK.
- `pnpm --filter @relay/server run types`: `SPIKE_TOOLS` present in the generated Env type.
- Acceptance greps: `"/confirmer/:id"`, `pending_decision`, `send_pending` in log.ts; `SPIKE_TOOLS` once in wrangler.jsonc and vitest.config.ts; in worker-configuration.d.ts; `spikeToolsEnabled` in app.ts.

## Known Stubs

None.

## Threat Flags

None: no new network surface, auth path or schema. The existing spike routes are now less reachable, not more.

## User Setup Required

None. Pending action for the owner and orchestrator: after the real-account measurements, set `SPIKE_TOOLS` to « off » in `apps/server/wrangler.jsonc`, redeploy (the orchestrator runs `wrangler deploy`), and check tools/list from Claude Code.

## Next Phase Readiness

- 04-05, 04-07, 04-08, 04-09 can emit `tool_outcome`, `pending_decision`, `rate_limit` and `notification` (`send_pending`) through `logEvent` with the enums above.
- Blocker for the phase-4 production release: the SPIKE_TOOLS switch above.

## Self-Check: PASSED

- `apps/server/test/spike-gate.test.ts` found; commits `8047318`, `86ac987`, `4fc708d`, `00caa94` are ancestors of HEAD.

---
*Phase: 04-lecture-dans-claude-sans-danger*
*Completed: 2026-12-01*
