---
phase: 09-partage-de-skills-tranche-a
plan: 06
subsystem: skill-install
tags: [skills, recipient-preview, atomic-install, sealed-copy, stored-zip, import-guide, vitest]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-05: the web deposit and the helpers (postMultipart). 09-04: SkillSource, SkillFlags, SkillManifest, the sender confirmation. 09-03: MessageContent kind skill, readAccepted dispatch, decideMessage closed to canon_v 3. 09-02: migration 0016 (skill_install), storedZip, scanSkill, dosDateTime. 09-01: validateSkill, the log seam (skill_install, skill_zip, route templates)"
provides:
  - "apps/server/src/core/skill-install.ts: installSkill (one batch), getInstall, getInstallByMessage, openInstalledCopy (re-hashed), installSubject, INSTALL_ID_PATTERN"
  - "apps/server/src/pages/message.tsx: the D138 preview of a delivered skill, the P84 short page, POST /messages/:id/installer"
  - "apps/server/src/pages/skill.tsx: GET /skills/:id (D139, four states), GET /skills/:id/telecharger (P78)"
  - "markTransmitted gate: a skill message is handed over only while the caller holds an active install of it (B3)"
affects: [09-07, 09-08, 09-09, 09-10]

actuals:
  tokens: 26000
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "INSERT first, then UPDATE: the install row is inserted only while the message is a delivered valid skill with no install; the message is accepted only when that very install id exists. Both statements share their conditions in one D1 batch, so a skill is never accepted without its install row and the loser of a race matches neither"
    - "The installed copy is sealed under its own Vault subject skl_<install id> and re-hashed (SHA-256 and size) at every opening; the archive and the page are built from it, never from the message"
    - "A page that must not be an oracle answers one 404 for the sender, a stranger, an unknown id and a malformed id (bodies compared in the test)"

key-files:
  created:
    - apps/server/src/core/skill-install.ts
    - apps/server/src/pages/skill.tsx
    - apps/server/test/skill-install.test.ts
  modified:
    - apps/server/src/core/messages.ts
    - apps/server/src/pages/message.tsx
    - apps/server/src/app.ts
    - apps/server/src/auth/next-url.ts
    - apps/server/test/helpers/phase9.ts
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/ui-pages.test.ts
    - apps/server/test/next-url.test.ts
    - .planning/WINDOWS.md

key-decisions:
  - "The Vault subject of an installed copy is the literal string skl_ followed by the whole install id (so skl_sk_<22 characters>), exported as installSubject(); 09-09's rewrap of installed copies must use that function"
  - "The install batch inserts the skill_install row first and accepts the message second (the plan said the reverse): the message can then never be accepted without an install row, and the loser of a concurrent submit matches neither statement (NOT EXISTS on the install of the message) and is answered « déjà traité » (I3), with a catch that re-classifies an unexpected write error instead of a 500"
  - "B3: markTransmitted gets AND (canon_v <> 3 OR an active skill_install of this message and caller, removed_at and replaced_at NULL). The gate lives in the one function every reading path calls, so 09-07's open_message cannot read a skill that is not actively installed. The tool itself still fails closed on skill content until 09-07"
  - "GET /messages/<accepted skill> is the short P84 page whatever the read state; with no install row it is the « plus disponible » page. /messages/:id/original.md answers the same 404 as for a stranger when the message is a skill"
  - "The archive stamp is dosDateTime(installed_at) only (I2): two downloads and the two entries are byte-identical, and the message creation time plays no part"
  - "A purged copy shows the name « nom effacé » (the name exists only inside the copy). A replaced install links to its successor found as the same sender's install made at the very instant of the replacement (replaced_at = installed_at, one batch, one clock): 09-09 must write both with the same now"
  - "The mark-removed form is rendered on /skills/:id (installed and withdrawn states) as the plan asks; its checkbox is name retiree, value oui, posted to /skills/<id>/retiree, a route 09-08 creates (404 until then, covered by the no-deploy rule of the phase, recorded in WINDOWS.md)"

patterns-established:
  - "deliveredSkill, installOnWeb, installedSkillPair, installOf (test/helpers/phase9.ts): a skill through the real path, share_skill then the web confirmation then the web install"

requirements-completed: []

coverage:
  - id: D1
    description: "The D138 preview of /messages/:id for a delivered skill: verified sender and contact date, the name as untrusted inline text, the description as an untrusted block, the warn Alert, the hold info, Signalements (n) with « ne garantit rien », the manifest with the SHA-256 the sender confirmed and « pas signée par l'expéditeur », the numbered raw text with invisible characters marked and no Markdown, HTML or link, « Refuser cette skill » before « Installer cette skill », one primary button, the copier policy for the one copy button; written nothing when shown"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-install.test.ts (preview)"
        status: pass
    human_judgment: true
  - id: D2
    description: "POST /messages/:id/installer: accepts the message and inserts one install row with the sealed exact text in one batch, 303 to /skills/<id>?msg=installee, log skill_install installed (closed enum); a double submit, three simultaneous submits, a stranger, the sender, an expired, refused or recalled message, a brief and a cross-origin or visitor post change nothing; the generic accept stays closed to a skill; after the install /messages/:id is the short P84 page and original.md is a 404"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-install.test.ts (install)"
        status: pass
    human_judgment: false
  - id: D3
    description: "B3 gate: markTransmitted hands a skill over only to its recipient while an install of that message is neither removed nor replaced; brief and reply marks unchanged"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-install.test.ts (the gate on the reading of an installed skill)"
        status: pass
    human_judgment: false
  - id: D4
    description: "GET /skills/:id: fixed heading, name and sender and date, the import guide whose heading number equals the rendered step count, the download button, the phone note, the import-refused details, the Claude Code sentence, the hold section, the mark-removed form, the manifest with its copy button, the source in a closed Details; the four states rendered from the row; one 404 page for the sender, a stranger, an unknown and a malformed id; a visitor is sent to sign in"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-install.test.ts (installed page), ui-pages.test.ts (phase 9 pages, 13 states), copy-csp.test.ts (rows for /skills/:id and /messages/:id skill states)"
        status: pass
    human_judgment: true
  - id: D5
    description: "GET /skills/:id/telecharger: a stored .zip holding <name>/ and <name>/SKILL.md whose bytes are the reviewed text and hash to the manifest SHA-256, with the P78 headers; byte-identical across downloads and stamped from the install instant; still served after the message expired and was purged; 404 page for another user, a visitor, a malformed or unknown id and a removed, replaced or withdrawn install; log skill_zip served or refused"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-install.test.ts (archive)"
        status: pass
    human_judgment: false

duration: 50min
completed: 2026-12-02
plan_head_before: 555f9b57df248e0801f2a2d9e54c6d7e336bd4c0
plan_head_after: 6e9cb0c38565d4655376b7609251606142c04019
status: complete
---

# Phase 9 Plan 06: The recipient's preview, atomic install and archive Summary

**A recipient examines a delivered skill on the web with its whole raw text in front of him, installs it in one atomic act that writes a sealed copy of the exact reviewed text, and downloads a server-built stored .zip from that copy with a guide that counts its own steps.**

## Performance

- **Duration:** about 50 min
- **Completed:** 2026-12-02
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 3 created, 8 modified (plus WINDOWS.md)

## Accomplishments

- **Preview (D138, P74).** `/messages/:id` of a delivered skill is a focus-shell page: identity card, name as `UntrustedInline`, description as an `UntrustedBlock`, the warn and hold alerts, `SkillFlags`, `SkillManifest` (SHA-256 with the one copy button, so `CSP_COPY` and the one copier script), `SkillSource` (escaped numbered lines, `[U+200B]` markers, no Markdown, HTML or link), the decision line, « Refuser cette skill » then « Installer cette skill ». The text is opened, proven against the receipt hash, and re-validated; anything off is the corrupted page. GET writes nothing.
- **Install (P75, S10).** `installSkill`: insert of the `skill_install` row (own wrap, subject `skl_<id>`) then acceptance of the message, one batch, recipient and state in the WHERE. The generic accept is still closed to a skill. A double submit and three simultaneous submits give one row and « déjà traité ».
- **Short page (P84)** after install; the generic `original.md` is a 404 for a skill.
- **Installed page (D139, P77)** with four states from the row columns, the counted five-step guide (heading number equals the `li` count, tested), notes, hold section, mark-removed form, manifest and source in a closed `Details`.
- **Archive (P78).** `storedZip` over the opened and re-hashed installed copy; headers exactly as the plan; byte-identical downloads; works at message expiry plus 31 days.
- **B3.** `markTransmitted` requires an active install for a skill.
- **Tests.** +51 vitest tests (3216 to 3267), node 92 unchanged.

## Task Commits

1. **Task 1 RED:** `5633e28` (test) preview, install batch, race, closed states, read-mark gate, `deliveredSkill`
2. **Task 1 GREEN:** `ef95d2f` (feat) core install, preview page, installer route, B3 gate, next-url entry
3. **Task 2 RED:** `2b0f377` (test) installed page, archive, copy-csp rows and exclusion, sweep rows
4. **Task 2 GREEN:** `6e9cb0c` (feat) `/skills/:id`, `/skills/:id/telecharger`

**Plan metadata:** the `docs(09-06)` commit that follows this file.

## Decisions Made

See `key-decisions`. For the next plans: `installSubject()` is the subject (09-09 rewrap); `replaced_at` must equal the successor's `installed_at` (09-09); the mark-removed checkbox is `retiree` = `oui` posted to `/skills/<id>/retiree` (09-08); `openInstalledCopy` and `getInstall` are the readers (09-07 `/skills`, 09-09 diff); `stateOf` order in `pages/skill.tsx` is removed, replaced, withdrawn, installed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] `/messages/:id/original.md` would have served an installed skill**
- **Found during:** Task 1 (after install the message is `accepted`; the generic file route reads `accepted` messages)
- **Issue:** the file download of the generic reading would have returned the skill text, a second way to read it outside the install page (S10, T-09-26).
- **Fix:** the route answers the stranger's 404 when `meta.isSkill`; tested.
- **Files modified:** `apps/server/src/pages/message.tsx`
- **Committed in:** `ef95d2f`

**2. [Rule 2 - Missing critical functionality] The sign-in return path of the installed page**
- **Found during:** Task 2 (a visitor redirected to sign in from `/skills/<id>` would have landed on `/installer`)
- **Fix:** `skills/sk_<22>$` added to the `safeNext` allow-list (exact path, no sub-page, no query), with additive cases in `next-url.test.ts`. 09-07 adds `/skills` the same way.
- **Files modified:** `apps/server/src/auth/next-url.ts`, `apps/server/test/next-url.test.ts`
- **Committed in:** `ef95d2f`

**3. [Rule 2 - Missing critical functionality] B3 gate placed in `markTransmitted`**
- **Fix:** see key-decisions. `open_message` still fails closed on skill content in this plan; 09-07 opens it through this gate.
- **Committed in:** `ef95d2f`

### Plan wording interpreted

- **Statement order of the install batch:** INSERT then UPDATE (the plan lists UPDATE then INSERT-when-matched). Same conditions, stronger guarantee; both outcomes tested.
- **`listInstalls`** appears in the plan's artifact list but is a task of 09-07; not built here.
- **Mark-removed form** rendered as asked, inert until 09-08 (WINDOWS.md deviation entry).
- **RefusedPage** for a skill reads « Skill refusée » / « Vous avez refusé cette skill. Elle reste fermée : elle ne peut plus être installée. » (not in the UI-SPEC; added so the recipient page of a refused skill does not say « message »).
- **Existing tests edited (deliberate, none weakened):** `copy-csp.test.ts` (world gains skill fixtures, `COPY_ROUTES` + `/skills/:id`, rows, `EXCLUDED` entry for `/skills/:id/telecharger` with its headers asserted in `skill-install.test.ts`), `ui-pages.test.ts` (phase 9 sweep 7 to 13 states, the count assertion updated, `csp` pass-through), `next-url.test.ts` (additive), `test/helpers/phase9.ts` (new helpers, `readerPair` import). `message-page.test.ts`, `inbox.test.ts`, `recv03-guard.test.ts` unchanged and green.

**Total deviations:** 3 Rule 2. **Impact on plan:** none on later plans except the notes above.

## TDD record

- **Task 1 RED (`5633e28`):** the whole file failed to load (module `skill-install.ts` absent); semantic assessment: the missing core and route only.
- **Task 1 GREEN (`ef95d2f`):** 24 of 25 passed first run, the 25th was my wrong expectation (a visitor is redirected 302 by `requireUser`, not 303); fixed in the test, 25 of 25; message-page, inbox, recv03 green; full suite green, typecheck, Biome.
- **Task 2 RED (`2b0f377`):** 10 failures, all the missing routes (installed-page suite skipped by its failing `beforeAll`, archive suite, copy-csp route coverage, sweep).
- **Task 2 GREEN (`6e9cb0c`):** 111 of 111 across the five targeted files first run; full suite 3267 vitest + 92 node, typecheck 0 `error TS`, Biome 0 errors.

## Issues Encountered

None blocking.

## Authentication Gates

None.

## Known Stubs

- The mark-removed form posts to a route that does not exist before 09-08 (not a data stub: an action stub, listed under deviations, recorded in WINDOWS.md). WINDOWS #67 stays open: the sender pages (`/envois`, `/envois/:id`, `/envois-en-attente` tags) are 09-07; the recipient preview and installed pages of this plan no longer use the brief wording.

## Threat Flags

None beyond the register. T-09-26 (escaped list, no Markdown/HTML/link, tested with a script tag and a Markdown link), T-09-27 (invisible markers, flags, raw display), T-09-28 (archive from the sealed, re-hashed copy, bytes and hash equality tested), T-09-29 (recipient in every WHERE, one batch, generic accept closed, B3 gate), T-09-30 (owner in every WHERE, one 404), T-09-31 (cookie session, same-origin POST, no tool).

## npm legitimacy

No npm library was added or changed.

## Production safety

Nothing deployed and no remote command run. `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc` exits 0. Installs without the hold now exist locally between this plan and 09-08: no deploy before the phase ends.

## Owner-pending checks

- Visual pass of the preview, the short page and `/skills/:id` (installed, withdrawn, marked removed) at 320 and 768 px in both themes, and a real import of the downloaded .zip in claude.ai on a real account (labels may have changed): owner-pending, recorded in `.planning/WINDOWS.md` (unrun-verify, `pages/skill.tsx`), to be repeated in the 09-10 manual pass.

## Verification records

- [VALIDATED: bash -n] on the verify lines of the plan (Task 1 vitest line, Task 2 vitest line, `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .`).
- Targeted: `vitest run test/skill-install.test.ts test/message-page.test.ts test/inbox.test.ts test/recv03-guard.test.ts` (102 passed); `test/skill-install.test.ts test/skill-zip.test.ts test/ui-pages.test.ts test/copy-csp.test.ts test/design-invariants.test.ts` (111 passed).
- `pnpm -r run test` (134 files, 3267 tests, then node 92 pass), `pnpm -r run typecheck` (0 `error TS`), `pnpm exec biome check .` (0 errors, 4 pre-existing infos).
- Acceptance: `export async function installSkill` (1), `"/messages/:id/installer"` in app.ts (1), `Examiner cette skill avant de l'installer` in message.tsx (1), `storedZip(` in skill.tsx (1), `application/zip` in skill.tsx (1), `"/skills/:id"` in copy-csp.test.ts (4).

## Next Phase Readiness

- 09-07 builds `/skills` and `listInstalls` on `getInstall`'s row shape and `openInstalledCopy`; opens `open_message` on an installed skill through the B3-gated `markTransmitted` and replaces the brief wording of the sender pages (closing WINDOWS #67); adds `/skills` to the next allow-list.
- 09-08 creates `POST /skills/:id/retiree` (checkbox `retiree` = `oui`), the cause-aware taint read, and B3's erase-on-removal of the message content in the same batch.
- 09-09 uses `installSubject()` for rewrap and writes `replaced_at` equal to the successor's `installed_at`.
- Requirement SKILL-01 stays open: four plans of the phase still declare it.

## Self-Check: PASSED

- FOUND: apps/server/src/core/skill-install.ts, apps/server/src/pages/skill.tsx, apps/server/test/skill-install.test.ts
- FOUND commits: 5633e28, ef95d2f, 2b0f377, 6e9cb0c (all ancestors of HEAD)
- Plan verification: targeted files, full suite, node tests, typecheck, Biome all green

---
*Phase: 09-partage-de-skills-tranche-a*
*Completed: 2026-12-02*
