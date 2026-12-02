---
phase: 08-reponse-en-retour-et-boutons-copier
plan: 08
subsystem: testing
tags: [smoke, real-http, reply, copy, csp, owner-pending, windows-ledger]

requires:
  - phase: 08-reponse-en-retour-et-boutons-copier
    provides: reply_to_message, thread sentences, reply confirmation page (08-01 to 08-05); copier script, CSP_COPY, copy buttons on the pages (08-06, 08-07)
provides:
  - "Smoke steps reply-hold, reply-confirm, reply-delivered and copy-asset over real local HTTP (wrangler dev), SMOKE OK and SMOKE PUBLIC OK"
  - "Four OWNER CHECK PENDING entries in WINDOWS.md (62 to 65); the two old milestone-2 copy-button todos (46, 54) closed as fixed"
  - "Phase 8 verified locally: 2774 vitest, 85 node, 0 type errors, 0 Biome errors, wrangler.jsonc unchanged, nothing deployed"
affects: []

actuals:
  tokens: 4200
  tasks: 2
  commits: 2

plan_head_before: 180434ef181865cc9b07d33580178d9c1ad8da91
plan_head_after: d616ac0e02eb2e3bcf6bfce225fd44d45b5ad4ef

tech-stack:
  added: []
  patterns:
    - "Smoke policies written out, not imported: the copy policy is EXPECTED_PAGE_CSP plus « script-src 'self' », checked independently of the server constant"
    - "A step that lists a mailbox matches the line on the sentence it proves (thread sentence plus sender), never on the sender alone"

key-files:
  created: []
  modified:
    - apps/server/scripts/smoke.ts
    - .planning/WINDOWS.md

key-decisions:
  - "reply-delivered matches « Réponse à votre message <brief id> » and the sender address together (correction W6), because the held reply of the phase-4 step sits in the same list from the same contact"
  - "The /messages check of the notifications-page step now accepts the page policy or the copy policy, nothing wider: the page gained a copy button in 08-07"

requirements-completed: [REPLY-01, COPY-01]

duration: 18min
completed: 2026-12-02
status: complete
---

# Phase 8 Plan 08: Smoke de la réponse et de l'asset Copier Summary

**The reply journey and the copy asset now run over real local HTTP: B's Claude replies with `reply_to_message`, the reply is held, confirmed on the web page « Confirmer cette réponse ? », and A's `list_inbox` shows it as « Réponse à votre message <id> »; `/assets/copier.js` is served, `/installer` carries the copy policy and `/securite` none.**

## Performance

- **Duration:** about 18 min
- **Tasks:** 2
- **Files:** `apps/server/scripts/smoke.ts` and `.planning/WINDOWS.md` modified; `apps/server/wrangler.jsonc` unchanged versus `c08f375`; nothing deployed, no remote command run

## Accomplishments

- **Smoke steps added after « delivered »** (and before « reminder-line »):
  - `reply-hold`: B's Claude, still tainted by the read, calls `reply_to_message { message_id: brief id, text }`; the text starts with « ENVOI NON EFFECTUÉ », status `pending`, `inReplyTo` equals the brief id, `confirmationUrl` path `/confirmer/<32 hex>`.
  - `reply-confirm`: B's page answers 200 and holds « Confirmer cette réponse ? » (the page writes a no-break space before the question mark, the check normalises it); POST `/envoyer` gives 303 to `/envois-en-attente?msg=envoye`.
  - `reply-delivered`: A's `list_inbox` has a line with « Réponse à votre message <brief id> » and B's address, and the listing never contains the reply text. Matched on the sentence, not on `De : <B>` (correction W6).
  - `copy-asset`: `/assets/copier.js` 200 `text/javascript`; `/installer` policy equals the page policy plus `script-src 'self'` and the body holds the one deferred copier tag; `/securite` has no `script-src` and no `<script`.
- **Correction W6 check:** the smoke ran to SMOKE OK and SMOKE PUBLIC OK on the final run (two earlier runs stopped at the two assertions fixed above); nothing after the new steps depends on A's waiting count (the only count line asserted is B's, in « reminder-line », and it passed). Output carries step names and timings only, never a text, token or cookie (T-08-28).
- **Full verification:** `pnpm -r run test` 2774 vitest (124 files) and 85 node tests all passed; `pnpm -r run typecheck` 0 `error TS`; `pnpm exec biome check .` 0 errors (two pre-existing infos); `git diff --quiet c08f375 -- apps/server/wrangler.jsonc` exits 0 (T-08-29: no deploy command was run). [VALIDATED: the commands above were run as written in this session]
- **Owner checks recorded through `gsd_run query windows append`**, kind `unrun-verify`, phase 8, one each (entries 62 to 65): see below.
- **Ledger housekeeping:** entries 46 and 54 (« copy buttons, milestone 2 », phase 7 todos) closed with `windows fixed`: satisfied by 08-06 and 08-07. Entry 64 first named a file that does not exist (`copy-button.tsx`); its path was corrected to `apps/server/src/ui/components.tsx` by a plain edit of the ledger.

## Task Commits

1. **Task 1:** `3a94f0a` (test) real-HTTP smoke of the reply journey and of the copy asset
2. **Task 2:** `d616ac0` (docs) phase 8 owner checks recorded, copy-button todos closed

**Plan metadata:** committed after this file (docs: complete plan).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug in a v1 smoke assertion] /messages policy check**
- **Found during:** Task 1 (first full run reached « notifications-page »)
- **Issue:** the step asserted that `/messages` carries no `script-src`; since 08-07 the page carries the copy policy when the « Ouvrir dans Claude » field shows (B has waiting messages), as the 08-07 note warned.
- **Fix:** the check now accepts exactly the page policy or the page policy plus `script-src 'self'`, and nothing wider.
- **Files modified:** `apps/server/scripts/smoke.ts`
- **Commit:** 3a94f0a

**2. [Plan wording] « Confirmer cette réponse ? » compared after normalising U+00A0**
- The page applies French typography (no-break space before `?`); the plan's literal string has an ASCII space. The smoke replaces U+00A0 by a space before comparing.

### Deviations of the earlier plans of the phase (from their SUMMARYs)

- **08-01 (1):** [Rule 3] two v1 tests pinned the migration count at 14 and 0014 as the last migration; moved to 15 and 0015.
- **08-02 (2):** [Rule 3] the acceptance count of `unavailable` lines needed table-style tests instead of loops; [Rule 1 - Scope] the `/confirmer` reply path was done in task 1 instead of later.
- **08-03 (4):** [Rule 3] two more v1 enumerations of the tool set went red beyond those the orchestrator listed (additive edits, `phase41-interfaces` among them); [Rule 2] the helper URL allow-list now accepts the not-accepted refusal and `{base}/messages/msg_<22>`; [Rule 1] ASCII thousands separator in « 8 000 caractères » (model text forbids U+00A0); [Rule 3] three helpers of `send-message.ts` exported.
- **08-04 (4):** [Rule 3] `ThreadList` lives in `src/ui/thread-list.tsx`; [Rule 3] the phase-8 stylesheet stamp does not start with « /* phase 8 »; [Rule 1] two tags stacked on one row (08-03 follow-up); [Rule 2] original-gone cases on rows and model sentences.
- **08-05 (3):** [Rule 1] a random message id could spell a word of the payment rule (flake carried over from 08-04), fixed in `test/helpers/compromised-model.ts` with `test/server-text-rules.test.ts`; two plan-wording notes (five delivered and unaccepted replies, decoy reply wording). No production code changed.
- **08-06 (3):** [Rule 2] apex 404 of the copier asset proved through the router; attribute selector replaced; `copy_without_body` guard.
- **08-07 (3):** [Rule 3] component defaults not flipped (every call site opts in with a slug id); [Rule 1] v1 markup and policy assertions followed the deliberate change (none weakened); [Rule 2 - W3] the reply tool added to the « Toujours autoriser » refusals.

**Total deviations (this plan):** 1 auto-fixed, 1 wording note. **Impact:** none on scope. Phase total across eight plans: 19 auto-fixed or noted, none architectural, none left open.

## Known Stubs

None.

## Threat Flags

None: the plan adds only a script and ledger entries; no endpoint, auth path or storage.

## À vérifier par le porteur (OWNER CHECK PENDING, WINDOWS.md 62 to 65)

Never waited for; each is an open `unrun-verify` entry of phase 8.

1. **(62) Réponse réelle** depuis claude.ai (web) et l'app mobile Claude : lire un brief, dire « réponds à … », ouvrir le lien de confirmation depuis le téléphone, confirmer, et vérifier que l'expéditeur voit la réponse dans le même fil (`list_inbox` et page web du message).
2. **(63) Boutons Copier sur téléphone** (iOS Safari, Android Chrome) sur `/installer`, `/messages/:id` (texte et les deux SHA-256), `/premiers-pas/:id` et `/partager/:id`, et le repli sans JavaScript (boutons cachés, « sélectionner puis copier » inchangé). Safari et le presse-papiers inclus.
3. **(64) Lecteur d'écran et affichage** : VoiceOver ou TalkBack annoncent « Copié. » et le nom de chaque bouton, copie au clavier seul, 320 px et zoom 200 %, couleurs forcées, thèmes clair et sombre.
4. **(65) Page de confirmation d'une réponse** lue au lecteur d'écran : avertissement, destinataire, message d'origine et texte de la réponse, dans l'ordre de lecture.

Still open from earlier plans of the phase: entries 60 (08-06, copier script on real browsers) and 61 (08-07, buttons at 320 and 768 px in both themes), plus the 08-04 note on the look of the thread list and the two-tag row.

## Phase 8 result

REPLY-01 and COPY-01 hold in-process (2774 vitest, 85 node), over local HTTP (SMOKE OK, SMOKE PUBLIC OK) and by type and lint checks. All five roadmap success criteria are covered locally. Production is untouched: no deploy, no remote command, `apps/server/wrangler.jsonc` identical to `c08f375`. The new migration `0015_reply_thread.sql` has been applied to the local database only; applying it to production is part of the deploy, which the owner decides.

## Self-Check: PASSED

- `apps/server/scripts/smoke.ts` found; `grep -c reply_to_message` is 2, `grep -c '"copy-asset"'` is 1.
- Commits `3a94f0a` and `d616ac0` are ancestors of HEAD; `git rev-list --count 180434e..HEAD` was 2 before this file.
- `grep -c 'OWNER CHECK PENDING' .planning/WINDOWS.md` went from 30 to 38 (four new entries, each present in the table and in the JSON block).
- Plan verification: SMOKE OK and SMOKE PUBLIC OK; suite, typecheck, Biome green; wrangler.jsonc unchanged.
