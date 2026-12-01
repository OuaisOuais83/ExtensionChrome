---
phase: 05-suivi-rappel-et-blocage
plan: 03
subsystem: recall-semantics
tags: [recall, idempotency, generation, race, read-mark, outbox, recipient-pages, tdd]

requires:
  - phase: 05-suivi-rappel-et-blocage
    provides: "05-01 recall batch, effectiveState and the reconciliation table; 05-02 sender pages, fmtDuration days, icons undo-2 and ban"
  - phase: 03-envoi-de-brief-entre-contacts
    provides: "prepareSend/commitSend, message states, notification outbox, recipient pages"
  - phase: 04-lecture-dans-claude-sans-danger
    provides: "open_message order (taint first), held sends, AWAITING_DECISION"
provides:
  - "closedGeneration and the generation-aware auto key of prepareSend (a recalled or expired brief can be sent again the same UTC day as a new message)"
  - "markTransmitted: the conditional read mark that gates every byte open_message returns (recall and first read are mutually exclusive)"
  - "dispatchNotification closed-message re-check right before the provider call, with the beforeProviderCall test seam"
  - "getRecipientView kinds recalled and expired, meta senderActive, recalledAt, expiredAt; listInbox tags recalled and expired with closedAt"
  - "Recipient pages: P15-D variants Ce message a ete rappele / a expire, P15-A transparency item and ex-contact fact, P15-B Lisible jusqu'au, erasure line and recall line"
affects: [05-04, 05-05, 05-06, 05-07, 05-08, 05-09]

actuals:
  tokens: 22978
  tasks: 3
  commits: 7
plan_head_before: 7e31b02bead53ee1c336292e733dbde9f07e3dc0
plan_head_after: 68fc37699f256cc49270fe119990142ca18ac895

tech-stack:
  added: []
  patterns:
    - "Generation key: phase-3 auto key for generation 0 (byte for byte), then :g<n> counting the closed same-day same-content messages; concurrent resends derive one id and INSERT OR IGNORE keeps one row"
    - "Content gated on a conditional UPDATE result (markTransmitted) instead of an ignored last statement: the loser of a race returns the uniform not-found text and no byte"
    - "Last read before an external call (stillAnnounceable) with a no-op test seam to run a rival statement inside the window"
    - "Read-time state through effectiveState in getRecipientView, so the page, the inbox and Claude agree on refused, recalled and expired"

key-files:
  created:
    - apps/server/test/recall-semantics.test.ts
  modified:
    - apps/server/src/core/send-message.ts
    - apps/server/src/core/messages.ts
    - apps/server/src/core/notify.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/messages.tsx
    - apps/server/test/message-page.test.ts
    - apps/server/test/inbox.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/recall-tracer.test.ts
    - apps/server/test/model-text.test.ts

key-decisions:
  - "Owner recommended option O1 / D42 taken: a resend after a recall is a NEW message (new id, ledger row, arrival notification), keyed by a generation counted inside the UTC day; a refused message is not closed for this purpose and a repeat still answers with it (decision P1)"
  - "A caller idempotency key consumed by a recalled or expired message of the same send leads to the new generation: the caller key stays with the closed row and the new message is stored under the generation auto key, so UNIQUE (sender_id, idem_key) never collides and another brief under that key stays a conflict"
  - "open_message calls markTransmitted after the taint, ownership, page range, Vault open and hash check, and before any page of the text is built; false answers NOT_FOUND_TEXT (outcome not_found) with nothing of the content (decision P7, D52)"
  - "The closed-message re-check of dispatchNotification reads the same three facts as dispatchArrivalPush (state delivered, expires_at in the future, ciphertext present), so e-mail and push agree; the only residual is a recall committed while the provider HTTP request is in flight (T-05-13)"
  - "getRecipientView answers refused whatever the ciphertext (P15-C) and recalled or expired through effectiveState; unavailable is now only an open message that lost its bytes with no closed state"
  - "Closed variants render the sender's verified e-mail and dates only; a recall stored without recalled_at (never written by the product) drops the date and its fact instead of inventing one"

patterns-established:
  - "A test seam that defaults to a no-op and is never set by production code (beforeProviderCall) is the way to run a rival statement inside a race window"
  - "A Proxy over D1 that runs a rival on the first execution of a statement whose text matches reproduces the losing interleaving deterministically"

requirements-completed: [SEND-04, RECV-07]

coverage:
  - id: D1
    description: "After a recall the same brief to the same contact the same UTC day is a new message with a new id, ledger row and arrival notification; the receipt never points at the recalled one"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/recall-semantics.test.ts#a resend after a recall is a new message"
        status: pass
    human_judgment: false
  - id: D2
    description: "Genuine duplicates stay idempotent: repeat answers duplicate of the new message, three concurrent resends create one message, a caller key leads to the new message and still conflicts for another brief, a refused message keeps answering, generation 0 is byte-identical to phase 3, a tainted resend is held and its confirmation creates the new message"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/recall-semantics.test.ts#other closures and further generations"
        status: pass
      - kind: integration
        ref: "apps/server/test/recall-semantics.test.ts#generation 0 is the phase-3 derivation"
        status: pass
      - kind: integration
        ref: "apps/server/test/recall-semantics.test.ts#a tainted sender asking for a recalled brief"
        status: pass
    human_judgment: false
  - id: D3
    description: "Recall and the first open_message cannot both win: forced interleavings in both orders, twenty concurrent rounds, re-reads and later pages keep read_at, markTransmitted refuses every non-open state, the taint is written first"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/recall-semantics.test.ts#the recall and the first read of the recipient's Claude never both win"
        status: pass
    human_judgment: false
  - id: D4
    description: "No e-mail announces a closed message, including a row already in sending when the recall landed (seam test: no fetch, no outbox mail, row suppressed); a delivered message is still announced; the seam defaults to a no-op"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/recall-semantics.test.ts#no e-mail announces a closed message"
        status: pass
    human_judgment: false
  - id: D5
    description: "The recipient sees Rappele and Expire tags with their dates on /messages and the matching 404 pages in the app shell (De, Recu le, date, no text, no name); strangers and the sender get the uniform page; open_message and the download route answer nothing; accept and refuse change nothing"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#the recipient's closed-message pages and lines"
        status: pass
      - kind: integration
        ref: "apps/server/test/inbox.test.ts#the inbox page"
        status: pass
    human_judgment: false
  - id: D6
    description: "Transparency and erasure lines: the decision page lists the sender-visibility item last and replaces the contact-since fact for an ex-contact; the reading page shows Lisible jusqu'au, the erasure line before the copy field and the recall line only while read_at is null"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#the recipient's closed-message pages and lines"
        status: pass
    human_judgment: false
  - id: D7
    description: "Wording, hierarchy and readability of the closed pages and of the new lines at 320 px, in dark mode and with a screen reader (UI-SPEC post-build gates)"
    verification: []
    human_judgment: true
    rationale: "Layout and copy tone are the review gate of 05-09; this plan proves behaviour and exact copy only"

duration: 17min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 03: Recall semantics Summary

**A corrected brief can leave again the same day as a new message (generation-aware id, generation 0 unchanged), the recall and the first read by the recipient's Claude are decided by one conditional UPDATE so exactly one wins, no e-mail announces a closed message (re-check right before the provider call, including a row already in sending), and the recipient sees Rappelé / Expiré, what the sender can see, and when the text will be erased.**

## Performance

- **Duration:** about 17 min of execution (14:24 to 14:41 UTC, 2026-12-01)
- **Tasks:** 3 of 3, each tests first (RED) then the change
- **Files:** 12 changed (1 created), 7 commits measured from the ledger base 7e31b02
- **Tests:** 1727 to 1761 vitest (+34), 43 node tests, `tsc` and Biome clean, `smoke-local.sh` prints SMOKE OK then SMOKE PUBLIC OK

## Accomplishments

- **Task 1 (ac2889c RED, 0a156b5):** `closedGeneration` counts the closed (recalled or expired) same-sender, same-recipient, same-content messages of the UTC day; the auto key is the phase-3 key for generation 0 and gains `:g<n>` after. A caller key consumed by a closed message of the same send leads to the new generation; another brief under it stays a conflict. The pinned literal of generation 0 is computed in the test from the phase-3 formula.
- **Task 2 (fdcb355 RED, e646d32):** `markTransmitted` (one conditional UPDATE: recipient, state accepted or read, validity, ciphertext present, `read_at = COALESCE(read_at, now)`) replaces the unchecked last statement of `open_message`; the content is returned only when it changed a row. `dispatchNotification(env, id, { beforeProviderCall })` re-reads the message as the last step before the provider call for `message_received` rows and suppresses the row, logging `notification suppressed`, when the message is no longer delivered.
- **Task 3 (783e9bc RED, 2612308):** `getRecipientView`/`listInbox` through `effectiveState`; the two P15-D pages (status 404, app shell, `De`, `Reçu le`, `Rappelé le` / `Expiré le`); the P15-A and P15-B lines; the two inbox tags with their dates.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Test assumption] Phase-3, 4 and 5 assertions moved with the deliberate behaviour**
- **Found during:** Task 3
- **Issue:** four pins named the behaviour this plan changes on purpose: `message-page.test.ts` « n'est plus disponible » for recalled, expired and past-validity messages (and for an accepted message past its validity); `inbox.test.ts` « Indisponible » for recalled and expired rows; `phase4-interfaces.test.ts` (`getRecipientView` kind `unavailable` and tag `unavailable` for a past-validity message, and the title/comment of the read-order test, which no longer holds a « last statement »); `recall-tracer.test.ts` « Indisponible » for the recalled row.
- **Fix:** each now asserts the new word (Rappelé, Expiré, kind `expired`, h1 « Ce message a expiré »); the generic « n'est plus disponible » case stays for a purged open message with no closed state. The inbox setup writes `recalled_at` and erases the bytes like the real recall.
- **Files modified:** `test/message-page.test.ts`, `test/inbox.test.ts`, `test/phase4-interfaces.test.ts`, `test/recall-tracer.test.ts`
- **Commit:** 783e9bc (updated expectations, RED), 2612308

**2. [Rule 1 - Bug] Load-dependent timeout of `model-text.test.ts` « match the UI-SPEC tables »**
- **Found during:** full-suite run after Task 3 (1 failure in 1761, 5003 ms)
- **Issue:** the test makes about twenty tool calls with two accounts and deliberately waits 6 s near a minute boundary; the 5 s default cannot hold in that case and also timed out under load once in 05-02 (recorded there, not fixed).
- **Fix:** an explicit 30 s timeout on that one test, with a comment. The file passes alone (107 tests) and the full suite passed afterwards (65 files, 1761 tests).
- **Files modified:** `apps/server/test/model-text.test.ts`
- **Commit:** 68fc376

**3. [Rule 2 - Consistency] The closed-message re-check reads three facts, not two**
- **Found during:** Task 2
- **Issue:** the plan names state delivered and `expires_at`; `dispatchArrivalPush` (04.1) also requires the ciphertext. An e-mail and a push for the same message must not disagree.
- **Fix:** `stillAnnounceable` checks `state = 'delivered' AND expires_at > now AND ciphertext IS NOT NULL`; a message the recipient already decided before the mailer ran is therefore not announced either (it no longer waits for a decision).
- **Files modified:** `apps/server/src/core/notify.ts`
- **Commit:** e646d32

**Total deviations:** 3 (2 Rule 1, 1 Rule 2). **Impact:** none on scope; the only visible adaptation beyond the plan is the `notification suppressed` log line (an enum value that already existed).

### Adaptations without a rule number

- `getRecipientView` now answers `refused` for a refused message whatever its ciphertext or validity (P15-C) where phase 3 answered `unavailable`; `listInbox` follows (a refused message stays « Refusé » past expiry). `open_message` still answers the uniform not-found text for it.
- `markTransmitted` is called after the hash check and before the slicing, sanitising and envelope, as the plan words it (« after the content is in memory and before any envelope is built »). A throw while marking answers the uniform failure and returns nothing.
- A recall row written without `recalled_at` (the product never does this; the old tests did) shows the recalled page without a date and without the « Rappelé le » fact.

## Authentication Gates

None.

## Issues Encountered

- The first full-suite run failed only on the timeout above; the second was fully green (65 files, 1761 tests, 43 node tests).
- `Monitor` is not available to this executor: waiting for the background suite was done with a blocking `until` loop on the log file.

## Known Stubs

None. Not built here by design: `list_sent` and the sender tool (05-04), `endContact` and block pages (05-05, 05-06; they will write state `expired` with `expires_at` equal to the closing time, which `closedGeneration`, `effectiveState` and the P15-D page already treat as a closed message), the hourly purge and `AWAITING_DECISION` alignment (05-07).

## Threat Flags

None. No new route, table or trust boundary. T-05-11 (generation counted inside the day, one id for concurrent resends, caller-key conflict kept, generation-0 ids pinned), T-05-12 (read mark conditional on state, validity and ciphertext, 20-round concurrency test, both forced interleavings), T-05-13 (re-check before the provider call incl. the `sending` row, residual accepted), T-05-14 (recipient in `getRecipientView`'s WHERE before any variant; sender and stranger get the uniform page, tested) and T-05-15 (`markTainted` stays before `markTransmitted`; `markTransmitted` writes only the message row) are covered by tests.

## Hand-offs

- **05-04:** `list_sent` can rely on `effectiveState`; a resend after a recall is a different `messageId`, so a sender's list may show the recalled and the new message side by side with the same brief.
- **05-05 and 05-06:** `endContact` closing a message as `expired` (`expires_at` = closing time, bytes erased) opens a new generation for a resend and shows the recipient « Ce message a expiré » with that date; nothing more to do on the recipient pages. The decision page already prints « Contact » = « Ne fait plus partie de vos contacts » once the reader's contact row is not `active`.
- **05-07:** `AWAITING_DECISION` is untouched; the hourly run only aligns stored state and destroys bytes, `listInbox` and `getRecipientView` never depend on it.
- **05-09:** the two P15-D pages and the three new lines are the recipient-side surfaces for the post-build review (320 px, dark mode, screen reader).
- Tests: `model-text.test.ts` « match the UI-SPEC tables » now has a 30 s timeout.

## Self-Check: PASSED

- Files exist (checked with `[ -f ]`): `apps/server/test/recall-semantics.test.ts`, `apps/server/src/core/send-message.ts`, `apps/server/src/core/messages.ts`, `apps/server/src/core/notify.ts`, `apps/server/src/mcp/tools/open-message.ts`, `apps/server/src/pages/message.tsx`, `apps/server/src/pages/messages.tsx`.
- Commits reachable from HEAD: ac2889c, 0a156b5, fdcb355, e646d32, 783e9bc, 2612308, 68fc376 (7, measured from the ledger base 7e31b02).
- Acceptance greps: `export async function closedGeneration` 1, `closedGeneration` 2, `DELETE FROM message` in `send-message.ts` 0; `beforeProviderCall` 2, `export async function markTransmitted` 1, `markTransmitted` 3 and `markTainted` 2 in `open-message.ts`; `Ce message a été rappelé` 1, `Ce message a expiré` 1, `quand il est transmis à votre Claude` 1 (`message.tsx`), `Rappelé` 3 (`messages.tsx`).
- Plan verification: `pnpm -r run test` (1761 vitest, 43 node), `pnpm -r run typecheck`, `pnpm exec biome check .` all green; `bash apps/server/scripts/smoke-local.sh` prints SMOKE OK then SMOKE PUBLIC OK.
