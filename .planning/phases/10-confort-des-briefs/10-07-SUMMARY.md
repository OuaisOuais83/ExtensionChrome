---
phase: 10-confort-des-briefs
plan: 07
subsystem: brief-versions
tags: [versions, latestOpenClause, erasure, line-diff, open_message, list_inbox, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-06 latestOpenClause, prepareVersion, send_brief_version, version columns; 10-02 superseded_at, message_version_idx; 10-05 consumeReadOnce (read-once briefs are never in a chain)"
provides:
  - "core/version-clause.ts: latestOpenClause, newerVersionSelect, previousVersionSelect (SQL with no import; version.ts re-exports latestOpenClause)"
  - "latestOpenClause applied in markTransmitted (the gate of every read), the accept statement of decideMessage, list_inbox, the inbox CASE and AWAITING_DECISION (web section and phase 04.1 reminder count)"
  - "decideMessage: accept then eraseEarlierVersionsStatements in one db.batch (earlier versions lose ciphertext, key wraps, get purged_at and superseded_at, only when that very statement accepted the row)"
  - "RecipientView kind superseded, MessageMeta versionNo / previousCreatedAt / previousVersionNo / supersededAt / newerVersionId / newerVersionNo; InboxTag superseded; SentRow versionNo / versionPreviousId / supersededAt / supersededByNo"
  - "open_message: the superseded answer (outcome superseded, no taint, no read) and the version header line; list_inbox rows of a version; list_sent sentences"
  - "recipient pages: decision page of a version (line diff), superseded notice, Version remplacee page, reading page version fact; sender pages: Version n / Remplacee tags and facts"
affects: [10-08, 10-10, 10-11, 10-12]

actuals:
  tokens: 24100
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Import-free SQL module for a rule that a module-load-time constant (AWAITING_DECISION) needs, so no import cycle depends on load order"
    - "One accept batch: conditional UPDATE followed by statements conditioned on that UPDATE's effect (accepted_at = now)"

key-files:
  created:
    - apps/server/src/core/version-clause.ts
    - apps/server/test/version-reads.test.ts
  modified:
    - apps/server/src/core/messages.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/core/version.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/mcp/tools/list-inbox.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/messages.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/model-text.test.ts

key-decisions:
  - "latestOpenClause is defined in core/version-clause.ts and re-exported by version.ts: messages.ts builds AWAITING_DECISION from it when the module loads, and version.ts imports messages.ts, so a definition in version.ts would depend on the order modules load in"
  - "decideMessage always batches the accept with the two erasure statements (no-ops for a plain brief) instead of testing chain membership first: one statement shape, no read-then-write window"
  - "The superseded answer of open_message is a normal (non-error) text with outcome superseded and is given for an erased earlier version and for a delivered or accepted one while a newer one is open, before the taint and before any read"
  - "An earlier version is tagged Remplacee in the recipient's inbox as soon as a newer one is open, so it is never listed as awaiting a decision; a recalled newer one gives it back (the tag follows the clause)"
  - "The previous text of a diff is opened only for an earlier open version of the same sender and recipient that still has its text, is within its validity and proves its receipt hash (previousCanonicalForRecipient)"
  - "Recall of an earlier version whose text an acceptance erased is refused (superseded_at IS NULL in the recall WHERE, recallable false): nothing is left to take back and its state keeps telling what the recipient did"

patterns-established:
  - "newerVersionSelect / previousVersionSelect: scalar subqueries by alias, the same chain reading for the recipient pages, the sender pages and the tool texts"

requirements-completed: []

coverage:
  - id: D1
    description: "Claude reads only the latest version: markTransmitted, list_inbox, open_message (superseded answer, no taint) and the accept statement apply latestOpenClause; a refused, recalled or lapsed newer version gives the earlier one back"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/version-reads.test.ts#reads"
        status: pass
      - kind: integration
        ref: "apps/server/test/version-reads.test.ts#fallback"
        status: pass
    human_judgment: false
  - id: D2
    description: "Accepting a version erases every earlier version of the chain (ciphertext, key wraps, dated) in the same batch, only for the recipient's own acceptance; a chain of three; a plain brief erases nothing; the sender cannot recall an erased version"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/version-reads.test.ts#accept"
        status: pass
    human_judgment: false
  - id: D3
    description: "AWAITING_DECISION, the web inbox and the reminder count carry only the latest version; the earlier one is listed as Remplacee among the treated"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/version-reads.test.ts#count"
        status: pass
    human_judgment: false
  - id: D4
    description: "Recipient and sender pages of a version: line diff before the decision (previous opened only for the same sender and recipient), notice for a superseded one, Version remplacee page, reading page facts and erasure sentence, sender tags and facts, list_sent sentences, no oracle for a stranger"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/version-reads.test.ts#pages"
        status: pass
      - kind: integration
        ref: "apps/server/test/copy-csp.test.ts#holds the triple equivalence on every state of every covered route"
        status: pass
    human_judgment: false
  - id: D5
    description: "Visual and wording approval of the version pages at 320 px and on desktop"
    requirement: BRIEF-01
    verification: []
    human_judgment: true
    rationale: "Owner-only visual approval (recorded as OWNER CHECK PENDING in .planning/WINDOWS.md)"

duration: 21min
completed: 2026-12-03
plan_head_before: b2d9ee3ba77c8d73dc926922d84a72f7c07c5d2a
plan_head_after: 1947ef991e67a20db2f651d6a453ac0543da45d8
commits: 4
status: complete
---

# Phase 10 Plan 07: Versions of a brief, recipient side Summary

**From the moment a newer version of a brief is open, Paul's Claude can only ever read the latest one (one SQL rule in the read gate, the list, the accept statement and the counters), accepting a version erases the text and the keys of every earlier one in the same batch, and both people's pages show the chain for what it is.**

## Performance

- **Duration:** about 21 min (first commit 02:01Z, last 02:18Z)
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 14 (2 created, 12 modified)

## Accomplishments

- `core/version-clause.ts` (no import): `latestOpenClause`, `newerVersionSelect`, `previousVersionSelect`. `latestOpenClause` is now in the WHERE of `markTransmitted` (the gate every read passes), of the accept statement, of `list_inbox`, of `AWAITING_DECISION` (so the « À décider » section and the 04.1 reminder count) and, negated, of the inbox CASE (tag `superseded`).
- `decideMessage` accepts in one `db.batch`: the conditional accept, then `eraseEarlierVersionsStatements` (ciphertext NULL, `purged_at`, `superseded_at`, key wraps deleted), both conditioned on the very row having been accepted by this batch (`accepted_at = now`, the recipient in every WHERE). A chain of three erases versions 1 and 2 together; version 2 cannot be accepted while version 3 is open; a refused or recalled newer version gives the earlier one back to reading and to acceptance.
- `open_message` answers « Une version plus récente de ce message existe : {base}/messages/{id} » (outcome `superseded`, no taint written, no read mark) for an erased earlier version and for one a newer open version replaces; an accepted version carries the header line « Version {n} de ce brief ; elle remplace la version reçue le {jour}. ». `list_inbox` rows of a version say « Version {n} : remplace la version reçue le {jour}. »; `list_sent` rows say « Version {n}. » and « Remplacée par une version acceptée. ».
- Recipient pages: decision page of a version (h1, lead, « Ce qui change » `SkillDiff` of the previous text against the new one, or the « n'est plus disponible » sentence, info Alert, refuse before accept); a superseded earlier version shows the D156 notice with the link and no accept form; an erased one shows the « Version remplacée » page with the day, the number and the link; the reading page of an accepted version carries the « Version » fact and the erasure sentence; `/messages` rows carry « Remplacée » and « Version n ».
- Sender pages: `/envois` rows « Version n » / « Remplacée »; `/envois/<id>` shows the version fact with « Version précédente », and an erased earlier version « Texte effacé le {jour} : votre contact a accepté la version {n}. » with no text and no recall.

## Task Commits

1. **Task 1 RED:** `0f060b3` (test)
2. **Task 1 GREEN:** `70eda7c` (feat)
3. **Task 2 RED:** `8a73484` (test)
4. **Task 2 GREEN:** `1947ef9` (feat)

**Plan metadata:** the `docs(10-07)` commit that follows this file.

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `apps/server/test/copy-csp.test.ts` | new world (two version chains) and five rows: version decision page, superseded earlier version, erased earlier version, accepted version (`/messages/:id`), erased earlier version (`/envois/:id`); none removed |
| `apps/server/test/model-text.test.ts` | additive describe « version read texts » |

Byte-identical to `528e646` and green: `open-message.test.ts`, `list-inbox.test.ts`, `message-page.test.ts`, `envois-pages.test.ts`, `list-sent.test.ts`, `helpers/css-classes.ts`. The grep for `toolOutcome: "not_found"` assertions found none that a chain could turn into `superseded`. `apps/server/wrangler.jsonc` untouched.

## Decisions Made

See `key-decisions`. Orchestrator carry-over: `latestOpenClause` reused everywhere (five readers plus the inbox CASE); version erasure is complete (ciphertext, key wraps, dated, only on the recipient's own acceptance, nothing erased by a sender who sends a version) and honest on both pages.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Import cycle risk: `latestOpenClause` moved to an import-free module**
- **Found during:** Task 1 (design)
- **Issue:** `messages.ts` builds `AWAITING_DECISION` from `latestOpenClause` when the module loads, while `version.ts` (where 10-06 defined it) imports `messages.ts`; if `version.ts` loads first the constant would be built from a function not yet defined.
- **Fix:** the SQL fragments live in `core/version-clause.ts`; `version.ts` re-exports `latestOpenClause` (every existing importer, including `send-message.ts`, is unchanged).
- **Files modified:** `apps/server/src/core/version-clause.ts`, `apps/server/src/core/version.ts`
- **Commit:** `70eda7c`

**2. [Rule 2 - Missing critical functionality] Recall of an erased earlier version**
- **Found during:** Task 1
- **Issue:** the sender could still « recall » an earlier version accepted and then erased by the newer one (state accepted, unread), turning its state into recalled and hiding what the recipient did, with nothing left to take back.
- **Fix:** `superseded_at IS NULL` in the recall WHERE and `recallable` false for such a row; tested.
- **Files modified:** `apps/server/src/core/sent.ts`
- **Commit:** `70eda7c`

**3. [Rule 1 - Bug] The plan's `eraseEarlierVersionsStatements` / `newerOpenVersion` shapes replaced by SQL fragments**
- **Found during:** Task 1
- **Issue:** `getRecipientView`, `list_inbox` and the sender query all need the newer / previous version of a chain inside their own SELECT; a separate `newerOpenVersion` function would have cost one query per view.
- **Fix:** `newerVersionSelect` / `previousVersionSelect` scalar subqueries (joined in each SELECT); `eraseEarlierVersionsStatements` is in `version.ts` as planned; `previousCanonicalForRecipient` (same sender and recipient, text and hash proven) serves the decision page.
- **Commit:** `70eda7c`, `1947ef9`

**Total deviations:** 3 auto-fixed (1 Rule 1, 1 Rule 2, 1 Rule 3).
**Impact on plan:** no scope change; behaviour as specified.

### Small choices recorded (WINDOWS.md deviation entry)

- An earlier version is tagged « Remplacée » in the inbox as soon as a newer one is open, not only once erased.
- The decision page of a version shows the diff (a few lines of the new text) before the decision, as D155 asks; it is the one place a text appears before acceptance.
- Added copy beyond the UI-SPEC: the diff label carries the version numbers and « écrit par {e-mail}, non vérifié » (D140 wording), the lead without a day when no earlier version is known, the thread heading « Fil de ce brief » for a version (both pages).
- The decision page of a version keeps the « Lire dans Claude » block of the plain decision page (so its copy policy is `copy`, like the plain row); the UI-SPEC wording « page policy » was about the diff, not this block.

## Issues Encountered

None. Targeted lists and the full suite were green after each GREEN.

## Verification

- Task 1 list (10 files, 381 tests) green; full run after Task 1: 147 files, 3771 vitest (3756 + 15). After Task 2: `pnpm -r run test` 147 files, 3780 vitest and 92 node; `pnpm -r run typecheck` no `error TS`; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance: `grep -c latestOpenClause apps/server/src/core/messages.ts` 7; `grep -c superseded_at apps/server/src/core/version.ts` 3; `grep -c "Ce qui change" apps/server/src/pages/message.tsx` 2 or more; `git diff --quiet 528e646` on the unchanged test files exits 0; `wrangler.jsonc` unchanged.
- Production safety: nothing deployed, no remote command, no script added (no `bash -n` record needed).

## Known Stubs

None.

## Threat Flags

None. T-10-30 to T-10-34 are mitigated as planned: `latestOpenClause` in the read gate and the list; erasure inside the accept batch and conditioned on it (a D1 read finds the ciphertext NULL, no key wrap and a failing `readAccepted` for the earlier version); only the recipient's own acceptance erases; the diff reads the previous text only for the same sender and recipient (tested with a chain tampered to point at another sender's message); a refused, recalled or lapsed newer version gives the earlier one back (tested for all three).

## User Setup Required

None.

## Owner-pending

- Visual and wording approval of the version pages of both people at 320 px and on desktop, dark and light: recorded as OWNER CHECK PENDING in `.planning/WINDOWS.md` (phase 10, `apps/server/src/pages/message.tsx`), with a deviation entry for the small choices above.

## Self-Check: PASSED

- Files: `apps/server/src/core/version-clause.ts`, `apps/server/test/version-reads.test.ts` found.
- Commits: `0f060b3`, `70eda7c`, `8a73484`, `1947ef9` are ancestors of HEAD.
