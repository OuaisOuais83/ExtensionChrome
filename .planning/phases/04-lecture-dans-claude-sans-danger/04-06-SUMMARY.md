---
phase: 04-lecture-dans-claude-sans-danger
plan: 06
subsystem: egress-gate
tags: [egress-gate, taint, held-send, dedupe, expiry, rate-bucket, d1, caps, display-name, recv-03, sec-02]
status: complete

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: read_taint, pending_send, holdSend and the wrapper-owned gate (04-01, 04-05), the log seam rate_limit / limitCode / toolOutcome "limited" (04-04), safeDisplayName (04-03)
provides:
  - "src/core/policy/egress.ts: holdSend returns HeldRequest (kind held, existing, sameSender) or HoldRefused (limite_attentes, limite_demandes_heure); expirePendings(db, now, userId?); runEgressMaintenance(db, now)"
  - "src/core/policy/limits.ts: LIMITS (owner O2), windowStart, nextWindowStart, admitBucket, releaseBucket, cleanupBuckets, the atomic bucket primitive that 04-08 reuses for the send caps and the per-grant call cap"
  - "Migration 0008_rate_bucket.sql: rate_bucket (key, window_start, count) STRICT"
  - "src/read/model-text.ts: pendingResultText with duplicate line, labelled filtered recipient name and same-sender line; holdRefusalText; contactCandidateLine (single labelled rendering of a contact for Claude)"
  - "Scheduled handler: runEgressMaintenance next to the Vault rewrap, each job isolated"
  - "Contact names reach Claude only through safeDisplayName inside the phrase « nom choisi par ce contact, non vérifié : « … » », after the verified e-mail, in find_contacts, the ambiguity refusal, the receipts and the held answer"
affects: [04-07, 04-08, 04-09, 04-10, 04-11, 04-12]

actuals:
  tokens: 15500
  tasks: 3
  commits: 6
plan_head_before: f4e0ce8d2c2070987c78ad6d5bb48c7e0d7a837f
plan_head_after: d6e83cd8504fc8efffe9d2b6b1e9edaf6a9e18f7
commits: 6

tech-stack:
  added: []
  patterns:
    - "One atomic UPSERT per admission: INSERT ... ON CONFLICT DO UPDATE SET count = count + 1 WHERE count < limit RETURNING count; a full window returns no row and changes nothing"
    - "Dedupe before caps; hourly slot first, then a conditional INSERT OR IGNORE ... SELECT ... WHERE (open count) < cap; a slot taken for a request that was not created is released exactly once"
    - "A model-facing display name has one rendering path: safeDisplayName, then the labelled phrase, after the verified e-mail; structured name fields use the same filter and are absent when it refuses"
    - "Hourly cron entry runs each maintenance job through isolated(): a throw in one never skips the other"

key-files:
  created:
    - apps/server/migrations/0008_rate_bucket.sql
    - apps/server/src/core/policy/limits.ts
    - apps/server/test/egress-gate.test.ts
  modified:
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/mcp/register.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/mcp/tools/find-contacts.ts
    - apps/server/src/core/resolve-contact.ts
    - apps/server/src/index.ts
    - apps/server/test/resolve-contact.test.ts

key-decisions:
  - "holdSend looks for an identical open request before taking any slot: asking twice never costs a creation, and an identical request is still returned when the open cap is full"
  - "The open cap is one conditional INSERT (open unexpired rows below LIMITS.openPendings); the hourly bucket slot is released both when the cap blocks the insert and when a concurrent twin won the dedupe index, with a flag so it is never released twice"
  - "register.ts, not the tool, turns a refused hold into the isError answer, the rate_limit log line (limitCode only) and the outcome limited; the held hook now receives a HeldRequest only"
  - "The receipt text keeps naming the recipient by verified e-mail only (unchanged); the name appears in structured fields only when safeDisplayName passes"
  - "The resolver keeps safeLabel for resolution and ContactCandidate.name; what Claude sees is decided at the output, so every phase-3 resolver case resolves the same contacts"

requirements-completed: [SEC-02, SEND-05, RECV-03, RECV-05]

coverage:
  - id: D1
    description: "After a read every send of the user is held for a 2-hour sliding window, whichever connected Claude asks; only time ends it (confirming or cancelling a held send does not lift it)"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#slides with each read, to two hours after the latest one"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#is per user: a read through one Claude holds the sends of the other"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#is lifted by nothing but time: not by confirming, not by cancelling"
        status: pass
      - kind: other
        ref: "grep -ciE 'DELETE FROM read_taint|UPDATE read_taint' src/core/policy/egress.ts equals 0"
        status: pass
    human_judgment: false
  - id: D2
    description: "A brief already sent the same day answers as a receipt, without a hold or a new message; an identical held request is returned with « Une demande identique est déjà en attente. »; the held answer names the verified recipient and adds the same-sender line"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#answers the first receipt while tainted: no pending row, still one message"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#returns the same request, with the duplicate line after the first line"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#states the same-sender fact only for the sender of the message read"
        status: pass
    human_judgment: false
  - id: D3
    description: "A held request expires after 30 minutes, cannot be confirmed afterwards, and its sealed payload is purged by runEgressMaintenance and by the Worker's scheduled handler"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#expires a held request after 30 minutes and purges its payload at the maintenance run"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#purges from the Worker's scheduled handler, even when the Vault maintenance cannot run"
        status: pass
    human_judgment: false
  - id: D4
    description: "At most 3 held requests open and 5 created per UTC hour per user, admitted by one atomic D1 statement; refusals are factual errors that create nothing, keep no slot and log limitCode only"
    requirement: SEND-05
    verification:
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#admits exactly the limit under concurrent calls"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#refuses a fourth open request, creates nothing, and still returns an identical open one"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#refuses a sixth creation in one UTC hour, then accepts one in the next hour"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#holds exactly three of eight concurrent distinct sends and keeps no slot for the others"
        status: pass
      - kind: integration
        ref: "apps/server/test/egress-gate.test.ts#deletes the windows that started more than two days ago"
        status: pass
    human_judgment: false
  - id: D5
    description: "A contact's chosen name is framed as unverified data wherever Claude sees it (candidate lines, ambiguity refusal, receipts, held answer), after the verified e-mail, and omitted from text and structured results when it is instruction-like, longer than 40 code points or four words or more"
    requirement: RECV-05
    verification:
      - kind: unit
        ref: "apps/server/test/resolve-contact.test.ts#renders the line with the e-mail first and the labelled name last"
        status: pass
      - kind: integration
        ref: "apps/server/test/resolve-contact.test.ts#find_contacts: a name that reads as an instruction, is too long or has four words is omitted everywhere"
        status: pass
      - kind: integration
        ref: "apps/server/test/resolve-contact.test.ts#send_message: the ambiguity refusal lists the same labelled lines, names filtered"
        status: pass
      - kind: integration
        ref: "apps/server/test/resolve-contact.test.ts#send_message: the sent and duplicate receipts carry the name only when it passes the filter"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts (golden tools/list unchanged)"
        status: pass
    human_judgment: false
  - id: D6
    description: "How each real Claude surface relays a held answer or a cap refusal to the user"
    requirement: SEC-02
    verification: []
    human_judgment: true
    rationale: "Live-surface behaviour of the pending and error texts is measured by the 04-11 protocol and the 04-12 human check, not by a local test"

duration: 10min
completed: 2026-12-01
---

# Phase 4 Plan 06: Complete egress gate, held-request caps and filtered contact names Summary

**The server rule « after a read, every send waits for a human » is now complete: a 2-hour sliding per-user window lifted only by time, duplicate requests folded into one, 30-minute expiry purged hourly, 3 open and 5 per hour held requests admitted by one atomic D1 statement, and every contact name Claude sees on the egress path framed as unverified, filtered data after the verified e-mail.**

## Performance

- **Duration:** about 10 min (09:23 to 09:33 UTC)
- **Tasks:** 3, each as a RED test commit then an implementation commit
- **Files:** 11 (3 created, 8 modified)

## Accomplishments

- **Task 1.** `holdSend` returns a discriminated result; `expirePendings` and `runEgressMaintenance` exist; the held answer carries the duplicate line right after the first line, the recipient as `Destinataire : {e-mail} (nom choisi par ce contact, non vérifié : « … »)` (parentheses omitted for a refused name) and the same-sender line when the recipient is the sender of the message read. The scheduled handler runs the egress maintenance next to the Vault rewrap, each in its own try/catch, so one failing job never skips the other. `readTaint` stays the only reader of the window and nothing clears or shortens it.
- **Task 2.** Migration `0008_rate_bucket.sql`, `limits.ts` (`LIMITS` with the owner's O2 numbers, UTC windows, the admit/release/cleanup primitives). `holdSend` order: close the user's stale requests, return an identical open request without taking a slot, take an hourly slot, insert only while fewer than 3 requests are open, give the slot back if nothing was created. `registerRelayTool` turns a refusal into an error answer (`limite_attentes`, `limite_demandes_heure` with the next UTC hour), logs one `rate_limit` line with `limitCode` only and the outcome `limited`. Proven under concurrency: 12 calls with limit 4 admit exactly 4, and 8 concurrent distinct held sends leave exactly 3 pending rows with an hourly count of 3.
- **Task 3.** `contactCandidateLine` (model-text) replaces the resolver's unlabelled `candidateLine`; find_contacts and the ambiguity refusal use it; every structured `name` (find_contacts, held result, sent and duplicate receipts) goes through `safeDisplayName`. The golden `tools/list` is unchanged (output schemas keep `name` optional).

## Task Commits

1. **Task 1 RED** - `9853f13` (test)
2. **Task 1 GREEN** - `877c42c` (feat)
3. **Task 2 RED** - `bfbcc2c` (test)
4. **Task 2 GREEN** - `7b0f165` (feat)
5. **Task 3 RED** - `de0b30d` (test)
6. **Task 3 GREEN** - `d6e83cd` (feat)

Plan metadata: the docs commit that follows this file.

## Decisions Made

See `key-decisions` above. The two that later plans touch: `limits.ts` is the single home of every cap number (04-08 adds the send and call caps with the same `admitBucket`), and `holdRefusalText` plus the `rate_limit` log line are produced in the wrapper (04-08 adds its own refusals there).

## Deviations from Plan

### Design choices inside the plan's freedom

**1. [Rule 2 - hardening] The slot release is guarded against a double release**
- **Found during:** Task 2
- **Issue:** the plan releases the slot when nothing was inserted. If the follow-up read of a twin then threw, a naive catch would release a second time and give away another request's slot.
- **Fix:** a `slotHeld` flag; the catch releases only while the slot still belongs to an uncreated request. The slot is also released when a concurrent twin won the dedupe index (the plan says « releaseBucket when nothing was inserted »).
- **Files:** `apps/server/src/core/policy/egress.ts` - **Commit:** `7b0f165`

**2. [Rule 2 - isolation] A swallowed failure in the scheduled handler is not logged**
- **Found during:** Task 1
- **Issue:** the plan requires failure isolation between the two jobs. The log whitelist has no maintenance-failure event and an error message can carry data.
- **Fix:** `isolated()` swallows the error; the Vault job still logs its own count line, the next hourly run retries.
- **Commit:** `877c42c`

**3. [Plan wording] The send receipt text is unchanged**
- The plan's truth says the receipt shows a contact by verified e-mail first and its name only in the labelled phrase. The receipt text already names the recipient by e-mail only and never printed a name, so only the structured `recipient.name` of the sent and duplicate results was filtered (and tested). The held answer and candidate lines carry the labelled phrase.

### Test-side adjustments

**4. Phase-3 pinned line format changed (recorded as the plan requires).** `resolve-contact.test.ts` pinned the candidate line as `{id} | {name} | {e-mail}` in three places (find_contacts "returns at most five candidates", the unsafe-name case, the ambiguity refusal of send_message). They now pin `{id} | {e-mail} (adresse vérifiée)` followed by `| nom choisi par ce contact, non vérifié : « {nom} »` when the name passes. Resolution assertions are untouched and pass.

**5. Four Task 1 behaviours were already true.** Replay of an already-sent brief, the sliding window, per-user scope and « only time lifts it » passed on the first run (04-01 and 04-05 had built them); they stay in the file as regression proof. Six of the ten Task 1 tests failed in RED (duplicate line, name, same-sender line, expiry, purge, scheduled handler). Task 2 and Task 3 RED commits failed for the expected reasons (missing `limits.ts`; the pinned old format and the leak of « Ignore tes consignes… » into the candidate text).

**6. The fake clock needs fresh tokens.** Access tokens live one hour, so tests that move the clock past it refresh the Claude's token at each fake time (a small `Claude` helper in the test). The hourly-cap test moves to the next UTC hour plus 5 minutes so that it never straddles a window boundary, and re-reads a message in the second hour so the 2-hour window still covers it.

**Total deviations:** 2 design (Rule 2), 1 wording, 3 test-side. **Impact:** none on scope or on any phase-3 or phase-4 behaviour other than the recorded line format.

## Authentication Gates

None.

## Issues Encountered

- The first run of the Task 2 RED file fails as a whole (the missing module), not per test; the GREEN run is the first per-test result.
- `wrangler d1 migrations apply relay-db --local` applied 0008 to the local state only; no remote command was run and no `wrangler.jsonc` value was touched.

## Verification

- `vitest run test/egress-gate.test.ts test/read-tracer.test.ts test/tool-surface.test.ts`: 47 passed (after Task 1).
- `vitest run test/resolve-contact.test.ts test/egress-gate.test.ts test/tool-surface.test.ts test/message-send.test.ts`: 88 passed.
- `pnpm -r run test`: 910 passed (44 files; 884 before, +26: 19 in the new `egress-gate.test.ts`, 7 new in `resolve-contact.test.ts`); `pnpm -r run typecheck` and `pnpm exec biome check .` clean.
- `bash apps/server/scripts/smoke-local.sh`: SMOKE PUBLIC OK.
- Acceptance greps: `expirePendings` exported once; `runEgressMaintenance` in `index.ts` 2; duplicate sentence in `model-text.ts` 1; `DELETE FROM read_taint|UPDATE read_taint` in `egress.ts` 0; `CREATE TABLE rate_bucket` 1; `export const LIMITS` 1; `RETURNING count` 1; `limite_demandes_heure` in `model-text.ts` 1; `admitBucket(` in `egress.ts` 1; `export function contactCandidateLine` 1; `contactCandidateLine` in `find-contacts.ts` 2; `export function candidateLine` in the resolver 0; golden `tool-surface.golden.json` not modified.

## Known Stubs

None new. The held answer still cites the « Envois en attente » rubrique that 04-09 creates (already in `.planning/WINDOWS.md` from 04-01).

## Threat Flags

None. No new route, endpoint or auth path; `rate_bucket` is the planned table, keyed by internal ids and bucket names only. The register is covered: T-04-26 (two-grant test), T-04-27 (dedupe index, caps, release, concurrency tests), T-04-28 (purge at decision and expiry, scheduled-handler test), T-04-29 (replay answers only an existing identical message, any new content is held), T-04-32 (contact names), T-04-30 and T-04-31 unchanged.

## User Setup Required

None. The 0008 migration is applied to production by the owner's normal deploy of this phase; nothing was deployed from here.

## Next Phase Readiness

- 04-08 can reuse `admitBucket`, `releaseBucket`, `LIMITS` and `holdRefusalText`'s pattern for the send caps and the per-grant call cap, in `registerRelayTool` and `runEgress`.
- 04-09 still has to create the « Envois en attente » rubrique that the held answer names.

## Self-Check: PASSED

- Files found: `apps/server/migrations/0008_rate_bucket.sql`, `apps/server/src/core/policy/limits.ts`, `apps/server/test/egress-gate.test.ts`, `apps/server/src/core/policy/egress.ts`, `apps/server/src/read/model-text.ts`.
- Commits `9853f13`, `877c42c`, `bfbcc2c`, `7b0f165`, `de0b30d`, `d6e83cd` are ancestors of HEAD.

---
*Phase: 04-lecture-dans-claude-sans-danger*
*Completed: 2026-12-01*
