---
phase: 10-confort-des-briefs
plan: 03
subsystem: send-core
tags: [options, read-once, templates, actions, canon-v4, hold, confirmation, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-01 shared model (canon v4, templates, action rule) and 10-02 migration 0017 (option columns, pending_send rebuilt)"
provides:
  - "send-message.ts: BriefOptions, DEFAULT_BRIEF_OPTIONS, OptionRefusal, PrepareRefusal reason invalid_option, SendInput.actions/options, PreparedSend.options, CommitOptions.listSendId, closedGeneration(options)"
  - "message columns read_once, template, action_count, list_send_id written by both INSERTs of commitSend"
  - "egress.ts: holdSend writes read_once/template, refuses an open identical request with other options (HoldRefused code options_differ, W1), logHoldRefusal, openPending and getPendingView open canon_v 4, PendingView.options"
  - "messages.ts: readAccepted opens canon_v 4 into a brief with actions; MessageMeta readOnce, template, actionCount"
  - "content-parts.ts: ACTIONS_PART_LABEL and the part « Actions à suivre »"
  - "confirmer.tsx: confirmerSendPost re-prepares a held brief with its stored options and sealed actions"
  - "test/helpers/phase10.ts: briefPair, plainBrief, withActions, templatedBrief, preparedBrief, committedBrief, heldBrief, messageOptionsRow, pendingOptionsRow"
affects: [10-04, 10-05, 10-06, 10-07, 10-08, 10-09, 10-10, 10-11, 10-12]

actuals:
  tokens: 16250
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Option suffix on the key material only for non-default options (|o:{0|1}:{template or -}), so a plain brief keeps its phase-3 id"
    - "closedGeneration, sameSend and the hold lookup all compare the options, so one text with other options is another message and another request"
    - "A hold refusal that is not a cap has its own code and goes through logHoldRefusal (closed enums)"

key-files:
  created:
    - apps/server/test/brief-options.test.ts
    - apps/server/test/helpers/phase10.ts
  modified:
    - apps/server/src/core/send-message.ts
    - apps/server/src/core/messages.ts
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/read/content-parts.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/mcp/register.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/pages/skill-envoyer.tsx
    - apps/server/test/phase10-interfaces.test.ts

key-decisions:
  - "W1: a hold whose (user, recipient, text) matches an open request with other read_once or template is refused with code options_differ and a fixed sentence (never merged, never downgraded); the same check covers the race twin after an ignored insert"
  - "closedGeneration counts only closed messages with the same options (the columns default to 0 and NULL, so the default count is the phase-3 one)"
  - "The held message INSERT also requires the pending row's read_once and template to equal the prepared ones (defence in depth on top of the re-preparation, T-10-10)"
  - "Actions are never opened or sealed for an invitation: pendingCanonAgrees refuses canon_v 4 with a reply link or an invitee (T-10-11)"
  - "limits.ts needed no change: admitAndCommit already forwards CommitOptions, now proved with listSendId"

patterns-established:
  - "Plan helpers build the option arguments with a full BriefOptions spread over the defaults"

requirements-completed: []

coverage:
  - id: D1
    description: "A brief with default options is exactly the phase-3 brief: same id (computed independently in the test), default columns, same pages"
    requirement: BRIEF-03
    verification:
      - kind: integration
        ref: "apps/server/test/brief-options.test.ts#prepare and commit (phase-3 id pin); send-tracer, message-send, reply-core, confirm-page unchanged and green"
        status: pass
    human_judgment: false
  - id: D2
    description: "Read-once, template and actions are validated before any write, derive their own ids, are stored in the message columns and v4 is sealed and proven"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/brief-options.test.ts#prepare and commit"
        status: pass
    human_judgment: false
  - id: D3
    description: "The hold carries the options, refuses a mismatching identical request, opens v4 only without link or invitee, and the web confirmation sends what was held (tampered template closes the request)"
    requirement: BRIEF-05
    verification:
      - kind: integration
        ref: "apps/server/test/brief-options.test.ts#hold and confirm, #the options mismatch of a hold"
        status: pass
    human_judgment: false

duration: 15min
completed: 2026-12-03
plan_head_before: a0e37aa678e9926ace77766d5caec3b88fd836ec
plan_head_after: 010a55d70e2c2339531ad679d2eaf2212b1149e7
commits: 4
status: complete
---

# Phase 10 Plan 03: Brief options through the send core Summary

**Read-once, template and actions travel from prepareSend to the stored row and through the hold and the web confirmation, with the phase-3 id and pages unchanged for a plain brief and no silent merge of two held requests that differ by their options.**

## Performance

- **Duration:** about 15 min (first commit 00:29Z, last 00:41Z)
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 12 (2 created, 10 modified)

## Accomplishments

- `prepareSend` takes `actions` and `options`; after the unchanged brief rules it validates the actions (`validateActions`), read-once against actions, then the template (`checkTemplate`), and refuses with `{ reason: "invalid_option", refusal }` (`template` with field and heading, `actions` with the rule and item number, `read_once_actions`) before any write. A default send derives the phase-3 id (pinned by a test that recomputes it with WebCrypto); a read-once or templated send adds `|o:{0|1}:{template or -}` to the key material (G19). `sameSend`, the stored-row lookups and `closedGeneration` compare the options.
- `commitSend` writes `read_once`, `template`, `action_count` and `list_send_id` (`CommitOptions.listSendId`) in both INSERTs; the held INSERT additionally requires the pending row to carry the same read_once and template. A v4 brief is sealed `{ v: 4, ..., actions }`, its receipt hash is the v4 canonical hash (test), `readAccepted` opens it and proves it.
- `MessageMeta` carries `readOnce`, `template`, `actionCount`; `contentParts` adds « Actions à suivre » (numbered lines) as a seventh part only when actions exist.
- `holdSend` writes `read_once` and `template` (canon_v 4 for actions); `openPending` and `getPendingView` open v4 only when there is no reply link and no invitee; `PendingView.options` is read from the row; `confirmerSendPost` re-prepares with `view.options` and the sealed actions, and the existing hash proof covers them.
- W1 (carry-over from 10-02): an open request with the same recipient and text but other options is never returned or merged. `holdSend` returns `{ kind: "refused", code: "options_differ" }` (both the first lookup and the race twin), with a fixed French sentence (`options_differentes`) and the log line `message_send` / `refused_option`.
- 19 tests added: suite 3682 vitest (3663 + 19) and 92 node; typecheck and Biome clean.

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `phase10-interfaces.test.ts` | one additive describe proving `DEFAULT_BRIEF_OPTIONS` and `PreparedSend.options` on a prepared skill |

No other existing test was edited: `send-tracer`, `message-send`, `reply-core`, `confirm-page`, `skill-core` are byte-identical to `528e646` (the plan's pre-RED grep found only hand-written message inserts with explicit columns, valid because the new columns have defaults).

## Task Commits

1. **Task 1 RED:** `0224a3e` (test)
2. **Task 1 GREEN:** `f74d95d` (feat)
3. **Task 2 RED:** `a575647` (test)
4. **Task 2 GREEN:** `010a55d` (feat)

**Plan metadata:** the `docs(10-03)` commit that follows this file.

## Decisions Made

See `key-decisions`. For the next plans: (1) `PrepareRefusal` now has `invalid_option`; `renderSendResult` in `mcp/tools/send-message.ts` does not word it yet (its final fall-through is the idempotency-conflict sentence) and nothing can reach it until 10-04 adds the tool inputs: 10-04 must add the branch (log `refused_option`). (2) `HoldRefused.code` has a third value; callers log through `logHoldRefusal`, never `limitCode: hold.code`. (3) `holdSend` takes the options from `PreparedSend.options`; 10-06 and 10-09 add their own targets next to it.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Hold refusal code and its three callers**
- **Found during:** Task 2
- **Issue:** W1 (binding in the carry-over log) needs holdSend to refuse a mismatching request; `HoldRefused.code` fed `logEvent({ limitCode })`, whose enum is closed and has no such value, so a new code could not be logged by the three callers as written.
- **Fix:** `logHoldRefusal` in `egress.ts` (cap: `rate_limit` with its code, mismatch: `message_send` `refused_option`, both already in the 10-01 seam, so `log.ts` is untouched); the three callers (`mcp/register.ts`, `mcp/tools/send-message.ts`, `pages/skill-envoyer.tsx`) call it; `holdRefusalText` in `read/model-text.ts` words the mismatch.
- **Files modified:** `apps/server/src/core/policy/egress.ts`, `apps/server/src/mcp/register.ts`, `apps/server/src/mcp/tools/send-message.ts`, `apps/server/src/pages/skill-envoyer.tsx`, `apps/server/src/read/model-text.ts` (the last four are outside the plan's file list)
- **Commit:** `010a55d`

Otherwise the plan was executed as written. `limits.ts` (listed in the plan files) needed no edit.

## Issues Encountered

None. The first run of both targeted lists and the full suite was green after the GREEN edits.

## Verification

- Targeted task 1 (8 files, 134 tests) and task 2 (7 files, 143 tests) green; full suite 143 files, 3682 tests, 92 node tests; `pnpm -r run typecheck` no `error TS`; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance greps: `export interface BriefOptions` 1, `list_send_id` 2 in `send-message.ts`, `BRIEF_ACTIONS_CANON_VERSION` 4 in `egress.ts`; `git diff --quiet 528e646` on `send-tracer`, `message-send`, `reply-core`, `confirm-page` and `wrangler.jsonc` exits 0.
- Production safety: nothing deployed, no remote command, `wrangler.jsonc` untouched.

## Known Stubs

None.

## Threat Flags

None. No endpoint, auth path or file access is added; the new fixed sentence names no recipient, title or text.

## User Setup Required

None.

## Next Phase Readiness

- 10-04 can add `template`, `read_once`, `actions` to `send_message` and call `prepareSend` with them (and word `invalid_option`); `get_brief_template` needs no core change.
- 10-05 (read once) reads `MessageMeta.readOnce` and the `read_once` column; 10-06 and 10-09 extend `holdSend` targets and `listOpenPendings` kinds.
- Requirements BRIEF-03 to BRIEF-05 are not marked complete: other plans of the phase declare them and have no SUMMARY yet.

---
*Phase: 10-confort-des-briefs*
*Completed: 2026-12-03*

## Self-Check: PASSED
