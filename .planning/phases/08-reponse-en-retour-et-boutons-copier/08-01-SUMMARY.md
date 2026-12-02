---
phase: 08-reponse-en-retour-et-boutons-copier
plan: 01
subsystem: database
tags: [d1, migration, zod, reply-thread, canonical-form, log-seam, typescript]

requires:
  - phase: 04-confirmation-web-des-envois
    provides: send core split (prepareSend / commitSend), egress hold, registerRelayTool
  - phase: 07-identite-visuelle
    provides: page shell, CopyField, CommandBlock, CSP_PAGE
provides:
  - "migration 0015_reply_thread: nullable message.reply_to_id, message.thread_id, pending_send.reply_to_id, message_thread_idx"
  - "packages/shared reply content model: REPLY_LIMITS, REPLY_CANON_VERSION = 2, validateReply, canonicalReplyMarkdown, MessageContent, canonicalContent, canonVersionOf, sealedPayloadOf"
  - "log seam: sendKind (brief | reply) and the outcomes refused_reply_unavailable, refused_reply_not_accepted"
  - "apps/server/test/phase8-interfaces.test.ts: typed proof of the v1 seams phase 8 uses"
affects: [08-02, 08-03, 08-04, 08-05, 08-06, 08-07, 08-08]

actuals:
  tokens: 7700
  tasks: 2
  commits: 3

plan_head_before: ad86796efe3873b3c544a019e8403f9fe5ef4f67
plan_head_after: 94ab228e61321eac43cd714a3feda04667b6ec37

tech-stack:
  added: []
  patterns:
    - "Discriminated MessageContent union (brief | reply) with one canonical form and one sealed payload per kind"
    - "Additive nullable columns with a CHECK on the msg_ shape, no table rebuild, no foreign key"

key-files:
  created:
    - apps/server/migrations/0015_reply_thread.sql
    - packages/shared/src/reply.ts
    - apps/server/test/phase8-interfaces.test.ts
    - apps/server/test/reply-content.test.ts
  modified:
    - packages/shared/src/brief.ts
    - packages/shared/src/index.ts
    - apps/server/src/log.ts
    - apps/server/test/log.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts

key-decisions:
  - "CHECK clauses kept on the three ALTER TABLE ADD COLUMN: local D1 accepts them (research assumption A3 confirmed), so the shape guard lives in the schema as well as in code"
  - "validateReply returns { ok: false, refusal: { reason } } (no field name) with the BriefRefusal reasons minus multiline, in the order of checks of validateBrief"
  - "sealedPayloadOf(brief) is JSON.stringify({ v: CANON_VERSION, ...brief }): byte-identical to the v1 seal, whatever the key order of the brief object"

patterns-established:
  - "Interfaces test of a phase compares tools/list with tool-surface.golden.json, never a hard-coded count"

requirements-completed: [REPLY-01]

coverage:
  - id: D1
    description: "Every v1 seam phase 8 builds on is proven by a typed running test and the reconciliation table records every name that differs"
    requirement: REPLY-01
    verification:
      - kind: unit
        ref: "apps/server/test/phase8-interfaces.test.ts#v1 seams phase 8 builds on"
        status: pass
    human_judgment: false
  - id: D2
    description: "Migration 0015 adds nullable reply_to_id, thread_id, pending_send.reply_to_id and message_thread_idx without rebuilding a table; existing rows unchanged"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/phase8-interfaces.test.ts#migration 0015_reply_thread"
        status: pass
      - kind: other
        ref: "pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local (5 commands executed successfully)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Shared reply content model: bounds 1 to 8000 code points, canonical v2 embedding the parent id, brief canonical form and version byte-identical"
    requirement: REPLY-01
    verification:
      - kind: unit
        ref: "apps/server/test/reply-content.test.ts"
        status: pass
      - kind: unit
        ref: "apps/server/test/brief.test.ts (unmodified, green)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Log seam accepts sendKind brief|reply and the two reply refusal outcomes as closed enums and nothing else"
    requirement: REPLY-01
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent phase-8 reply fields (plan 08-01)"
        status: pass
    human_judgment: false

duration: 14min
completed: 2026-12-02
status: complete
---

# Phase 8 Plan 01: Réponse en retour, socle Summary

## Interface reconciliation

Wave 0 of phase 8. Planned = the name or shape in the `<interfaces>` block of the plan (read at `c08f375`); actual = the export found in the tree at `ad86796`. Every row is imported by its real path in `apps/server/test/phase8-interfaces.test.ts`, so the typecheck fails if one disappears.

| Planned | Actual (path) | Status | Note |
|---------|---------------|--------|------|
| `PreparedSend { senderId, recipient: ContactCandidate, brief, canonical, digest, messageId, idemKey, existing }` | same eight fields, `src/core/send-message.ts` | OK | 08-02 replaces `brief` by `content: MessageContent` and adds `replyTo` |
| `prepareSend(deps, { to, brief, idempotencyKey })` | `prepareSend(deps: SendDeps, input: SendInput)` returns `{ ok: true, prepared } \| PrepareRefusal` | OK | `SendInput.idempotencyKey` is optional; `PrepareRefusal` reasons: unknown_recipient, conflict, too_many, ambiguous, invalid |
| `commitSend(deps, prepared, { heldSend? })` | `commitSend(deps, prepared, options: CommitOptions = {})`, `CommitOptions { heldSend?: { pendingId } }` | OK | `SendResult` also has `held_send_closed` and `waiting_cap` |
| `closedGeneration`, `MESSAGE_TTL_MS` | exported, `src/core/send-message.ts`; TTL is 30 days | OK | |
| `holdSend(db, ring, HoldTarget, sourceSenderId, now)` | same, `src/core/policy/egress.ts`; `HoldTarget = PreparedSend \| InvitationHoldInput` | OK | `sameSender` computed there, false for an invitation |
| `HeldRequest.sameSender` | `HeldRequest { kind: "held", pendingId, expiresAt, existing, sameSender, notification }` | OK | |
| `openPending` | `openPending(ring, row: Pick<PendingRow, "id" \| "ciphertext" \| "wrapRef" \| "wrap"> & { inviteeHmac? })` returns `OpenedPending` (`{ ok: true, brief, canonical, sha256, address? } \| { ok: false }`) | DIFFERS (shape) | Takes a ring and a row, not a db. Returns `brief`, to become `content` in 08-02 |
| `getPendingView` kinds `not_found \| unreadable \| decided \| pending \| invitation` | exactly these five; `pending` carries `brief` and `sameSender`; `getPendingView(db, ring \| null, id, userId, now)` | OK | |
| `listOpenPendings` kinds `contact \| invitation` | `OpenPending.kind: "contact" \| "invitation"`; `listOpenPendings(db, userId, now, ring = null)` | OK | 08-03 adds `reply` |
| `markRecipientInvalid`, `TAINT_TTL_MS`, `PENDING_TTL_MS` | exported; 2 hours and 30 minutes | OK | |
| `getRecipientView`, `markTransmitted`, `listInbox`, `AWAITING_DECISION` | exported, `src/core/messages.ts`; `RecipientView` kinds not_found, unavailable, delivered, accepted, refused, recalled, expired; `AWAITING_DECISION` is an SQL fragment string | OK | |
| `readAccepted` returns `{ ok, brief, canonical, recomputedSha256, sizeBytes }` | `OpenedMessage` has exactly these fields; `readAccepted(db, ring, id)` parses a strict v1 `SealedBriefSchema` | OK | A v2 payload fails today (strict, `v` literal 1): 08-02 must switch it to the union |
| `effectiveState`, `isRecallable`, `MESSAGE_ID_PATTERN` | exported, `src/core/message-state.ts`; pattern `/^msg_[A-Za-z0-9_-]{22}$/` | OK | The migration CHECK is looser (length 26 and `msg_` prefix); code applies the strict pattern before any write |
| `registerRelayTool`, `relayToolEffects`, `announceHeldSend`, `EgressReady { prepared, ring }` | exported, `src/mcp/register.ts` | OK | `relayToolEffects(server)` is a read-only map; send_message is `egress` |
| `buildEnvelope(EnvelopeInput { title: string ... })` | `EnvelopeInput.title: string` (required), `src/read/model-text.ts` | OK | 08-03 or 08-04 must allow no title for a reply |
| `listInboxText`, `pendingResultLines`, `PENDING_FIRST_LINE`, `capText`, `holdRefusalText` | all exported, same file | OK | |
| `CopyField { id, label, value, hint, rows }`, `CommandBlock { label, text, hint }` | `CopyField` as planned; `CommandBlock.hint` is optional (default select-then-copy sentence) | OK | |
| `CSP_PAGE`, `CSP_NOTIFICATIONS`, `renderPage(node, { status, headers, csp })` | `renderPage(node, init: RenderInit)` with `csp?: CspKind` where `CspKind = "page" \| "authorize" \| "notifications"` | DIFFERS (type) | `csp` is a kind name, not a policy string. 08-06 adds a `copy` kind (`CSP_COPY`). Exact strings of `CSP_PAGE` and `CSP_NOTIFICATIONS` are pinned by the test |
| `STATIC_PATHS`, `SITE_SHARED_PATHS` | exported, `src/static-assets.ts`; seven v1 paths (relay.css, favicon.svg, two fonts, OFL.txt, push/sw.js, push/activer.js); `SITE_SHARED_PATHS` excludes `/assets/push/*` | OK | The test uses `arrayContaining`, so 08-06 can add `/assets/copier.js` |
| tools/list golden names: find_contacts, list_inbox, list_sent, open_message, ping, send_message, set_reminders, whoami | `test/tool-surface.golden.json` holds these eight; production `tools/list` of a connected account (spike tools filtered) equals the golden names | OK | The test compares with the golden, not a hard-coded eight |
| Highest migration `0014_pending_send_invitee` | now `0015_reply_thread` | CHANGED by this plan | `phase4-interfaces` and `phase5-interfaces` pinned the count (14) and `.at(-1)`: shifted by one, see Deviations |

# Phase 8 Plan 01: Réponse en retour, socle Summary

**Migration 0015 (nullable reply_to_id, thread_id, pending_send.reply_to_id, partial thread index), a shared reply content model with canonical form v2 that binds the parent id into the SHA-256, and closed-enum log fields for replies, with the v1 seams proven by a typed interfaces test**

## Performance

- **Duration:** 14 min
- **Started:** 2026-12-02T13:57:00Z
- **Completed:** 2026-12-02T14:11:00Z
- **Tasks:** 2 (task 2 as RED then GREEN)
- **Files modified:** 10 (4 created, 6 modified)

## Accomplishments

- The v1 seams phase 8 builds on are proven by `phase8-interfaces.test.ts` (12 tests): function exports, constants, production `tools/list` against the golden, send_message declared `egress`, exact `CSP_PAGE` and `CSP_NOTIFICATIONS`, the seven static paths, and the 0015 schema (columns nullable without default, partial index on `thread_id`, CHECK refusing a malformed link).
- Migration `0015_reply_thread.sql` applied locally with `wrangler d1 migrations apply relay-db --local` (5 commands, no rebuild). The CHECK clauses are accepted by D1 on ADD COLUMN, so assumption A3 of the research holds and no fallback was needed.
- `packages/shared/src/reply.ts`: `REPLY_LIMITS` (1 to 8000 code points), `REPLY_CANON_VERSION = 2`, `validateReply`, `canonicalReplyMarkdown` (`# Réponse au message <id>`, blank line, text, final LF), `MessageContent` and `canonicalContent`, `canonVersionOf`, `sealedPayloadOf`. `canonicalBriefMarkdown`, `CANON_VERSION = 1` and `brief.test.ts` are unchanged; only `hasControlCharacter` and `codePointLength` gained `export`.
- Log seam: `sendKind` (`brief | reply`) and the outcomes `refused_reply_unavailable`, `refused_reply_not_accepted`, closed enums on the strict schema; an unknown kind, an id, a size or a text beside it is rejected as `log_rejected`.
- Suite at the end: 2658 vitest (2627 at phase start, 31 new) and 46 node tests, typecheck and Biome clean. `apps/server/wrangler.jsonc` untouched; nothing deployed, no remote command.

## Task Commits

1. **Task 1: Wave 0, reconcile the v1 seams and add migration 0015** - `725c508` (feat)
2. **Task 2 RED: failing tests for the reply content model and the log fields** - `b71b7c8` (test)
3. **Task 2 GREEN: shared reply content model and the phase-8 log seam** - `94ab228` (feat)

**Plan metadata:** committed after this file (docs: complete plan).

## TDD Gate Compliance

RED `b71b7c8` precedes GREEN `94ab228`. RED evidence (the plan is `type: execute` with one `tdd="true"` task, so the `check tdd-red-evidence` classifier was not required): `pnpm exec vitest run test/reply-content.test.ts test/log.test.ts` exited non-zero with 17 failures. 16 are every test of `reply-content.test.ts`, failing at the first use of an export that did not exist (`TypeError: ... is not a function`, `REPLY_LIMITS` undefined), and 1 is `accepts sendKind brief and reply and the two reply refusal outcomes` in `log.test.ts`, which failed because the strict schema rejected `sendKind`. Semantic assessment: the target tests ran and failed for the planned reason (the feature is absent), not on a syntax, import-resolution or fixture fault. Two log tests (`rejects any other sendKind...`, `adds no free-text field...`) already passed at RED because the strict schema rejects an unknown key; they become meaningful guards once `sendKind` exists. No REFACTOR commit was needed.

## Files Created/Modified

- `apps/server/migrations/0015_reply_thread.sql` - three nullable columns with a `msg_` shape CHECK and the partial index `message_thread_idx`
- `packages/shared/src/reply.ts` - reply content model, limits, canonical v2, sealed payload
- `packages/shared/src/brief.ts` - two helpers exported, bodies unchanged
- `packages/shared/src/index.ts` - re-exports of the reply module
- `apps/server/src/log.ts` - `sendKind` and the two reply refusal outcomes, header comment
- `apps/server/test/phase8-interfaces.test.ts` - Wave 0 proof (new)
- `apps/server/test/reply-content.test.ts` - content model tests (new)
- `apps/server/test/log.test.ts` - phase-8 log cases appended
- `apps/server/test/phase4-interfaces.test.ts`, `apps/server/test/phase5-interfaces.test.ts` - migration count and order pins shifted by one

## Decisions Made

- Kept the CHECK clauses on ADD COLUMN (D1 accepts them); the shape guard is in the schema and, from 08-02, in code (`MESSAGE_ID_PATTERN` before every write).
- `validateReply` refusal is `{ reason }` only (no field), with the reasons of `BriefRefusal` except `multiline`; `too_short` is unreachable with a minimum of 1 (blank text is `empty`) and is kept so the reason set matches the brief rule.
- `sealedPayloadOf` for a brief is `JSON.stringify({ v: CANON_VERSION, ...brief })`, exactly today's seal expression, rather than a re-ordered literal, so byte identity holds for any caller.
- The interfaces test compares the connected tool names with the golden so it needs no edit when 08-03 adds `reply_to_message` (orchestrator correction B1).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Two v1 tests pinned the migration count at 14 and 0014 as the last migration**
- **Found during:** Task 1 (full suite after adding 0015)
- **Issue:** `phase4-interfaces.test.ts` (`expect(names).toHaveLength(14)`) and `phase5-interfaces.test.ts` (`migrations.at(-1)` is 0014, length 14) failed as soon as a fifteenth migration exists. The plan did not list them, and its acceptance text says no v1 test is edited, but any migration number 0015 breaks them.
- **Fix:** Additive shift only, in the style earlier phases used for 0013 and 0014: length 15, `0014_pending_send_invitee` and `0015_reply_thread` pinned by position, the four earlier migrations pinned from the end shifted by one. No assertion removed or weakened.
- **Files modified:** `apps/server/test/phase4-interfaces.test.ts`, `apps/server/test/phase5-interfaces.test.ts`
- **Verification:** both files green; full suite 2658 passed
- **Committed in:** `725c508` (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** Necessary for any migration to land; no scope creep. `brief.test.ts` and `wrangler.jsonc` are unchanged since `c08f375`.

## Issues Encountered

None. The commit trailer uses the attribution of the session (Claude Sonnet 5.5), which differs from the Opus 5.5 line written in the dispatch note; the session instruction takes precedence.

## Known Stubs

None. No UI, no placeholder data.

## Threat Flags

None. The only new surface is two nullable columns and a log enum; the three threats of the plan are mitigated as planned:

| Threat | Mitigation in this plan |
|--------|-------------------------|
| T-08-01 (hash replay against another parent) | canonical v2 embeds the parent id; test `gives the same text two different digests for two different parents`; v1 untouched |
| T-08-02 (log disclosure) | `sendKind` and the outcomes are closed enums on the strict schema; tests reject an id, a size, a text, an e-mail |
| T-08-03 (oversize text) | 8000 code-point bound checked in `validateReply` before any other work except the cheap well-formedness test |

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Ready for 08-02 (content model through the send core). Notes for it:
- `readAccepted` and `openPending` parse a strict v1 schema with `v` literal 1: they must accept the v2 payload via the union and check `replyTo === row.reply_to_id`.
- `PreparedSend.brief`, `OpenedPending.brief`, `OpenedMessage.brief`, `PendingView.pending.brief` become `content: MessageContent`.
- `EnvelopeInput.title` is a required string: a reply needs no title line.
- `renderPage`'s `csp` is a `CspKind` name: 08-06 adds a kind, not a string.
- `test/phase41-interfaces.test.ts` compares `CONNECTOR_TOOL_NAMES` with the golden and `test/phase4-interfaces.test.ts` compares with `PRODUCTION_TOOLS`: 08-03 edits them additively (correction B1).

---
*Phase: 08-reponse-en-retour-et-boutons-copier*
*Completed: 2026-12-02*

## Self-Check: PASSED

- Created files present: `apps/server/migrations/0015_reply_thread.sql`, `packages/shared/src/reply.ts`, `apps/server/test/phase8-interfaces.test.ts`, `apps/server/test/reply-content.test.ts`
- Commits present on HEAD: `725c508`, `b71b7c8`, `94ab228`
- Acceptance criteria re-run: ALTER TABLE message / pending_send / thread_id / message_thread_idx greps at least 1; `REPLY_CANON_VERSION = 2`; `Réponse au message` 2; `refused_reply_unavailable` 2; `git diff --quiet c08f375` on `brief.test.ts` and `wrangler.jsonc` exit 0
