---
phase: 10-confort-des-briefs
plan: 02
subsystem: storage
tags: [d1, migration, sqlite, pending_send-rebuild, send-lists, limits, vitest]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-01 shared model (canon v4, templates, list names) and the phase-10 log seam"
provides:
  - "apps/server/migrations/0017_brief_comfort.sql: send_list, send_list_member, ten option columns on message, message_version_idx, pending_send rebuilt (canon_v 1-4, list_id, supersedes_id, read_once, template, exactly-one target CHECK, pending_send_list_dedupe)"
  - "LIMITS.listsPerUser 20, LIMITS.listMembers 10, LIMITS.versionsPerChain 20"
  - "phase10-interfaces.test.ts: schema proof of 0017 and a populated scratch replay of the pending_send rebuild"
affects: [10-03, 10-04, 10-05, 10-06, 10-07, 10-08, 10-09, 10-10, 10-11, 10-12]

actuals:
  tokens: 12000
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Rebuild statements selected on their leading tokens (CREATE/DROP/ALTER/INSERT INTO pending_send...), never on a mention (I1)"
    - "Scratch replay: 0007 + 0014 + the 0015 and 0016 ALTERs build the as-built table under another name, rows digested before and after the 0017 statements"

key-files:
  created:
    - apps/server/migrations/0017_brief_comfort.sql
  modified:
    - apps/server/src/core/policy/limits.ts
    - apps/server/test/phase10-interfaces.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/phase8-interfaces.test.ts
    - apps/server/test/phase9-interfaces.test.ts
    - apps/server/test/invite-egress.test.ts
    - apps/server/test/egress-gate.test.ts

key-decisions:
  - "pending_send.list_id and supersedes_id carry no foreign key (list_id is checked by its ls_ format only): nothing may reference pending_send, and a held request must survive its list being deleted (the confirmation then refuses it)"
  - "send_list.name_key is checked only as non-empty, not by length: lower-casing can lengthen a string, and the bound lives on name (1 to 60)"
  - "send_list_member_contact_idx added (not in the plan): the cascade from a deleted contact row reads the contact_id side of the key"
  - "No default-valued column of pending_send is read by the existing rows: read_once is NOT NULL DEFAULT 0, so every copied row keeps the behaviour it had"

patterns-established:
  - "Phase pins on the migration list are shifted from the end (at(-k)) and keep the old fact beside the new one"

requirements-completed: []

coverage:
  - id: D1
    description: "0017 applies after 0016 and holds no plaintext column other than send_list.name; lists, members, message options and indexes exist with the CHECKs of G9, G13, G18 and G20"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/phase10-interfaces.test.ts (migration 0017: numbering, send_list tables, option columns), test/no-plaintext.test.ts"
        status: pass
      - kind: other
        ref: "pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local (24 commands executed successfully)"
        status: pass
    human_judgment: false
  - id: D2
    description: "pending_send is rebuilt without losing a row, an index, a foreign key or STRICT; exactly one of recipient, invitee, list; canon_v 1 to 4"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/phase10-interfaces.test.ts (the rebuilt pending_send; the rebuild preserves a populated table)"
        status: pass
    human_judgment: false
  - id: D3
    description: "The caps of lists and versions live in LIMITS and add no send code"
    requirement: BRIEF-02
    verification:
      - kind: unit
        ref: "apps/server/test/egress-gate.test.ts#fixes the owner's caps in one object; test/phase10-interfaces.test.ts (caps of lists and versions)"
        status: pass
    human_judgment: false

duration: 20min
completed: 2026-12-03
plan_head_before: 534004877fbc896f0600a231e360d1c88d0e117f
plan_head_after: 95e934087474d694e780b670ee7dcc8bdd258a7e
commits: 4
status: complete
---

# Phase 10 Plan 02: Migration 0017 and the caps of lists and versions Summary

**One additive migration (lists, ten message option columns, a version index) plus the pending_send rebuild that canon_v 4 and a list target force, replayed on a populated scratch copy, and three new LIMITS keys.**

## Performance

- **Duration:** about 20 min (first commit 00:09Z, last 00:25Z)
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 9 (1 created, 8 modified); production change confined to the migration and `limits.ts`

## Accomplishments

- `0017_brief_comfort.sql` (24 statements): `send_list` (id `ls_` + 22, owner CASCADE, name 1-60, name_key, UNIQUE (owner_id, name_key)) and `send_list_member` (list CASCADE, contact CASCADE, PK (list_id, contact_id)), both STRICT; `message` ADD COLUMN `version_of`, `version_no` (>= 2), `superseded_at`, `read_once`, `template`, `list_send_id` (32 lowercase hex), `action_count` (0-10), `actions_done`, `progress_shared_at`, `progress_updated_at`; `message_version_idx`.
- `pending_send` rebuilt on the 0014 pattern under `PRAGMA defer_foreign_keys`: every 0014 / 0015 / 0016 column and constraint kept, `canon_v IN (1, 2, 3, 4)`, new `list_id`, `supersedes_id`, `read_once`, `template`, the exactly-one CHECK over recipient / invitee / list, the three old indexes under their names plus `pending_send_list_dedupe`. The 0014 substrings the live-table checks read are unchanged.
- Scratch replay (`scratch_ps`): built from 0007 + 0014 + the 0015 and 0016 ALTERs, seven rows (brief, reply, skill, open and confirmed invitations, refused, expired) digested over 19 columns before and after the 0017 statements: identical; indexes, foreign keys (`user_id`, `recipient_id` CASCADE) and STRICT as expected; the new columns hold their defaults on every copied row; canon_v 4 and a list target accepted, canon_v 5 and a double target refused. The statements are selected on their leading tokens (I1), and a test pins the eight selected statements in file order.
- `LIMITS` gains `listsPerUser: 20`, `listMembers: 10` (equal to `distinctRecipientsPerDay`) and `versionsPerChain: 20`; `CAP_NUMBER` and the send codes are unchanged.
- The migration applies on the local D1 at 0016 (`wrangler d1 migrations apply relay-db --local`, 24 commands).

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `phase4-interfaces.test.ts` | `names[16]` is `0017_brief_comfort`, `toHaveLength(17)`, comment names phase 10 |
| `phase5-interfaces.test.ts` | `toHaveLength(17)`, `at(-1)` 0017, the `at(-k)` chain shifted by one |
| `phase8-interfaces.test.ts` | title and chain: `at(-1)` 0017, `at(-2)` 0016, `at(-3)` 0015, `at(-4)` 0014 |
| `phase9-interfaces.test.ts` (numbering) | 0016 is `at(-2)`, 0017 is `at(-1)`, `toHaveLength(17)` |
| `phase9-interfaces.test.ts` (canon_v) | B3: the 0016 ALTER text is asserted from `statementsOf("0016_skills")`, the live table reads `(1, 2, 3, 4)`; accepted `[1, 2, 3, 4]`, rejected `[0, 5, -1]` |
| `invite-egress.test.ts` | live index list gains `pending_send_list_dedupe` (the scratch replay of 0014 there is untouched) |
| `egress-gate.test.ts` | `LIMITS` object gains the three keys |

The grep required by the plan (`0016_skills`, `toHaveLength(16)`, `pending_send` with `sqlite_master`, `canon_v IN`, `TEST_MIGRATIONS`) found no hit beyond the table above (`phase41-interfaces.test.ts` pins a name pattern that accepts 0017; `phase3-interfaces`, `phase5-interfaces` ~372 index text and ~380 inbound foreign keys, `no-plaintext` stayed green without edit). B3 is applied to ~737-742 of phase9; the 0014 scratch replay in `invite-egress.test.ts` (rebuild of the 0007 table) needs no change.

## Task Commits

1. **Task 1 RED:** `b2931b2` (test) - schema and rebuild tests of 0017
2. **Task 1 GREEN:** `70ffadd` (feat) - migration, deliberate edits of the pinning tests
3. **Task 2 RED:** `85a353c` (test) - caps expectations
4. **Task 2 GREEN:** `95e9340` (feat) - LIMITS keys

**Plan metadata:** the `docs(10-02)` commit that follows this file.

## Decisions Made

See `key-decisions`. For the next plans: `pending_send.list_id` has no foreign key (a held list request whose list was deleted is re-resolved at confirmation and refused there); `send_list_member.contact_id` points at the owner's contact row, so a member whose contact ended stays listed and is excluded at send time.

## Deviations from Plan

### Auto-added

**1. [Rule 2 - Missing critical functionality] Index on send_list_member(contact_id)**
- **Found during:** Task 1
- **Issue:** the ON DELETE CASCADE from `contact(id)` reads the child table by `contact_id`, the non-leading column of the primary key; without an index every contact deletion scans every membership.
- **Fix:** `send_list_member_contact_idx` in 0017 (no plaintext, not read by any test as a list).
- **Files modified:** `apps/server/migrations/0017_brief_comfort.sql`
- **Commit:** `70ffadd`

Otherwise none: the plan was executed as written. Dispatch corrections applied: B3 (canon_v accepted `[1, 2, 3, 4]`, rejected `[0, 5, -1]`), I1 (replay filtered on the leading token; `INSERT INTO pending_send` joins CREATE/DROP/ALTER because the copy is an INSERT). B1, B2, B4-B7, W1-W7, I2, I4 concern other plans; W8 is not applicable (no shell script written, no `bash -n` record needed).

## Issues Encountered

None. The first full run happened while the pinning tests were being edited and showed one failure (the canon_v test, then fixed); the final full run is clean.

## Verification

- `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local`: 0017 applied, 24 commands, no ERROR.
- Targeted: `phase10-interfaces`, `phase4`, `phase5`, `phase8`, `phase9`, `phase3-interfaces`, `invite-egress`, `no-plaintext` (8 files, 142 tests) green; `egress-gate`, `limits`, `phase10-interfaces` green.
- Full suite: 142 files, 3663 vitest tests passed (3646 + 17 new) and 92 `node --test` tests passed; `pnpm -r run typecheck` no `error TS`; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance greps: `CREATE TABLE send_list` 2, `canon_v IN (1, 2, 3, 4)` 2, `pending_send_list_dedupe` 2, `listsPerUser: 20` 1, `versionsPerChain: 20` 1; `git diff --quiet 528e646 -- apps/server/migrations/0016_skills.sql apps/server/migrations/0014_pending_send_invitee.sql apps/server/wrangler.jsonc` exits 0.
- Production safety: nothing deployed, no remote command, `wrangler.jsonc` untouched. The remote application of 0017 is an owner step (T-10-09), recorded by 10-12 in WINDOWS.md.

## Known Stubs

None.

## Threat Flags

None. The only clear-text column is `send_list.name` (the owner's own label, T-10-07, already declared); no endpoint, auth path or file access is added.

## User Setup Required

None. The remote migration is deliberately not run (owner step, 10-12).

## Next Phase Readiness

- 10-03 and later plans can write and read `read_once`, `template`, `version_of`, `version_no`, `list_send_id`, `action_count` on `message` and `list_id`, `supersedes_id`, `read_once`, `template`, canon_v 4 on `pending_send`; `LIMITS.listsPerUser`, `listMembers`, `versionsPerChain` exist.
- The local D1 of `apps/server/.wrangler` is at 0017.
- Requirements BRIEF-01 to BRIEF-05 are not marked complete: other plans of the phase declare them and have no SUMMARY yet.

---
*Phase: 10-confort-des-briefs*
*Completed: 2026-12-03*

## Self-Check: PASSED
