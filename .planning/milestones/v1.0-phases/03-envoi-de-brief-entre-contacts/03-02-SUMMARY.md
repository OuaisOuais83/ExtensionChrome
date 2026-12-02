---
phase: 03-envoi-de-brief-entre-contacts
plan: 02
subsystem: logging
tags: [console-guard, log-whitelist, sec-01, route-templates, canary, workerd]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: send_message, GET/POST /messages/:id (03-01), phase-2 log seam and test helpers
provides:
  - "Log seam complete for phase 3: eleven route templates, six events, nine enum or integer fields"
  - "Console guard (src/console-guard.ts), first import of the Worker: only logEvent output passes"
  - "captureConsole reading the guard's sink (output after filtering), no console spies left"
  - "Canary test through the real send, accept and read path with positive controls"
affects: [03-03, 03-04, 03-05, 03-06, 03-07, 03-08, 03-09, 03-10]

actuals:
  tokens: 19000
  tasks: 2
  commits: 4
plan_head_before: 5045d2deea7201a161cbef7ca1bd588f90cf27bc
plan_head_after: f442848fd8aded4d9d31c7aae57698f0b6e03bcf
commits: 4

tech-stack:
  added: []
  patterns:
    - "Console guard state on globalThis under Symbol.for(relay.console-guard): Worker and tests share one guard whatever module instance they load"
    - "logEvent writes inside emitAllowed, the only path that passes the guard; every other console call becomes a level-only console_suppressed line"
    - "Tests capture the guard's sink (what the platform would receive); each no-leak test asserts an expected logEvent line as positive control"

key-files:
  created:
    - apps/server/src/console-guard.ts
    - apps/server/test/log-guard.test.ts
  modified:
    - apps/server/src/log.ts
    - apps/server/src/index.ts
    - apps/server/test/log.test.ts
    - apps/server/test/helpers/oauth-flow.ts

key-decisions:
  - "log.test.ts (not in the plan's file list) is migrated to captureConsole: a vi.spyOn installed before the guard loads is overwritten by it (research Pitfall 9) and the restore would silently uninstall the guard"
  - "The guard never reads the arguments of a suppressed call and builds its fixed line per level once, at install time"
  - "A bare side-effect import keeps the guard first in index.ts; Biome's import sorting left it in place, nothing extra was needed"

requirements-completed: [SEC-01]

coverage:
  - id: D1
    description: "Every phase-3 route is logged as its template; no token, ticket, request id or message id reaches a log line"
    requirement: SEC-01
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#phase-3 routes"
        status: pass
    human_judgment: false
  - id: D2
    description: "Phase-3 events and fields accepted by the whitelist, anything else prints only log_rejected"
    requirement: SEC-01
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent phase-3 events"
        status: pass
    human_judgment: false
  - id: D3
    description: "Console guard: any console call that is not logEvent leaves only a level-only line, for each of eight levels and three payload kinds"
    requirement: SEC-01
    verification:
      - kind: unit
        ref: "apps/server/test/log-guard.test.ts#console guard per level"
        status: pass
    human_judgment: false
  - id: D4
    description: "A real library warning (CIMD fetch failure naming the client id host) leaves no trace of the host while the request line is present"
    requirement: SEC-01
    verification:
      - kind: integration
        ref: "apps/server/test/log-guard.test.ts#a real library warning"
        status: pass
    human_judgment: false
  - id: D5
    description: "A brief with a canary in six fields, sent, accepted and read, leaves no canary, no msg_ id and no e-mail in the log stream"
    requirement: SEC-01
    verification:
      - kind: integration
        ref: "apps/server/test/log-guard.test.ts#a brief carrying a canary through the real send path"
        status: pass
    human_judgment: false

duration: 5min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 02: Log seam and console guard Summary

**Every phase-3 route and event is known to the log whitelist, and a console guard evaluated first in the Worker lets only `logEvent` lines reach the platform, proven on a real library warning and on a canary brief sent, accepted and read through the real path.**

## Performance

- **Duration:** ~5 min
- **Started:** 2026-11-30T15:55:00Z
- **Completed:** 2026-11-30T16:00:00Z
- **Tasks:** 2 (each in RED then GREEN commits)
- **Files modified:** 8 (2 created, 6 modified)

## Accomplishments

- `log.ts`: eleven phase-3 templates (`/contacts`, `/contacts/invitations`, `/contacts/invitations/lien/:ticket`, `/contacts/demandes/:id` and `/:action`, `/invitations/:token` and `/:action`, `/messages`, `/messages/:id`, `/:action`, `/original.md`) matched most specific first; six events (`message_send`, `message_decision`, `contact_step`, `notification`, `vault_rewrap`, `console_suppressed`) and their fields (`sendOutcome`, `messageDecision`, `contactStep`, `notifyKind`, `notifyOutcome`, `rewrapped`, `remaining`, `orphaned`, `consoleLevel`), all enums or non-negative integers. No later plan of the phase touches the log seam again.
- `console-guard.ts`: replaces `log, info, warn, error, debug, trace, dir, table`; a single string passed to `console.log` inside `emitAllowed` goes through, anything else writes `{"event":"console_suppressed","consoleLevel":"<level>"}` without reading its arguments. Idempotent, state on `globalThis`, no project import (no recursion with `log.ts`).
- `index.ts` imports the guard first; `logEvent` prints inside `emitAllowed` (both the parsed line and `log_rejected`).
- `captureConsole()` keeps its signature, installs the guard and swaps its sink; no `vi.spyOn(console` remains in the helpers. All its users (auth-schema, image-probe, measure-text, tracer.flow, send-tracer, connections, durability, auth-google, auth-signin, phase2-interfaces) pass unchanged.
- `log-guard.test.ts`: 24 per-level cases, positive control, idempotence, rejected event, the CIMD library warning (host `canary03log`), and the canary brief through send, accept and read with `mcp_request` (tool `send_message`) and both `/messages/:id` request lines as positive controls, plus no `msg_` and no e-mail in the log text.
- Suite: 405 passing (352 before), typecheck and Biome clean, smoke prints `SMOKE OK` then `SMOKE PUBLIC OK`. Guard mutation check: a direct `console.log` added to `src/core/send-message.ts` makes the acceptance grep return 1 (reverted).

## Task Commits

1. **Task 1 RED: phase-3 route and event tests** - `f6e34e5` (test)
2. **Task 1 GREEN: route templates, events and fields** - `3b5daa9` (feat)
3. **Task 2 RED: guard, library warning and canary tests** - `0be0aba` (test)
4. **Task 2 GREEN: guard, first import, sink-reading capture** - `f442848` (feat)

**Plan metadata:** committed after this summary (docs: complete plan).

## Decisions Made

- `log.test.ts` moved to `captureConsole`. It was not in the plan's file list, but its own `vi.spyOn(console, ...)` is overwritten when the Worker first loads the guard, and `restoreAllMocks` would then put the pre-guard console back, silently uninstalling the guard for the rest of the file. Reading the sink is the same contract as every other suite.
- The suppressed line of each level is built once at install time, so a suppressed call allocates nothing from its arguments.
- Biome's import sorting left the bare `import "./console-guard.ts"` first (a side-effect import is a sorting barrier); no extra configuration was needed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] log.test.ts migrated to the guard's sink**
- **Found during:** Task 2 (design of the capture rewrite)
- **Issue:** the file spied on `console.log` itself; with the guard installed on the first `SELF.fetch` the spy is overwritten and its restore removes the guard, making the 404 line-count test depend on call order.
- **Fix:** `beforeEach` uses `captureConsole()`, `captured` aliases `capture.lines`; assertions unchanged.
- **Files modified:** apps/server/test/log.test.ts
- **Verification:** 64 tests in the file green; full suite 405 green.
- **Committed in:** f442848

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** one extra test file touched, same intent (Pitfall 9); no scope change.

## Issues Encountered

None. The commit guard flagged the session branch as protected (known false positive recorded in STATE.md); commits were made on it as instructed, no config or ref changed.

## Known Stubs

None.

## Threat Flags

None: no new network endpoint, auth path or schema; the plan's register (T-03-09 to T-03-13) is covered. T-03-11 (genuine errors hidden by the guard) stays an accepted cost: `console_suppressed` keeps the level and the request line keeps the status.

## User Setup Required

None.

## Next Phase Readiness

- Later plans emit `message_send`, `message_decision`, `contact_step`, `notification` and `vault_rewrap` through `logEvent` with the fields already whitelisted; a new log field or route is a regression of this seam, not a task of a later plan.
- Any test that needs log output uses `captureConsole()`; never spy on `console` directly.
- A direct `console.*` call in `src/` (outside `log.ts` and `console-guard.ts`) is now harmless for content but still counted by the acceptance grep: keep it at zero.

## Self-Check: PASSED

- Files: `apps/server/src/console-guard.ts`, `apps/server/test/log-guard.test.ts` present; log.ts, index.ts, oauth-flow.ts, log.test.ts modified.
- Commits `f6e34e5`, `3b5daa9`, `0be0aba`, `f442848` are ancestors of HEAD.
- Acceptance greps re-run: first import of index.ts is console-guard (1), `relay.console-guard` (1), `emitAllowed` in log.ts (4), `setConsoleSink` in oauth-flow.ts (3), `vi.spyOn(console` in oauth-flow.ts (0), stray `console.*` in src (0), phase-3 template greps all at least 1.

---
*Phase: 03-envoi-de-brief-entre-contacts*
*Completed: 2026-11-30*
