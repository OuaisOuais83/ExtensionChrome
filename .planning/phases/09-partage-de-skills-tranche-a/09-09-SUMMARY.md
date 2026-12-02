---
phase: 09-partage-de-skills-tranche-a
plan: 09
subsystem: skill-versions-withdrawal
tags: [skills, versions, line-diff, withdrawal, notification, rewrap, retention, vitest]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-08: skillMessageErasure, markRemoved, readTaint cause skill. 09-06/09-07: installSkill, /skills pages, the sender's skill view. 09-02: migration 0016 (skill_install, skill_withdrawn kind), diffLines"
provides:
  - "apps/server/src/core/skill-install.ts: findPreviousInstall (same recipient, same sender, same validated name, copy still held); installSkill closes the previous install and erases its original message in the install batch"
  - "apps/server/src/ui/components.tsx: SkillDiff (signs, spoken words, two lines of context, folded runs, fallback beyond 2 000 edits); CSS skill-diff, diff-add, diff-del, diff-gap"
  - "apps/server/src/core/skill-withdraw.ts: withdrawSkill (one batch: recall + erase, install withdrawn_at, one skill_withdrawn notification)"
  - "apps/server/src/pages/envois.tsx: GET/POST /envois/:id/retirer (retirerSkillGet, retirerSkillPost), the withdraw action on /envois/:id"
  - "apps/server/src/core/notify.ts + email/notifications.ts: kind skill_withdrawn (statement branch, builder, stuck sweep); log enum"
  - "apps/server/src/vault/rewrap.ts: rewrapInstalls (skill_install wraps under skl_<id>)"
affects: [09-10]

actuals:
  tokens: 28900
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "A version is a new message; its preview diffs against the recipient's own installed copy, and only their install replaces the old one, in the same batch"
    - "The notification is keyed by the message id and written only by the batch that set withdrawn_at at that very instant"
    - "withdrawn_at is the only column a sender's act writes on an install: the hold ends on removed_at or replaced_at only"

key-files:
  created:
    - apps/server/src/core/skill-withdraw.ts
    - apps/server/test/skill-versions.test.ts
    - apps/server/test/skill-withdraw.test.ts
  modified:
    - apps/server/src/core/skill-install.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/core/notify.ts
    - apps/server/src/email/notifications.ts
    - apps/server/src/log.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/app.ts
    - apps/server/src/auth/next-url.ts
    - apps/server/src/ui/components.tsx
    - apps/server/src/vault/rewrap.ts
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/vault.test.ts
    - apps/server/test/log.test.ts
    - apps/server/test/next-url.test.ts
    - apps/server/test/ui-pages.test.ts
    - apps/server/test/copy-csp.test.ts
    - .planning/WINDOWS.md

key-decisions:
  - "findPreviousInstall takes the message id, not the sender id: the sender is read from the message row of that recipient inside the statement, so no caller can ask about another person's messages or installs (T-09-44, T-09-48). Plan wording changed, behaviour as specified"
  - "Replacement: the previous install gets replaced_at equal to the new installed_at, purged copy, and its original message is erased with skillMessageErasure(column replaced_at) in the same batch (B3); the UPDATE acts only while the previous install is neither removed nor replaced and the new install row exists in the batch"
  - "The skill_withdrawn row is keyed by the message id (ref_id) and the statement requires the install's withdrawn_at to equal the batch instant, so only the withdrawing batch leaves a row; the e-mail builder finds the install id by message id and owner"
  - "withdrawSkill works in every open state, even after a read, and past the validity while an install still holds the skill; an install already marked removed or replaced (its message already erased) is 'already_closed'; the sender's act never writes removed_at or replaced_at"
  - "A skill nobody decided yet is withdrawn like a brief: no install, no e-mail, its own confirmation wording and flash (no promise of an e-mail)"
  - "The inbox link of a withdrawn or expired installed skill lands on the install page, so the steps to deactivate it stay one click away"

patterns-established:
  - "SentRow.installActive and SentRow.withdrawable (twin of the WHERE of withdrawSkill); both stay out of list_sent through pick()"

requirements-completed: []

coverage:
  - id: D1
    description: "A new version of an installed skill (same sender, same validated name) shows « Nouvelle version d'une skill installée » with the installed date and a line diff (signs, hidden words, two lines of context, folded runs, fallback beyond 2 000 edits); another sender's same name or another name shows no version section; a removed install is no version; nothing changes for the installed version (no column, same archive bytes, same hold)"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-versions.test.ts#version detection and the diff in the preview"
        status: pass
    human_judgment: true
    rationale: "The look of the diff list at 320 and 768 px in both themes is an owner check (WINDOWS.md)"
  - id: D2
    description: "Installing the new version replaces the previous install in the same batch (replaced_at = new installed_at, copy purged, original message erased with its wraps), the hold stays, /skills and /skills/<old> say « Remplacée » with the link, the old archive is refused and the new one serves the new bytes; a refused v2 and another sender's install leave v1 active; concurrent installs end on one install; a third version replaces only the second"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-versions.test.ts#replacement on install"
        status: pass
    human_judgment: false
  - id: D3
    description: "The sender withdraws a skill from /envois/<id>/retirer (GET confirmation, same-origin POST): in one batch the message is recalled and erased even after a read, the install gets withdrawn_at with its copy kept, one skill_withdrawn e-mail is queued; a brief, a reply, a stranger and the recipient get a 404; a repeat or a concurrent post queues nothing more; an undecided skill is recalled with no install and no e-mail; an expired message with an install holding it can be withdrawn"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-withdraw.test.ts#the confirmation page, #the withdrawal of an installed skill, #withdrawSkill"
        status: pass
    human_judgment: false
  - id: D4
    description: "The e-mail carries the sender's verified address, the day the skill was sent and the absolute link of /skills/<install id> only; a canary name, description and body never appear in subject, text, HTML or logs; the stuck sweep retries it"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-withdraw.test.ts#recalls and erases the message even after a read..., #is retried by the stuck sweep"
        status: pass
    human_judgment: true
    rationale: "The rendering in a real mail client is an owner check (WINDOWS.md)"
  - id: D5
    description: "After a withdrawal the recipient's /skills/<id> shows « Retirée par <e-mail> le <jour> » with the steps and the honest sentence, no download (the archive is a 404), the name from the kept copy and the mark-removed form; the hold stays until they mark it removed; the inbox link lands on the install page"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-withdraw.test.ts#shows the recipient the withdrawn state..."
        status: pass
    human_judgment: false
  - id: D6
    description: "Key rotation rewraps the installed copies under the current key in a conditional in-place UPDATE bound to skl_<id>; after the old key is removed the archive source still opens with the same bytes; copies count in remaining and orphaned; a purged install is left alone"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/vault.test.ts#rewrap of the installed copies"
        status: pass
    human_judgment: false

duration: 40min
completed: 2026-12-02
plan_head_before: 7ffacc7fed845f328b21e240665ffccab06b9680
plan_head_after: ee6119fcc658a34af4ef58a6d688458a40f860b2
status: complete
---

# Phase 9 Plan 09: Versions and withdrawal Summary

**A new version of a skill arrives as a message with a line diff and replaces the old install only when the person installs it (the old install's copy and original message are erased in that same batch); the sender can withdraw a skill at any open stage, the recipient gets a metadata-only e-mail and an honest page, and the hold stays until they mark it removed.**

## Performance

- **Duration:** about 40 min
- **Completed:** 2026-12-02
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 3 created, 19 modified (plus WINDOWS.md)

## Accomplishments

- **Versions (T-09-43, T-09-44).** `findPreviousInstall` opens the recipient's own installs from the same sender (copy present, neither removed nor replaced) and matches the validated name. The preview shows D140 with `SkillDiff` (visible `+` / `−`, spoken « ajoutée » / « retirée », two lines of context, folded runs, « Trop de différences… » above 2 000 edits). Until the person installs, nothing moves: the v1 row is byte-identical, its archive serves the v1 bytes, the hold is unchanged. Another sender's same name never counts.
- **Replacement in the install batch (B3).** `installSkill` adds the replacement statements: the previous install gets `replaced_at` equal to the new `installed_at`, its copy is purged, and `skillMessageErasure(column "replaced_at")` erases the original message and its wraps. A lost race or a foreign id changes nothing; concurrent installs end on one row. `/skills` and `/skills/<old>` say « Remplacée » with the link.
- **Withdrawal (T-09-45, T-09-46, T-09-48).** `withdrawSkill` is one batch with the sender in every WHERE: recall and erase (even after a read, even past the validity while an install holds the skill), `withdrawn_at` on the install (copy kept, `removed_at` and `replaced_at` never written), the arrival e-mail suppressed if still pending, and one `skill_withdrawn` row for the owner of the install. The route has a confirmation page (« Garder la skill » first) and a same-origin POST; a brief or a reply gets the same 404 as a stranger.
- **E-mail (B2, E8).** `skill_withdrawn` joins the log enum, `notificationStatement` (keyed by message id, written only by the batch that set `withdrawn_at` at that instant), `buildMail` and the stuck-sweep kinds. Subject and lines exactly as D146; a canary name, description and body never appear in subject, text, HTML or any log line.
- **Recipient side.** The withdrawn state, the missing download and the kept name come from the 09-06 page; the inbox link of a withdrawn or expired installed skill now lands on the install page instead of a closed-message page. The hold stays on after a withdrawal and lifts only on the person's own « Marquer comme retirée ».
- **Rewrap (T-09-47, I1).** `rewrapInstalls` moves each install's wrap in one conditional in-place UPDATE under the subject `skl_<id>`; counts join `remaining` and `orphaned`; after the old key is removed the archive source opens with the same bytes.
- **Suite:** 3394 vitest + 92 node (was 3359 + 92).

## Task Commits

1. **Task 1 RED:** `db56275` (test) failing version, diff and replacement tests, class set
2. **Task 1 GREEN:** `95f7727` (feat) findPreviousInstall, SkillDiff, replacement in the install batch, sweep rows
3. **Task 2 RED:** `3aee695` (test) failing withdrawal, e-mail and rewrap tests
4. **Task 2 GREEN:** `ee6119f` (feat) withdrawSkill, the route, the e-mail kind, rewrap

**Plan metadata:** the `docs(09-09)` commit that follows this file.

## Existing tests edited (deliberate, listed, none weakened)

| File | Change |
|------|--------|
| `helpers/css-classes.ts` | class set gains skill-diff, diff-add, diff-del, diff-gap |
| `vault.test.ts` | additive describe « rewrap of the installed copies »; one import added |
| `log.test.ts` | additive case for notifyKind skill_withdrawn |
| `next-url.test.ts` | additive describe for `/envois/<id>/retirer` (exact path, 7 fallbacks) |
| `ui-pages.test.ts` | world gains version, replaced, withdrawable and withdrawn members; 4 rows added; the count test says twenty (was sixteen) |
| `copy-csp.test.ts` (W8) | rows for `/messages/:id` (new version, copy policy), `/skills/:id` (replaced), `/envois/:id/retirer` (installed, undecided, unknown), `/envois/:id` (withdrawn, copy policy: the receipt hash keeps its copy button); no new excluded route |

`recall-tracer`, `recall-semantics`, `send-pending-mail`, `notif-log-canary` are unchanged versus `7ffacc7` (checked with `git diff --quiet`) and green; `apps/server/wrangler.jsonc` is untouched.

## Decisions Made

See `key-decisions`. For 09-10: `/securite` and the page copy may say that a withdrawal by the sender erases the message at HopBrief at once, keeps only the recipient's installed copy until they mark it removed, never lifts the hold, and that a replacement erases the previous version's copy and original message.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The model-facing sent list rejected rows carrying the new fields**
- **Found during:** Task 2 (full suite, 22 failures in list-sent, invite-sent, expiry-everywhere, reply-thread)
- **Issue:** `SentRow.installActive` and `SentRow.withdrawable` reached the strict zod row schema of `list_sent`, which dropped every row
- **Fix:** `pick()` in `list-sent.ts` leaves both web-only fields out (same cause and fix as `textErased` in 09-08)
- **Commit:** `ee6119f`

**2. [Rule 2 - Missing critical functionality] The inbox link of a withdrawn installed skill**
- **Found during:** Task 2 (withdrawal journey)
- **Issue:** once the message is recalled (or its 30 days ended), `/messages/<id>` answered a closed-message 404 page that hides the steps to deactivate the skill
- **Fix:** for a skill with an install of the viewer, the recalled and expired views answer the short install page (owner's own install row only)
- **Commit:** `ee6119f`

**3. [Rule 2 - Missing critical functionality] No promise of an e-mail that is not sent**
- **Found during:** Task 2 (D145 words)
- **Issue:** D145's confirmation body and flash say « Un e-mail prévient votre contact », false for a skill nobody installed (no install, no e-mail)
- **Fix:** an undecided skill has its own body, flash (`retiree-non-installee`) and section wording; recorded in WINDOWS.md as a copy addition for the owner
- **Commit:** `ee6119f`

**4. [Plan wording] `findPreviousInstall` takes `messageId`, the notification is keyed by the message id, route handlers are named `retirerSkillGet/Post`**
- The sender is read inside the statement from the recipient's own message row (T-09-44, T-09-48); the notification `ref_id` is the message id (precedent: message_received) so the row can be written before the install id is known; `retirerGet/Post` already existed for `/appareils/:grantId/retirer`. B2's `src/notify.ts` is `src/core/notify.ts`.

**Total deviations:** 3 auto-fixed, 1 wording. **Impact:** none on the plan's truths; copy additions are listed in WINDOWS.md.

## Authentication Gates

None.

## Issues Encountered

None open. The read-window cause precedes the skill cause in `readTaint`, so the withdrawal-after-a-read test asserts `tainted` and a separate test (no read) asserts `cause` skill.

## Known Stubs

None.

## Threat Flags

None: the new route is a same-origin POST behind the session, with the sender in the statement, in the threat register (T-09-45 to T-09-48).

## Verification

- `[VALIDATED: pnpm --filter @relay/server exec vitest run test/skill-versions.test.ts test/skill-install.test.ts test/skill-hold.test.ts test/line-diff.test.ts test/design-invariants.test.ts test/ui-pages.test.ts]` run green after Task 1 (with `test/copy-csp.test.ts`).
- `[VALIDATED: pnpm --filter @relay/server exec vitest run test/skill-withdraw.test.ts test/vault.test.ts test/recall-tracer.test.ts test/recall-semantics.test.ts test/envois-pages.test.ts test/notif-log-canary.test.ts test/send-pending-mail.test.ts test/ui-pages.test.ts test/copy-csp.test.ts]` run green after Task 2 (the targeted files, then the full suite).
- `[VALIDATED: pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .]`: 3394 vitest + 92 node, all passing; typecheck clean; Biome 0 errors (4 pre-existing infos).
- Acceptance greps: `diffLines(` in `message.tsx` (1), `Nouvelle version d'une skill installée` in `message.tsx` (1), `replaced_at` in `skill-install.ts` (15), `export async function withdrawSkill` (1), `skill_withdrawn` in `core/notify.ts` (4), `skill_install` in `rewrap.ts` (3), `"/envois/:id/retirer"` in `app.ts` (2).
- Nothing deployed; no remote command run; `wrangler.jsonc` untouched.

## Owner-pending

Visual check at 320 and 768 px in both themes of the version section and diff list, the replaced state, the withdrawal confirmation (installed and undecided), the sender's withdrawable and withdrawn pages, and the rendering of the `skill_withdrawn` e-mail in a real client: WINDOWS.md. The copy additions listed there need the owner's wording review.

## Next Phase Readiness

09-10 (`/securite`, installer guidance, closing the phase) can state the retention truth above. The deploy gate stands: no deploy happens before 09-10.

## Self-Check: PASSED

- Files created and modified exist (`skill-withdraw.ts`, `skill-versions.test.ts`, `skill-withdraw.test.ts`, `skill-install.ts`, `rewrap.ts`).
- Commits `db56275`, `95f7727`, `3aee695`, `ee6119f` are ancestors of HEAD.
