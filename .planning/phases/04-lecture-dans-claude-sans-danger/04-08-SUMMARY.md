---
phase: 04-lecture-dans-claude-sans-danger
plan: 08
subsystem: send-caps
tags: [send-caps, rate-limit, fan-out, d1, atomic-admission, call-rate, confirmation-409, sec-02]
status: complete

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: LIMITS, admitBucket, releaseBucket, rate_bucket (04-06); commitSend with heldSend, prepareSend (04-01); registerRelayTool and the egress path (04-05); the confirmation page and its envoyer POST (04-07); the rate_limit / limitCode / pending_decision log seam (04-04)
provides:
  - "Migration 0009_send_fanout.sql: send_fanout (sender, day, recipient) STRICT, distinct recipients per sender per UTC day"
  - "src/core/policy/limits.ts: admitSend (hour, day, recipient, fan-out, each one atomic statement, give-back on refusal or throw), releaseSend, admitAndCommit (the one way a send leaves under the caps), admitCall (60 calls per minute per grant), CapCode, CAP_NUMBER; cleanupBuckets also deletes send_fanout rows older than two days"
  - "src/core/send-message.ts: the message INSERT carries the waiting-messages condition (fewer than 5 delivered, unexpired messages from this sender at this recipient); new SendResult reason waiting_cap"
  - "src/read/model-text.ts: capText (the five UI-SPEC send cap texts), callRefusedText (limite_appels)"
  - "send_message commits through admitAndCommit; every tool call starts with admitCall in registerRelayTool; McpExtra, BuildMcpServerArgs and RelayToolContext carry the verified grantId"
  - "/confirmer/:id/envoyer: 409 re-render of the same page with an Alert error above the heading, the request kept pending, the retry hour in Paris time or the expiry sentence"
affects: [04-09, 04-10, 04-11, 04-12]

actuals:
  tokens: 16283
  tasks: 3
  commits: 6
plan_head_before: 74a1dd1a70c980ac617d4c4b35dd9cf6b2a252e0
plan_head_after: d8e401354a053a08591d3429784ea085de96db75
commits: 6

tech-stack:
  added: []
  patterns:
    - "One atomic statement per admission (bucket UPSERT ... WHERE count < limit RETURNING; fan-out INSERT ... SELECT ... WHERE EXISTS(row) OR COUNT(*) < cap ON CONFLICT DO NOTHING RETURNING, a repeat recipient told from a refusal by a follow-up read)"
    - "Admit, write, give back: every slot taken before a write is released when nothing was created (refusal, duplicate won by a twin, closed held request) and when the write throws; replays take no slot"
    - "A cap that depends on the stored rows (waiting messages) sits inside the message INSERT, so the dependent wrap, ledger and notification statements write nothing when it refuses"
    - "The call rate is counted in the wrapper before any handler and fails closed: a bucket that cannot be read answers the tool's fixed failure text and nothing runs"

key-files:
  created:
    - apps/server/migrations/0009_send_fanout.sql
    - apps/server/test/limits.test.ts
  modified:
    - apps/server/src/core/policy/limits.ts
    - apps/server/src/core/send-message.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/mcp/handler.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/register.ts
    - apps/server/test/confirm-page.test.ts
    - apps/server/test/message-send.test.ts
    - apps/server/test/message-page.test.ts
    - apps/server/test/tool-surface.test.ts
    - apps/server/test/spike-gate.test.ts

key-decisions:
  - "admitAndCommit is the single commit path for the tool and the confirmation page; it maps the waiting_cap result of the batch to a limited result, so both callers handle one shape (limited | committed)"
  - "A prepared send that already exists takes no slot (decision R13): without a held request it answers a duplicate receipt at once, with one it still goes through commitSend so the pending is confirmed"
  - "grantId is required, not optional, in BuildMcpServerArgs and RelayToolContext: a context without it does not compile, so no tool can run outside the call rate (fail closed over convenience)"
  - "The retry time on the confirmation page says « demain » only when its Paris calendar day differs from today's in Paris (the UI-SPEC says « demain » for every daily code)"
  - "send_fanout rows older than two days are deleted by cleanupBuckets, in the same hourly maintenance as the buckets"

patterns-established:
  - "A phase-3 suite that sends more than a cap allows processes the recipient's mail between tests (decideMessage) and takes a fresh sender before the per-recipient daily cap, instead of a higher cap"

requirements-completed: [SEND-05]

coverage:
  - id: D1
    description: "Beyond the account's caps (10 sends per hour, 30 per UTC day, 10 distinct recipients per day, 10 per day to one recipient, 5 unaccepted messages waiting at one recipient) send_message refuses with the factual UI-SPEC text and nothing leaves: no message, wrap, ledger or notification row"
    requirement: SEND-05
    verification:
      - kind: integration
        ref: "apps/server/test/limits.test.ts#refuses the sixth message waiting at one recipient and writes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#refuses the eleventh send of an hour, then accepts one an hour later"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#refuses the eleventh send to one recipient in one UTC day"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#refuses an eleventh distinct recipient in a day and still accepts a known one"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#refuses the thirty-first send of a UTC day"
        status: pass
    human_judgment: false
  - id: D2
    description: "Each admission is one atomic D1 statement: under concurrency no more than a cap is admitted; slots taken for a send that did not create a message are given back; a replay consumes no quota"
    requirement: SEND-05
    verification:
      - kind: integration
        ref: "apps/server/test/limits.test.ts#admits exactly ten of fifteen concurrent sends to distinct contacts"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#admits at most ten of fourteen concurrent admissions of distinct recipients"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#restores every bucket and the fan-out row when the batch throws"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#consumes no quota: the same brief twice raises the hourly count once"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#takes one slot for two simultaneous confirmations and none for a closed request"
        status: pass
    human_judgment: false
  - id: D3
    description: "The same caps hold when a held send is confirmed on the web: 409 with « L'envoi n'a pas pu partir. », the cap sentence and the retry hour in Paris time (or the expiry sentence), the request stays pending with its button enabled, one pending_decision refused_cap and one rate_limit line"
    requirement: SEND-05
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#refuses at the hourly cap, shows the retry hour and keeps the request"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#says the request will have expired when the retry is after its validity"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#uses « demain » for a daily retry that falls on another Paris day"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#refuses when five messages of the account already wait at the contact"
        status: pass
    human_judgment: false
  - id: D4
    description: "Each connected Claude may call tools at most 60 times per minute; the 61st answers the factual limite_appels text without running the tool, another Claude of the same user is unaffected, and a failing bucket fails closed"
    requirement: SEND-05
    verification:
      - kind: integration
        ref: "apps/server/test/limits.test.ts#answers the sixty-first call of a minute without running the tool, per grant"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#admits exactly sixty of seventy concurrent calls of one grant"
        status: pass
      - kind: integration
        ref: "apps/server/test/limits.test.ts#fails closed: a failing call bucket answers the fixed failure text and runs no tool"
        status: pass
    human_judgment: false
  - id: D5
    description: "Cap texts carry no link, no promotion, no upgrade wording and never echo an argument; each refusal logs one rate_limit event with its code only"
    requirement: SEND-05
    verification:
      - kind: integration
        ref: "apps/server/test/limits.test.ts (expectPlain on every refusal, limitLines on the log of the waiting, hour and call cases)"
        status: pass
    human_judgment: false
  - id: D6
    description: "How a real Claude surface relays a cap refusal to the user, and how a real person reads the retry hour on the 409 page"
    requirement: SEND-05
    verification: []
    human_judgment: true
    rationale: "Live-surface relaying and the readability of the 409 page are measured by the 04-11 protocol and the 04-12 human check, not by a local test"

duration: 13min
completed: 2026-12-01
---

# Phase 4 Plan 08: Send caps and call rate Summary

**An account's sends are now bounded on both egress paths (the tool and the web confirmation) by five caps admitted atomically in D1 (10 per hour, 30 per UTC day, 10 distinct recipients, 10 to one recipient, 5 unaccepted waiting at one recipient), slots given back for anything that did not leave and never charged to a replay, and each connected Claude is held to 60 tool calls a minute before any handler runs, failing closed.**

## Performance

- **Duration:** about 13 min (09:53 to 10:07 UTC)
- **Tasks:** 3, each as a RED test commit then an implementation commit
- **Files:** 15 (2 created, 13 modified)

## Accomplishments

- **Task 1.** Migration `0009_send_fanout.sql`. `admitSend` takes the hour, day, one-recipient and fan-out slots in that order, each by one statement, and gives back what it already took on a refusal or a throw. `admitAndCommit` is the one commit path: an existing send is no new send, a created message keeps its slots, everything else (duplicate, refusal, closed held request, throw) releases them. The waiting condition sits inside the message `INSERT`, so a refused insert leaves no wrap, ledger row or notification. `send_message` commits through it and answers the five UI-SPEC texts through `capText`, with the outcome `limited` and one `rate_limit` line carrying the code only.
- **Task 2.** The `envoyer` POST confirms through `admitAndCommit` with the held request. A cap answers 409 with the same page and an Alert error above the heading (lead, cap sentence, closing sentence), focus on it, the request still pending and its button enabled; the closing sentence gives the retry hour in Paris time, or says the request will have expired, or (waiting cap) that it can be confirmed once the contact has treated the messages. One `pending_decision refused_cap` and one `rate_limit` line per refused POST.
- **Task 3.** `admitCall` counts the minute bucket of the grant; `registerRelayTool` runs it before any handler (tool answered `Appel refusé (limite_appels) : ... dans {s} secondes.`, outcome `limited`); a throw answers the tool's fixed failure text. The verified grant id travels from the handler through `McpExtra` and `buildMcpServer` into `RelayToolContext`, and is never logged.

## Task Commits

1. **Task 1 RED** - `02711bf` (test)
2. **Task 1 GREEN** - `9756044` (feat)
3. **Task 2 RED** - `f78c28a` (test)
4. **Task 2 GREEN** - `8c986a4` (feat)
5. **Task 3 RED** - `da148a5` (test)
6. **Task 3 GREEN** - `d8e4013` (feat)

Plan metadata: the docs commit that follows this file.

## Decisions Made

See `key-decisions` above.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] « demain » only when the Paris day differs**
- **Found during:** Task 2
- **Issue:** the UI-SPEC writes « à partir de demain {heure} » for every daily code. A daily retry is the next UTC midnight, which is 01:00 or 02:00 Paris: a request lives 30 minutes, so the retry is inside its validity only in the last half hour before UTC midnight, when it is already past midnight in Paris. « demain 01:00 » would then be wrong by a day.
- **Fix:** `capClosing` says « demain » only when the Paris calendar day of the retry differs from today's in Paris; otherwise « à partir de {heure} ». The same rule serves the hourly code across Paris midnight. Tests cover both branches (a seeded long validity at noon UTC for « demain », 23:40 UTC for the same-day form).
- **Files modified:** `apps/server/src/pages/confirmer.tsx`, `apps/server/test/confirm-page.test.ts`
- **Commit:** `8c986a4`

**2. [Rule 3 - Blocking] The grant id is required, so two existing tests and three phase-3 suites changed**
- **Found during:** Tasks 1 and 3
- **Issue:** `RelayToolContext.grantId` and `BuildMcpServerArgs.grantId` are required (an optional one would let a context skip the call rate silently). `tool-surface.test.ts` and `spike-gate.test.ts` build servers without it. Separately `message-send.test.ts` and `message-page.test.ts` send more than the new caps allow from one account to one recipient (6 and 14 messages).
- **Fix:** the two builders pass a grant id; `message-send.test.ts` has the recipients process their mail (`decideMessage`) before each test, `message-page.test.ts` does the same for Bruno and takes a fresh Alice after 6 sends (the plan's rule: fresh accounts, not a higher cap). No assertion of those suites changed.
- **Files modified:** `apps/server/test/tool-surface.test.ts`, `apps/server/test/spike-gate.test.ts`, `apps/server/test/message-send.test.ts`, `apps/server/test/message-page.test.ts`
- **Commits:** `9756044`, `d8e4013`

**3. [Rule 2 - Hardening] The fan-out table is purged with the buckets**
- **Found during:** Task 1
- **Issue:** `send_fanout` grows by one row per sender, recipient and day and nothing deleted it.
- **Fix:** `cleanupBuckets` (already run by the hourly maintenance) also deletes `send_fanout` rows older than two days.
- **Files modified:** `apps/server/src/core/policy/limits.ts`
- **Commit:** `9756044`

### Design choices inside the plan's freedom

**4.** `admitAndCommit` returns `limited` for the batch's `waiting_cap` (with its `rate_limit` line), so the tool and the page handle one shape; `renderSendResult` still renders `waiting_cap` for a direct `sendMessage` caller, so the type is handled everywhere.

**5.** For an already-stored send with a held request, `admitAndCommit` skips the admission but still calls `commitSend`, which records the confirmation (the plan's « committed duplicate with no admission » alone would have left the request pending).

**6.** The text `dans {s} secondes` keeps the plural for `s = 1`, as the UI-SPEC writes it.

### Test-side adjustments

**7.** Ten new tests in `limits.test.ts` for the send caps plus three for the call rate, six in `confirm-page.test.ts`; suite 988 to 1007 passing. Recipients are created as rows (no sign-in), a fake Date moves across hours and days, the fail-closed and release cases use a `Proxy` over `env.DB`.

**Total deviations:** 1 bug-class (wording), 1 blocking (test builders and suites), 1 hardening, 3 design choices. **Impact:** none on scope; one visible text difference from the UI-SPEC (« demain » rule).

## Authentication Gates

None.

## Issues Encountered

- The first run of every RED file failed as expected (missing functions, table or 409).
- Residual race, accepted: if two concurrent sends to the same new recipient both pass the fan-out statement and the inserting one is then released while the other is still writing, the fan-out row can disappear for a moment; the release only deletes it when no message of that day to that recipient exists, and the next admission inserts it again. The only effect is a distinct-recipient count that is briefly one lower.
- `wrangler d1 migrations apply relay-db --local` applied 0009 to the local state only; no remote command was run and no `wrangler.jsonc` value was touched.

## Verification

- `vitest run test/limits.test.ts test/message-send.test.ts test/egress-gate.test.ts test/read-tracer.test.ts`: 66 passed (after Task 1); `test/confirm-page.test.ts test/limits.test.ts`: 56 passed (after Task 2); `test/limits.test.ts test/tool-surface.test.ts test/recv03-guard.test.ts test/spike-gate.test.ts`: 51 passed (after Task 3).
- `pnpm -r run test`: 1007 passed (46 files; 988 before); `pnpm -r run typecheck` and `pnpm exec biome check .` clean.
- `bash apps/server/scripts/smoke-local.sh`: SMOKE OK then SMOKE PUBLIC OK.
- Acceptance greps: `CREATE TABLE send_fanout` 1; `export async function admitAndCommit` 1; `waiting_cap` in `send-message.ts` 2; `admitAndCommit` in the tool 4 and in `confirmer.tsx` 2; « L'envoi n'a pas pu partir. » in `confirmer.tsx` 1; `admitCall` in `register.ts` 2; `grantId` in `server.ts` 3; `limite_appels` in `model-text.ts` 1.

## Known Stubs

None.

## Threat Flags

None. `send_fanout` is the planned table, keyed by internal user ids only; no new route, endpoint or auth path. The register is covered: T-04-39 (atomic hour and day admission, concurrency tests, a refusal writes nothing), T-04-40 (fan-out, per-recipient and waiting caps), T-04-41 (fixed texts from `capText` and `callRefusedText`, canary and no-link tests), T-04-42 (60 calls per grant before any handler, fail closed), T-04-43 (replays take no slot, `releaseSend` on every non-delivery and on throw, failing-batch test).

## User Setup Required

None. The 0009 migration is applied to production by the owner's normal deploy of this phase; nothing was deployed from here.

## Next Phase Readiness

- 04-09 can read the caps from `LIMITS` and `CAP_NUMBER`; the « Envois en attente » rubrique that the held answer names is still to be created there (already in `.planning/WINDOWS.md`).
- The next migration number is 0010.

## Self-Check: PASSED

- Files found: `apps/server/migrations/0009_send_fanout.sql`, `apps/server/test/limits.test.ts`, `apps/server/src/core/policy/limits.ts`, `apps/server/src/pages/confirmer.tsx`, `apps/server/src/mcp/register.ts`.
- Commits found: `02711bf`, `9756044`, `f78c28a`, `8c986a4`, `da148a5`, `d8e4013`.
