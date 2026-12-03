---
phase: 10-confort-des-briefs
plan: 10
subsystem: brief-actions
tags: [actions, progress, consent, web-only, recipient-only, list_sent, hono-jsx, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-01 validateActions and canon v4, 10-02 message.action_count / actions_done / progress_shared_at / progress_updated_at, 10-03 and 10-04 actions in send_message, 10-09 SentRow.viaList and the sender marks"
provides:
  - "core/action-progress.ts: markProgress, setConsent (one conditional UPDATE each, recipient in the WHERE, mask bounded by (1 << action_count) - 1), progressForRecipient, progressForSender (consent in the WHERE), positionsToMask, maskToPositions"
  - "POST /messages/:id/actions and POST /messages/:id/avancement (same origin, recipient only, 303 to /messages/:id?msg=...#actions)"
  - "reading page: D158 checklist (labels through UntrustedInline, prefixed by the number) and the consent block in its two states, with its own flash sentences"
  - "/envois/:id actions section: one fixed sentence without consent, count + date + each action with consent, numbers only once the text is erased"
  - "list_sent sentence « Avancement partagé : {k} sur {n} actions faites. » only under consent (SENT_PROGRESS_SENTENCE)"
affects: [10-11, 10-12]

actuals:
  tokens: 11200
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Consent in the WHERE of the read: progressForSender returns null without progress_shared_at, so no caller can leak a count or a date by forgetting a check"
    - "Bitmask replacement bounded in SQL: actions_done = (?4 & ((1 << action_count) - 1)); the time of the last change moves only when the set changed"
    - "SENT_QUERY selects action_count only; the progress columns are read only through progressForSender"

key-files:
  created:
    - apps/server/src/core/action-progress.ts
    - apps/server/test/action-progress.test.ts
  modified:
    - apps/server/src/app.ts
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/core/sent.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/read/model-text.ts
    - apps/server/test/model-text.test.ts

key-decisions:
  - "The checkbox label is a flex row of the number and an UntrustedInline sibling, outside .choice-text, because `.choice-text span` would restyle the untrusted span: no CSS class added (D153)"
  - "A failed write answers the 404 page (sender, stranger, unknown id, delivered message, plain brief); a message that closed under the reader (recalled, expired) redirects to its page, which says so"
  - "progress_updated_at moves only when the set of ticks changed; saving the same ticks again says nothing new to the sender"
  - "Consent withdrawal keeps the same WHERE as the ticks (accepted or read, valid): after recall or expiry the recipient has no page to withdraw from, and the sender sees only numbers already shared (recorded in WINDOWS.md)"
  - "The sender's section shows once the message was accepted (acceptedAt set) and the brief has actions; the sender's own action text goes through markInvisible as plain escaped text, not UntrustedInline (D165)"

patterns-established:
  - "list_sent reads progress per row through progressForSender and hands the model two integers (RowSchema progress), never an action text"

requirements-completed: []

coverage:
  - id: D1
    description: "Recipient side: checklist and consent block on the reading page, ticks replace the set (tick and untick), consent granted and withdrawn, flash sentences, action text escaped, mask bounded (position 4 on three actions ignored), closed log outcomes only"
    requirement: BRIEF-03
    verification:
      - kind: integration
        ref: "apps/server/test/action-progress.test.ts#recipient"
        status: pass
    human_judgment: false
  - id: D2
    description: "Refusals: cross-origin 403 on both routes; sender, stranger, unknown and malformed id, delivered message and plain brief answer the 404 page and change nothing; core writes need the recipient, an open state and the validity"
    requirement: BRIEF-03
    verification:
      - kind: integration
        ref: "apps/server/test/action-progress.test.ts#recipient"
        status: pass
    human_judgment: false
  - id: D3
    description: "Sender side: before consent one sentence and nothing else (no count, no date, no time element), after ticks too; with consent the count, the date and each action faite / à faire; withdrawn consent hides it again on /envois/:id and in list_sent; 0 sur n without a date; numbers only after recall and after expiry; progress goes with the recipient account"
    requirement: BRIEF-03
    verification:
      - kind: integration
        ref: "apps/server/test/action-progress.test.ts#sender"
        status: pass
      - kind: integration
        ref: "apps/server/test/model-text.test.ts#the progress sentence of list_sent (plan 10-10)"
        status: pass
    human_judgment: false
  - id: D4
    description: "No tool name or input property of tools/list contains avancement, progress, consent, cocher, tick, done, fait or partager; the plain-brief pages and list_sent rows are unchanged"
    requirement: BRIEF-03
    verification:
      - kind: integration
        ref: "apps/server/test/action-progress.test.ts#sender"
        status: pass
    human_judgment: false
  - id: D5
    description: "Visual and wording approval of the recipient actions section and the sender actions section at 320 px and on desktop"
    requirement: BRIEF-03
    verification: []
    human_judgment: true
    rationale: "Owner-only visual approval (recorded as OWNER CHECK PENDING in .planning/WINDOWS.md)"

duration: 25min
completed: 2026-12-03
plan_head_before: 7fa6280a5b3d929d80a8124d2c77e328bf218535
plan_head_after: bf1de8949e084cc8078f2214d38c3c5ec78097e1
commits: 4
status: complete
---

# Phase 10 Plan 10: Actions and consent Summary

**Paul ticks the actions Léa attached on the web, chooses there whether Léa may see the progress, and Léa sees it (on /envois/:id and in list_sent) only while he agrees: one conditional UPDATE per write with the recipient in the WHERE, consent in the WHERE of the sender's read, and no tool that can tick or consent.**

## Performance

- **Duration:** about 25 min
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 9 (2 created, 7 modified)

## Accomplishments

- `core/action-progress.ts`: `markProgress` replaces the set of ticked positions by a bitmask bounded in SQL by `(1 << action_count) - 1` and moves `progress_updated_at` only when the set changed; `setConsent` sets (keeping the first date) or clears `progress_shared_at`; both share one WHERE (recipient, accepted or read, valid, text held, canon_v 4, actions present). `progressForSender` carries `progress_shared_at IS NOT NULL` in its WHERE.
- Recipient pages: the reading page of a brief with actions shows h2 « Actions à suivre », the lead, a fieldset of native checkboxes (number + `UntrustedInline` text), « Enregistrer », then the consent block (h3, body and « Partager l'avancement », or the info Alert and « Ne plus partager »). The three flash sentences render inside the section, where the `#actions` anchor lands. Two same-origin POST routes answer 303.
- Sender pages: `/envois/:id` gains the actions section (D165): without consent the single sentence `{e-mail} n'a pas choisi de partager l'avancement.`; with consent `{k} sur {n} faites (mise à jour le … à …)` and an ordered list of the actions (text while the sender's text is shown, `Action {i}` once erased or recalled or expired). `list_sent` rows carry `Avancement partagé : {k} sur {n} actions faites.` only under consent.
- Closed log outcomes only (`action_progress`: marked, shared, unshared), no id and no text, proven by a captured-console test.

## Task Commits

1. **Task 1 RED:** `7750fe4` (test)
2. **Task 1 GREEN:** `f1a1522` (feat)
3. **Task 2 RED:** `ca273be` (test)
4. **Task 2 GREEN:** `bf1de89` (feat)

**Plan metadata:** the `docs(10-10)` commit that carries this file.

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `model-text.test.ts` | additive describe for the progress sentence |

Byte-identical to `528e646` and green: `envois-pages.test.ts`, `list-sent.test.ts`, `apps/server/wrangler.jsonc`. `message-page.test.ts`, `copy-csp.test.ts`, `tool-surface.test.ts` and the goldens are untouched and green (no new tool, no new GET route; the forms are POSTs on `/messages/:id/:action`, already a log route template). The pre-RED grep of the tests for assertions on the sections of `/messages/:id` and `/envois/:id` found none that a brief with actions could reach.

## Decisions Made

See `key-decisions`. Recorded for the owner in WINDOWS.md: the visual and wording approval (owner check pending) and the consent-withdrawal scope after recall or expiry.

## Deviations from Plan

None - plan executed exactly as written. Two small implementation choices inside the plan's freedom are in `key-decisions` (flex-row label instead of `.choice-text`, and the 404-versus-redirect rule for a refused write).

## Issues Encountered

- A first RED assertion on the sender page, `not.toContain("<time")`, was too coarse because the page has other time elements; it was narrowed to the actions section (test fix before the GREEN commit).
- One arithmetic slip in the RED unit expectation of `positionsToMask` (1 + 8 + 512) was corrected at the first GREEN run.

## Verification

- Task 1 command (4 files, 91 tests) green; Task 2 command (6 files, 286 tests) green.
- `pnpm -r run test`: 150 files, 3880 vitest (3863 + 17 new) and 92 node, all green; `pnpm -r run typecheck`: no `error TS`; `pnpm exec biome check .`: exit 0 (4 pre-existing infos).
- Acceptance: `"/messages/:id/avancement"` in `app.ts` 1; `recipient_id = ?` in `action-progress.ts` 2; `progressForSender` in `envois.tsx` 3; `git diff --quiet 528e646` on `envois-pages.test.ts`, `list-sent.test.ts` and `wrangler.jsonc` exits 0.
- Production safety: nothing deployed, no remote command, `apps/server/wrangler.jsonc` untouched. No shell script added (no `bash -n` record needed, W8).

## Known Stubs

None.

## Threat Flags

None. T-10-46 to T-10-50 are mitigated as planned: `progressForSender` returns null without consent and the tests scan the page and `list_sent` before and after consent (T-10-46); the writes are web-only with the recipient in the WHERE and the `tools/list` scan finds no tool or property that can tick or consent (T-10-47); both POSTs check the same origin (T-10-48); every action label goes through `UntrustedInline`, with a test on a `<b>` in an action (T-10-49); the D158 body says what the sender will see and that sharing can be stopped (T-10-50).

## User Setup Required

None.

## Owner-pending

- Visual and wording approval of the recipient and sender actions sections at 320 px and on desktop: OWNER CHECK PENDING in `.planning/WINDOWS.md`, with the deviation entry on the scope of consent withdrawal.

## Next Phase Readiness

Ready for 10-11 and 10-12. The composer of 10-11 can offer the actions textarea (already validated by `validateActions`), and 10-12 can add the end-to-end proof of criterion 3 on top of `test/action-progress.test.ts`. BRIEF-03 is not marked complete: plans 10-11 and 10-12 also declare it and have no SUMMARY yet.

## Self-Check: PASSED

- Files: `apps/server/src/core/action-progress.ts`, `apps/server/test/action-progress.test.ts` found.
- Commits: `7750fe4`, `f1a1522`, `ca273be`, `bf1de89` are ancestors of HEAD.
