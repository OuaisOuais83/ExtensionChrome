---
phase: 10-confort-des-briefs
plan: 09
subsystem: send-lists
tags: [send-lists, send_to_list, egress, always-held, fan-out, confirmation, capacity, golden, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-02 pending_send.list_id and the exactly-one CHECK, 10-03 holdSend options guard, 10-04 golden helper, 10-06 holdSend dedupe on supersedes_id, 10-08 eligibleMembers / membersDigest / resolveListByName"
provides:
  - "register.ts: EgressPrepare third branch { list: ListEgressReady } and the optional heldList step; runListEgress never replays, reads the taint (taint_failed on failure, nothing held), always holds through holdSend; a list without heldList or with a holdPolicy other than always answers the failure text"
  - "egress.ts: ListHoldInput / isListHold, holdSend list target (list_id, dedupe on user + list + text, options guard), listOpenPendings kind list with the eligible member count, getPendingView kinds list (open) and decided.list (counts)"
  - "send_to_list: egress tool, holdPolicy always, commit fails closed, count / URL / time answers, one refusal sentence for an unknown, foreign or empty list, no member address / name / list name in any answer"
  - "core/list-send.ts: prepareListSend, confirmListSend (members re-resolved and digest-checked, capacity pre-check, claim, one admitAndCommit per member with list_send_id, counts recorded), listSendOutcomes; limits.ts sendCapacity"
  - "/confirmer list variant (D161): verified address of each member, members digest, 409 when the members changed, capacity refusal, result page reloadable with the counts of those who received nothing"
  - "sender marks: /envois tag and fact « Liste », list_sent sentence « Envoyé via une liste. », /envois-en-attente « Liste (n membres) »"
affects: [10-10, 10-11, 10-12]

actuals:
  tokens: 28600
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Claim before send: one conditional UPDATE decides which of two concurrent confirmations sends; the loser renders the decided result"
    - "Read-only capacity pre-check in the order of admitSend, then per-member admission decides (a lost race is told per member, never hidden)"
    - "Counts, never members, are persisted for the reloaded result (sent_count / not_sent_count on the request row)"

key-files:
  created:
    - apps/server/src/core/list-send.ts
    - apps/server/src/mcp/tools/send-to-list.ts
    - apps/server/test/list-send.test.ts
  modified:
    - apps/server/migrations/0017_brief_comfort.sql
    - apps/server/src/mcp/register.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/core/policy/limits.ts
    - apps/server/src/core/send-list.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/test/helpers/phase10.ts
    - apps/server/test/tool-surface.golden.json
    - apps/server/test/tool-surface.invitations.golden.json

key-decisions:
  - "B4: the refusal of send_to_list names the lists page: exactly {base}/listes joins the server-authored URL allow-list of compromised-model.ts, documented in the UI-SPEC and in a comment"
  - "W4: migration 0017 (local only) is amended before it ships with pending_send.sent_count and not_sent_count (nullable, >= 0): the reloaded result lists the members who received the message and states the count of the others, with the limit stated in the page copy"
  - "W5: committed in two halves (gate + tool, then confirmation + fan-out), the full suite green at each GREEN (3848 then 3863 vitest)"
  - "The held answer of send_to_list carries one fixed reason line (always / read window / skill) between the duplicate line and the confirmation line, so that I2 (skill taint wording) is honoured without any member data"
  - "A member who already has the very same message today (deterministic id) is « déjà envoyé » and takes no slot; the persisted not_sent_count counts him as not sent by this send"
  - "The members-changed 409 and the capacity refusal are logged as pending_decision refused_cap (no new log value in this plan); the list_send event carries the precise closed outcome and integer counts"

patterns-established:
  - "A tool that returns { list } from prepare is held through heldList or fails closed: the wrapper, not the tool, reads the taint and holds"

requirements-completed: []

coverage:
  - id: D1
    description: "send_to_list is always held, whatever the taint; a repeat lands on the same request; an unknown, foreign or empty list shares one refusal sentence; template, read_once and actions are validated like send_message; options never merge with an identical open request (W1); no answer carries a member address, a member name or the list name; held under a read taint and a skill taint (I2); taint unreadable answers the failure text and holds nothing"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#from Claude"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#register.ts: the list branch of the gate"
        status: pass
    human_judgment: false
  - id: D2
    description: "Confirmation: the page lists the verified address of each eligible member, the count in the button equals the items, the digest travels in a hidden field; the POST sends one message per member (own id, list_send_id = the request id, one ledger row and one arrival notification each), purges the payload and answers the result page, reloadable"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#confirm"
        status: pass
    human_judgment: false
  - id: D3
    description: "Members changed (409, page re-rendered, nothing sent, request open), contact ended or blocked between page and click (nothing sent to that member), list deleted behind an open request and list without eligible member (request closed, nothing sent)"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#changed"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#ended"
        status: pass
    human_judgment: false
  - id: D4
    description: "Caps: capacity refusal of the whole send with the cap sentence and the request left open; two list sends racing never exceed the hourly cap and every member is envoyé or non envoyé (limite d'envoi); double submit sends exactly one message per member"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#capacity"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#double submit"
        status: pass
    human_judgment: false
  - id: D5
    description: "Privacy toward the members: a member's decision page, reading page, list_inbox and open_message show neither the list name nor another member's address; the sender's pages mark the messages « Liste » and list_sent says « Envoyé via une liste. » without the list name"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#privacy toward the members"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-send.test.ts#the sender's marks"
        status: pass
    human_judgment: false
  - id: D6
    description: "tools/list gains exactly send_to_list (both goldens, additions only) and the hold-policy map gains send_to_list: always; /envois-en-attente shows « Liste (n membres) » with the tag « Liste »"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#lists exactly the pinned production tools, byte for byte (golden file)"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#a held list send in the list (plan 10-09, D166)"
        status: pass
    human_judgment: false
  - id: D7
    description: "Visual and wording approval of the /confirmer list variant, its 409 pages, the result page and the sender marks at 320 px and on desktop"
    requirement: BRIEF-02
    verification: []
    human_judgment: true
    rationale: "Owner-only visual approval (recorded as OWNER CHECK PENDING in .planning/WINDOWS.md)"

duration: 23min
completed: 2026-12-03
plan_head_before: dc09320844784d83ae0aab6f3cfcb0f26bc16a08
plan_head_after: 230f359a61b2daa5d5024c88485bef73d7f5f3ac
commits: 4
status: complete
---

# Phase 10 Plan 09: Send lists, the sending side Summary

**A brief for a list is always held for the web: Léa's Claude asks with `send_to_list`, the answer gives a count, a link and a time only, and nothing leaves until Léa has seen the verified address of every member and confirmed, when each member receives their own message under the per-recipient caps and learns nothing about the list or the others.**

## Performance

- **Duration:** about 23 min
- **Tasks:** 2 (each RED then GREEN), committed in two halves (W5)
- **Files modified:** 28 (3 created, 25 modified)

## Accomplishments

- Egress gate: the third branch of `EgressPrepare` and `heldList`. `runListEgress` never replays and never commits, reads the taint (failure: `taint_failed`, nothing held) and holds through `holdSend` whatever the taint; a tool that returns a list without `heldList`, or with a policy other than `always`, answers its failure text.
- `holdSend` accepts `ListHoldInput`: one `pending_send` row with `list_id`, no recipient, no invitee; dedupe on (user, list, text) with the options guard of W1; one held-request slot; the `send_pending` notification as for any hold.
- `send_to_list` (title, description and inputs of the UI-SPEC; annotations destructive, open world, idempotent; commit fails closed). Unknown, foreign and empty lists give one sentence that names no list and cites `{base}/listes`; the held answer is the member count, the confirmation URL and the time (plus one fixed reason line).
- `confirmListSend` in the order of 10-RESEARCH section 5, with `sendCapacity` (read-only, in the order of `admitSend`, plus the waiting cap): members re-resolved and compared with the digest (409 and re-render when different), whole-send capacity refusal (request left open), claim by one conditional UPDATE, then `prepareResolved` + `admitAndCommit` per member with `list_send_id` = the request id; arrival e-mail and browser notice per sent member.
- `/confirmer/<id>` list variant (D161), the result page (200, reloadable as the decided view with the counts of the members who received nothing, W4) and the sender marks (`/envois` tag and fact, `list_sent` sentence, `/envois-en-attente` row).
- Goldens regenerated through the `UPDATE_GOLDEN` path: one `send_to_list` entry added to each file, nothing else (114 added lines each, no deleted line).

## Task Commits

1. **Task 1 RED:** `6bc9de5` (test)
2. **Task 1 GREEN:** `f3afe30` (feat)
3. **Task 2 RED:** `da37d47` (test)
4. **Task 2 GREEN:** `230f359` (feat)

**Plan metadata:** the `docs(10-09)` commit that carries this file.

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `tool-surface.golden.json`, `tool-surface.invitations.golden.json` | regenerated (UPDATE_GOLDEN): `send_to_list` entry added, nothing else |
| `tool-surface.test.ts` | sorted names, egress list (registration order, after `send_brief_version`), writers and destructive lists, title « five egress tools » |
| `phase4-interfaces.test.ts`, `spike-gate.test.ts` | `PRODUCTION_TOOLS` gains `send_to_list` (alphabetical place) |
| `phase5-interfaces.test.ts` | « thirteen tools », `toHaveLength(13)` |
| `phase10-interfaces.test.ts` | the built server maps `send_to_list` to always; the rebuilt pending_send gains the two count columns (W4, additive) |
| `helpers/compromised-model.ts` | `CONNECTOR_TOOL_NAMES` gains `send_to_list`; B4: `{base}/listes` joins the URL allow-list (documented in the UI-SPEC) |
| `reply-always-held.test.ts` | the hold-policy map gains `send_to_list: "always"` (B7: `phase9-interfaces.test.ts` untouched) |
| `pending-line.test.ts` | B1: minimal-arguments table gains `send_to_list` (`{ list: "Aucune liste", ...sampleBrief() }`, repeatable) |
| `pending-list.test.ts`, `model-text.test.ts` | additive describes (kind list; list texts) |

Byte-identical to `528e646` and green: `confirm-page.test.ts`, `limits.test.ts`, `share-skill.ts`, `reply-to-message.ts`, `apps/server/wrangler.jsonc`. The unquoted grep of the enumerations (`send_brief_version`, `toHaveLength(12)`, `relayEgressHoldPolicies`) found one more hit than the plan listed: the `PRODUCTION_TOOLS` arrays are alphabetical, so `send_to_list` goes after `send_message` (caught by the first full run, fixed before the GREEN commit).

## Decisions Made

See `key-decisions`. Recorded for the owner in WINDOWS.md: the added copy, the migration amendment, the reuse of `pending_decision refused_cap` for two 409 pages.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] The reloaded result needed persisted counts (orchestrator W4)**
- **Found during:** Task 1 (design of the decided view)
- **Issue:** after the click nothing stored how many members received nothing, and no column could hold it without keeping members.
- **Fix:** migration 0017 (local only, never applied remotely, production is at 0016) amended with `sent_count` and `not_sent_count` on the rebuilt `pending_send`; `confirmListSend` records them; the decided view states the count and the limit. A test pins both columns. If 0017 was applied anywhere, a 0018 with two `ALTER TABLE ADD COLUMN` replaces the edit.
- **Files modified:** `apps/server/migrations/0017_brief_comfort.sql`, `apps/server/test/phase10-interfaces.test.ts`
- **Commit:** `f3afe30`

**2. [Rule 3 - Blocking] Interim state of the list page between the two halves**
- **Found during:** Task 1 (the `PendingView` union gained `list`)
- **Issue:** the page switch had to stay exhaustive for the first GREEN (W5).
- **Fix:** the first half answered the generic not-found for a list request (no way to confirm yet, the request expires), replaced by the real variant in the second half.
- **Commit:** `f3afe30`, `230f359`

**3. [Rule 2 - Missing critical functionality] A held list send of an empty page**
- **Issue:** a request whose list has no eligible member at the time of the page would show a button « Envoyer à 0 personnes ».
- **Fix:** the page shows the warning and only « Annuler l'envoi » when no member can receive it; the POST closes the request.
- **Commit:** `230f359`

**Total deviations:** 3 auto-fixed (2 Rule 2, 1 Rule 3). The orchestrator items B1, B4, W4, W5, W7 and I2 are satisfied as written (B1: table row; B4: allow-list form and UI-SPEC row; W4: counts; W5: two halves; W7: golden regenerated through `UPDATE_GOLDEN`, additions only; I2: skill-taint test).

## Issues Encountered

- The first full run showed four failures, all the alphabetical order of two `PRODUCTION_TOOLS` arrays; fixed in the test files.
- A speculative DOM selector of the RED test for the members list was corrected to `data-members` in the GREEN commit (no CSS class added, D153).

## Verification

- Half 1: the Task 1 command (11 files, 362 tests) green; full run 3848 vitest, then after the fix of the arrays the targeted files green.
- Half 2: the Task 2 command (8 files, 174 tests) green; `pnpm -r run test` 149 files, 3863 vitest (3833 + 30 new) and 92 node, all green; `pnpm -r run typecheck` no `error TS`; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance: `"name": "send_to_list"` in the closed golden 1; `heldList` in `register.ts` 5; `admitAndCommit` in `list-send.ts` 4; `export async function sendCapacity` 1; `git diff --quiet 528e646` on `share-skill.ts`, `reply-to-message.ts`, `confirm-page.test.ts`, `limits.test.ts` and `wrangler.jsonc` exits 0.
- Production safety: nothing deployed, no remote command, `apps/server/wrangler.jsonc` untouched. No shell script added (no `bash -n` record needed, W8).

## Known Stubs

None.

## Threat Flags

None. T-10-39 to T-10-45 are mitigated as planned: `holdPolicy always` with the web confirmation showing every address and a commit that fails closed (T-10-39); answers carry a count only, scanned in the tests (T-10-40); the members digest is re-checked at the POST (T-10-41); `eligibleMembers` at the POST and the active-pair check inside each INSERT (T-10-42); capacity pre-check, per-member outcomes and deterministic ids (T-10-43); claim before sending (T-10-44); one message per member, nothing of the list stored on the recipient side, privacy test (T-10-45).

## User Setup Required

None.

## Owner-pending

- Visual and wording approval of the `/confirmer` list variant, its 409 pages, the result page and the sender marks: OWNER CHECK PENDING in `.planning/WINDOWS.md`, with a deviation entry listing the product copy added beyond the UI-SPEC and the migration amendment.

## Next Phase Readiness

Ready for 10-10 to 10-12. `heldList` (test helper) and `prepareListSend` are the entry points the web composer of 10-11 needs for « envoyer à une liste » (the held request always ends on `/confirmer/:id`); the list pages of 10-08 and the confirmation of this plan are complete.

## Self-Check: PASSED

- Files: `apps/server/src/core/list-send.ts`, `apps/server/src/mcp/tools/send-to-list.ts`, `apps/server/test/list-send.test.ts` found.
- Commits: `6bc9de5`, `f3afe30`, `da37d47`, `230f359` are ancestors of HEAD.
