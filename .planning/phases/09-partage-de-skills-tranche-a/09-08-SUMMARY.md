---
phase: 09-partage-de-skills-tranche-a
plan: 08
subsystem: skill-hold
tags: [skills, egress-hold, taint, mark-removed, retention, confirmer, vitest, fake-clock]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-07: listInstalls, /skills, the sender's skill view, the B3 gate of markTransmitted. 09-06: skill_install, installSkill, /skills/:id with its mark-removed form. 09-04: share_skill (holdPolicy always). 09-02: migration 0016"
provides:
  - "apps/server/src/core/policy/egress.ts: readTaint returns { tainted, sourceSenderId, cause } (read window first, else an active skill_install), one statement; HeldRequest.cause; TaintCause, HoldCause"
  - "apps/server/src/core/skill-install.ts: markRemoved (one batch, W4), skillMessageErasure (B3, reusable by 09-09 for replacement), activeInstallNotice"
  - "apps/server/src/pages/skill.tsx: POST /skills/:id/retiree (skillRemovedPost), the 422 field error state"
  - "apps/server/src/read/model-text.ts: SKILL_HOLD_REASON_LINE, remindersRefusedSkillText, PendingResultInput.cause"
  - "apps/server/test/skill-hold.test.ts: the fake-clock proof of roadmap criterion 4"
affects: [09-09, 09-10]

actuals:
  tokens: 20700
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "The hold is a second source of the one taint read: no parallel path, every egress tool and set_reminders see it through readTaint"
    - "An install is closed and its original message content erased in the SAME batch, each erase statement acting only when that very install was closed at that very instant"
    - "A held answer's reason is chosen by the cause the wrapper passes (read | skill | always), never claimed"

key-files:
  created:
    - apps/server/test/skill-hold.test.ts
  modified:
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/mcp/register.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/mcp/tools/set-reminders.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/core/skill-install.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/pages/skill.tsx
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/pages/message.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/src/app.ts
    - apps/server/test/egress-gate.test.ts
    - apps/server/test/set-reminders.test.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/phase9-interfaces.test.ts
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/helpers/compromised-model.ts
    - .planning/WINDOWS.md

key-decisions:
  - "readTaint: cause read (2 h window, keeps its source sender) takes precedence over cause skill (an install with removed_at and replaced_at NULL, source sender null); a withdrawn_at install still counts as active; one statement still mentioning read_taint so every fail-closed path of the callers is unchanged"
  - "The hold is not liftable by the sender: nothing in the sender's reach writes removed_at or replaced_at; the withdrawal (withdrawn_at) is ignored by the read. Proven with the fake clock at 3 h and 40 days"
  - "Only reply_to_message and share_skill (holdPolicy always) were already held; send_message and its invitation branch hold through taint.tainted, now true for cause skill, and word their reason with SKILL_HOLD_REASON_LINE; reply and share keep their own reason lines"
  - "set_reminders keeps the log value off_refused_tainted for both causes (the log enum is closed and the skill is a taint cause); only the answer text changes"
  - "B3 retention: markRemoved erases the original skill message (ciphertext NULL, purged_at set, message_key rows deleted) in the same batch as the install; the sender's /envois/<id> then says the text is no longer held; the recipient's message link still answers with the install's short page"
  - "A stale or repeated POST never throws: removed repeats answer 303 /skills/<id>?msg=retiree, a replaced install answers 303 /skills/<id> (the replaced page), a closed install without checkbox is not a field error"

patterns-established:
  - "skillMessageErasure(db, {installId, userId, column, at}) returns the two B3 statements; 09-09 calls it with column replaced_at in the replacing batch"

requirements-completed: []

coverage:
  - id: D1
    description: "Every HopBrief egress of a person with an active installed skill is held with no time limit: send_message (contact and invitation branch), reply_to_message and share_skill, at t0 + 3 h and t0 + 40 days with a fake clock and no read; the held send_message answer carries the skill reason line, never the read line; nothing is written to message"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-hold.test.ts#hold (holds every egress tool 3 h and 40 days after the install)"
        status: pass
    human_judgment: false
  - id: D2
    description: "The sender's withdrawal does not lift the hold; removal, or all installs closed, does; two installs one removed still hold; a replaced old install with an active new one still holds; both closed commit at once; read cause precedes skill cause"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-hold.test.ts#hold (withdrawal, two installs, cause precedence), egress-gate.test.ts#the cause of a hold"
        status: pass
    human_judgment: false
  - id: D3
    description: "set_reminders off refused with the skill sentence (no read claimed) while an install is active; the read sentence is unchanged; allowed again after removal"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/set-reminders.test.ts#a received skill is installed, model-text.test.ts#the cause lines of a hold"
        status: pass
    human_judgment: false
  - id: D4
    description: "POST /skills/<id>/retiree: cross-origin 403, visitor sign-in, sender/stranger/unknown/malformed 404, missing or wrong checkbox 422 with the field error and aria-invalid, success closes the install, purges the copy and erases the original message content and wraps, repeats and concurrent posts land on the same page, a stale post on a replaced install lands on the replaced page; the archive is refused"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-hold.test.ts#mark removed"
        status: pass
    human_judgment: false
  - id: D5
    description: "/confirmer/<id> of every variant shows the D144 notice while the owner has an active install, the author line only towards the author of one, and the skill-cause why body on the brief and invitation variants; an account without install keeps the phase-8 page (confirm-page.test.ts unchanged and green)"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-hold.test.ts#confirmation notice, copy-csp.test.ts (row « a held send with an installed skill »), confirm-page.test.ts unchanged"
        status: pass
    human_judgment: true
    rationale: "The wording and the layout at 320 and 768 px in both themes are an owner check (recorded in WINDOWS.md)"

duration: 70min
completed: 2026-12-02
plan_head_before: b946ac4f9714ce3004b3bec405da7a0a8c66ef31
plan_head_after: 2938435d2813c8eb925e35e53cb63cbadc7aaa1b
status: complete
---

# Phase 9 Plan 08: The hold while a skill is installed Summary

**While a received skill may be in a person's Claude, every HopBrief send they ask for (brief, invitation, reply, skill) is held for a web confirmation, with no time limit and no way for the sender to lift it; only the person's own « Marquer comme retirée de mon Claude » (checkbox) or a newer install ends it, and marking removed erases every HopBrief-held copy of the skill text.**

## Performance

- **Duration:** about 70 min
- **Completed:** 2026-12-02
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 1 created, 20 modified (plus WINDOWS.md)

## Accomplishments

- **The hold (T-09-37, T-09-39, T-09-42).** `readTaint` reads the 2 h read window and the active installs in one statement and returns a cause. The fake-clock proof (`skill-hold.test.ts`): Paul installs Léa's skill at t0 and reads nothing; at t0 + 3 h and at t0 + 40 days (new access token each time) `send_message` to Léa, to another contact and to an address (invitation branch), `reply_to_message` and `share_skill` are all held, nothing reaches `message`, and the held `send_message` answer carries the skill reason line, never the read line. A direct `withdrawn_at` write does not lift it; closing the install does.
- **Honest causes (T-09-38, T-09-41).** `SKILL_HOLD_REASON_LINE` replaces the read line when the cause is the skill; `set_reminders` off is refused with the skill sentence. `/confirmer/<id>` shows the D144 notice on all four variants, the author line only when the destination wrote an active install, and the skill-cause body in the « Pourquoi » section of the brief and invitation variants. A brief or invitation held only because of a skill no longer claims a read in its lead.
- **Mark removed (T-09-40) and retention truth (B3).** `POST /skills/<id>/retiree` is same-origin, requires the checkbox server-side (422 with the field error and a summary), and closes the install, purges its sealed copy and erases the original skill message (ciphertext, `purged_at`, `message_key` rows) in one batch. `scanAllTables` and `readAccepted` prove nothing readable remains. The sender's `/envois/<id>` says « n'en garde plus le texte »; the recipient's inbox link still lands on the install's short page.
- **Robust repeats (W4, I3).** The UPDATE carries `removed_at IS NULL AND replaced_at IS NULL`, so a stale post on a replaced install matches nothing and lands on the replaced page; two concurrent posts both answer the same redirect.
- **Suite:** 3359 vitest + 92 node (was 3339 + 92).

## Task Commits

1. **Task 1 RED:** `ff4a615` (test) failing hold, cause and reminders tests
2. **Task 1 GREEN:** `e24dff8` (feat) cause-aware taint read, cause lines, reminders refusal
3. **Task 2 RED:** `e11ee48` (test) failing mark-removed and notice tests (9 failing before the code)
4. **Task 2 GREEN:** `2938435` (feat) mark removed with B3 erasure, the /confirmer notice

**Plan metadata:** the `docs(09-08)` commit that follows this file.

## Existing tests edited (deliberate, listed, none weakened)

| File | Change |
|------|--------|
| `phase9-interfaces.test.ts` | the `readTaint` pin gains `cause` (null, "read") |
| `egress-gate.test.ts` | additive describe « the cause of a hold » |
| `set-reminders.test.ts` | additive describe for the skill refusal |
| `model-text.test.ts` | additive describe for the cause lines (the phase-4 reason asserted byte for byte) |
| `copy-csp.test.ts` (W8) | one `/confirmer/:id` row « a held send with an installed skill » (page policy, no script, no copy button); no new GET route exists in this plan, `/skills/:id/telecharger` stays EXCLUDED from 09-06 |
| `helpers/compromised-model.ts` | the URL allow-list of server-authored text gains the whole page `{base}/notifications` (set_reminders skill refusal, UI-SPEC « Hold cause lines »); no existing URL rule is loosened |

`confirm-page.test.ts`, `send-tracer.test.ts`, `invite-egress.test.ts` are unchanged versus `a1e19a9` (checked with `git diff --quiet`).

## Decisions Made

See `key-decisions` above. The ones that touch later plans: 09-09 calls `skillMessageErasure(..., column: "replaced_at")` in the replacement batch and must keep `replaced_at` equal to the replacing install's `installed_at`; its withdrawal erases the message through its own recall and must leave `markRemoved` as the only closer of `removed_at`. 09-10: `/securite` and the page copy may say that marking removed, and replacement, erase the skill text from HopBrief (the installed copy and the original message), and that the sender's withdrawal keeps only the recipient's copy.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The model-facing sent list rejected rows carrying the new field**
- **Found during:** Task 2 (full suite, 22 failures in list-sent, invite-sent, expiry-everywhere, reply-thread, skill-reads)
- **Issue:** `SentRow.textErased` reached the strict zod row schema of `list_sent`, which dropped every row (« Aucun message envoyé. »)
- **Fix:** `pick()` in `list-sent.ts` leaves the web-only field out
- **Commit:** `2938435`

**2. [Rule 2 - Missing critical functionality] Honest lead and line above the text of a skill-only hold**
- **Found during:** Task 2 (D144 test: no read happened)
- **Issue:** the phase-8 brief and invitation variants say « Votre Claude a lu un message reçu » and « il peut reprendre des éléments d'un message reçu », false when only a skill holds the send; UI-SPEC D144 only swaps the « why » body
- **Fix:** when the owner has an active install and the request records no read source, the lead and the line above the text use a skill-neutral wording; with a read, or without an install, the phase-8 page is untouched. Recorded in WINDOWS.md as a copy addition for the owner
- **Commit:** `2938435`

**3. [Rule 2 - Missing critical functionality] Checkbox error state and the recipient's link after an erase**
- **Found during:** Task 2
- **Issue:** `ChoiceField type="checkbox"` had no error state (P79 needs the field error with `aria-invalid`); and once the original message is erased, `/messages/<id>` of an installed skill answered 404 while the inbox still links to it
- **Fix:** the checkbox variant renders `error` above its row (markup unchanged without an error); `messageGet` answers the install's short page when the message has no content but the owner has an install of it; `SentRow.textErased` makes the sender's page say the text is no longer held instead of a 500
- **Commit:** `2938435`

**4. [Plan wording] `activeInstallAuthors` became `activeInstallNotice`**
- The notice needs the owner's active-install flag AND whether the destination of the held request is an author, in one owner-scoped statement; the destination id is not part of the pending view, so the function takes the pending id. `set_reminders` logs `off_refused_tainted` for both causes (the log enum is closed).

**Total deviations:** 3 auto-fixed, 1 wording. **Impact:** none on the plan's truths; copy additions are listed in WINDOWS.md.

## Authentication Gates

None.

## Issues Encountered

None open. The 3-hour check cannot use the browser session for 40 days (sessions are 7 days), so the 40-day stage runs through tool calls with a freshly connected Claude, as in `reply-always-held.test.ts`.

## Known Stubs

None.

## Threat Flags

None: the new route is a same-origin POST behind the session, in the threat register (T-09-39, T-09-40).

## Verification

- `[VALIDATED: pnpm --filter @relay/server exec vitest run test/skill-hold.test.ts test/egress-gate.test.ts test/set-reminders.test.ts test/model-text.test.ts test/reply-always-held.test.ts test/invite-egress.test.ts test/send-tracer.test.ts test/assume-breach.test.ts]` run green after Task 1, and `test/skill-hold.test.ts test/skill-install.test.ts test/confirm-page.test.ts test/reply-tracer.test.ts test/invite-confirmer.test.ts test/copy-csp.test.ts test/ui-pages.test.ts` after Task 2 (inside the full suite).
- `pnpm -r run test`: 3359 vitest + 92 node, all passing; `pnpm -r run typecheck` clean; `pnpm exec biome check .` 0 errors (4 pre-existing infos).
- Acceptance greps: `"/skills/:id/retiree"` in `app.ts` (1), `Marquer comme retirée de mon Claude` in `skill.tsx` (2), `skill_install` in `egress.ts` (1), `SKILL_HOLD_REASON_LINE` in `model-text.ts`; `git diff --quiet a1e19a9` on `confirm-page`, `send-tracer`, `invite-egress` tests and on `wrangler.jsonc`.
- Nothing deployed; no remote command run.

## Owner-pending

Visual check at 320 and 768 px in both themes of the 422 state, the `/confirmer` notice on the four variants and the sender's erased-text page: WINDOWS.md. WINDOWS #74 (the mark-removed form posting to a missing route) is fixed.

## Next Phase Readiness

09-09 (versions and withdrawal) can reuse `skillMessageErasure` and `markRemoved`'s guard pattern. The deploy gate stands: installs now carry the hold and the mark-removed route exists, but no deploy happens before 09-10.

## Self-Check: PASSED

- Files created and modified exist (`skill-hold.test.ts`, `skill-install.ts`, `skill.tsx`, `egress.ts`).
- Commits `ff4a615`, `e24dff8`, `e11ee48`, `2938435` are ancestors of HEAD.
