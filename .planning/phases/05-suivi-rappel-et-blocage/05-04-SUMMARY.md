---
phase: 05-suivi-rappel-et-blocage
plan: 04
subsystem: mcp-surface
tags: [mcp, list_sent, read-only, tool-surface, golden, model-text, tdd]

requires:
  - phase: 05-suivi-rappel-et-blocage
    provides: "05-01 listSent and effectiveState (the rows and states of /envois); 05-03 recall and closed-message semantics"
  - phase: 04-lecture-dans-claude-sans-danger
    provides: "registerRelayTool, list_inbox pattern, safeDisplayName, model-text conventions D29, tool-surface golden, assertServerAuthoredText"
provides:
  - "list_sent: read-only MCP tool (effect none, no output schema) listing the user's sent messages from the same rows and effective states as /envois"
  - "listSentText, sentStatePhrase, EMPTY_SENT_TEXT, LIST_SENT_FAILED_TEXT, SENT_NAME_LABEL in src/read/model-text.ts"
  - "tools/list golden re-pinned with list_sent (eight production tools); name-pattern test: no recall, rappel, block, bloqu, delete, supprim or remove tool"
  - "URL allow-list of the model-text rules gains exactly {PUBLIC_BASE_URL}/envois"
affects: [05-05, 05-06, 05-07, 05-08, 05-09]

actuals:
  tokens: 10200
  tasks: 2
  commits: 5
plan_head_before: 8a9426023d5f7d31e1f2f024ffdea61cda67d8c8
plan_head_after: 79e527abd308d19ca71848fffb669dd146a4bec7

tech-stack:
  added: []
  patterns:
    - "A listing tool reuses the web page's core query (listSent) and adds only a COUNT for the total, so Claude and /envois cannot disagree"
    - "Each row is parsed by a strict zod object, with the date that its state phrase prints required, before it is rendered; a row that fails is left out"
    - "A tool that lists the user's SENT messages signals no id, so the wrapper's reminder stamp never touches what it lists"

key-files:
  created:
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/test/list-sent.test.ts
  modified:
    - apps/server/src/read/model-text.ts
    - apps/server/src/mcp/server.ts
    - apps/server/test/tool-surface.golden.json
    - apps/server/test/tool-surface.test.ts
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/spike-gate.test.ts
    - apps/server/test/pending-line.test.ts

key-decisions:
  - "D54 residual applied as written: the recipient-chosen name reaches the sender's Claude only through safeDisplayName, in the sentence « Nom choisi par ce contact, non vérifié : « … » » after the verified e-mail, and only while the recipient is an active contact (SentRow.recipientName is already null otherwise); list_sent writes no read taint (no markTainted in the file)"
  - "list_sent signals no id (ToolStep.signalled is empty): through registerRelayTool it carries the pending-count line like every tool, which concerns the user's RECEIVED messages, and it never stamps a sent message; tested with a seeded received message"
  - "The expired phrase is one string for a natural expiry and an end of contact, so the sender's Claude learns nothing about a delete versus a block (D44); tested byte for byte"
  - "The total of the header is a separate COUNT of the sender's messages (listSent returns at most 50 and a boolean); the recall line and its only URL appear only while a listed message is recallable"

patterns-established:
  - "Golden changes are additive and reviewed against the UI-SPEC table: here 16 lines added, 0 removed, one entry"

requirements-completed: [SEND-04]

coverage:
  - id: D1
    description: "list_sent answers one text block: « Messages envoyés : n. », one numbered line per message newest first (id, verified e-mail, ISO date, size, the exact UI-SPEC phrase of each of the six states), closing line; « Aucun message envoyé. » when empty; 51 messages give 50 lines, the total and the limit line before the last line"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#lists one message per state, newest first, with the exact phrase of each state"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#shows the 50 most recent of 51, counts all, and puts the limit line before the last line"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#answers « Aucun message envoyé. » when there is none, as a plain result"
        status: pass
    human_judgment: false
  - id: D2
    description: "The recall line and its single URL {PUBLIC_BASE_URL}/envois appear only while a listed message is recallable; a message past its validity is expired before the hourly run; an expiry and an end of contact read the same byte for byte"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#shows the recall line and its URL only while a listed message is recallable"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#words an expiry and an end of contact the same, byte for byte (D44)"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#treats a message past its validity as expired before the hourly run, with no recall line"
        status: pass
    human_judgment: false
  - id: D3
    description: "Accepted residual D54: a safe recipient name appears labelled after the verified e-mail; hostile, over-long, sentence-like, e-mail-like, digit or emoji names and the name of an ex-contact (removed, blocked, no contact row) never appear"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#the recipient's chosen name (accepted residual D54)"
        status: pass
      - kind: integration
        ref: "apps/server/test/model-text.test.ts#listSentText: every state with every hostile name and e-mail, one URL form only"
        status: pass
    human_judgment: false
  - id: D4
    description: "No title, no text and no other user's message ever appear (canaries); the call writes no taint, held send, message, key, notification, quota, ledger or contact row; the sent messages are never stamped; one tool_outcome line per call; unknown account answers the phase-3 fixed text; one content item, no structured content"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#never shows a title or a text, and never another user's messages"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#no write"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#answers the phase-3 fixed text for an unknown account, and writes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-line.test.ts#ends the answer of each listed tool with the line and leaves the rest of the answer as it is"
        status: pass
    human_judgment: false
  - id: D5
    description: "The connector's surface is pinned with list_sent (title, description, empty input, readOnlyHint true, destructiveHint false, effect none, no output schema); send_message is still the only destructive tool; no tool name matches recall, rappel, block, bloqu, delete, supprim or remove; recv03-guard and assume-breach pass unchanged with list_sent present"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#matches the 05-UI-SPEC title, description, input and annotations of list_sent"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#has no tool that recalls, deletes, blocks or unblocks (D40)"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#lists exactly the pinned production tools, byte for byte (golden file)"
        status: pass
      - kind: integration
        ref: "apps/server/test/recv03-guard.test.ts and apps/server/test/assume-breach.test.ts (unchanged)"
        status: pass
    human_judgment: false
  - id: D6
    description: "The URL allow-list accepts {PUBLIC_BASE_URL}/envois whole and still refuses /envois/<id>, /envois/<id>/rappeler, a query, a fragment, a trailing slash, another path and a look-alike host"
    requirement: SEND-04
    verification:
      - kind: unit
        ref: "apps/server/test/model-text.test.ts#the URL allow-list of phase 5 (UI-SPEC: exactly one form added)"
        status: pass
    human_judgment: false
  - id: D7
    description: "How each real Claude surface relays the /envois link and phrases the answer (live-test rule of phase 4)"
    verification: []
    human_judgment: true
    rationale: "Behaviour of the hosted Claude surfaces cannot be asserted by a test; it is a live check at the phase gate (05-09)"

duration: 13min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 04: list_sent Summary

**A read-only `list_sent` tool gives the user's Claude the same facts as the web page /envois (verified recipient, ISO date, size, one of six state phrases, at most 50 newest first, no title and no text, one link to /envois only while a message can still be recalled), and the connector's tools/list is re-pinned so that no tool can recall, delete, block or unblock.**

## Performance

- **Duration:** about 13 min (16:55 to 17:08 UTC, 2026-12-01)
- **Tasks:** 2 of 2, each tests first (RED) then the change
- **Files:** 11 changed (2 created), 5 commits measured from the ledger base 8a94260
- **Tests:** 1761 to 1780 vitest (+19: 13 in `list-sent.test.ts`, 5 in `model-text.test.ts`, 1 in `tool-surface.test.ts`, 2 reshaped), 43 node tests, `tsc` and Biome clean, `smoke-local.sh` passes (SMOKE OK, SMOKE PUBLIC OK)

## Accomplishments

- **Task 1 (14af2a4 RED, 9655eca):** `listSentText` and `sentStatePhrase` in `model-text.ts` (the six UI-SPEC phrases, header with the total, name sentence only for an active contact through `safeDisplayName`, recall line only when a listed row is recallable, limit line then closing line). `list-sent.ts` builds the answer from `listSent` plus one `COUNT`, parses every row with a strict zod object (the date a state's phrase prints must be present), answers the phase-3 fixed text for an unknown account and a fixed failure text for any unexpected throw, and is registered through `registerRelayTool` with effect `none` after `list_inbox`. The test file left by the interrupted run was complete and was reused as is (13 tests); it was committed first and failed on the missing module.
- **Task 2 (fb4f297 RED, 8548bab):** surface tests for the UI-SPEC title, description, input and annotations of `list_sent`, the name-pattern test (D40), the `list_sent` effect check, the `tool_outcome` log case, the whole-URL allow-list rules and the `listSentText` sweep with the hostile corpus; then the golden.
- **Golden diff review (acceptance criterion):** `git diff` of `tool-surface.golden.json` shows 16 insertions and 0 deletions: exactly one new entry, `list_sent`, between `list_inbox` and `open_message` in name order. Checked field by field against the 05-UI-SPEC « Model-facing text contract (delta) » table: name `list_sent`; title « Lister les messages envoyés »; description « Liste les messages envoyés par l'utilisateur : identifiant, destinataire vérifié, date, taille et état (livré, accepté, transmis, refusé, rappelé, expiré). Ne renvoie ni titre ni texte de message. »; input an empty object (`properties: {}`, same shape as `list_inbox`); annotations `{ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }`; no `outputSchema`. No other entry changed byte for byte. The golden was inserted by hand and the real `tools/list` of a connected account matches it exactly (the byte-for-byte test passes), so it is not a copy of an unreviewed output.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The URL allow-list and tool-name list of the test helper moved with Task 1, not Task 2**
- **Found during:** Task 1 (3 of 13 tests failed with « server-authored text breaks rule: url »)
- **Issue:** the plan puts `{PUBLIC_BASE_URL}/envois` in the helper in Task 2, but the Task 1 tests use `assertServerAuthoredText` on the recall line.
- **Fix:** `test/helpers/compromised-model.ts` gained the whole-URL form `/envois` (exactly one form, never `/envois/<id>` or a query) and `list_sent` in `CONNECTOR_TOOL_NAMES` in the Task 1 implementation commit. Task 2 then covers the rules with dedicated tests.
- **Files modified:** `apps/server/test/helpers/compromised-model.ts`
- **Commit:** 9655eca

**2. [Rule 1 - Test assumption] `pending-line.test.ts` enumerates the tools at run time and needs minimal arguments for each**
- **Found during:** full-suite run after Task 2 (1 failure: « no minimal arguments for tool list_sent »)
- **Issue:** the phase 4.1 « every tool carries the line » sweep has a table of arguments per tool name.
- **Fix:** added `list_sent: { args: () => ({}), repeatable: true }` with a comment. This also proves the owner's constraint: `list_sent` carries the count line like every tool and a second call is quiet because the handler signals no id.
- **Files modified:** `apps/server/test/pending-line.test.ts`
- **Commit:** 79e527a

**3. [Rule 3 - Blocking] The two tool lists named by the owner were not in the plan's file list**
- **Found during:** Task 2
- **Issue:** `phase4-interfaces.test.ts` and `spike-gate.test.ts` each pin the production tool list (seven).
- **Fix:** both gain `list_sent` (eight); `phase41-interfaces.test.ts` compares `CONNECTOR_TOOL_NAMES` with the golden and passes unchanged.
- **Files modified:** `apps/server/test/phase4-interfaces.test.ts`, `apps/server/test/spike-gate.test.ts`
- **Commit:** fb4f297

**Total deviations:** 3 (1 Rule 1, 2 Rule 3). **Impact:** none on scope or behaviour; only the order in which three test files were touched and two extra test files updated.

### Adaptations without a rule number

- The plan's fallback phrases `?? row.expiresAt` in `sentStatePhrase` exist only to satisfy the types; the adapter drops any row whose state lacks the date its phrase prints, so they are never reached from the tool.
- `list_sent` has no `markTainted`, no `outputSchema` and no `structuredContent` (acceptance greps all at the expected value: 1, 1, 0, 0, 1, 2).

## Authentication Gates

None.

## Issues Encountered

- None blocking. The first full run failed only on the `pending-line` table above; the second was fully green (66 files, 1780 tests, 43 node tests).

## Known Stubs

None.

## Threat Flags

None. No new route, table or trust boundary. T-05-16 (accepted residual D54: filtered, labelled, active contact only, no taint, corpus-tested), T-05-17 (golden, name-pattern test, only `send_message` destructive, `registerRelayTool` enforces `readOnlyHint` for effect none at build time), T-05-18 (`sender_id` in the WHERE of both reads, ciphertext never selected, canary test) and T-05-19 (one whole-URL form built from `env.PUBLIC_BASE_URL`, asserted by the sweep) are covered by tests.

## Hand-offs

- **05-05 and 05-06:** an end of contact writes state `expired` with `expires_at` at the closing time; `list_sent` already words it with the same phrase as a natural expiry and drops the recipient's name once the contact row is not `active`.
- **05-07:** `list_sent` never depends on the hourly run (read-time `effectiveState`).
- **05-08:** the connector tool count is now eight; any copy that says « sept outils » must follow.
- **05-09:** live check of how each Claude surface relays `{PUBLIC_BASE_URL}/envois` and phrases the six states (UI-SPEC « Items to confirm by real measurement »).

## Self-Check: PASSED

- Files exist (checked with `[ -f ]`): `apps/server/src/mcp/tools/list-sent.ts`, `apps/server/test/list-sent.test.ts`, `apps/server/src/read/model-text.ts`, `apps/server/src/mcp/server.ts`, `apps/server/test/tool-surface.golden.json`, `apps/server/test/tool-surface.test.ts`, `apps/server/test/helpers/compromised-model.ts`, `apps/server/test/model-text.test.ts`.
- Commits reachable from HEAD: 14af2a4, 9655eca, fb4f297, 8548bab, 79e527a (5, measured from the ledger base 8a94260).
- Acceptance greps: `"list_sent"` in `list-sent.ts` 1, `readOnlyHint: true` 1, `markTainted` 0, `outputSchema|structuredContent` 0, `Aucun message envoyé.` in `model-text.ts` 1, `registerListSentTool` in `server.ts` 2; golden `list_sent` 1, forbidden action names 0, `/envois` in `compromised-model.ts` 2.
- Plan verification: `vitest run` on `list-sent`, `tool-surface`, `model-text`, `recv03-guard`, `assume-breach`, `phase4-interfaces`, `spike-gate`, `phase41-interfaces` green; `pnpm -r run test` (1780 vitest, 43 node), `pnpm -r run typecheck`, `pnpm exec biome check .` green; `bash apps/server/scripts/smoke-local.sh` prints SMOKE PUBLIC OK.
