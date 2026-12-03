---
phase: 10-confort-des-briefs
plan: 04
subsystem: mcp-tools
tags: [mcp, send_message, get_brief_template, templates, actions, read-once, golden, pages, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-01 shared model (templates, actions, canon v4), 10-02 migration 0017, 10-03 prepareSend/commitSend/holdSend options, PendingView.options, MessageMeta.readOnce/template/actionCount"
provides:
  - "get_brief_template: read-only effect-none tool answering the server-authored structure of a template (templateAnswerText)"
  - "send_message optional inputs template (enum), read_once (boolean), actions (1-10 strings of at most 600 units), passed to prepareSend; option receipt lines; invalid_option refusals worded and logged refused_option; any option on the invitation path refused before anything is created"
  - "model-text.ts: templateAnswerText, optionRefusalText, OPTION_FOR_CONTACT_ONLY_TEXT, RECEIPT_READ_ONCE_LINE, receiptTemplateLine, receiptActionsLine, containsActionsSentence; ListedMessage.template/actionCount"
  - "pages/option-facts.tsx: optionFactItems (Modele / Actions a suivre rows), ReadOnceDecisionAlert; the read-once info Alert of /confirmer lives in confirmer.tsx"
  - "/confirmer and /messages/:id show the options before the decision; list_inbox rows carry them"
  - "test/helpers/golden.ts: shared normaliser and the UPDATE_GOLDEN dump path (W7), vitest binding UPDATE_GOLDEN"
affects: [10-05, 10-06, 10-07, 10-09, 10-12]

actuals:
  tokens: 20600
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Options render only when present: a plain brief keeps every phase-9 byte on the confirmation, decision, reading and inbox surfaces"
    - "The tool-surface goldens are regenerated deliberately from a console dump (UPDATE_GOLDEN=1) and checked as additions only against 528e646"

key-files:
  created:
    - apps/server/src/mcp/tools/get-brief-template.ts
    - apps/server/src/pages/option-facts.tsx
    - apps/server/test/brief-template-tracer.test.ts
    - apps/server/test/helpers/golden.ts
  modified:
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/tools/list-inbox.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/pages/message.tsx
    - apps/server/test/tool-surface.golden.json
    - apps/server/test/tool-surface.invitations.golden.json
    - apps/server/test/tool-surface.test.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/spike-gate.test.ts
    - apps/server/test/pending-line.test.ts
    - apps/server/test/recv03-guard.test.ts
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/vitest.config.ts

key-decisions:
  - "Option refusal on the invitation path sits in addressStep after the flag check and before the taint gate, the invitation lookup and any creation: closed-flag answers stay the phase-5 sentence, and a tainted session never holds an option for an address"
  - "The option sentences of list_inbox sit after the thread and skill sentences and before the already-signalled sentence; singular is worded « 1 action » (the spec writes the plural only)"
  - "The tool-surface goldens are dumped on the terminal (workerd has no file system) and written by a documented Node one-liner; the console guard hides console.log, so the helper prints through the original log the guard saved"
  - "open_message idempotentHint is NOT touched here (I4): this plan's truth demands every other tool byte-identical and read-once consumption only arrives in 10-05, which owns that golden change"

patterns-established:
  - "OptionFacts composition: rows through optionFactItems(input, 'count' | 'bare'), no new CSS class, no new token"

requirements-completed: []

coverage:
  - id: D1
    description: "get_brief_template answers each template's label line, per-field guidance and headings as server text, reads nothing and works tainted; tools/list gains exactly it and the three optional send_message properties (goldens: additions only)"
    requirement: BRIEF-03
    verification:
      - kind: integration
        ref: "apps/server/test/brief-template-tracer.test.ts#from Claude; apps/server/test/tool-surface.test.ts#matches the 10-UI-SPEC title, description, input and annotations of get_brief_template and the three send_message options"
        status: pass
    human_judgment: false
  - id: D2
    description: "send_message with template, actions or read_once stores the options, words them on the receipt, refuses a missing heading / bad actions / read-once with actions / any option on the address path, all before any write"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/brief-template-tracer.test.ts#from Claude (sends / refuses / address path / held)"
        status: pass
    human_judgment: false
  - id: D3
    description: "The options show on /confirmer, the recipient decision and reading pages and list_inbox before anyone decides; a brief without options renders as in phase 9"
    requirement: BRIEF-05
    verification:
      - kind: integration
        ref: "apps/server/test/brief-template-tracer.test.ts#on the pages; confirm-page, message-page, list-inbox byte-identical to 528e646 and green"
        status: pass
    human_judgment: false
  - id: D4
    description: "Wording of the three templates (labels, guidance, headings) as Claude and the pages now show it"
    requirement: BRIEF-03
    verification: []
    human_judgment: true
    rationale: "Product wording written by the planner; only the owner can approve it (recorded as OWNER CHECK PENDING in .planning/WINDOWS.md)"

duration: 26min
completed: 2026-12-03
plan_head_before: 157bae39f1f1e8b48a2902234030e7eb4a4b4f4e
plan_head_after: 2a96ea46bbae0e0d542514b57d67912f54353efd
commits: 4
status: complete
---

# Phase 10 Plan 04: send_message options and get_brief_template Summary

**Claude can read a template's structure with a new read-only tool and send a brief with a template, actions or read-once; the receipt, the refusals, the confirmation page, the recipient pages and list_inbox all state the options before anyone decides, and a plain brief keeps every phase-9 byte.**

## Performance

- **Duration:** about 26 min (first commit 00:47Z, last 01:09Z)
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 21 (4 created, 17 modified)

## Accomplishments

- `get_brief_template` (effect none, readOnlyHint true, destructiveHint false, openWorldHint false) answers `templateAnswerText(id)`: the label line, one line per body field with its guidance and every heading between guillemets, the closing line. No D1 read, passes `assertServerAuthoredText`, works while tainted. Registered after `find_contacts`.
- `send_message` gains `template` (enum), `read_once` (boolean), `actions` (array 1-10 of strings up to 600 units) with the UI-SPEC descriptions; the description, required list and output schema are untouched. `prepareSend` receives the actions and the options; the receipt appends « Lecture unique : … », « Modèle : {label}. », « Actions à suivre : {n}. » (also on a duplicate); `invalid_option` refusals (the carry-over branch of 10-03) are worded by `optionRefusalText` and logged `refused_option`; with an address that is no contact any option gives the fixed `OPTION_FOR_CONTACT_ONLY_TEXT` and nothing is created or held (T-10-14).
- `/confirmer/<id>` of a held brief shows « Modèle » and « Actions à suivre » (bare number) and the read-once info Alert; `/messages/<id>` shows both facts (« n actions ») and the read-once warn Alert before the decision and the template fact on the reading page (the actions part was already inside the untrusted block); `list_inbox` rows add « Modèle : {label}. » and « Contient {n} actions à suivre. ». A brief without options adds nothing.
- Both goldens regenerated through the new dump path and verified additions only against `528e646` (the plan's Python check exits 0).

## Task Commits

1. **Task 1 RED:** `5cd471d` (test)
2. **Task 1 GREEN:** `7650520` (feat)
3. **Task 2 RED:** `78aff4b` (test)
4. **Task 2 GREEN:** `2a96ea4` (feat)

**Plan metadata:** the `docs(10-04)` commit that follows this file.

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `tool-surface.golden.json`, `tool-surface.invitations.golden.json` | additions only: `get_brief_template`, `actions`, `read_once`, `template` |
| `tool-surface.test.ts` | normaliser moved to `helpers/golden.ts`; names list and effect-none list gain `get_brief_template`; golden dump hook; new `it` pinning the UI-SPEC rows |
| `phase4-interfaces.test.ts`, `spike-gate.test.ts` | `PRODUCTION_TOOLS` gains `get_brief_template` |
| `phase5-interfaces.test.ts` | « eleven tools », `toHaveLength(11)`, send_message properties gain `actions`, `read_once`, `template` (required list unchanged) |
| `helpers/compromised-model.ts` | `CONNECTOR_TOOL_NAMES` gains `get_brief_template` |
| `pending-line.test.ts` (B1) | minimal-arguments table gains `get_brief_template {template:"passation"}`, repeatable |
| `recv03-guard.test.ts` (B2) | send_message string properties gain `template` in zod declaration order (after `idempotency_key`, before `to_email`); the sweep still refuses every send (`template` invalid enum value, `read_once` true, `actions` rejected) |
| `vitest.config.ts` | Node-side binding `UPDATE_GOLDEN` (empty unless `UPDATE_GOLDEN=1`) |

Byte-identical to `528e646` and green: `confirm-page`, `message-page`, `list-inbox`, `helpers/css-classes.ts`; `apps/server/wrangler.jsonc` untouched. The plan's pre-RED greps (`"share_skill"`, `toHaveLength(10)`) found no further tool-set enumeration to edit beyond the table above (`assume-breach` derives tools from `CONNECTOR_TOOL_NAMES`).

## Decisions Made

See `key-decisions`. Carry-over items for the next plans:

- **I4 split:** the composer-body bound (size from the brief byte limit times 3 plus margin) belongs to 10-07; `open_message` `idempotentHint` must become false in **10-05** if read-once consumption makes it non-idempotent, with its deliberate golden change (the plan's acceptance check here asserts every other tool is byte-identical, so it was not touched).
- B6 (cap the answer in memory first, consume only when not truncated; refuse read_once at send time when the canonical byte size after the sanitiser worst case can exceed the page budget) and W3 (reply to a consumed read-once parent allowed) were not reachable here: no consumption exists yet. They stay with 10-05.
- `send_message` held answers (`held()`) do not mention the options (the confirmation page does); not required by the plan.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Shared page composition in a new file**
- **Found during:** Task 2
- **Issue:** the plan lists only `confirmer.tsx` and `message.tsx`, but the rows and the decision-page Alert are used by both pages (UI-SPEC « OptionFacts (new, composition only) »).
- **Fix:** `apps/server/src/pages/option-facts.tsx` holds `optionFactItems` and `ReadOnceDecisionAlert`; the read-once Alert of `/confirmer` stays in `confirmer.tsx` with its own copy so the plan's acceptance grep (`Lecture unique` in `confirmer.tsx`) is literal.
- **Commit:** `2a96ea4`

**2. [Rule 3 - Blocking] The goldens cannot be written from workerd**
- **Found during:** Task 1
- **Issue:** W7 asks for a dump path enabled by an env var, but workerd has no file system and the Worker's console guard swallows every console call that is not a log line of the service.
- **Fix:** `helpers/golden.ts` prints `GOLDEN <variant> <json>` through the original console.log the guard saved; a Node one-liner (documented in the helper header) writes both files, then Biome formats them; the binding `UPDATE_GOLDEN` is passed from the Node side in `vitest.config.ts` (outside the plan's file list).
- **Commit:** `5cd471d`, `7650520`

---

**Total deviations:** 2 auto-fixed (Rule 3, both blocking)
**Impact on plan:** no behaviour change; two support files outside the plan list.

## Issues Encountered

None. Targeted lists and the full suite were green after each GREEN.

## Verification

- Task 1 list (12 files, 344 tests) and Task 2 list (7 files, 181 tests) green; full run (`pnpm -r run test`): 144 files, 3704 vitest (3682 + 22) and 92 node; `pnpm -r run typecheck` no `error TS`; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance: golden additions-only check exits 0; `get_brief_template` in the closed golden 1, `read_once` in the invitations golden 1; `git diff --quiet 528e646` on `confirm-page`, `message-page`, `list-inbox`, `css-classes` and `wrangler.jsonc` exits 0; `Lecture unique` in `confirmer.tsx` 1.
- Production safety: nothing deployed, no remote command, `wrangler.jsonc` untouched. No script was added (no `bash -n` record needed, W8).

## Known Stubs

None.

## Threat Flags

None. No endpoint or auth path added; `get_brief_template` is static server text (T-10-15), the option refusals name a rule, a heading or an item number and never a submitted value, and no tool name suggests an acceptance or a consent (`FORBIDDEN_NAME` green, T-10-16).

## User Setup Required

None.

## Owner-pending

- Wording of the three templates (labels, guidance, headings) as Claude and the pages now show it: recorded as OWNER CHECK PENDING in `.planning/WINDOWS.md` (phase 10, `packages/shared/src/brief-templates.ts`).

## Next Phase Readiness

- 10-05 (read once) can read `MessageMeta.readOnce`, the `read_once` column and the new notices; it owns B6, W3, the `list_inbox` read-once sentence (T-10-17) and the `open_message` annotation question.
- 10-06 and 10-09 extend `holdSend` targets and `listOpenPendings`; their new tools need rows in the `pending-line` table (B1) and the `golden.ts` dump for their entries.
- Requirements BRIEF-03 to BRIEF-05 are not marked complete: other plans of the phase declare them and have no SUMMARY yet.

---
*Phase: 10-confort-des-briefs*
*Completed: 2026-12-03*

## Self-Check: PASSED
