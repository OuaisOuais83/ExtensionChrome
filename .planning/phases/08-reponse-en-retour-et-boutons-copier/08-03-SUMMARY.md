---
phase: 08-reponse-en-retour-et-boutons-copier
plan: 03
subsystem: api
tags: [mcp-tool, reply-to-message, egress-gate, confirmation-page, golden]

requires:
  - phase: 08-reponse-en-retour-et-boutons-copier
    provides: prepareReply, the MessageContent union through the send core, held reply on /confirmer/:id (08-02)
provides:
  - "reply_to_message: the ninth tool of the connector (egress, destructive, open-world, idempotent), registered right after send_message"
  - "model-facing texts of the reply: sent, duplicate, held lines with the web link, not accepted, unavailable, invalid, conflict, failed"
  - "reply variant of /confirmer/:id (heading, destination, « En réponse à », exfiltration warning, buttons, cap and cannot-leave wording) and the Réponse tag on /envois-en-attente"
  - "the golden entry in both tool-surface golden files (additions only)"
affects: [08-04, 08-05, 08-06, 08-07, 08-08]

actuals:
  tokens: 13000
  tasks: 2
  commits: 4

plan_head_before: 70d2e784abad245b5d081ac2471a57889f6f1729
plan_head_after: 153f7d5a4885a5748d664cd79f3f3043f792541c

tech-stack:
  added: []
  patterns:
    - "A second egress tool goes through registerRelayTool: the wrapper alone decides replay, held or commit, so the taint gate is not re-implemented"
    - "The recipient of a reply is never an argument: the input schema has message_id, text and idempotency_key only"

key-files:
  created:
    - apps/server/src/mcp/tools/reply-to-message.ts
    - apps/server/test/reply-tracer.test.ts
  modified:
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/test/tool-surface.golden.json
    - apps/server/test/tool-surface.invitations.golden.json
    - apps/server/test/tool-surface.test.ts
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/spike-gate.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/pending-line.test.ts

key-decisions:
  - "The answers of the reply tool use ASCII spaces everywhere, including « 8 000 caractères » (the typography rule of assertServerAuthoredText forbids U+00A0), unlike briefRefusalText which uses U+00A0"
  - "The not-accepted refusal links {base}/messages/<id>: the test helper allow-list gained exactly that form (message id shape only), as UI-SPEC requires"
  - "send-message.ts now exports SendMessageOutputSchema, refusal and nameField so the reply output schema is that of send_message plus inReplyTo, with no copy to drift"
  - "On /confirmer/:id the reply variant keeps the identity facts (contact name, contact since, last read sender); only the facts listed by D125 change"
  - "The « ne peut plus partir » page of a reply links back to /messages (« Retour aux messages ») instead of /contacts: the usual cause is the message answered, not the contact"

patterns-established:
  - "A tool refusal and its structured answer are compared on content block 0: the phase 04.1 count line is a separate trailing block"

requirements-completed: []

coverage:
  - id: D1
    description: "Claude can reply: untainted the reply commits at once (sent, then duplicate on a repeat, one ledger row); after a read it is held, nothing leaves, and the answer carries the web link"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-tracer.test.ts#tool"
        status: pass
    human_judgment: false
  - id: D2
    description: "tools/list gains exactly reply_to_message in both goldens (additions only), the declared egress tools are send_message and reply_to_message, every other entry is byte-identical"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts; git diff --numstat c08f375 on both golden files: 96 added, 0 deleted"
        status: pass
    human_judgment: false
  - id: D3
    description: "Every answer is server-authored facts (rules of the model-facing contract, no reply text, no parent title); every refusal is isError with no structuredContent"
    requirement: REPLY-01
    verification:
      - kind: unit
        ref: "apps/server/test/model-text.test.ts#reply texts and reply-tracer#tool"
        status: pass
    human_judgment: false
  - id: D4
    description: "/confirmer/<reply> shows the reply variant (destination, message answered, exfiltration warning, one Untrusted part labelled Réponse, cancel before send, one primary, CSP_PAGE, no script); one click delivers the reply linked to its parent; a cap and a vanished parent have reply wording"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-tracer.test.ts#confirmation page"
        status: pass
    human_judgment: false
  - id: D5
    description: "No refusal oracle and no write: recv03-guard sweeps the new tool with the message id in every string argument"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/recv03-guard.test.ts (run in the targeted and in the full suite)"
        status: pass
    human_judgment: false

duration: 70min
completed: 2026-12-02
status: complete
---

# Phase 8 Plan 03: Le tracer de la réponse Summary

**reply_to_message, the ninth tool of the connector, sends an answer to the sender of a received and accepted message, holds it for the web after any read, and the confirmation page names the destination, the message answered and the exfiltration risk**

## Performance

- **Duration:** about 70 min
- **Completed:** 2026-12-02
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 16 (2 created, 14 modified)

## Accomplishments

- `registerReplyToMessageTool` (effect `egress`): input `message_id`, `text`, optional `idempotency_key`; prepare through `prepareReply` (every refusal is a fixed sentence, logged as `message_send` with `sendKind: "reply"` and the matching outcome); replay, held and commit mirror `send_message` (commit through `admitAndCommit`, arrival e-mail and push as for a brief). Registered right after `send_message`.
- Model-facing texts in `read/model-text.ts`: `replySentText`, `replyDuplicateText`, `replyHeldLines` (phase-4 lines plus « Réponse au message … » and « Ouvrir dans le navigateur pour confirmer : <url> », no « Pour que l'envoi parte » line), `replyNotAcceptedText`, `REPLY_UNAVAILABLE_TEXT`, `replyInvalidText`, `REPLY_CONFLICT_TEXT`, `REPLY_FAILED_TEXT`.
- Goldens: one entry added to both files (`git diff --numstat c08f375`: 96 added, 0 deleted each); the declared egress tools are `send_message` and `reply_to_message`.
- `/confirmer/:id` reply variant and `/envois-en-attente` Réponse tag (D125, D126); brief pages byte-identical (`confirm-page.test.ts` unchanged since `c08f375`).
- Suite: 2690 vitest (2674 at the start of the plan, 16 new) and 46 node tests; typecheck and Biome clean. `wrangler.jsonc` untouched; nothing deployed, no remote command run.

## Task Commits

1. **Task 1 RED:** `a3bb866` (test) failing tracer, text and golden tests plus the B1 edits
2. **Task 1 GREEN:** `43ee162` (feat) the tool, its texts and the ninth tool of the surface
3. **Task 2 RED:** `f121879` (test) failing tests of the confirmation page and the held list
4. **Task 2 GREEN:** `153f7d5` (feat) reply variant of `/confirmer/:id` and of `/envois-en-attente`

**Plan metadata:** committed after this file (docs: complete plan).

## B1 additive edits to v1 tests (listed as the orchestrator required)

Only the ninth tool was added; no assertion was removed or weakened.

- `test/spike-gate.test.ts`: `reply_to_message` added to `PRODUCTION_TOOLS`.
- `test/phase4-interfaces.test.ts`: same, so the `toEqual` and the `arrayContaining` hold.
- `test/tool-surface.test.ts`: pinned names list, egress list (two entries), writers list (four), destructive list (two, sorted), the test title now names both egress tools, and a `reply_to_message` case in the one-`tool_outcome`-line-per-call test.
- `test/helpers/compromised-model.ts`: `reply_to_message` in `CONNECTOR_TOOL_NAMES` (this also satisfies `phase41-interfaces.test.ts`, which compares that list with the golden), and the URL allow-list gained `{base}/messages/<message id>` (see deviation 2).
- `test/recv03-guard.test.ts`: not edited; it now also calls `reply_to_message` with the message id in every string argument and stays green (a plain refusal, no writes).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Two more v1 enumerations of the tool set went red, not listed by the orchestrator**
- **Found during:** Task 1 full-suite run
- **Issue:** `test/phase5-interfaces.test.ts` asserted exactly eight production tools, and `test/pending-line.test.ts` requires minimal arguments for every listed tool.
- **Fix:** additive edits of the same kind as B1: `toHaveLength(9)` (and « nine tools » in the title) in phase5-interfaces; an entry for `reply_to_message` in the pending-line table (the message still waits for the reader's decision, so the answer is the fixed refusal, the same twice, followed by the count line like any answer).
- **Files modified:** `apps/server/test/phase5-interfaces.test.ts`, `apps/server/test/pending-line.test.ts`
- **Committed in:** `43ee162`

**2. [Rule 2 - Missing critical] The helper URL allow-list could not accept the not-accepted refusal**
- **Found during:** Task 1 (RED design)
- **Issue:** `assertServerAuthoredText` allows `{base}/messages` exactly; the UI-SPEC text of the « not accepted yet » refusal links `{base}/messages/<parentId>`.
- **Fix:** added one allowed form, `{base}/messages/msg_<22 chars>`, to `test/helpers/compromised-model.ts`. No other form was loosened; the link only ever appears for the caller's own message.
- **Committed in:** `a3bb866`

**3. [Rule 1 - Spec reconciliation] ASCII thousands separator in « 8 000 caractères »**
- **Issue:** the UI-SPEC says to reuse the brief reasons, but `briefRefusalText` writes `8 000` and the model-facing typography rule forbids U+00A0 (the plan itself says « ASCII spaces »).
- **Fix:** `replyInvalidText` formats the bound with an ASCII space, derived from `REPLY_LIMITS` so it cannot drift.
- **Committed in:** `43ee162`

**4. [Rule 3 - Scope] Three helpers of `send-message.ts` exported**
- `SendMessageOutputSchema`, `refusal` and `nameField` gained `export` (no behaviour change) so the reply tool reuses them. `send-message.ts` is not in the plan's file list; the change is three keywords.

---

**Total deviations:** 4 auto-fixed. **Impact on plan:** none on behaviour; all inside the tool surface and its tests.

## Issues Encountered

- Orchestrator note W1: the verify commands are `pnpm` invocations. They were written to a scratch script and checked: `[VALIDATED: bash -n verify-08-03.sh]` (scratchpad, not in the repo), then each command was run for real and passed.
- The open_message answer to a reply that its receiver has not accepted is the existing plain « pas encore été accepté » text (not an error), as for a brief; the test asserts exactly that.
- Commit trailer: the dispatch notes name Opus 5.5; the session attribution names Claude Sonnet 5.5, which wrote these commits. The commits carry the Sonnet 5.5 line, the same as 08-01 and 08-02.

## Known Stubs

None. `REPLY_PART_LABEL` and the open_message title of a reply (first canonical line) remain the 08-02 placeholders, owned by 08-04; the reply tool is not deployed (nothing is deployed in this phase).

## Threat Flags

None beyond the plan's threat model. The new surface is the one tool the plan declares.

| Threat | Mitigation in this plan |
|--------|-------------------------|
| T-08-09 (exfiltration through a reply) | the egress wrapper holds every reply after a read (test: held, no message row, one pending row with `reply_to_id`); the confirmation page shows the exact text, the destination, the message answered and the plain warning |
| T-08-10 (a tool that confirms) | no tool confirms or accepts (FORBIDDEN_NAME test on the new name); release only by the cookie-session same-origin POST of `/confirmer/:id/envoyer` |
| T-08-11 (model-facing text) | every answer passes `assertServerAuthoredAnswer`; the reply text and the parent's title are never echoed (tests with canaries) |
| T-08-12 (flooding) | commit through `admitAndCommit` and the held-send caps; the call rate per grant is the wrapper's; the cap on the page is tested with the reply wording |

## User Setup Required

None. Nothing deployed, no remote command run.

## Next Phase Readiness

Ready for 08-04 (reply rows, thread sections, reading view). Notes for it:
- `list_inbox` shows the reply as « en attente d'acceptation » already; the thread sentences of the UI-SPEC (« Réponse à votre message … ») are still to add there and in `list_sent`.
- `/confirmer/:id` decided pages (confirmed, cancelled, expired) are still the brief wording for a reply (heading « Cet envoi a déjà été confirmé »); the UI-SPEC does not give reply wording for them.

---
*Phase: 08-reponse-en-retour-et-boutons-copier*
*Completed: 2026-12-02*

## Self-Check: PASSED

- Created files present: `apps/server/src/mcp/tools/reply-to-message.ts`, `apps/server/test/reply-tracer.test.ts`
- Commits present on HEAD: `a3bb866`, `43ee162`, `f121879`, `153f7d5`
- Acceptance criteria re-run: `"reply_to_message"` in both goldens (96 lines added, 0 deleted vs `c08f375`), `effect: "egress"` 1 in the tool file, `Ouvrir dans le navigateur pour confirmer` 1 in model-text.ts, `Confirmer cette réponse` 1 and `Envoyer la réponse` 1 in confirmer.tsx, `git diff --quiet c08f375 -- apps/server/test/confirm-page.test.ts` exit 0, `wrangler.jsonc` unchanged
- Plan verification: targeted files green (202 and 97 tests), full suite 118 files and 2690 tests, 46 node tests, `pnpm -r run typecheck` and `biome check .` clean
