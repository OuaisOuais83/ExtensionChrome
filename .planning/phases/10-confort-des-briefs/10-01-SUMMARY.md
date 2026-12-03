---
phase: 10-confort-des-briefs
plan: 01
subsystem: shared-model
tags: [actions, canonical-form-v4, templates, send-lists, log-seam, wave-0, vitest, typescript]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: MessageContent union (brief, reply, skill), canonical forms v1 to v3, line diff, closed log seam pattern
provides:
  - "packages/shared/src/brief-actions.ts: ACTION_LIMITS, ACTIONS_HEADING, validateActions, ActionRule, ActionRefusal"
  - "packages/shared/src/reply.ts: BRIEF_ACTIONS_CANON_VERSION = 4, the optional actions array of the brief content kind, v4 branches of canonicalContent, canonVersionOf (1 | 2 | 3 | 4) and sealedPayloadOf"
  - "packages/shared/src/brief-templates.ts: TEMPLATE_IDS, TEMPLATE_FIELDS, BRIEF_TEMPLATES, isTemplateId, templateSkeleton, checkTemplate, TemplateRefusal"
  - "packages/shared/src/send-list.ts: LIST_NAME_LIMITS, validateListName, listNameKey"
  - "apps/server/test/phase10-interfaces.test.ts: typed Wave-0 proof of the 13 seams phase 10 keeps"
  - "log seam: sendKind version, events list_change / list_send / read_once / action_progress, closed outcome enums, integer memberCount / sentCount, toolOutcome superseded, sendOutcome refused_version_unavailable / refused_version_identical / refused_option, route templates /listes, /listes/:id, /listes/:id/:action, /briefs/nouveau"
affects: [10-02, 10-03, 10-04, 10-05, 10-06, 10-07, 10-08, 10-09, 10-10, 10-11, 10-12]

actuals:
  tokens: 14800
  tasks: 2
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Refusals are { rule, item? } or { field, heading } or { reason }: a rule code and a number, or fixed server text, never submitted text"
    - "Canonical form v4 is the v1 text plus one appended section, so the v1 vectors never move"
    - "Template check is line-anchored: a heading counts only when it opens a line (after spaces and one « - »)"

key-files:
  created:
    - packages/shared/src/brief-actions.ts
    - packages/shared/src/brief-templates.ts
    - packages/shared/src/send-list.ts
    - apps/server/test/phase10-interfaces.test.ts
    - apps/server/test/brief-actions.test.ts
    - apps/server/test/brief-templates.test.ts
  modified:
    - packages/shared/src/reply.ts
    - packages/shared/src/index.ts
    - apps/server/src/log.ts
    - apps/server/test/log.test.ts

key-decisions:
  - "validateActions checks the count first (too_many, no item number), then each item in the order of validateBrief (well-formed Unicode, control character, line break, blank, length); a tab is allowed, a line break inside an item is « multiline »"
  - "validateListName returns the trimmed name and counts code points on the trimmed value; listNameKey normalises NFC, lower-cases, normalises NFC again (so a lower-casing that decomposes cannot split two keys), collapses whitespace and trims"
  - "checkTemplate reads a typographic apostrophe (U+2019) as the ASCII one on both sides, so « L'équipe : » is found whichever apostrophe a model types; an unknown identifier is refused at runtime with { field: template, heading: empty } instead of throwing"
  - "Template headings are stored with an ASCII space before the colon (server text, model-facing contract); the check tolerates ASCII, U+00A0, U+202F or none"

patterns-established:
  - "Wave-0 interface test of a phase documents seams without pinning anything a later plan adds (no migration count, no tool count, no hold-policy toEqual)"
  - "Log seam first: a later plan logs through the closed enums and never edits log.ts"

requirements-completed: []

coverage:
  - id: D1
    description: "Every seam phase 10 keeps is proven by a typed running test, and the names are recorded once in the reconciliation table"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/phase10-interfaces.test.ts (13 tests)"
        status: pass
      - kind: other
        ref: "git diff --quiet 528e646 -- apps/server/src (after Task 1)"
        status: pass
    human_judgment: false
  - id: D2
    description: "validateActions accepts 1 to 10 items of 1 to 300 code points and refuses with a rule and an item number only"
    requirement: BRIEF-03
    verification:
      - kind: unit
        ref: "apps/server/test/brief-actions.test.ts#validateActions (including the 200-input no-echo property)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Canonical form v4 (v1 text, heading, numbered lines, one final LF) with sealed payload { v: 4, six fields, actions }; a brief without actions stays v1 byte for byte"
    requirement: BRIEF-03
    verification:
      - kind: unit
        ref: "apps/server/test/brief-actions.test.ts#canonical form version 4; test/brief.test.ts; test/reply-content.test.ts; test/skill-core.test.ts (unchanged)"
        status: pass
      - kind: other
        ref: "git diff --quiet 528e646 -- apps/server/test/brief.test.ts apps/server/test/reply-content.test.ts apps/server/test/skill-model.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Three templates (passation, freelance, integration) with their labels and headings; checkTemplate accepts every tolerated form and refuses a heading inside a sentence"
    requirement: BRIEF-05
    verification:
      - kind: unit
        ref: "apps/server/test/brief-templates.test.ts"
        status: pass
    human_judgment: true
    rationale: "The wording of the labels, guidance sentences and headings is a product decision of the owner (WINDOWS.md entry written by 10-12)"
  - id: D5
    description: "List names (1 to 60 code points, one line) and the comparison key"
    requirement: BRIEF-02
    verification:
      - kind: unit
        ref: "apps/server/test/brief-actions.test.ts#send list names"
        status: pass
    human_judgment: false
  - id: D6
    description: "The log seam accepts exactly the phase-10 events, enums, counts and route templates; any other value prints only log_rejected"
    requirement: BRIEF-01
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent phase-10 seam (plan 10-01) and the SAMPLE_PATHS loop"
        status: pass
    human_judgment: false

duration: 10min
completed: 2026-12-03
plan_head_before: 5237ed212a337a6504e83740aaec7fc922aa9b07
plan_head_after: 46faa1a5a587e0137f6e05e942aa9f0878d84967
status: complete
---

# Phase 10 Plan 01: Shared model of actions, templates and lists, and the log seam Summary

**Shared, dependency-free rules for an action list (10 x 300 code points, rule and item number only), canonical form v4 for a brief with actions (v1 byte-identical without), three line-anchored brief templates, send-list names, and a closed log seam for versions, lists, read-once and action progress.**

## Performance

- **Duration:** about 10 min of wall time (first commit 23:58Z, last 00:05Z)
- **Started:** 2026-12-02T23:56Z
- **Completed:** 2026-12-03T00:05Z
- **Tasks:** 2 (Task 2 in RED then GREEN)
- **Files modified:** 10 (6 created, 4 modified); production change confined to `packages/shared` and `apps/server/src/log.ts`

## Accomplishments

- `phase10-interfaces.test.ts` (13 tests) proves, with typed imports and against the code at `528e646`, the seams the phase keeps: `prepareResolved` writes nothing and `commitSend` writes `canon_v` and the thread link (a second identical commit is a duplicate, a fresh preparation reports the stored receipt); `holdSend` for a `PreparedSend` (one open request per user, recipient and text, the identical repeat takes no slot, the open list names the verified e-mail); `openPending` proves the hash and refuses a `canon_v` that disagrees with its link; `getPendingView` is `not_found` for another user and `pending` for the owner with the text proven; `markTransmitted` changes one row for an accepted brief and none for a delivered one; `readAccepted` fails closed on `canon_v` 2 without a link; `decideMessage` and `listInbox`; `recallMessage` (`too_late` after a read, `recalled` before); `threadFor`; `diffLines` and `SkillDiff` (labelled group, spoken and drawn signs); `LIMITS`; the hold-policy map of a built server; the stored columns of `message` and `pending_send`.
- `validateActions`: 0 items is `ok` with `[]`, 1 to 10 items accepted, an emoji counts once, 11 items refused as `too_many`; items refused in the order of `validateBrief` with the 1-based number; newlines normalised first; a 200-input property test proves no refusal carries a substring of the input.
- Canonical form v4: `canonicalBriefMarkdown(brief)` + `\n## Actions à suivre\n` + `{i}. {action}\n` per action; `sealedPayloadOf` gives `{ v: 4, six fields, actions }`; a brief with absent or empty `actions` is canon_v 1 with the phase-3 text and payload byte for byte; replies (2) and skills (3) untouched.
- `BRIEF_TEMPLATES` holds `passation`, `freelance`, `integration` with the labels and every heading of 10-CONTEXT.md « Specific Ideas »; `templateSkeleton` gives the six field skeletons; `checkTemplate` accepts leading spaces, one `- `, any case, NFC/NFD, an ASCII / U+00A0 / U+202F / absent space before the colon, and refuses a heading inside a sentence (`{ field: "context", heading: "Où en est le dossier :" }`).
- `validateListName` and `listNameKey` for the lists of 10-08.
- Log seam: `sendKind` `version`; events `list_change`, `list_send`, `read_once`, `action_progress`; `listOutcome`, `listSendOutcome`, `readOnceOutcome`, `progressOutcome`, integer `memberCount` / `sentCount`; `toolOutcome` `superseded`; `sendOutcome` `refused_version_unavailable`, `refused_version_identical`, `refused_option`; templates `/listes`, `/listes/:id`, `/listes/:id/:action` (id anchored on `ls_` and 22 base64url characters, so look-alikes stay in `other`) and `/briefs/nouveau`. A list name, template id, action text, member or list id in any field prints only `log_rejected`.

## Interface reconciliation

Proven at `528e646` by `phase10-interfaces.test.ts` (one `it` per row group below). Every name of 10-RESEARCH.md section 1 exists; the exact signatures the next plans rely on are recorded here. No name differs from the research.

| Seam | Exact name and signature (as proven) | Difference from 10-RESEARCH.md section 1 |
|------|--------------------------------------|-------------------------------------------|
| Prepare | `prepareResolved(deps: SendDeps, recipient: ContactCandidate, content: MessageContent, idempotencyKey: string \| undefined, replyTo: ReplyLink \| null): Promise<{ ok: true; prepared: PreparedSend } \| CONFLICT>`; `SendDeps = { db, ring, senderId, now? }`; `PreparedSend = { senderId, recipient, content, replyTo, canonical, digest, messageId, idemKey, existing: Receipt \| null }` | none (the success key is `prepared`, not `ready`, as in 09-01) |
| Commit | `commitSend(deps, prepared, options?: { heldSend?: { pendingId } }): Promise<SendResult>`; ok shape `{ ok: true, status: "sent" \| "duplicate", receipt, notification }`; a second commit of the same prepared send is `duplicate`; `canon_v` comes from `canonVersionOf`, `thread_id` and `reply_to_id` from the `ReplyLink` | none |
| Hold | `holdSend(db, ring, target: HoldTarget, sourceSenderId: string \| null, now): Promise<HeldRequest \| HoldRefused>`; `HoldTarget = PreparedSend \| InvitationHoldInput`; `HeldRequest = { kind: "held", pendingId, expiresAt, existing, sameSender, notification, cause? }`; one open request per (user, recipient, text), the identical repeat returns `existing: true` | none |
| Open a held payload | `openPending(ring, { id, ciphertext, wrapRef, wrap, inviteeHmac?, replyToId?, canonV? }): Promise<{ ok: true; content; canonical; sha256; address? } \| { ok: false }>`; `canonV` 2 without a link, or a link with `canonV` 1, is `{ ok: false }` | none |
| Pending views | `getPendingView(db, ring \| null, id, userId, now): PendingView`; kinds `not_found`, `unreadable`, `decided`, `pending`, `invitation`; `listOpenPendings(db, userId, now, ring \| null): OpenPending[]` with kinds `contact`, `invitation`, `reply`, `skill` (`list` and `version` are added by 10-03 and 10-09) | none |
| Read gate | `markTransmitted(db, id, recipientId, now): Promise<boolean>` (accepted or read, valid, ciphertext present; `COALESCE(read_at, now)`; a repeat on a read row is again `true`); `readAccepted(db, ring, id): OpenedMessage` decides the kind from (`canon_v`, reply link) before parsing | none |
| Inbox | `listInbox(db, recipientId, now): { pending, done, pendingCount, doneCount }`; row tags `decide`, `accepted`, `read`, `refused`, `recalled`, `expired`, `unavailable`; `AWAITING_DECISION` uses `?1` recipient, `?2` now, alias `m` | none |
| Decide and recall | `decideMessage(db, id, recipientId, "accepted" \| "refused", now): { changed, alreadyDecided }`; `recallMessage(db, id, senderId, now): { changed, outcome }` with `too_late` once `read_at` is set | none |
| Thread | `threadFor(db, messageId, viewerId, now): ThreadItem[]` (root and replies, oldest first, `[]` for a stranger or an unknown id); `thread_id` is NULL on a root | none |
| Diff | `diffLines(old, new): { ok: true, ops, edits } \| { ok: false, reason }`; `SkillDiff({ result, label })` renders `role="group"` with `aria-label`, `ol.skill-diff`, `+ ` / `U+2212 ` signs (aria-hidden) and « (ajoutée) » / « (retirée) » | none |
| Caps | `LIMITS.distinctRecipientsPerDay` 10, `LIMITS.openPendings` 3 (checked by property, never by `toEqual`) | none |
| Hold policies | `relayEgressHoldPolicies(buildMcpServer(...))`: `send_message` after-read, `reply_to_message` always, `share_skill` always (checked by `get`, so 10-06 and 10-09 only extend) | none |
| Stored columns | `message` has `canon_v`, `thread_id`, `reply_to_id`, `read_at`, `ciphertext`, `purged_at`; `pending_send.recipient_id` is nullable, `reply_to_id` and `canon_v` exist (names only: 10-02 rebuilds the table) | none |

## Existing tests edited (deliberate, additive)

| File | Change |
|------|--------|
| `apps/server/test/log.test.ts` | `SAMPLE_PATHS` gains one sample per new route template (`/listes`, `/listes/ls_...`, `/listes/ls_.../membres`, `/briefs/nouveau`) because the loop over `ROUTE_TEMPLATES` needs one (lesson 09-01); new describe « logEvent phase-10 seam (plan 10-01) » |

The grep of `ROUTE_TEMPLATES`, `sendOutcome`, `toolOutcome`, `canonVersionOf` and `sendKind` in `apps/server/test` (done before the RED commit) found only containment checks (`toContain`), the canaries' `ROUTE_TEMPLATES` membership and a few `toHaveLength` over captured lines: nothing else enumerates the new values, and the whole suite stayed green without any further edit. `brief.test.ts`, `reply-content.test.ts` and `skill-model.test.ts` are byte-identical to `528e646`.

## Task Commits

1. **Task 1: Wave 0, prove the seams phase 10 builds on** - `60e1d03` (test)
2. **Task 2 RED: failing tests for the shared rules and the log seam** - `1732844` (test)
3. **Task 2 GREEN: shared rules of actions, templates and lists, phase-10 log seam** - `46faa1a` (feat)

**Plan metadata:** the `docs(10-01)` commit that follows this file.

## Files Created/Modified

- `packages/shared/src/brief-actions.ts` - action rule, limits, heading
- `packages/shared/src/brief-templates.ts` - the three templates, skeleton, line-anchored check (header: « texte à valider par le porteur »)
- `packages/shared/src/send-list.ts` - list name rule and comparison key
- `packages/shared/src/reply.ts` - `BRIEF_ACTIONS_CANON_VERSION`, optional `actions` on the brief content kind, v4 branches
- `packages/shared/src/index.ts` - exports
- `apps/server/src/log.ts` - phase-10 events, enums, counts, route templates and matchers
- `apps/server/test/phase10-interfaces.test.ts`, `brief-actions.test.ts`, `brief-templates.test.ts`, `log.test.ts` - the tests above

## Decisions Made

See `key-decisions` in the frontmatter. The two that later plans must know: (1) a list name is stored trimmed and compared by `listNameKey`; (2) a template heading is stored with an ASCII space before the colon and matched case-insensitively after NFC, with the typographic apostrophe read as the ASCII one.

## Deviations from Plan

None - plan executed exactly as written. (Small choices inside the plan's discretion are recorded as decisions above: the trimmed list name, the apostrophe tolerance, the runtime refusal of an unknown template id, `multiline` checked before `empty` as in `validateBrief`.)

## Issues Encountered

None. The 13 Wave-0 tests were green on the first run against the unmodified production code.

## Verification

- `pnpm --filter @relay/server exec vitest run test/brief-actions.test.ts test/brief-templates.test.ts test/log.test.ts test/brief.test.ts test/reply-content.test.ts test/skill-core.test.ts test/phase10-interfaces.test.ts`: 7 files, 277 tests passed.
- Full suite: 142 files, 3646 vitest tests passed (3594 at phase start + 52 new) and 92 `node --test` tests passed; `pnpm -r run typecheck` clean; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance greps: `BRIEF_ACTIONS_CANON_VERSION` export 1, « texte à valider par le porteur » 1, `"/briefs/nouveau"` in `log.ts` 2, the three phase-3/8/9 test files byte-identical, `git diff --quiet 528e646 -- apps/server/src` empty after Task 1.
- Production safety: `git diff --quiet 528e646 -- apps/server/wrangler.jsonc` exits 0; nothing deployed, no remote command. No shell script written (no `bash -n` record needed).

## Known Stubs

None.

## Threat Flags

None - no network endpoint, auth path, file access or schema added by this plan (shared pure functions and a log whitelist only).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 10-02 (migration 0017, caps) can rely on the Wave-0 names above; `canon_v IN (1, 2, 3, 4)` and `LIMITS` keys are its to add (the interface test pins neither).
- 10-03 consumes `validateActions`, `checkTemplate`, `isTemplateId`, `BRIEF_ACTIONS_CANON_VERSION` and the optional `actions` of the brief content kind.
- Owner check pending (recorded in WINDOWS.md by 10-12): the wording of the three templates (labels, guidance sentences, headings).
- Requirements BRIEF-01 to BRIEF-05 are not marked complete: eleven other plans of the phase declare them and have no SUMMARY yet.

---
*Phase: 10-confort-des-briefs*
*Completed: 2026-12-03*

## Self-Check: PASSED
