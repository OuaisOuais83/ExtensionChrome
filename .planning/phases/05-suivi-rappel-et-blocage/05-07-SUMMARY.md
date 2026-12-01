---
phase: 05-suivi-rappel-et-blocage
plan: 07
subsystem: retention
tags: [retention, scheduled, expiry, erasure, outbox-recovery, d1-batch, read-time-rule, tdd]

requires:
  - phase: 05-suivi-rappel-et-blocage
    provides: "05-01 effectiveState, migration 0012 (message_purge_idx, contact_invitation_state_idx), AWAITING_DECISION; 05-03 closed-message re-check in dispatchNotification; 05-05 endContact (immediate erasure); 05-06 silenced claims and claim read-time expiry"
  - phase: 04-lecture-dans-claude-sans-danger
    provides: "runEgressMaintenance (expirePendings, cleanupBuckets), read_taint, pending_send, rate_bucket"
  - phase: 03-envoi-de-brief-entre-contacts
    provides: "notification outbox, dispatchNotification claim and idempotency key, message_key wraps"
provides:
  - "purgeClosedMessages: one batch that aligns open messages past expires_at to expired (expires_at unchanged) and destroys the ciphertext and the key wraps of every refused, expired or recalled message, 500 rows per statement per run"
  - "expireUnconfirmedClaims: claimed contact requests past their invitation become expired (silenced or not), their pending e-mail suppressed; open links left as they are"
  - "runEgressMaintenance runs its four steps each in its own try/catch and logs one counts-only purge event with purgeOutcome ok or partial"
  - "retryStuckNotifications: pending or sending arrival and contact e-mails older than 5 minutes are dispatched again, 20 per run, wired as a fourth isolated job of the scheduled handler"
  - "Proof that a message is unreadable on every surface from its exact expires_at, before any hourly run, and renders identically after it"
affects: [05-08, 05-09, phase-6]

actuals:
  tokens: 14500
  tasks: 2
  commits: 3
plan_head_before: 10a924264130a3a917350aaf4d3a02d2158cf4c9
plan_head_after: ee128d5ec6b56e743411fb98b2e4a302052fcf0a

tech-stack:
  added: []
  patterns:
    - "The hourly run only aligns stored state and destroys bytes; what a surface shows is decided at read time (effectiveState and the expires_at predicates), so the run is invisible"
    - "Every retention statement is a bounded subselect (id IN (SELECT ... LIMIT 500)) inside one db.batch, so a backlog never exceeds a run's budget and a failing batch changes nothing"
    - "Wraps are deleted by joining message_key to closed messages whose ciphertext is already NULL, not by the message just erased, so a run that was cut short is finished by the next one"
    - "Each maintenance step is a try/catch around its own call; a failure sets purgeOutcome to partial and the error text never reaches a log"
    - "A test DB proxy (Proxy over env.DB whose prepare throws on a statement pattern) proves step isolation without touching product code"

key-files:
  created:
    - apps/server/src/core/retention.ts
    - apps/server/test/retention.test.ts
    - apps/server/test/expiry-everywhere.test.ts
  modified:
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/core/notify.ts
    - apps/server/src/index.ts

key-decisions:
  - "Wrap deletion is keyed on closed messages whose ciphertext is NULL (rowid-bounded at 500 key rows) and runs after the erasure in the same batch: a run bounded by 500 messages, or interrupted, leaves nothing the next run cannot finish"
  - "The phase-4 steps (expirePendings, cleanupBuckets) are isolated like the phase-5 ones: one failing never skips another, and a failure of any of the four reads partial in the purge event"
  - "A stuck contact_request row whose invitation is no longer a live claim (expired, answered, silenced) is suppressed instead of retried, so no e-mail announces a request that cannot be answered"
  - "The suppression and reset steps of the recovery sweep are courtesies to the dispatch: one failing never stops the oldest 20 pending rows from being sent; only the selection of those rows fails the sweep"
  - "send_pending notifications are not retried: their held send lives 30 minutes"
  - "A row left in sending with 3 attempts is left as it is (no new state); the plan bounds retries and adds no failure transition"

patterns-established:
  - "Expiry tests move expires_at near the real clock and the Worker Date to expires_at minus one millisecond, then to expires_at, then past it, instead of moving the clock 30 days (sessions and tokens stay valid)"
  - "A twin message per control: reading or accepting changes the stored state, so each state-changing control acts on its own twin and the main message stays untouched"

requirements-completed: [RECV-07]

coverage:
  - id: D1
    description: "Within the hour, messages past expires_at are aligned to expired (expires_at unchanged) and every refused, expired or recalled message has its ciphertext NULL, purged_at set and its key wraps deleted; the message row and its metadata stay; messages still within their validity keep state, bytes and wraps"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/retention.test.ts#aligns a delivered, an accepted and a read message past their validity, and destroys their bytes"
        status: pass
      - kind: integration
        ref: "apps/server/test/retention.test.ts#erases a refused message and a recalled one that still holds bytes, and keeps their state"
        status: pass
      - kind: integration
        ref: "apps/server/test/retention.test.ts#keeps the state, the bytes and the wraps of every message still within its validity"
        status: pass
      - kind: integration
        ref: "apps/server/test/retention.test.ts#never deletes a message row: the id, the hash and the dates stay for idempotency and status"
        status: pass
      - kind: integration
        ref: "apps/server/test/retention.test.ts#holds no ciphertext and no wrap for any refused, expired or recalled message"
        status: pass
    human_judgment: false
  - id: D2
    description: "The hourly run sets expired on every unconfirmed claimed request whose invitation is past expires_at, silenced or not, and suppresses its pending e-mail; an open link and a claim still within its validity are left as they are"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/retention.test.ts#expires every claimed request past its invitation, silenced or not, and suppresses its pending e-mail"
        status: pass
    human_judgment: false
  - id: D3
    description: "Arrival and contact e-mails stuck in pending or sending for more than 5 minutes are dispatched again (20 per run, oldest first, idempotency key on every retry); a recalled or expired message and an invitation no longer claimed are suppressed, not announced; a row younger than 5 minutes and a row that tried 3 times are left alone"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/retention.test.ts#the recovery of e-mails left behind"
        status: pass
    human_judgment: false
  - id: D4
    description: "Each maintenance step runs in its own try/catch and at most 500 rows per statement: a failing erasure, claim step, phase-4 step or retry never skips another, nor the Vault maintenance; one purge event carries counts only and never an error text, an id or an address; the read window, held sends and quota buckets are untouched"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/retention.test.ts#bounds, isolation and logs"
        status: pass
      - kind: other
        ref: "static guard: rg -U --pcre2 count of statements writing read_taint, pending_send or rate_bucket, and of DELETE FROM message, in retention.ts = 0"
        status: pass
    human_judgment: false
  - id: D5
    description: "From its exact expires_at a message is unreadable on /messages, /messages/:id and its download, /envois, /envois/:id and /envois/:id/rappeler, list_inbox, list_sent and open_message, with no accept, refuse or recall effect, whatever its stored state (delivered, accepted, read) and before any hourly run; one millisecond before, every surface shows the live state; the reminder count agrees"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/expiry-everywhere.test.ts#a delivered message"
        status: pass
      - kind: integration
        ref: "apps/server/test/expiry-everywhere.test.ts#a accepted message"
        status: pass
      - kind: integration
        ref: "apps/server/test/expiry-everywhere.test.ts#a read message"
        status: pass
    human_judgment: false
  - id: D6
    description: "The sender sees that it expired (Tag « Expiré » and « Expiré le » on /envois and /envois/:id, the expired phrase in list_sent); every surface renders byte-for-byte the same before and after the hourly run destroys the bytes, and an end of contact and a natural expiry leave the same « Texte » = « Effacé » fact and sentence"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/expiry-everywhere.test.ts#is destroyed by the hourly run within the hour, and every surface reads the same before and after"
        status: pass
      - kind: integration
        ref: "apps/server/test/expiry-everywhere.test.ts#renders « Texte » = « Effacé » and the same sentence for an end of contact and a natural expiry, before and after the hourly run"
        status: pass
    human_judgment: false
  - id: D7
    description: "The validity is stated from the constant: /envois lead and legend render fmtDuration(MESSAGE_TTL_MS), the constant is thirty days, and no literal day count exists in the product source"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/expiry-everywhere.test.ts#renders fmtDuration(MESSAGE_TTL_MS) in the lead and the legend of /envois, and the constant is thirty days"
        status: pass
      - kind: other
        ref: "grep -rn '30 jours' apps/server/src packages/shared/src | grep -c . = 0"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 07: Hourly erasure, claim expiry and stuck e-mail recovery Summary

**The hourly run now aligns expired messages and destroys the ciphertext and wraps of every refused, expired or recalled message (500 rows per statement), closes expired contact requests, resends e-mails stuck for 5 minutes (20 per run), each step isolated and logged as counts only, and two suites prove that a message is unreadable on every surface from its exact expires_at and renders the same after the run.**

## Performance

- **Duration:** about 25 min (18:04 to 18:30 UTC), 2 tasks, 6 files (3 created, 3 modified)
- **Commits:** 3 of this plan (`85c357b` RED test, `f318312` implementation, `ee128d5` expiry-everywhere test); `git rev-list --count 10a9242..HEAD` reads 3 before this SUMMARY commit
- **Suite:** 73 test files, 1870 vitest tests (1837 before, plus 22 in `retention`, 11 in `expiry-everywhere`), 43 node tests, typecheck and Biome clean

## Accomplishments

- **Alignment and erasure.** `purgeClosedMessages` is one `db.batch` of four bounded statements: open messages past `expires_at` become `expired` (`expires_at` unchanged); every refused, expired or recalled message gets `ciphertext = NULL, purged_at = <run time>`; the wraps of closed messages with no bytes are deleted; their pending arrival e-mail is suppressed. The message row, hash and dates are never deleted.
- **Claim expiry.** `expireUnconfirmedClaims` closes every `claimed` invitation past `expires_at`, silenced or not (the 05-06 hand-off), with `resolved_at` = run time, and suppresses its pending `contact_request` row. An open link is left alone (phase 6 owns invitation purge).
- **Isolation and logs.** `runEgressMaintenance` wraps `expirePendings`, `cleanupBuckets`, `purgeClosedMessages` and `expireUnconfirmedClaims` each in its own try/catch and emits one `purge` event (`purgedMessages`, `expiredMessages`, `expiredRequests`, `purgeOutcome`). A DB proxy that throws on one statement proves the others still run, the outcome reads `partial` and nothing of the error reaches a log.
- **Stuck e-mails.** `retryStuckNotifications` suppresses stuck contact requests whose invitation is no longer a live claim, puts `sending` rows (fewer than 3 attempts) back to `pending`, and dispatches the 20 oldest `pending` rows older than 5 minutes through the normal `dispatchNotification` path, so the claim, the closed-message re-check and the provider idempotency key (the row id) apply. The scheduled handler runs it as a fourth `isolated` job; the retry and the erasure each keep working when the other cannot run.
- **Expiry everywhere.** For each stored state (delivered, accepted, read), at `expires_at - 1 ms` every surface shows its live state (positive controls), at `expires_at` itself `/messages` says « Expiré » with « Expiré le », `/messages/:id` is the expired page and its download 404s, `/envois` and `/envois/:id` show the tag, the date, « Texte » = « Effacé », the hash and no recall, `list_inbox` drops it, `list_sent` words the expiry with no recall line, `open_message` answers the uniform not-found text, the reminder count reads 0, and POST accept, refuse and recall change no row. The scheduled export then destroys the bytes and every surface renders identically.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A literal « 30 jours » sat in a comment of the product source**
- **Found during:** Task 2 (acceptance criterion `grep -rn '30 jours' apps/server/src packages/shared/src | grep -c .` equals 0)
- **Issue:** the comment above `fmtDuration` in `core/policy/egress.ts` listed « 30 jours » as an example output, so the criterion read 1 instead of the recorded 0.
- **Fix:** the comment now says « a whole number of days from two ».
- **Files modified:** `apps/server/src/core/policy/egress.ts`
- **Verification:** the grep count is 0; `fmtDuration` behaviour is unchanged
- **Commit:** `ee128d5`

**Total deviations:** 1 auto-fixed (Rule 1, a comment). **Impact:** none on behaviour.

### Additions and adaptations (no rule number)

- **Recovery of stuck contact requests (beyond the plan text).** The plan retries a `contact_request` row « like a `message_received` row », but only `message_received` has a closed-message re-check. A contact request whose invitation expired, was answered or silenced before the retry would have produced an e-mail about a request nobody can answer, so the sweep suppresses those rows first (a `LEFT JOIN` on the invitation). This is a defensive step inside `retryStuckNotifications`, tested in `retries a contact request like an arrival e-mail, and suppresses one whose invitation is no longer claimed`.
- **Phase-4 steps isolated too.** The plan names the phase-5 steps for isolation; `expirePendings` and `cleanupBuckets` are wrapped the same way so that none of the four can skip another. A phase-4 failure used to reject `runEgressMaintenance`; it now reads `partial` in the event (the scheduled handler swallowed the rejection anyway, and the existing tests only call it on a database with nothing to do).
- **The « reading page line » of the plan.** The plan says the `/envois` lead and « the reading page line » contain `fmtDuration(MESSAGE_TTL_MS)`. The reading page shows an absolute date (« Lisible jusqu'au »), and the line with the duration is the new `/securite` conservation section (UI-SPEC P30), delivered by 05-08 with its own test. The `/envois` lead and legend are asserted here.
- **Retry scope.** `send_pending` notifications are not retried (their held send lives 30 minutes), and a row left in `sending` after 3 attempts stays as it is: the plan bounds the retries and adds no failure state.
- **Wiring form.** The scheduled handler uses the `ctx.waitUntil(isolated(...))` form 03-09 and 04.1-05 record, so « its own try/catch » is `isolated`; the retry is wrapped in an `async` thunk because `isolated` takes a `Promise<void>`.
- **Test clock.** The expiry suites move `expires_at` two minutes ahead of the real clock and fake only `Date` around it (minus one millisecond, exactly, then ten minutes after), instead of moving the clock 30 days, so OAuth tokens and sessions stay valid. Each state-changing control acts on a twin message.
- **Pre-existing observation, not reproduced.** The unreproduced `block-oracle` failure of 05-06 did not appear: the full suite passed and five further runs of `block-oracle`, `contact-end`, `retention` and `expiry-everywhere` together were green.

## Authentication Gates

None.

## Issues Encountered

None. The 22 retention tests and the 11 expiry tests passed on their first run against the implementation (the product surfaces were already read-time correct from 05-01 to 05-06); two checks that they do catch a regression: changing `effectiveState` to treat `expires_at == now` as still open fails the « from expires_at itself » case for all three states. No Cloudflare or Resend command was run, and no production value was touched.

## Known Stubs

None.

## Threat Flags

None. No new table, endpoint or trust boundary beyond the plan's register. T-05-32 (read-time rule proven on every surface, with positive controls), T-05-33 (hourly erasure of bytes and wraps, post-run scan test), T-05-34 (500 rows per statement, per-step isolation, failure tests), T-05-35 (before and after comparison of `read_taint`, `pending_send` and `rate_bucket`, plus the static search), T-05-36 (closed-message re-check, idempotency key, 20 per run, attempts below 3) and T-05-37 (counts and an enum only, error never logged, canary in the failing statement checked absent) are mitigated and tested.

## Hand-offs

- **05-08 (`/securite`):** the conservation section can state that a message stays readable for `fmtDuration(MESSAGE_TTL_MS)` and that its encrypted content is erased within the hour of expiry or refusal; a refused message is erased by the same run, a recalled one at once. A test of that page should assert the rendered duration (the `/envois` one is covered here).
- **05-09 (review gate):** nothing visual changed in this plan.
- **Phase 6 (magic link):** invitation purge (open links past their validity) still belongs to phase 6; the run leaves them as they are.

## Self-Check: PASSED

- Created files exist: `apps/server/src/core/retention.ts`, `apps/server/test/retention.test.ts`, `apps/server/test/expiry-everywhere.test.ts`.
- Commits are ancestors of HEAD: 85c357b, f318312, ee128d5.
- Acceptance greps: `export async function purgeClosedMessages` 1, `export async function expireUnconfirmedClaims` 1, `purgeClosedMessages` in egress.ts 2 (at least 1), `retryStuckNotifications` in index.ts 3 (at least 1), statements writing `read_taint`, `pending_send` or `rate_bucket` in retention.ts 0, `DELETE FROM message` in retention.ts 0, `describe` in expiry-everywhere.test.ts at least 3, `30 jours` in `apps/server/src` and `packages/shared/src` 0.
- Plan verification: `pnpm -r run test` (1870 vitest, 43 node), `pnpm -r run typecheck`, `pnpm exec biome check .` all green.
