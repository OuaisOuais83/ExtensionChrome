---
phase: 03-envoi-de-brief-entre-contacts
plan: 03
subsystem: messaging
tags: [brief-validation, idempotency, credit-ledger, d1-batch, triggers, send_message]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: sendMessage use case and send_message tool (03-01), log seam with every send outcome (03-02)
provides:
  - "Shared validateBrief, BRIEF_LIMITS, BRIEF_FIELD_LABELS, BriefRefusal: code-point bounds, control characters, single-line title"
  - "Readable French refusals that name the field and never echo a submitted value"
  - "Idempotent send: a repeat (same content, with or without a new key) creates nothing and counts once; a reused key for another brief or another contact is a conflict"
  - "credit_ledger (migration 0005) written in the same D1 batch as the message, guarded append-only by triggers (migration 0006)"
  - "countSends and the receipt field sendsTotal"
  - "Phase-3 test helpers (test/helpers/phase3.ts)"
affects: [03-04, 03-05, 03-06, 03-07, 03-08, 03-09, 03-10, phase-4-reading]

actuals:
  tokens: 16000
  tasks: 2
  commits: 4
plan_head_before: ab4382ab1af9a9bcd5efbfa27a4b4142b218545c
plan_head_after: 7fda3620e0cb89d731084f5ec9fe164267d08254
commits: 4

tech-stack:
  added: []
  patterns:
    - "One D1 batch writes message, wrap and ledger row, all INSERT OR IGNORE keyed by the deterministic message id; the re-read after the batch decides sent, duplicate or conflict"
    - "Refusal texts are fixed sentences built from a field label and a reason enum, never from a submitted value; logged as an enum"
    - "Coarse zod guards (twice the code-point bound in UTF-16 units) in front of one exact rule in shared code"
    - "Ledger without a foreign key to user, guarded by triggers that stop once the owner is gone"

key-files:
  created:
    - apps/server/migrations/0005_credit_ledger.sql
    - apps/server/migrations/0006_credit_ledger_guard.sql
    - apps/server/src/core/credits.ts
    - apps/server/test/brief.test.ts
    - apps/server/test/message-send.test.ts
    - apps/server/test/credits-ledger.test.ts
    - apps/server/test/helpers/phase3.ts
  modified:
    - packages/shared/src/brief.ts
    - packages/shared/src/index.ts
    - apps/server/src/core/send-message.ts
    - apps/server/src/mcp/tools/send-message.ts

key-decisions:
  - "A reused idempotency key counts as the same send only when both the content hash and the recipient match: the same brief under the same key to another contact is refused as a conflict (the plan only named the hash)"
  - "BriefRefusal gains reason too_short (title minimum of 3) so a two-character title is not reported as empty"
  - "Refusal sentences use ordinary spaces before the colon (as written in the plan) and U+00A0 only inside numbers (2 000, 20 000)"
  - "A send whose insert is silently ignored by a constraint (nothing stored, nobody holds the key) throws send_not_stored and is answered as a failure, never as a send"

requirements-completed: [SEND-02, SEND-03, CRED-01]

coverage:
  - id: D1
    description: "A brief has the handover structure; a missing, empty, multi-line title, over-long, control-character or malformed-Unicode field is refused in French naming the field, nothing is written and no value is echoed"
    requirement: SEND-02
    verification:
      - kind: unit
        ref: "apps/server/test/brief.test.ts#validateBrief refuses"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-send.test.ts#send_message refuses a malformed brief"
        status: pass
    human_judgment: false
  - id: D2
    description: "Canonical serialisation is stable across CRLF, CR and LF, Unicode is never normalised, invisible format characters are kept"
    requirement: SEND-02
    verification:
      - kind: unit
        ref: "apps/server/test/brief.test.ts#canonical serialisation"
        status: pass
    human_judgment: false
  - id: D3
    description: "The sender's receipt carries id, size in characters and bytes, SHA-256 and the running send count"
    requirement: SEND-03
    verification:
      - kind: integration
        ref: "apps/server/test/message-send.test.ts#answers a created send with the full receipt and the send count"
        status: pass
    human_judgment: false
  - id: D4
    description: "The same brief to the same contact again creates no second message and no second ledger row, with or without a new key; the count rises once"
    requirement: SEND-03
    verification:
      - kind: integration
        ref: "apps/server/test/message-send.test.ts#answers duplicate for an identical second call"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-send.test.ts#answers duplicate when the model changes its idempotency key for the same content"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-send.test.ts#keeps the first call's ciphertext and wrap readable after duplicates"
        status: pass
    human_judgment: false
  - id: D5
    description: "A reused key for another brief is refused as a conflict and writes nothing"
    requirement: SEND-03
    verification:
      - kind: integration
        ref: "apps/server/test/message-send.test.ts#refuses a reused idempotency key with another brief and writes nothing"
        status: pass
    human_judgment: false
  - id: D6
    description: "One ledger row per created message in the same batch; a failing statement leaves no message, wrap or ledger row; nothing blocks a send for lack of credit"
    requirement: CRED-01
    verification:
      - kind: integration
        ref: "apps/server/test/message-send.test.ts#is atomic"
        status: pass
      - kind: integration
        ref: "apps/server/test/credits-ledger.test.ts#writes one send row of -1 for the created message"
        status: pass
    human_judgment: false
  - id: D7
    description: "The ledger is append-only while the account exists and its orphan rows can be removed afterwards"
    requirement: CRED-01
    verification:
      - kind: integration
        ref: "apps/server/test/credits-ledger.test.ts#is append-only while the account exists"
        status: pass
      - kind: integration
        ref: "apps/server/test/credits-ledger.test.ts#lets the orphan rows go once the account is removed"
        status: pass
    human_judgment: false
  - id: D8
    description: "Triggers are accepted by the production D1 (research A8, verified in local emulation only)"
    verification: []
    human_judgment: true
    rationale: "Only the real D1 of the first deployment (plan 03-09) can confirm it; migration 0006 is separate so it can be removed, the grep gate on src/ stays the baseline protection"

duration: 7min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 03: Brief validation, idempotent send and credit ledger Summary

**`send_message` now refuses any brief without the handover structure with a French sentence naming only the field, makes every repeat or re-keyed retry a no-op that counts once, and records each created message as one row of an append-only credit ledger written in the same atomic D1 batch.**

## Performance

- **Duration:** ~7 min
- **Started:** 2026-11-30T16:00:00Z
- **Completed:** 2026-11-30T16:07:00Z
- **Tasks:** 2 (each in RED then GREEN commits)
- **Files modified:** 11 (7 created, 4 modified)

## Accomplishments

- `validateBrief` in `packages/shared`: newline normalisation first, then per field well-formed Unicode, control characters (C0 except tab and LF, DEL, C1), single-line title, non-blank, minimum and maximum in code points, then the 20 000 total of the five body fields. No NFC, no stripping of format characters (their visible markers belong to 03-08).
- The tool keeps coarse zod guards (twice the code-point bound), so 2 000 emoji pass and 2 001 characters are refused by the exact rule with a fixed sentence. A missing argument is answered by the SDK with the field name and no submitted value (checked with a canary in the other fields).
- Idempotent send: a caller key is looked up first (same hash and same recipient: duplicate; otherwise conflict, nothing written); the batch is `message`, `message_key`, `credit_ledger`, all `INSERT OR IGNORE`; the re-read after the batch yields sent, duplicate or conflict and covers a race on `UNIQUE (sender_id, idem_key)`.
- Ledger: `credit_ledger` without foreign key (account deletion neither blocked nor cascading), `UNIQUE (kind, ref_id)`, `CHECK delta <> 0`; migration 0006 adds `credit_ledger_no_update` and `credit_ledger_no_delete` (the latter only while the owner exists). `countSends` feeds `sendsTotal` in the receipt and the closing « Envois effectués : N. » of the text.
- Every outcome of the tool is logged as a `sendOutcome` enum (sent, duplicate, refused_unknown, refused_invalid, refused_conflict, refused_account, failed); a test proves no brief text and no `msg_` id reaches the log.
- Suite 446 passing (405 before), typecheck, Biome and the fixtures check clean, migrations 0005 and 0006 apply locally.

## Task Commits

1. **Task 1 RED: brief validation and refusal tests** - `f8c7899` (test)
2. **Task 1 GREEN: validateBrief and readable refusals** - `43366e2` (feat)
3. **Task 2 RED: receipt, duplicate, conflict, atomicity, ledger tests** - `ec0da34` (test)
4. **Task 2 GREEN: idempotent send, ledger migrations, counter** - `7fda362` (feat)

**Plan metadata:** committed after this summary (docs: complete plan).

## Decisions Made

- The conflict rule compares the recipient as well as the hash. The message id derives from the recipient, so the same brief to someone else under the same key is a different send; treating it as a duplicate would have answered with a receipt for a message the second contact never got.
- `too_short` was added to the refusal reasons for the title minimum (3): « est vide » for « ab » would be false.
- Atomicity test control: the same proxy first forwards the batch untouched and the three rows appear, then appends a statement on a missing table and nothing remains, so a rollback is distinguished from a failure before the batch.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Key reuse for another recipient**
- **Found during:** Task 2 (conflict design, threat T-03-15)
- **Issue:** the plan compares only `content_sha256`; the same brief under the same key sent to another contact would have been answered as a duplicate of the first contact's message.
- **Fix:** `sameSend` requires the same recipient user id as well; otherwise conflict.
- **Files modified:** apps/server/src/core/send-message.ts
- **Verification:** `refuses a reused key for the same brief sent to another contact`
- **Committed in:** 7fda362

**2. [Rule 1 - Bug] Title below its minimum reported as empty**
- **Found during:** Task 1 (validateBrief design)
- **Issue:** the plan's reason list has no value for a non-blank title shorter than 3 code points.
- **Fix:** reason `too_short`, sentence « est trop court (minimum 3 caractères) ».
- **Files modified:** packages/shared/src/brief.ts, apps/server/src/mcp/tools/send-message.ts
- **Committed in:** 43366e2

**3. [Rule 1 - Bug] Constraint-ignored insert reported as a send**
- **Found during:** Task 2 (post-batch re-read)
- **Issue:** `INSERT OR IGNORE` also skips rows violating a CHECK; with nothing stored and no key holder the old logic would have returned a conflict or a false receipt.
- **Fix:** throw `send_not_stored`, answered by the fixed failure text and logged `failed`.
- **Files modified:** apps/server/src/core/send-message.ts
- **Committed in:** 7fda362

---

**Total deviations:** 3 auto-fixed (1 missing critical, 2 bugs)
**Impact on plan:** all inside the plan's files and intent; no scope creep.

## Issues Encountered

None. The commit guard flagged the session branch as protected (known false positive); commits were made on it as instructed. The sender's refusal text for a missing argument comes from the SDK (« Input validation error: … open_questions: Invalid input … ») and is in English; it names the field and echoes no value, which is what the plan requires.

## Known Stubs

None. No placeholder data flows to a UI; this plan changes no page.

## Threat Flags

None: the surface (send_message arguments, D1 batch, credit_ledger) is exactly the one of the plan's threat model (T-03-14 to T-03-19, all mitigated and tested; T-03-16 triggers unverified on the production D1, see coverage D8).

## User Setup Required

None.

## Next Phase Readiness

- 03-04 (contacts and find_contacts) can reuse `test/helpers/phase3.ts` (`accountWithClaude`, `insertContactPair`, `callTool`, `sampleBrief`, `countRows`).
- 03-08 can show « Envois effectués » by calling `countSends` and must mark invisible format characters: `validateBrief` keeps them as sent.
- 03-09 must confirm the triggers of migration 0006 on the real D1 at first deployment (A8), removing the file if refused.

## Self-Check: PASSED

- Files: migrations 0005 and 0006, credits.ts, the three test files and phase3.ts verified present.
- Commits `f8c7899`, `43366e2`, `ec0da34`, `7fda362` verified ancestors of HEAD.
- Acceptance criteria re-run: all grep gates pass (validateBrief 1, bodyTotal 3, index export 1, no normalize( call, tool uses validateBrief, CREATE TABLE credit_ledger 1, no REFERENCES in 0005, ledger_append_only 2, no UPDATE or DELETE of credit_ledger in src/, countSends and sendsTotal present).

---
*Phase: 03-envoi-de-brief-entre-contacts*
*Completed: 2026-11-30*
