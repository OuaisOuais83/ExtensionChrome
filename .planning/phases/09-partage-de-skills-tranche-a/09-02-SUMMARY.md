---
phase: 09-partage-de-skills-tranche-a
plan: 02
subsystem: shared-tools-and-schema
tags: [skills, heuristic-flags, myers-diff, stored-zip, crc32, d1-migration, notification-rebuild, vitest, node-test]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-01: validateSkill, canonicalSkillMarkdown, SKILL_CANON_VERSION 3, the phase-9 log seam, the recorded notification index list"
provides:
  - "packages/shared/src/skill-scan.ts: scanSkill, SKILL_FLAG_CODES, SkillFlag, SkillFlagCode"
  - "packages/shared/src/line-diff.ts: diffLines (Myers, bounded), splitLines, DEFAULT_MAX_EDITS, DiffOp, DiffResult"
  - "packages/shared/src/stored-zip.ts: crc32, dosDateTime, storedZip, StoredZipInput"
  - "apps/server/migrations/0016_skills.sql: skill_install, pending_send.canon_v, notification kind skill_withdrawn, message_skill_idx"
  - "apps/server/test/helpers/zip-reader.ts: independent ZIP reader (own CRC table, own layout constants)"
affects: [09-03, 09-04, 09-05, 09-06, 09-07, 09-08, 09-09, 09-10]

actuals:
  tokens: 24600
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Pure shared modules in erasable TypeScript, run directly by Node type stripping in a node --test script"
    - "A migration that rebuilds a table is proved by replaying its statements on a populated scratch copy and comparing rows, index shapes, UNIQUE, foreign keys and STRICT"
    - "Linear-only patterns for text the author controls: no unbounded prefix before a literal (the first address pattern cost 2.7 s on a 100 KB line without an @)"

key-files:
  created:
    - packages/shared/src/skill-scan.ts
    - packages/shared/src/line-diff.ts
    - packages/shared/src/stored-zip.ts
    - apps/server/migrations/0016_skills.sql
    - apps/server/test/skill-scan.test.ts
    - apps/server/test/line-diff.test.ts
    - apps/server/test/skill-zip.test.ts
    - apps/server/test/helpers/zip-reader.ts
    - apps/server/scripts/skill-zip.test.ts
  modified:
    - packages/shared/src/index.ts
    - apps/server/package.json
    - apps/server/test/phase9-interfaces.test.ts
    - apps/server/test/phase3-interfaces.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/phase8-interfaces.test.ts
    - .planning/WINDOWS.md

key-decisions:
  - "diffLines answers { ok: true, ops, edits } or { ok: false, reason: 'too_many_changes' }; splitLines (one final LF dropped, empty text has no line) is exported from line-diff.ts and is the line list SkillSource and the flags must both use"
  - "Inside one run of edits every deletion precedes the additions, and line numbers are assigned after that reordering (display order for the version section of 09-09)"
  - "A multi-line HTML comment flags every line from its opener to its closer, not only the line carrying the marker, because the lines inside are hidden text with no pattern of their own; a Markdown « [//]: # » definition counts as a comment"
  - "The scan folds a line before matching (lower case, accents removed, typographic apostrophes, format characters removed) so a zero-width character inserted in a formula does not hide it; the line is flagged invisible anyway"
  - "A base64 run is 80 or more characters of the alphabet with at least three distinct characters (so rules of dashes, padding, one repeated letter are not flagged)"
  - "storedZip validates its inputs itself: folder [a-z0-9-]{1,64}, file name plain ASCII without a separator, finite instant; the DOS date is clamped to 1980-01-01 .. 2107-12-31"
  - "skill_install has no foreign key on message_id (the install outlives the message), sender_id ON DELETE SET NULL, recipient ON DELETE CASCADE"

patterns-established:
  - "Drift guard by source: skill-scan.test.ts imports components.tsx with ?raw and compares the FORMAT_CHARACTER literal, then checks every code point against countInvisible"
  - "Migration reader quirk: a query carries the comment lines above it, so tests strip comment lines before recognising a statement by its first words"

requirements-completed: [SKILL-01]

coverage:
  - id: D1
    description: "scanSkill returns one { line, code } per matching line and code, ten closed codes, no verdict, no quoted text, linear cost"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/skill-scan.test.ts (200 tests: positive and negative vectors for every code, output contract, multi-line comments, drift guard over every code point, 20 hostile 100 KB inputs under 200 ms)"
        status: pass
    human_judgment: false
  - id: D2
    description: "diffLines is a correct bounded Myers line diff (ABCABBA/CBABAC in 5 edits, 3 000 lines with one change fast, refusal beyond 2 000 edits)"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/line-diff.test.ts (17 tests, including a 40-round reconstruction property test)"
        status: pass
    human_judgment: false
  - id: D3
    description: "storedZip writes a valid stored archive of one folder and one file, deterministic, accepted by an independent reader, unzip and python3"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/skill-zip.test.ts (16 tests, independent reader with its own CRC table)"
        status: pass
      - kind: integration
        ref: "node --test scripts/skill-zip.test.ts (7 tests: unzip -t, python3 -I -m zipfile -t, unzip -p byte equality, extraction, 100 000-byte and empty files)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Migration 0016 creates skill_install, adds pending_send.canon_v, rebuilds notification with skill_withdrawn keeping every row and index, adds message_skill_idx; applies cleanly locally"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/phase9-interfaces.test.ts (12 new tests including the populated scratch rebuild, mutation-checked)"
        status: pass
      - kind: other
        ref: "pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local (0016 applied, no error)"
        status: pass
    human_judgment: false

duration: 23min
completed: 2026-12-02
plan_head_before: 606ef54d1a74ffad52c9c4bf2c471cf9c8a3beb3
plan_head_after: fd36b6318f7412f1bb0e191b5fea110b6d5dddb1
status: complete
---

# Phase 9 Plan 02: Flags, line diff, stored zip and migration 0016 Summary

**Three dependency-free shared tools (ten-code heuristic flags that never judge, a bounded Myers line diff, a stored .zip writer accepted by unzip and python3) and migration 0016, whose notification rebuild is proved on a populated scratch copy.**

## Performance

- **Duration:** 23 min
- **Started:** 2026-12-02T17:51:03Z
- **Completed:** 2026-12-02T18:14Z
- **Tasks:** 2 (each in RED then GREEN)
- **Files modified:** 17 (9 created, 8 modified including WINDOWS.md)

## Accomplishments

- `scanSkill`: ten closed codes (lien, telechargement, execution, base64, secret, envoi, dissimulation, invisible, commentaire_html, fichier_absent), one flag per (line, code), ordered by line then code order, accent and case tolerant for the French formulas. It returns `{ line, code }` only. Twenty hostile 100 KB inputs scan in 1 to 10 ms (the test bound is 200 ms).
- `diffLines`: common prefix and suffix removed, integer line ids, V-array snapshots only up to the bound; 3 000 lines with one change give 1 del + 1 add; `ABCABBA` to `CBABAC` gives exactly 5 edits; 2 001 edits are refused as `too_many_changes`.
- `storedZip`: exactly `<name>/` then `<name>/SKILL.md`, method 0, no extra field, no comment, no flag, same inputs give the same bytes. Four independent readers agree on the archive: the vitest helper reader, `unzip -t`, `python3 -I -m zipfile -t`, and `unzip -p` returns the exact bytes.
- `0016_skills.sql`: `skill_install` (STRICT, sealed copy all-or-none, never removed and replaced at once, no plaintext column, no name), `pending_send.canon_v` nullable 1/2/3, notification rebuilt with `skill_withdrawn`, `message_skill_idx`.
- W5: the 0016 notification statements are replayed on a scratch copy of the 0010 table holding 22 rows (every kind x every state, plus a shared `ref_id` under two kinds). Rows, the three indexes (named one by SQL, automatic ones by origin and columns), the UNIQUE pair, the foreign keys, the column list and STRICT all compare equal; the CREATE TABLE text differs only by the new kind. Mutation check: dropping the UNIQUE or changing one foreign key action makes the test fail.
- A test proves no migration from 0011 to 0015 touches the notification table, so the 0010 definition is the as-built one.

## Task Commits

1. **Task 1 RED: failing tests for flags, diff and zip** - `8e5b6df` (test)
2. **Task 1 GREEN: flags, diff and zip writer** - `4f4bcb6` (feat)
3. **Task 2 RED: failing tests for 0016 and the moved migration pins** - `002bcee` (test)
4. **Task 2 GREEN: migration 0016** - `fd36b63` (feat)

**Plan metadata:** the `docs(09-02)` commit that follows this file (SUMMARY, STATE, ROADMAP, WINDOWS).

## Files Created/Modified

- `packages/shared/src/skill-scan.ts`, `line-diff.ts`, `stored-zip.ts` - the three pure tools; `index.ts` exports them
- `apps/server/migrations/0016_skills.sql` - the phase migration
- `apps/server/test/skill-scan.test.ts`, `line-diff.test.ts`, `skill-zip.test.ts`, `helpers/zip-reader.ts`, `scripts/skill-zip.test.ts` - proofs
- `apps/server/package.json` - the `test` script runs the new node script test after `copier-script.test.ts`
- `apps/server/test/phase9-interfaces.test.ts` and four older interface tests - see below

## Decisions Made

See `key-decisions`. `SKILL_FLAG_LABELS` is not defined here: 09-03 provides it (the labels are page copy, one per code of `SKILL_FLAG_CODES`).

## Deviations from Plan

### Existing tests edited (deliberate, listed per B1; no security assertion weakened)

| File | Change |
|------|--------|
| `phase4-interfaces.test.ts` | notification kind CHECK string gains `'skill_withdrawn'`; `names[15]` is `0016_skills` and `toHaveLength(16)` (was 15). One comment line added, none rewritten: `git diff --numstat a1e19a9` shows 2 deleted lines, as the plan's criterion requires |
| `phase5-interfaces.test.ts` | CHECK string gains `'skill_withdrawn'`; migration count 15 to 16; `at(-1..-5)` become `at(-1..-6)` (0016 last, 0015, 0014, 0013, 0012, 0011) |
| `phase8-interfaces.test.ts` | the « highest migration » test now reads `at(-1)` = 0016, `at(-2)` = 0015, `at(-3)` = 0014 (renamed accordingly) |
| `phase9-interfaces.test.ts` | the Wave-0 notification test expects the five-kind CHECK (the TypeScript `NotificationKind` union stays at four until 09-09, as B2 says); new describes « migration 0016 » |
| `phase3-interfaces.test.ts` | **[Rule 3 - Blocking, found by the full run, not in the B1 list]** « lists the three phase-3 notification kinds and the fourth of plan 04-09 » compared the kind list with `toEqual` of four names; it now lists the fifth |

### Auto-fixed Issues

**1. [Rule 1 - Bug] First address pattern of the sending flag was quadratic**
- **Found during:** Task 1 (cost tests)
- **Issue:** `[a-z0-9._%+-]+@...` as an unanchored target scanned to the end of the line from every start position: 2.7 s on a 100 KB line of letters, dots or `http` repeated
- **Fix:** the address target is matched from the character before the `@` (`[a-z0-9]@[a-z0-9-]+\.[a-z]`), word-boundary handling moved inside the alternative
- **Verification:** the 20 hostile inputs now run in 1 to 10 ms (measured with Node type stripping); `skill-scan.test.ts` cost group
- **Committed in:** `4f4bcb6`

**2. [Rule 3 - Blocking] Editor tooling rewrote written escapes (U+200B, U+202E, U+2060, U+00AD, U+FEFF, U+00A0, U+2028, U+200D) as raw characters in the new test file**
- **Found during:** Task 1 (RED)
- **Fix:** converted back to `\uXXXX` escapes; `grep` finds no raw BOM in the committed file (carry-over note respected)
- **Committed in:** `8e5b6df`

### Plan wording interpreted

- `diffLines` return shape (`{ ok: true, ops, edits }`) and `scanSkill` multi-line comment behaviour are the plan's silent points; the choices are recorded in `key-decisions`.
- Biome reports 4 infos (template-literal suggestions in `skill-model.test.ts` from 09-01); not caused by this plan, left as is.

**Total deviations:** 1 Rule 1, 2 Rule 3. **Impact on plan:** none on later plans; 09-03 must import `splitLines` for any line numbering it shares with the flags.

## TDD record

Plan type is `execute` (tasks `tdd="true"`); the cycle was followed anyway and not enforced as a plan-level gate.

- **Task 1 RED (`8e5b6df`):** 32 tests failed on `crc32 / dosDateTime / storedZip / diffLines / splitLines is not a function` and `SKILL_FLAG_CODES is not iterable` (collection failure of the scan file); the node script test failed to import. Semantic assessment: the planned behaviour is missing; no syntax, fixture or unrelated fault.
- **Task 1 GREEN (`4f4bcb6`):** 233 vitest tests and 7 node tests pass.
- **Task 2 RED (`002bcee`):** 16 tests failed: the schema assertions of the new describes, the shifted migration pins and the five-kind CHECK strings. Regression guards that pass before and after (no migration between 0010 and 0016 touches notification, the three indexes) are deliberate.
- **Task 2 GREEN (`fd36b63`):** full suite 130 files and 3133 vitest tests, 92 node tests, typecheck and Biome green.
- **Mutation checks of the W5 test:** removing `UNIQUE (kind, ref_id)` and changing the `actor_id` foreign key action each fail it.

## Issues Encountered

None beyond the deviations above. The first full run stopped at the `phase3-interfaces` red (vitest and node tests are chained with `&&`); the node tests were re-run in the second full run (92 pass).

## Authentication Gates

None.

## Known Stubs

None.

## Threat Flags

None. The register is covered: T-09-07 (archive from stored text only, four independent readers, deterministic bytes), T-09-08 (flags are line and code only, canary test on the serialised result), T-09-09 (Myers bounded by `maxEdits`, timing tests), T-09-10 (no name or text column; the no-plaintext dump covers the new tables), T-09-11 (rows, indexes, UNIQUE, foreign keys compared on a populated scratch copy).

## npm legitimacy

No npm library was added (S7): no check was needed. `package.json` changed only in its `test` script.

## Production safety

Nothing deployed and no remote command run. `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc` exits 0. The migration was applied to the local D1 only (`wrangler d1 migrations apply relay-db --local`); the remote apply is recorded owner-pending in `.planning/WINDOWS.md` (kind `unrun-verify`, phase 9) and must happen at the phase-9 deployment, never before 09-08 makes an install hold.

## Verification records

- [VALIDATED: bash -n] on both task verify command lines (the vitest line and the `cd apps/server && node --test` line) and on the Task 2 local migration command.
- `pnpm -r run test` (3133 vitest, 92 node), `pnpm -r run typecheck`, `pnpm exec biome check .` (0 errors, 4 pre-existing infos).

## Next Phase Readiness

- 09-03 can import `scanSkill` and `SKILL_FLAG_CODES` (labels are its own `SKILL_FLAG_LABELS`), and uses `canon_v` 3 on `pending_send` and `message`.
- 09-06 builds the archive with `storedZip({ folder: name, fileName: "SKILL.md", bytes, at })` (I2: `at` from `installed_at`) and reads `skill_install`.
- 09-09 writes the `skill_withdrawn` notification row; B2 (the `notifyKind` enum in `src/log.ts`, the `notificationStatement` branch in `src/notify.ts`) is still to do there, the table already accepts the kind.
- Requirement SKILL-01 stays open: eight plans of the phase still declare it.

## Self-Check: PASSED

- FOUND: packages/shared/src/skill-scan.ts, packages/shared/src/line-diff.ts, packages/shared/src/stored-zip.ts, apps/server/migrations/0016_skills.sql, apps/server/test/skill-scan.test.ts, apps/server/test/line-diff.test.ts, apps/server/test/skill-zip.test.ts, apps/server/test/helpers/zip-reader.ts, apps/server/scripts/skill-zip.test.ts
- FOUND commits: 8e5b6df, 4f4bcb6, 002bcee, fd36b63 (all ancestors of HEAD)
- Acceptance criteria re-run: `export function storedZip` present; `skill-zip.test.ts` in `package.json`; `unzip` in the script (9 occurrences); `CREATE TABLE skill_install`, `skill_withdrawn` (2), `ADD COLUMN canon_v` present; `git diff --numstat a1e19a9 -- phase4-interfaces.test.ts` shows 2 deleted lines; wrangler.jsonc, brief.ts and reply.ts unchanged since a1e19a9
- Plan verification: targeted files, node script test, local migration, full suite, typecheck, Biome all green

---
*Phase: 09-partage-de-skills-tranche-a*
*Completed: 2026-12-02*
