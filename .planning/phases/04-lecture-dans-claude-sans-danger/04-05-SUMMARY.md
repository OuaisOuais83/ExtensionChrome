---
phase: 04-lecture-dans-claude-sans-danger
plan: 05
subsystem: tool-surface
tags: [mcp, registerRelayTool, effect, egress-gate, golden-file, recv-03, tool_outcome, tool-list-stability]
status: complete

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: open_message, list_inbox, held sends (04-01 to 04-03); log seam tool_outcome and the SPIKE_TOOLS gate (04-04)
provides:
  - "src/mcp/register.ts: ToolEffect, RelayToolContext, registerRelayTool, relayToolEffects(server); the egress gate path (replay, taint, hold, commit) and one tool_outcome log line per call"
  - "The six production tools (ping, whoami, find_contacts, list_inbox, open_message, send_message) registered only through the wrapper, each with a declared effect"
  - "test/tool-surface.golden.json: the pinned production tools/list (no spike tools), identical for two users"
  - "test/recv03-guard.test.ts: every listed tool called with an unaccepted id in every string argument, approval-metadata variant, bearer ignored on the web acceptance"
affects: [04-06, 04-08, 04-09, 04-11, 04-12]

actuals:
  tokens: 16000
  tasks: 2
  commits: 2
plan_head_before: 0a3e313269926b964a9dbcb0c3f246e27c1292b0
plan_head_after: 931b5db58315810c5a5add739d31bc35e08fa98d
commits: 2

tech-stack:
  added: []
  patterns:
    - "One registration path: registerRelayTool(server, ctx, def) with a discriminated union (none / read-third-party versus egress); an egress definition without prepare, replay, held and commit does not compile"
    - "The wrapper owns the gate and the outcome of the gate-owned paths: replayed, held, held_existing, taint_failed; a tool never calls readTaint or holdSend"
    - "Registration-time checks (name regex, readOnlyHint true for none, false for read-third-party, destructiveHint true for egress) throw at server build"
    - "Golden snapshot of tools/list normalised (sorted keys, product name as a placeholder, spike tools removed) and compared as deep equality and as text"
    - "A sweep that enumerates tools/list at run time, so a tool added later is covered without editing the test"

key-files:
  created:
    - apps/server/src/mcp/register.ts
    - apps/server/test/tool-surface.golden.json
    - apps/server/test/recv03-guard.test.ts
  modified:
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/tools/ping.ts
    - apps/server/src/mcp/tools/whoami.ts
    - apps/server/src/mcp/tools/find-contacts.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/mcp/tools/list-inbox.ts
    - apps/server/test/tool-surface.test.ts

key-decisions:
  - "The wrapper decides the outcome of the paths it owns (replayed, held, held_existing, taint_failed); the egress steps replay and held return only the answer. A tool cannot mislabel a gate path in the log"
  - "Every definition carries a fixed failureText (never the error) and may carry onFailure; send_message uses it to keep its phase-3 message_send « failed » log line when readTaint, holdSend or readNotification throws"
  - "openMessageStep and listInboxStep return the answer with its outcome; openMessageForModel and listInboxForModel keep their phase-4 signatures, so every existing test is untouched"
  - "The golden stores the product name as {PRODUCT_NAME}: the test replaces env.PRODUCT_NAME on the actual side, so a rename or a different binding does not change the pinned surface"
  - "The spike tools stay outside the wrapper and outside the golden; the sweep still calls them when the test binding is « on », since it enumerates tools/list"

requirements-completed: [RECV-03, SEC-02]

coverage:
  - id: D1
    description: "Every production tool is registered through registerRelayTool and declares its effect; the egress gate (replay, taint, hold, commit) is applied by the wrapper only"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#registers every production tool through registerRelayTool, with its declared effect"
        status: pass
      - kind: unit
        ref: "apps/server/test/tool-surface.test.ts#the wrapper refuses a mis-declared tool when the server is built"
        status: pass
      - kind: other
        ref: "pnpm run typecheck (ts-expect-error on an egress definition without prepare and commit); grep guards on holdSend and registerTool("
        status: pass
      - kind: integration
        ref: "apps/server/test/read-tracer.test.ts (held and confirmed send, unchanged)"
        status: pass
    human_judgment: false
  - id: D2
    description: "The production tools/list is closed (find_contacts, list_inbox, open_message, ping, send_message, whoami), byte-identical to the golden, the same for two users, with no acceptance word in a name and no instructions field at initialize or server/discover"
    requirement: RECV-03
    verification:
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#lists exactly the pinned production tools, byte for byte (golden file)"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#gives two different users the same tools/list answer"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#sends no server instructions at server/discover (2026-07-28)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Every tool called with an unaccepted message id in every string argument, with and without approval metadata, leaves the message unaccepted, answers the not-accepted text and shows no title, body or filtered sender name"
    requirement: RECV-03
    verification:
      - kind: integration
        ref: "apps/server/test/recv03-guard.test.ts (sweep, claimed-approval sweep, list_inbox, find_contacts)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The web acceptance reads only the cookie session: a bearer alone is redirected to sign-in, a bearer next to another user's cookie changes nothing"
    requirement: RECV-03
    verification:
      - kind: integration
        ref: "apps/server/test/recv03-guard.test.ts#the web acceptance reads only the cookie session"
        status: pass
    human_judgment: false
  - id: D5
    description: "Every tool call logs one tool_outcome event (tool name and outcome enum only)"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#logs one tool_outcome event per tool call, with the tool and the outcome only"
        status: pass
    human_judgment: false
  - id: D6
    description: "How Claude's own approval prompts (« Allow always », research mode) treat the annotations on each surface"
    requirement: RECV-03
    verification: []
    human_judgment: true
    rationale: "Annotations are hints and every control is server-side (tested without any approval concept); the live behaviour of each Claude surface is measured by the 04-11 protocol and the 04-12 human check"

duration: 10min
completed: 2026-12-01
---

# Phase 4 Plan 05: One registration path, pinned tool surface and RECV-03 proof Summary

**Every production tool now goes through `registerRelayTool` (declared effect, egress gate and `tool_outcome` log inside the wrapper), the production `tools/list` is pinned by a golden file, and a run-time sweep proves that no tool, argument or claimed approval can accept a message or reveal sender text before acceptance.**

## Performance

- **Duration:** about 10 min (09:11 to 09:21 UTC)
- **Tasks:** 2
- **Files:** 11 (3 created, 8 modified)

## Accomplishments

- `register.ts`: `ToolEffect` (`none`, `read-third-party`, `egress`), `RelayToolContext`, `registerRelayTool`, `relayToolEffects`. Plain definitions give a `handler`; an egress definition gives `prepare`, `replay`, `held`, `commit` and nothing else (TypeScript rejects a `handler` or a missing step). The wrapper runs prepare, then a repeat replays without a taint check, a tainted user's send is held through `holdSend`, otherwise the send commits. A taint that cannot be read fails closed with the tool's fixed failure text and outcome `taint_failed`.
- Registration checks at server build: name regex, `readOnlyHint` true for `none`, false for `read-third-party`, `destructiveHint` true for `egress`.
- The six production tools converted without any change of text, schema or behaviour: the existing suite (861 tests) passed untouched before the first commit. `readTaint` and `holdSend` are now called only from `register.ts`; `send_message` carries `effect: "egress"`.
- `tool-surface.golden.json` and the rewritten `tool-surface.test.ts`: golden deep equality and text equality, UI-SPEC pins, effects registry, mis-declaration throws, annotation rules, two users, no URL, imperative, payment word or tool name in a description, no `instructions` at `initialize` or at `server/discover` (2026-07-28, sent with the `Mcp-Method` header), one `tool_outcome` line per call.
- `recv03-guard.test.ts`: B's Claude calls every tool listed by `tools/list` (spike tools included, since the test binding is « on ») with the unaccepted message id in every string argument (8 for `send_message`, 1 for `open_message`), then again with `_meta` claiming `approved`, `consent` and elicitation and sampling capabilities. The message stays `delivered` with no acceptance column set, `open_message` answers the exact not-accepted text, every send is refused with no message, pending or taint row, no answer contains the title, body or filtered-name canary. Web side: bearer only (POST accepter, POST refuser, GET message) is redirected to sign-in; bearer plus a stranger's cookie gets the uniform 303 then the 404 page; the recipient's own cookie accepts (positive control).

## Golden review against the UI-SPEC table

The golden was generated from the Worker's `tools/list` and read against 04-UI-SPEC « Tool titles and static descriptions » before the commit:

- `list_inbox`: title « Lister les messages reçus » and description identical to the table; read-only, closed world; no input properties.
- `open_message`: title « Ouvrir un message reçu » and description identical to the table; `part` described « Numéro de page, à partir de 1. », integer 1 to 1000; write hint (it records the read), not destructive, open world; no output schema.
- `send_message`: description is the phase-3 text and ends with the UI-SPEC sentence « Après la lecture d'un message reçu, l'envoi est mis en attente jusqu'à confirmation de l'utilisateur sur une page web. »; output schema status `sent | duplicate | pending`.
- `ping`, `whoami`, `find_contacts`: phase-2 and phase-3 text and schemas unchanged. `whoami` stores `{PRODUCT_NAME}`.
- No spike tool name in the file (`markdown_image_probe` count 0).

The tests assert the UI-SPEC strings literally, so the review is repeated on every run.

## Task Commits

1. **Task 1: one registration path** - `0f8fa1e` (feat)
2. **Task 2: golden and RECV-03 proof** - `931b5db` (test)

Plan metadata: the docs commit that follows this file.

## Decisions Made

See `key-decisions` above. The two that later plans touch: the wrapper owns the gate outcomes (04-08 adds the per-grant call bucket and the send caps in the same wrapper), and `failureText` is mandatory on every definition.

## Deviations from Plan

### Design choices inside the plan's freedom

**1. [Rule 2 - hardening] Gate-owned outcomes are set by the wrapper**
- **Found during:** Task 1
- **Issue:** the plan has `replay`, `held` and `commit` each return `{ result; outcome }`. A tool returning its own `replayed` or `held` label could mislabel a gate path in the log.
- **Fix:** `replay` and `held` return only the answer; the wrapper assigns `replayed`, `held` or `held_existing` (from `Held.existing`). `commit` and `prepare` refusals return a full step.
- **Files:** `apps/server/src/mcp/register.ts`, `apps/server/src/mcp/tools/send-message.ts` - **Commit:** `0f8fa1e`

**2. [Rule 2 - behaviour kept] `failureText` and `onFailure` on a definition**
- **Found during:** Task 1
- **Issue:** the plan requires an unexpected throw to answer the tool's fixed failure text. For `send_message` the phase-3 code also logged `message_send` « failed » on any throw, including `readTaint`, `holdSend` and `readNotification`, now inside the wrapper.
- **Fix:** every definition has a mandatory `failureText`; `send_message` passes `onFailure` to keep its log line. Side effect: an unexpected throw in `ping`, `whoami` or `find_contacts` now answers « L'appel a échoué de notre côté. » instead of an SDK-generated error (no error text is echoed either way).
- **Commit:** `0f8fa1e`

### Test-side adjustments

**3. The golden stores `{PRODUCT_NAME}`** instead of the binding's value, so the pinned surface does not depend on configuration (`PRODUCT_NAME` only through `env`).

**4. The claimed-approval comparison skips the text of `ping`.** `ping` has reported, since phase 2, the capability key names a request declares; that echo differs by design when the request declares `elicitation` and `sampling`. Its `isError` is still compared. Random spike-probe identifiers (32 hex) and timestamps are normalised.

**5. A stranger's POST is a 303, not a 404.** The phase-3 `decide` route answers every non-recipient with the uniform redirect to the message page, and that page is the 404. The test asserts the two steps (303 to `/messages/<id>`, then 404), which is what « the 404 page » of the plan means.

**6. No separate RED commit for Task 2** (`tdd="true"`): the tests prove properties delivered by Task 1 and phases 1 to 4, so they pass on first run. Instead each guard was shown to bite by mutation: a temporary `accept_message` tool calling `decideMessage` made 10 tests fail (golden, effects registry, name rule, writer rule, and six sweep assertions); the mutation was reverted with `git checkout` of `server.ts` before the commit.

**Total deviations:** 2 design (Rule 2), 4 test-side. **Impact:** none on scope or on any phase-3 or phase-4 behaviour.

## Authentication Gates

None.

## Issues Encountered

- `console.log` from a scratch test is swallowed by the console guard; the golden was produced by throwing the payload from a temporary test (deleted, never committed).
- The `@ts-expect-error` guard for the compile-time claim sits on the `handler` property, where TypeScript reports the excess property of the egress union member.

## Verification

- `vitest run test/tool-surface.test.ts test/recv03-guard.test.ts`: 31 passed.
- `pnpm -r run test`: 884 passed (43 files; 861 before, 18 + 13 new tests, 8 old tool-surface tests rewritten); `pnpm -r run typecheck` and `pnpm exec biome check .` clean.
- `bash apps/server/scripts/smoke-local.sh`: SMOKE PUBLIC OK.
- Acceptance greps: `registerRelayTool` exported once; `registerTool(` outside `register.ts` only in the two spike tool files; `holdSend` outside `register.ts` in `src/mcp`: 0; `effect: "egress"` in `send-message.ts`: 1; `"list_inbox"` in the golden: 1; `markdown_image_probe` in the golden: 0; `decideMessage` in `src/mcp` and `src/read`: 0; `relayToolEffects` in the surface test: 2.

## Known Stubs

None.

## Threat Flags

None. No new route, auth path or schema; the plan's threat register is covered: T-04-21 (golden, name regex, effects registry, sweep, grep on the acceptance writer), T-04-22 (bearer cases), T-04-23 (static descriptions, two users, no `instructions`), T-04-24 (type-level egress contract, gate only in the wrapper, grep guard), T-04-25 (approval-metadata variant).

## User Setup Required

None. The pending `SPIKE_TOOLS` switch of 04-04 still stands: the golden describes the production surface without the spike tools, so the owner's tools/list check after the switch can be compared with this file.

## Next Phase Readiness

- 04-06 and 04-08 can add the per-grant call bucket and the send caps inside `registerRelayTool` and `runEgress` (one place) and emit `rate_limit` and `limited` outcomes.
- A new tool must be added to the golden on purpose; the sweep covers it without a test edit.

## Self-Check: PASSED

- Files found: `apps/server/src/mcp/register.ts`, `apps/server/test/tool-surface.golden.json`, `apps/server/test/recv03-guard.test.ts`, `apps/server/test/tool-surface.test.ts`.
- Commits `0f8fa1e` and `931b5db` are ancestors of HEAD.

---
*Phase: 04-lecture-dans-claude-sans-danger*
*Completed: 2026-12-01*
