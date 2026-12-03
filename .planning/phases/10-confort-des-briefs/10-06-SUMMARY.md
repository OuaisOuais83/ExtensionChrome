---
phase: 10-confort-des-briefs
plan: 06
subsystem: brief-versions
tags: [versions, send_brief_version, prepareVersion, latestOpenClause, confirmer, line-diff, golden, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-02 version columns (version_of, version_no, superseded_at) and pending_send.supersedes_id, 10-03 prepareResolved with options and the hold options guard, 10-04 golden helper (UPDATE_GOLDEN), 10-05 read-once (a read-once brief has no version)"
provides:
  - "core/version.ts: latestOpenClause (the one SQL fragment « no newer version of this chain is open », for every later reader), versionRootOf, previousCanonicalOf, prepareVersion (writes nothing; recipient taken from the sender's own previous version; one uniform version_unavailable; version_identical; too_many_versions)"
  - "send-message.ts: VersionLink, PreparedSend.version, shared checkBriefInput, version id suffix (W2), version_of / version_no / thread_id written by the INSERT conditioned on the previous version still being the sender's open latest one, SendResult version_unavailable"
  - "egress.ts: holdSend writes supersedes_id and never merges a held version with a plain brief of the same text; getPendingView and listOpenPendings carry the version (number, date of the replaced version)"
  - "send_brief_version: egress tool, holdPolicy after-read, destructive, idempotent, open world; tools/list gains exactly this tool (both goldens, additions only)"
  - "/confirmer version variant (D162): lead, « Ce qui change » line diff of the previous canonical text against the new one, option notices, re-preparation through prepareVersion at the POST, a previous version closed in between ends the request"
  - "/envois-en-attente tags a held version « Version n »"
affects: [10-07, 10-11, 10-12]

actuals:
  tokens: 29000
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Replay before eligibility: the stored receipt of a version already sent is answered even though its previous version is no longer the latest"
    - "One shared SQL fragment for a cross-cutting rule (latestOpenClause), used by the prepare read, the commit INSERT, the post-refusal re-check"

key-files:
  created:
    - apps/server/src/core/version.ts
    - apps/server/src/mcp/tools/send-brief-version.ts
    - apps/server/test/brief-version.test.ts
  modified:
    - apps/server/src/core/send-message.ts
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/test/helpers/phase10.ts
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/test/tool-surface.golden.json
    - apps/server/test/tool-surface.invitations.golden.json
    - apps/server/test/tool-surface.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/phase10-interfaces.test.ts
    - apps/server/test/spike-gate.test.ts
    - apps/server/test/reply-always-held.test.ts
    - apps/server/test/pending-line.test.ts
    - apps/server/test/model-text.test.ts
    - .planning/phases/10-confort-des-briefs/10-UI-SPEC.md

key-decisions:
  - "A version takes the highest number of its chain plus one (a recalled version keeps its number), so no two messages of a chain share a number; the 20-version cap is tested on that number"
  - "Replay before eligibility: prepareVersion builds the prepared send first and answers from the stored receipt when the same version already left, then checks open / latest / identical / cap; otherwise a repeat of a successful call would be refused as unavailable (its previous version is no longer the latest)"
  - "W2: the derived id carries the previous version id (|v:{previousId}) and sameSend compares the chain root, so a revert to an earlier text is a new version and a key reused between a plain brief and a version is a conflict, never a duplicate"
  - "A held version is never merged with a held plain brief (or another version) of the same text: sameOptions also compares supersedes_id (refusal options_differ, the W1 mechanism)"
  - "B7: phase9-interfaces.test.ts is untouched (its probe server is unaffected); only reply-always-held.test.ts (real server) gains the hold-policy entry"
  - "The sender's /confirmer diff opens the previous text only after proving the previous message is the sender's own brief and that its text matches its receipt hash (previousCanonicalOf)"

patterns-established:
  - "latestOpenClause(alias, nowPlaceholder): the one place that defines « an earlier version »; 10-07 reuses it in markTransmitted, list_inbox, accept, open_message and the decision page"

requirements-completed: []

coverage:
  - id: D1
    description: "prepareVersion: recipient from the sender's own previous version, one uniform version_unavailable for every ineligible previous message (someone else's, received, reply, skill, read-once, refused, recalled, expired, purged, earlier version, pair ended), version_identical, too_many_versions, replay from the stored receipt, revert as a new version"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/brief-version.test.ts#eligibility"
        status: pass
    human_judgment: false
  - id: D2
    description: "Commit: version_of, version_no, thread_id from the root, reply_to_id NULL, one ledger row, the arrival notification, canon_v 4 with actions; a recall or a newer version that commits first leaves nothing (previous re-checked inside the INSERT); hold writes supersedes_id and the view carries the version"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/brief-version.test.ts#commit"
        status: pass
      - kind: integration
        ref: "apps/server/test/brief-version.test.ts#hold"
        status: pass
    human_judgment: false
  - id: D3
    description: "send_brief_version through the real endpoint: receipt sentence, number and replaces, duplicate on repeat, UI-SPEC refusals, held after a read and under a skill taint (I2), server-authored answers only"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/brief-version.test.ts#from Claude"
        status: pass
      - kind: unit
        ref: "apps/server/test/model-text.test.ts#version texts"
        status: pass
    human_judgment: false
  - id: D4
    description: "/confirmer version variant: heading, lead, line diff with signs, notices, no copy button, confirmation sends the version, a previous version recalled in between closes the request; /envois-en-attente tag; tools/list gains exactly one tool and the hold-policy map the entry"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/brief-version.test.ts#on /confirmer"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#lists exactly the pinned production tools, byte for byte (golden file)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Visual and wording approval of the version variant of /confirmer, its 409 page and the tag at 320 px and on desktop"
    requirement: BRIEF-01
    verification: []
    human_judgment: true
    rationale: "Owner-only visual approval (recorded as OWNER CHECK PENDING in .planning/WINDOWS.md)"

duration: 21min
completed: 2026-12-03
plan_head_before: 60081d30940d64171e0563db48dd0ecd1d2e8ae1
plan_head_after: 2f33c248a6890d120bab211599d7a0580e57b2ef
commits: 4
status: complete
---

# Phase 10 Plan 06: Versions of a brief, sender side Summary

**A sender sends a new version of a brief she already sent, from Claude (`send_brief_version`) or through the web confirmation: same person, same thread, same gate and caps as any brief, the previous version re-checked inside the INSERT, and the held version shows a line diff of what changes before it leaves.**

## Performance

- **Duration:** about 21 min (first commit 01:35Z, last 01:55Z)
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 23 (3 created, 20 modified)

## Accomplishments

- `core/version.ts`: `latestOpenClause(alias, now)` (the single fragment « no newer version of this chain is delivered, accepted or read within its validity »), `versionRootOf`, `previousCanonicalOf` and `prepareVersion`. The previous message is read with the caller as `sender_id`, canon_v 1 or 4, no reply link, not read once, both directed contact rows active; every failing rule (and an unknown or malformed id, a stranger's message, a received one, a closed or purged one, an earlier version while a newer one is open) gives the single answer `version_unavailable`. Only `version_identical` and `too_many_versions` are told.
- Send core: `VersionLink` on `PreparedSend`, the content rules shared with `prepareSend` (`checkBriefInput`), the id suffix `|v:{previousId}` (W2), and the INSERT (held and unheld) writes `version_of`, `version_no` and the root's thread with `reply_to_id` NULL, conditioned on the previous version still being the sender's open latest version (`previousOpen`). A refused insert is told apart by `previousStillOpen` before the contact re-check: `version_unavailable`, nothing written.
- Hold: `supersedes_id` bound by `holdSend`; a held version is never merged with a held plain brief or another version of the same text; `getPendingView.version` (previous id, number once sent, date of the replaced version) and `listOpenPendings` kind `version` with its number.
- `send_brief_version` (title, description and inputs of the UI-SPEC; no `to`, no `read_once`; output = `send_message`'s plus `versionNo` and `replaces`): prepare / replay / held / commit modelled on `reply_to_message` but committing through `admitAndCommit`; refusal and receipt sentences server-authored (`versionSentText`, `versionHeldLines`, `VERSION_*_TEXT`).
- `/confirmer/:id` version variant: h1 « Confirmer cette nouvelle version ? », lead naming version n−1 and its day, h2 « Ce qui change » with `SkillDiff` of the previous canonical text against the new one (sentence when the previous text is gone), the content block and notices, « Envoyer la nouvelle version »; the POST re-prepares through `prepareVersion`, a previous version closed in between closes the request on the « Ce brief ne peut plus partir » page.
- Goldens regenerated through the `UPDATE_GOLDEN` path: one `send_brief_version` entry added to each file, nothing else (134 added lines each, diff reviewed against the UI-SPEC rows).

## Task Commits

1. **Task 1 RED:** `b1901cb` (test)
2. **Task 1 GREEN:** `e3db166` (feat)
3. **Task 2 RED:** `20effbf` (test)
4. **Task 2 GREEN:** `2f33c24` (feat)

**Plan metadata:** the `docs(10-06)` commit that follows this file.

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `tool-surface.golden.json`, `tool-surface.invitations.golden.json` | regenerated (UPDATE_GOLDEN): `send_brief_version` entry added, nothing else |
| `tool-surface.test.ts` | sorted names, egress list (`["send_brief_version", "egress"]` after send_message), writers and destructive lists, title « four egress tools » |
| `phase4-interfaces.test.ts`, `spike-gate.test.ts` | `PRODUCTION_TOOLS` gains `send_brief_version` |
| `phase5-interfaces.test.ts` | « twelve tools », `toHaveLength(12)` |
| `phase10-interfaces.test.ts` | the built server maps `send_brief_version` to after-read (additive) |
| `helpers/compromised-model.ts` | `CONNECTOR_TOOL_NAMES` gains `send_brief_version` |
| `reply-always-held.test.ts` | the hold-policy map gains `send_brief_version: "after-read"` |
| `pending-line.test.ts` | B1: minimal-arguments table gains `send_brief_version` (message id = the received message, repeatable) |
| `model-text.test.ts` | additive describe « version texts » |

Byte-identical since the start of the plan and green: `phase9-interfaces.test.ts` (B7: its probe server is unaffected), `reply-core.test.ts`, `reply-thread.test.ts`, `confirm-page.test.ts`, `reply-tracer.test.ts` (the last four also identical to `528e646`). `apps/server/wrangler.jsonc` untouched. The grep of the enumerations found no other file that needed an edit.

## Decisions Made

See `key-decisions`. Three UI-SPEC rows were added (previous text gone, lead without date, 409 page body) and the model-facing rows of the held answer and of the log value used for « too many versions ».

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A repeat of a version already sent would have been refused as unavailable**
- **Found during:** Task 1 (design of the replay test)
- **Issue:** the previous version of a version that already left is, by construction, no longer the latest open version, so the eligibility check refused the idempotent repeat that the plan's « repeat → duplicate » requires.
- **Fix:** `prepareVersion` reads the previous row with the open / latest condition as a column, builds the prepared send first and answers from the stored receipt (with the stored version number) before applying the open, identical and cap rules.
- **Files modified:** `apps/server/src/core/version.ts`
- **Commit:** `e3db166`

**2. [Rule 1 - Bug] Version numbers could collide after a recall**
- **Found during:** Task 1
- **Issue:** numbering by « previous + 1 » would give a second « version 2 » after version 2 was recalled and a new version made from version 1.
- **Fix:** the number is the highest number of the chain (any state) plus one; the 20-version cap is checked on that number.
- **Commit:** `e3db166`

**3. [Rule 2 - Missing critical functionality] A held version could be merged with a held plain brief**
- **Found during:** Task 1
- **Issue:** the pending dedupe index keys on (user, recipient, text); a held version and a held brief with the same text would be answered by one request, silently dropping or inventing the version link (same family as W1).
- **Fix:** `sameOptions` also compares `supersedes_id`; a mismatch is refused (`options_differ`), tested both ways.
- **Files modified:** `apps/server/src/core/policy/egress.ts`
- **Commit:** `e3db166`

**4. [Rule 3 - Blocking] Exports of send_message's helpers**
- **Found during:** Task 2
- **Issue:** the new tool needs `briefRefusalText`, `shownOptions`, `optionLines` and the two input descriptions of `send_message`.
- **Fix:** exported from `mcp/tools/send-message.ts`; the two descriptions became shared constants (the golden text is byte-identical).
- **Commit:** `2f33c24`

**Total deviations:** 4 auto-fixed (2 Rule 1, 1 Rule 2, 1 Rule 3).
**Impact on plan:** no scope change; the orchestrator items B1, B7, W2 and I2 are satisfied as written (B1: pending-line table row; B7: phase9 file untouched; W2: id suffix and `sameSend` root comparison, tested with a revert; I2: held under a skill taint with the skill wording).

## Issues Encountered

None. Targeted lists and the full suite were green after each GREEN.

## Verification

- Task 1 list (6 files, 112 tests) green; full run after Task 1: 146 files, 3741 vitest. After Task 2: `pnpm -r run test` 146 files, 3756 vitest (3727 + 14 + 15) and 92 node; `pnpm -r run typecheck` no `error TS`; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance: `export function latestOpenClause` in `version.ts` 1; `version_unavailable` in `send-message.ts` 2; `"name": "send_brief_version"` in the closed golden 1 (and in the open one); `send_brief_version` in `reply-always-held.test.ts` 2; `git diff --quiet 528e646` on `reply-core`, `reply-thread`, `confirm-page`, `reply-tracer` exits 0; `wrangler.jsonc` unchanged.
- Production safety: nothing deployed, no remote command, no script added (no `bash -n` record needed, W8).

## Known Stubs

None.

## Threat Flags

None. T-10-25 to T-10-29 are mitigated as planned: recipient read with `sender_id` = caller and no `to` input; one uniform refusal; previous version re-checked inside the INSERT (tested by a recall between prepare and commit and by two prepared versions of one root); `holdPolicy` after-read with the same taint gate and caps (tested after a read and under a skill taint); the diff goes through `SkillDiff` (escaped, invisible characters marked) and opens only the sender's own previous text after proving its hash.

## User Setup Required

None.

## Owner-pending

- Visual and wording approval of the version variant of `/confirmer`, its 409 page and the « Version n » tag: recorded as OWNER CHECK PENDING in `.planning/WINDOWS.md` (phase 10, `apps/server/src/pages/confirmer.tsx`), with a deviation entry for the numbering and replay decisions.

## Self-Check: PASSED

- Files: `apps/server/src/core/version.ts`, `apps/server/src/mcp/tools/send-brief-version.ts`, `apps/server/test/brief-version.test.ts` found.
- Commits: `b1901cb`, `e3db166`, `20effbf`, `2f33c24` are ancestors of HEAD.
