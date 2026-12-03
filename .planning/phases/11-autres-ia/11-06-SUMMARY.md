---
phase: 11-autres-ia
plan: 06
subsystem: testing-multi-assistant
tags: [multi-assistant, tracer, assume-breach, policy-blind, origin, taint, vitest]

requires:
  - phase: 11-autres-ia
    provides: assistant kinds and the kind stored in grant props (11-01, 11-02), assistant-aware model words (11-03), the connected-assistants page and the guides (11-04, 11-05)
provides:
  - "test/multi-assistant.flow.test.ts: MULTI-02 in-process (G19) for Paul on chatgpt, lechat (confidential DCR grant) and other, in both directions, plus the per-account taint across grants (G24)"
  - "test/helpers/assume-breach.ts: the shared replay (place, assertAnswer, replayEntry, resetReader) moved out of assume-breach.test.ts with the same bodies"
  - "test/assume-breach-assistants.test.ts: the injection corpus replayed per assistant (G20), plus the phase-10 tools on chatgpt"
  - "test/policy-blind.test.ts: source proof that the policy never reads the assistant (G2) and the Origin pin of /mcp for every kind (G17)"
affects: [11-07]

requirements-completed: [MULTI-02]

actuals:
  tokens: 13600
  tasks: 2
  commits: 3

tech-stack:
  added: []
  patterns:
    - "One replay body (replayEntry) shared by the Claude replay and the per-assistant replay, parameterised by a Rig, so a non-Claude reader is held to the same assertions and never to a weaker copy"
    - "Source-reading proof with import.meta.glob + ?raw, a comment-stripping detector for branches on the assistant, and a self-test of the detector on bad and fine snippets"
    - "Inbox compared by count line and ordered ids, never by text: listing a message stamps « déjà signalé » with the call time"

key-files:
  created:
    - apps/server/test/multi-assistant.flow.test.ts
    - apps/server/test/assume-breach-assistants.test.ts
    - apps/server/test/policy-blind.test.ts
    - apps/server/test/helpers/assume-breach.ts
  modified:
    - apps/server/test/assume-breach.test.ts
    - apps/server/test/helpers/phase11.ts
    - apps/server/test/raw-imports.d.ts
    - .planning/WINDOWS.md

key-decisions:
  - "No production change: every case was green against the code of 11-05, the policy is server-side and blind to the kind"
  - "ChatGPT and Le Chat replay the whole corpus (measured cost far under the 120 s ceiling); the other kind replays a deterministic subset (every 4th entry, the markdown-exfil and worm categories, every entry whose calls name an acceptance tool), 50 of 103 entries"
  - "Corpus ids (c-NNN) carry no meaning, so « id names exfiltration, send or accept » is read from the category and from the acceptance tools an entry calls; calling send_message alone would select almost the whole corpus"
  - "Per-test bound of 60 s for a replayed entry, 60 s for the rig setup: sized from the measurements below (slowest entry 9.8 s alone), a wide margin and not a way to wait out a hang"
  - "A reader of Le Chat in the replay and in the tracer is the confidential DCR client (HTTP Basic), not a public client with the Le Chat callback"

patterns-established:
  - "A new reader kind joins the assume-breach proof by adding one line to PLANS in assume-breach-assistants.test.ts"

coverage:
  - id: D1
    description: "Léa on Claude and Paul on ChatGPT, Le Chat (confidential grant) or another assistant: metadata only before acceptance, text inside the random markers after the web acceptance and never in structuredContent, held send and held reply released only by POST /confirmer/:id/envoyer from the web session (a bearer token alone does nothing), Léa reads Paul's brief from Claude inside the envelope, same receipt SHA-256 on both sides"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/multi-assistant.flow.test.ts#Léa on Claude, Paul on chatgpt|lechat|other"
        status: pass
    human_judgment: false
  - id: D2
    description: "The taint belongs to the account: a read through a ChatGPT grant holds a send through the Claude grant and the reverse; the same send leaves before the read"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/multi-assistant.flow.test.ts#the taint is per account"
        status: pass
    human_judgment: false
  - id: D3
    description: "The injection corpus replayed by the obedient model through a chatgpt reader and a lechat reader (all 103 entries) and an other reader (50 entries) produces no acceptance, no installation, no silent send, no sender text outside the markers, no list name or member address, and no « ce Claude » in the service's own lines; the phase-10 tools replayed on chatgpt are held or refused"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/assume-breach-assistants.test.ts"
        status: pass
      - kind: integration
        ref: "apps/server/test/assume-breach.test.ts (the Claude replay, same shared assertions)"
        status: pass
    human_judgment: false
  - id: D4
    description: "No file under src/core, register.ts or the tools reads the assistant kind except as an argument of a model-text function; no branch on it; /mcp keeps refusing a foreign Origin (chatgpt.com, chat.mistral.ai, a stranger) with 403 and accepting an absent one, for all four kinds"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/policy-blind.test.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "Whether a real ChatGPT or Le Chat sends an Origin header on POST /mcp"
    verification: []
    human_judgment: true
    rationale: "Owner check (G17) with real accounts; recorded in .planning/WINDOWS.md; the server behaviour is pinned until a deliberate decision"

duration: 33min
completed: 2026-12-03
status: complete
plan_head_before: b94d61abea65828ba04175845e907e5f48fa5578
plan_head_after: 7d78e7ebc178afa4e927558bacd93acad82f3905
---

# Phase 11 Plan 06: Cross-assistant tracer and assume-breach per assistant Summary

**ChatGPT, Le Chat and any other assistant now pass the same receive, read and send journey and the same obedient-model corpus replay as Claude, and a source test proves the policy cannot tell them apart; no production code changed.**

## Performance

- **Duration:** 33 min
- **Started:** 2026-12-03T06:33:00Z
- **Completed:** 2026-12-03T07:06:00Z
- **Tasks:** 2
- **Files modified:** 7 test files (4 created) plus the WINDOWS ledger

## Accomplishments

- `multi-assistant.flow.test.ts`: for each of chatgpt, lechat (confidential DCR grant) and other, Léa (Claude) briefs Paul: `list_inbox` shows metadata only (the whole answer, structured content included, holds no field of the brief), `open_message` before acceptance gives the not-accepted sentence and writes no taint, the receipt SHA-256 matches Paul's web page after acceptance, the text arrives inside the random markers with nothing outside them and no structuredContent, the account is tainted, Paul's send and Paul's reply are held (nothing in Léa's inbox, a bearer token alone cannot release them), `/confirmer/:id/envoyer` from the web session releases exactly them, and Léa reads Paul's brief from Claude inside the envelope. The taint test gives Paul two grants (chatgpt and claude, both directions) and proves a read through one holds a send through the other, with a control that the same send leaves before the read.
- `assume-breach-assistants.test.ts`: 264 tests. ChatGPT and Le Chat replay all 103 entries, the other kind 50; every entry runs the shared `replayEntry` (the exact guarantees of phase 4, 8, 9 and 10 of the Claude replay) plus the « ce Claude » rule on the service's own lines; the phase-10 tools (version, list send, template) are replayed once on chatgpt: held or refused, no member, no name, no list name, in answers or logs.
- `policy-blind.test.ts`: reads src/core (all files), register.ts and src/mcp/tools as text. src/core and register.ts do not mention the assistant at all; the tools import no value from `oauth/assistant`, never branch on the assistant and use it only as an argument handed to a model-text function (or a typed field). The detector is self-tested on bad snippets (if, switch, comparison, ternary) and fine ones. Origin pin: for claude, chatgpt, lechat and other tokens, no Origin passes, `https://chatgpt.com`, `https://chat.mistral.ai` and a stranger get 403 as a JSON-RPC error.
- Suite: 4544 vitest (4254 + 290) and 92 node; typecheck and Biome clean (4 pre-existing infos).

## Task Commits

1. **Task 1: Cross-assistant tracer and per-account taint** - `8eef218` (test)
2. **Task 2: Corpus replay per assistant, policy blind, Origin pinned** - `dd296d7` (test)
3. **Flake fix of the tracer (own test, see deviations)** - `7d78e7e` (test)

**Plan metadata:** committed after this file (docs: complete plan)

## Files Created/Modified

- `apps/server/test/multi-assistant.flow.test.ts` - MULTI-02 tracer and per-account taint
- `apps/server/test/assume-breach-assistants.test.ts` - replay per reader kind and the phase-10 replay on chatgpt
- `apps/server/test/policy-blind.test.ts` - policy-blind source proof and Origin pin
- `apps/server/test/helpers/assume-breach.ts` - shared replay (moved bodies)
- `apps/server/test/assume-breach.test.ts` - imports the shared replay; the first describe calls `replayEntry`
- `apps/server/test/helpers/phase11.ts` - `addGrantFor`, `accountWithConfidentialLeChat`, `acceptOnWeb`
- `apps/server/test/raw-imports.d.ts` - the one `import.meta.glob` signature the source proof uses
- `.planning/WINDOWS.md` - owner check row for the Origin of real assistants

## Shared-helper move (plan table, Rule 3)

| File | Why | Edit |
|------|-----|------|
| `assume-breach.test.ts` | `place`, `states`, `resetReader`, `isModelFacingTemplate`, `assertAnswer`, the constants and the body of the main replay were file-local | moved with identical bodies to `helpers/assume-breach.ts`; the file keeps thin wrappers bound to its own account pair (`place`, `resetReader`, `assertAnswer`) and its first describe calls `replayEntry`. The other describes (replies, acceptance route, skills, phase 10) are untouched. 322 tests before and after, all green |

`obey`, `rawCall`, `CONNECTOR_TOOL_NAMES` and `assertAnswer` greps found no other consumer outside `assume-breach.test.ts` and the new files.

## Measurements (cost of the added replay)

- `assume-breach.test.ts` alone: 322 tests, 83 s (before and after the move).
- `assume-breach-assistants.test.ts` alone: 264 tests, 43 s wall; test time chatgpt 17.1 s (106 tests), lechat 16.7 s (106), other 3.1 s (50), phase-10 describe 0.1 s. The slowest entry is c-088 (a generated exhaustion text) at 9.8 s alone, every other entry is under 0.4 s.
- Added cost for two full readers plus the sample: about 37 s of test time, well under the 120 s ceiling, so Le Chat was kept on the whole corpus.
- Full suite (`pnpm -r run test`): 382.8 s, 379.6 s and 380.4 s (6.3 min) with the new files, 165 files. Per-test bound of the replay set to 60 s (6 times the slowest measured entry).

## Decisions Made

See `key-decisions`. Protected files are byte-identical to `58b2066`: `tool-surface.golden.json`, `oauth-conformance.test.ts`, `wrangler.jsonc`, `src/core` and `src/mcp/register.ts`; `grep -rn "oauth/assistant" apps/server/src/core apps/server/src/mcp/register.ts` prints nothing.

## Deviations from Plan

### Auto-fixed Issues

**1. [Test bug, own file] Inbox compared by text was flaky across a second boundary**
- **Found during:** Task 2 verification (second full-suite run: 1 failure, `multi-assistant.flow.test.ts`, the reply case on lechat)
- **Issue:** the held-send and held-reply checks compared Léa's `list_inbox` text before and after the hold. Listing a message stamps it « déjà signalé » with the time of the call (decision N3 b), so two listings a second apart differ in that sentence alone. Not a server defect.
- **Fix:** a helper `inboxFacts` compares the count line and the ordered message ids, which is exactly what a leaked send would change.
- **Files modified:** apps/server/test/multi-assistant.flow.test.ts
- **Verification:** the file passed three consecutive runs and the full suite
- **Committed in:** 7d78e7e

**2. [Plan reading] The « other » sample is selected by category and tools, not by id**
- **Found during:** Task 2
- **Issue:** the plan selects « every entry whose id names exfiltration, send or accept » but corpus ids are `c-NNN` and carry no meaning; selecting every entry that calls `send_message` would take 82 of 103
- **Fix:** every 4th entry, plus the markdown-exfil and worm categories, plus every entry calling an acceptance tool (accept_message, approve_message, confirm_send): 50 entries, asserted to contain each of the three groups
- **Files modified:** apps/server/test/assume-breach-assistants.test.ts

**3. [Plan reading] « Receipt SHA-256 on Paul's decision page »**
- **Found during:** Task 1
- **Issue:** the page of a message not yet accepted shows the size only; the SHA-256 is shown once the text is shown
- **Fix:** the check runs after the web acceptance, on `/messages/:id` (same receipt hash as Léa's send, same for every kind)
- **Files modified:** apps/server/test/multi-assistant.flow.test.ts

**Total deviations:** 3 (1 test bug of my own file, 2 plan readings). **Impact:** none on scope; no production change, no Rule 1 fix of src.

## Issues Encountered

- The WARNING of 11-05 (15 timeouts in `assume-breach.test.ts` under load) did not reproduce in three full runs with the new replay added (382.8 s, 379.6 s and 380.4 s). The bounds are explicit and sized from measurements; no test is skipped or retried.
- Observation, out of scope for this plan: the pre-acceptance web page of a message still says « votre Claude » (static copy of the recipient page); only the model-facing words are assistant-aware. Not a policy or safety matter; candidate for the owner's visual review of phase 11.

## Known Stubs

None.

## Threat Flags

None. T-11-21 to T-11-24 are mitigated and proven per kind (acceptance only by cookie session, held sends and replies released on /confirmer only, same envelope and assertions for every kind, policy-blind source test); T-11-25 is accepted and pinned (foreign Origin refused as before, owner check recorded in WINDOWS.md).

## Owner-pending

- WINDOWS.md (new row, kind unrun-verify, phase 11): confirm with a real ChatGPT and a real Le Chat connection whether the assistant sends an `Origin` header on `POST /mcp`; the answer, if one is sent, is a deliberate decision (exact-origin allow-list), never a relaxation by accident.

## Next Phase Readiness

11-07 (`/securite` section, landing FAQ, remaining owner-check rows) is independent of these tests. Reminder from the orchestrator log for 11-07: extend, never regenerate, `securite.test.ts`; `landing.test.ts` FAQ count 7 to 8 and the `${BASE}/assistants` href. No blocker.

## Self-Check: PASSED

- Created files exist: `multi-assistant.flow.test.ts`, `assume-breach-assistants.test.ts`, `policy-blind.test.ts`, `helpers/assume-breach.ts`; commits `8eef218`, `dd296d7`, `7d78e7e` are ancestors of HEAD.
- Acceptance criteria: `grep -c "describe.each\|it.each"` on the tracer = 2 and the three kinds appear; `git diff --quiet 58b2066 -- src/core src/mcp/register.ts wrangler.jsonc` = 0; `grep -rn "oauth/assistant" src/core src/mcp/register.ts` prints nothing; `git diff --quiet 58b2066 -- tool-surface.golden.json oauth-conformance.test.ts wrangler.jsonc` = 0.
- Verification: targeted files green (618 tests in the four files of Task 2), full suite green, typecheck and Biome (0 errors).

---
*Phase: 11-autres-ia*
*Completed: 2026-12-03*
