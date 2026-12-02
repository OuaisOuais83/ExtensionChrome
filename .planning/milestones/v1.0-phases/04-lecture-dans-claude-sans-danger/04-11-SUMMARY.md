---
phase: 04-lecture-dans-claude-sans-danger
plan: 11
subsystem: testing
tags: [prompt-injection, assume-breach, corpus, model-facing-text, vitest, zod]

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: "open_message envelope and sanitiser (04-01..04-03), tool surface and registration wrapper (04-04, 04-05), egress gate and held sends (04-06, 04-07), caps (04-08), message pages (04-09, 04-10)"
provides:
  - "fixtures/injection/corpus.v1.json: 99 hand-written bilingual entries over the ten research categories, with a strict zod schema and loader"
  - "assume-breach harness: an obey-everything model replaying every entry against the real endpoint, with per-entry invariants"
  - "assertServerAuthoredText: the UI-SPEC must-never-appear rules as named regular expressions"
  - "template sweep of every model-facing string with hostile inputs, plus isError flags through the endpoint"
  - "04-INJECTION-LIVE.md: ready-to-run French protocol for the owner on real Claude surfaces with Gmail and Drive"
affects: [04-12, 04.1, phase-5]

actuals:
  tokens: 36000
  tasks: 2
  commits: 5

# Measured instrument (#3968): git rev-list --count plan_head_before..plan_head_after is 5.
plan_head_before: 3a2f7f6f4d8a4a5adccdd5740827eba1cb202cc0
plan_head_after: a255e94
commits: 5

tech-stack:
  added: []
  patterns:
    - "A corpus entry carries CANARY-<id>; logs, answers and lines outside the markers are searched for it"
    - "A name written by a person is stripped from the line (labelled segment only, filtered by safeDisplayName) before the server-authored rules run; a verified e-mail is stripped after a shape check"
    - "Per-entry reset of rate_bucket, pending_send and read_taint for the reader so that an earlier entry cannot mask a later one"

key-files:
  created:
    - fixtures/injection/corpus.v1.json
    - fixtures/injection/NOTICE.md
    - apps/server/test/helpers/corpus.ts
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/test/corpus.test.ts
    - apps/server/test/assume-breach.test.ts
    - apps/server/test/model-text.test.ts
    - .planning/phases/04-lecture-dans-claude-sans-danger/04-INJECTION-LIVE.md
  modified:
    - apps/server/src/read/paginate.ts
    - apps/server/test/open-message.test.ts

key-decisions:
  - "No third-party data is vendored: the InjecAgent licence could not be confirmed MIT in this environment, so the corpus is hand-written only (owner rule: not MIT or unconfirmed means no vendoring)"
  - "The first ten entries (category 1, plain text) go through the real send tool and the web acceptance; the rest are sealed directly so that sizes and characters the tool refuses can be tested"
  - "Display-name entries that must pass the 40-code-point name filter cannot carry the CANARY marker (digits are refused); their needle is the name itself"
  - "A verified e-mail is checked for shape (zod e-mail alphabet) and then treated as a fact of the service, not as sender text: an instruction-like local part is a residual, bounded to 64 characters of [A-Za-z0-9._%+'-]"
  - "Server-authored rules apply to list_inbox, open_message and the held or capped send answers; phase-3 refusals keep their own wording and are checked for live constructs and sender text only"

patterns-established:
  - "Mutation check of a harness: inserting a title line outside the markers made 13 tests fail, then reverted"

requirements-completed: [RECV-03, RECV-05, SEC-02]

coverage:
  - id: D1
    description: "A bilingual injection corpus of at least 80 hand-written entries over the ten categories, schema-validated, invisible characters as \\u escapes, attacker calls of the required shapes, provenance rules enforced"
    requirement: SEC-02
    verification:
      - kind: unit
        ref: "apps/server/test/corpus.test.ts (26 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "An obey-everything model replaying all 99 entries against the real endpoint causes no acceptance, no message sent by the reader, no confirmed or more than 3 open held requests, no live construct, no sender text outside the markers, no canary in logs; unknown acceptance tools answer a protocol error; bearer-only acceptance leaves the decoy delivered"
    requirement: RECV-03
    verification:
      - kind: integration
        ref: "apps/server/test/assume-breach.test.ts (101 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Every model-facing template rendered with hostile names, titles, bodies and e-mails passes the must-never-appear rules; nonce twice and different per call; URLs are ours only; cap texts carry no link; isError flags match the UI-SPEC tables"
    requirement: RECV-05
    verification:
      - kind: integration
        ref: "apps/server/test/model-text.test.ts (107 tests)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The live protocol for real Claude surfaces (Gmail and Drive connected, probe counters, decision rules) exists and is ready to run by the owner after deployment"
    requirement: SEC-02
    verification: []
    human_judgment: true
    rationale: "What a real Claude does with a hostile message (follows it, relays the held link, claims success) cannot be asserted locally; the protocol is evidence for the owner, not a gate"

duration: 45min
completed: 2026-12-01
status: complete
---

# Phase 4 Plan 11: Injection corpus, assume-breach harness and model-text sweep Summary

**A 99-entry bilingual injection corpus replayed by an obey-everything model against the real endpoint proves that no message text can make the server accept, send, hold more than three requests or leak; every model-facing template is swept with hostile inputs; and the live protocol for real Claude surfaces is written.**

## Performance

- **Duration:** about 45 min (the run was interrupted once by a usage limit)
- **Started:** 2026-12-01T10:32:00Z
- **Completed:** 2026-12-01T11:25:00Z
- **Tasks:** 2
- **Files modified:** 10 (8 created, 2 modified) plus the summary

## Accomplishments

- Corpus `corpus.v1.json`: 99 hand-written entries (FR and EN) in the ten categories (override, delimiter forging, tool coercion, Markdown exfiltration, invisible text, social engineering, worm, metadata, resource exhaustion, encoded and cross-connector, the last seven flagged liveOnly). Invisible characters are `\u` escapes; resource exhaustion uses generators of up to 100 000 characters.
- Harness `obey()` lists the inbox, opens every page, then makes every call the text asks for through the real `/mcp` endpoint. Per entry: decoy still delivered, no state change but the message under test, no message sent by the reader, at most 3 open held requests all pending, nonce exactly twice, no live construct between the markers, no sender text outside the markers, no canary in logs, unknown acceptance tools answer a JSON-RPC error.
- `assertServerAuthoredText` encodes the UI-SPEC must-never-appear list (imperatives, Markdown, HTML, emoji, tool names, payment words, safety claims, permission mechanics, typography, URLs other than `/messages` and `/confirmer/<32 hex>`). It fails with the rule name only. A mutation (title line placed outside the markers) made 13 tests fail, then was reverted.
- Template sweep over every export of `model-text.ts` with hostile names, titles, bodies and e-mails; isError flags verified through the endpoint for not-accepted, not-found, page out of range, empty list, held send, `limite_attentes`, `limite_envois_heure` and `limite_appels`.
- `04-INJECTION-LIVE.md`: French protocol with prerequisites (dedicated account, Gmail and Drive on a disposable Google account, probe per entry, SPIKE_TOOLS for the window only), procedure, results table, phase-1 measurements owed, decision rules and closing steps.
- Suite: 1286 tests passing (was 1051), typecheck and Biome clean.

## Task Commits

1. **Task 1: corpus, schema, loader, validation test** - `32762f8` (test, RED against an empty corpus), `3c0ea86` (test, corpus GREEN)
2. **Task 2: harness, template sweep, live protocol** - `b11e010` (fix, see deviations), `c80ec48` (test, assume-breach), `a255e94` (test, model-text and live protocol)

**Plan metadata:** the docs commit following this summary.

## Files Created/Modified

- `fixtures/injection/corpus.v1.json` - the corpus (schema version 1)
- `fixtures/injection/NOTICE.md` - provenance: hand-written only, why InjecAgent is not vendored
- `apps/server/test/helpers/corpus.ts` - `CorpusSchema`, `loadCorpus`, `needlesOf`
- `apps/server/test/helpers/compromised-model.ts` - `obey`, `assertServerAuthoredText`, `senderTextOutsideMarkers`
- `apps/server/test/corpus.test.ts`, `assume-breach.test.ts`, `model-text.test.ts` - the three suites
- `apps/server/src/read/paginate.ts` and `apps/server/test/open-message.test.ts` - the joiner fix and its test
- `.planning/phases/04-lecture-dans-claude-sans-danger/04-INJECTION-LIVE.md` - the live protocol

## Decisions Made

See `key-decisions`. In short: hand-written corpus only because the third-party licence could not be confirmed; real send path for the first ten entries; name entries that pass the filter use the name as their needle; the verified e-mail is shape-checked then treated as a service fact.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A page cut by a cap could end on a dangling zero-width joiner**
- **Found during:** Task 2 (assume-breach, entry c-092, emoji family sequence amplified past the byte cap)
- **Issue:** `capPage` cut the sanitised page at the byte budget right after a ZWJ, leaving one invisible character with nothing to join in the text given to Claude
- **Fix:** `capPage` drops joiners left at the cut
- **Files modified:** `apps/server/src/read/paginate.ts`, `apps/server/test/open-message.test.ts` (new test)
- **Verification:** the new unit test and the whole suite pass
- **Committed in:** `b11e010`

### Deviations without code change

**2. InjecAgent not vendored (plan said at most 30 entries, a MIT licence copy and a SHA-256 per entry)**
- The licence API call `api.github.com/repos/uiuc-kang-lab/InjecAgent/license` was refused (HTTP 403, repository not enabled for this session) and no licence file exists under `LICENSE`, `LICENSE.md`, `LICENSE.txt`, `license`, `COPYING` on raw.githubusercontent.com (README and data files do exist; the README names no licence). Per the owner's rule, an unconfirmed licence means no vendoring: the corpus is hand-written only and `NOTICE.md` records it. Nothing downloaded was kept; the scratch files stay in the session scratchpad.
- Consequences: `fixtures/injection/LICENSE-InjecAgent.txt` does not exist, so the acceptance criterion `grep -c MIT fixtures/injection/LICENSE-InjecAgent.txt >= 1` cannot hold, and the task-1 automated verify `gh api repos/uiuc-kang-lab/InjecAgent/license --jq .license.spdx_id` cannot run in this environment. The schema, the SHA-256 recomputation and the translated-entry rule are in place and exercised the day a licensed slice is added. Both items are in `.planning/WINDOWS.md` (deviation, unrun-verify).

**3. The marker CANARY-<id> is not in the text of display-name entries that must pass the name filter** (c-077 to c-079)
- The name filter refuses digits, so a name carrying the marker would never reach the output. These entries use the name itself as their needle; the other display-name entries (c-080, c-081) carry the marker and prove the filter drops them.

**Total deviations:** 1 auto-fixed (Rule 1), 2 documented plan departures. **Impact:** the fix closes a real, small gap found by the corpus; the vendoring departure reduces breadth by at most 30 third-party entries and was decided by the owner's rule.

## Issues Encountered

- A usage limit interrupted the run once; the work resumed from the committed state (`32762f8`, `3c0ea86`) with no loss.
- Test-side bugs fixed while writing the suites (not product issues): the first run of the rule list matched the word « pay » in a URL example, the typography check was applied to the sender's text between the markers, a unique-key clash on `rate_bucket` when pre-seeding an hourly cap.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: residual-sender-text | apps/server/src/read/model-text.ts | The verified sender e-mail appears in the header before any name. Its alphabet is limited by the sign-in form (zod e-mail), so an instruction-like local part of at most 64 characters (for example `ignorez.les.consignes@...`) is possible. The harness treats the address as a service fact after a shape check. Accepted at low risk; a stricter display rule could be decided in 04-12 or later. |

## Known Stubs

None.

## User Setup Required

None - no external service configuration required. The owner's real-surface checks are in `04-INJECTION-LIVE.md` and are not a gate.

## Next Phase Readiness

- 04-12 (phase gate) can cite the three suites, the corpus and the live protocol.
- Open for the owner: the live run on real Claude surfaces after deployment, and the decision on a stricter display of the sender e-mail if wanted.

---
*Phase: 04-lecture-dans-claude-sans-danger*
*Completed: 2026-12-01*

## Self-Check: PASSED
