---
phase: 11-autres-ia
plan: 03
subsystem: mcp-model-text
tags: [assistant-words, model-facing-text, mcp, chatgpt, le-chat, g7, g8, vitest, typescript]

requires:
  - phase: 11-autres-ia
    provides: assistantWords(kind), the props kind stored at consent, the closed log enum with assistant (11-01, 11-02)
provides:
  - "RequestMeta.assistant (optional, absent = legacy) filled by /mcp from props.assistant; the mcp_request log line carries it"
  - "model-text.ts kind-taking functions: unknownAccountText, remindersOffLine, remindersOffText, remindersOnText, alreadySignalledSentence, remindersRefusedSkillText, skillInboxSentence, whoamiText, optionRuleSentence/optionRefusalText (read-once size rule); the Claude constants keep their exact bytes"
  - "the 12 unknown-account call sites (4 constant uses, 8 inline literals) go through unknownAccountText(meta.assistant)"
  - "list_sent recipient-side states neutral for every caller"
  - "apps/server/test/assistant-words.test.ts: G7 words per kind through /mcp, G8 equality across kinds, tools/list vs both goldens, unknown account per tool, legacy grant, mcp_request log"
  - "test/helpers/in-process.ts: optional assistant kind (callInProcess, listToolsInProcess)"
affects: [11-04, 11-05, 11-06, 11-07]

requirements-completed: []

actuals:
  tokens: 10500
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "The words that name the caller's assistant come from the closed assistantWords table keyed by the grant kind; the declared client name never reaches model text"
    - "Claude constants stay exported and pinned (the 04.1-03 preference phrase keys on them); kind-taking functions default to legacy = Claude bytes"
    - "G8 normaliser: neutral words back to Claude words, ids, timestamps, nonces and the two e-mails replaced by placeholders, then byte equality with the claude scenario"

key-files:
  created:
    - apps/server/test/assistant-words.test.ts
  modified:
    - apps/server/src/read/model-text.ts
    - apps/server/src/mcp/handler.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/mcp/tools/ping.ts
    - apps/server/src/mcp/tools/whoami.ts
    - apps/server/src/mcp/tools/find-contacts.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/mcp/tools/reply-to-message.ts
    - apps/server/src/mcp/tools/share-skill.ts
    - apps/server/src/mcp/tools/send-brief-version.ts
    - apps/server/src/mcp/tools/send-to-list.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/mcp/tools/list-inbox.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/mcp/tools/set-reminders.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/list-sent.test.ts
    - apps/server/test/helpers/in-process.ts

key-decisions:
  - "RequestMeta.assistant is optional, not required as the plan wrote: eleven test files build a meta of {era, clientCaps} by hand and tool-surface.test.ts must stay as is. Absent reads as legacy; /mcp fills it from props, and buildMcpServer fills it from the props it receives when the caller did not, so a direct factory call behaves the same"
  - "The read-once size refusal lives in optionRuleSentence (shared with the web composer): it takes the kind with a legacy default, the three egress tools pass meta.assistant, the web composer passes none and keeps « pour Claude » (web string, G12)"
  - "The log line carries assistant only once the props are verified (an early host or origin refusal has no grant); a verified grant without a stored kind logs legacy"
  - "setReminderPref(..., \"claude\", ...) keeps its stored source value: a data column, not model text, out of the closed list of G7"

patterns-established:
  - "A nudge to every later plan: any new sentence that names the caller's assistant takes the kind from meta.assistant and builds on assistantWords; a new tool answer must pass the G8 scenario"

coverage:
  - id: D1
    description: "For claude, local and legacy every caller-side answer is the 58b2066 byte; for chatgpt, lechat and other the sentences that name the caller's assistant use the neutral words (whoami, set_reminders off/on/locked-by-skill, list_inbox reminders line, signalled row, skill row, read-once size refusal, unknown account on all 12 tools)"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/assistant-words.test.ts#the words of G7 follow the kind of the grant (through /mcp), #unknown account (the user row is gone)"
        status: pass
      - kind: unit
        ref: "apps/server/test/model-text.test.ts#model-facing words by assistant (plan 11-03)"
        status: pass
    human_judgment: false
  - id: D2
    description: "G8 equality: for the five kinds, on a full scenario (delivered, accepted and skill rows, reminders off and on, read-once refusal, locked reminders, open_message page 1, list_sent, a held send), the answer after the G7 words and placeholders equals the claude one; error flags and structured keys equal too"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/assistant-words.test.ts#G8: nothing but the words differs between assistants"
        status: pass
    human_judgment: false
  - id: D3
    description: "tools/list is the pinned surface for every kind (invitations open over HTTP against the invitations golden, invitations closed in-process against the production golden); both goldens, oauth-conformance and wrangler.jsonc are byte-identical to 58b2066; no title or description changed"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/assistant-words.test.ts#the tools/list of every kind is the pinned surface, byte for byte"
        status: pass
      - kind: other
        ref: "git diff --quiet 58b2066 -- tool-surface goldens, oauth-conformance.test.ts, wrangler.jsonc (exit 0); git diff 58b2066 -- src/mcp/tools | grep title/description (empty)"
        status: pass
    human_judgment: false
  - id: D4
    description: "list_sent says « pas encore transmis à son assistant » and « transmis à l'assistant du destinataire » for every caller"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/list-sent.test.ts#lists one message per state; apps/server/test/assistant-words.test.ts#list_sent names the recipient's assistant neutrally"
        status: pass
    human_judgment: false
  - id: D5
    description: "mcp_request lines carry assistant (claude, chatgpt, lechat, local, other, legacy) and no other new key, no host or client name"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/assistant-words.test.ts#mcp_request log lines (G22), #a grant written before phase 11"
        status: pass
    human_judgment: false

duration: 22min
completed: 2026-12-03
plan_head_before: e8c8163ace8605ea012026aaad31ea5778803ae6
plan_head_after: d2c443916b93f97ac8f47285e7fcfbede480790d
status: complete
---

# Phase 11 Plan 03: Words by assistant in model-facing text Summary

**A ChatGPT, Le Chat or other reader is no longer told it is « ce Claude »: every sentence that names the caller's own assistant is built from the grant's kind (claude, local and legacy keep the 58b2066 bytes), the two list_sent states about the recipient's assistant are neutral for every caller, and a scenario-wide equality test proves nothing but those words differs between assistants.**

## Performance

- **Duration:** about 22 min (first commit 05:32Z, last 05:48Z plus verification)
- **Tasks:** 2, each RED then GREEN (4 task commits)
- **Files:** 19 (1 created, 18 modified); production change confined to `src/read/model-text.ts`, `src/mcp/handler.ts`, `src/mcp/server.ts` and the 12 tool files

## Accomplishments

- **Plumbing (G6).** `/mcp` reads `props.assistant` (absent: `legacy`) into `RequestMeta.assistant` right after the props are verified and logs it on `mcp_request`; `buildMcpServer` normalises the same reading for callers that hand it a bare meta.
- **Words (G7).** `model-text.ts` keeps `UNKNOWN_ACCOUNT_TEXT`, `REMINDERS_OFF_LINE`, `REMINDERS_OFF_TEXT` and `SKILL_INBOX_SENTENCE` byte for byte (the preference phrase of `/installer#etre-prevenu` keys on them; the comment says so) and adds kind-taking functions with a `legacy` default: `unknownAccountText`, `remindersOffLine`, `remindersOffText`, `remindersOnText`, `remindersRefusedSkillText`, `alreadySignalledSentence`, `skillInboxSentence`, `whoamiText`, plus the kind parameter of `optionRuleSentence` / `optionRefusalText` for the read-once size refusal. `listInboxText` and `listInboxWithPref` take the kind; `list_inbox` passes it.
- **Unknown account.** The 4 tools that used the constant (`open_message`, `list_inbox`, `set_reminders`, `list_sent`) and the 8 that inlined the literal (`ping`, `whoami`, `find_contacts`, `send_message`, `reply_to_message`, `share_skill`, `send_brief_version`, `send_to_list`) now call `unknownAccountText(meta.assistant)`; `grep -rc "reconnectez ce Claude" src/mcp/tools` prints nothing.
- **list_sent (Task 2).** « accepté par le destinataire le …, pas encore transmis à son assistant, … » and « transmis à l'assistant du destinataire le …, … » for every caller (deliberate change of Claude-facing bytes, G7).
- **Proof.** `assistant-words.test.ts` (55 tests) runs one real scenario per kind through `/mcp` (a Claude sender, a reader connected through the assistant under test): delivered, accepted and skill rows, reminders off and on, a read-once refusal, the skill lock, `open_message` page 1, `list_sent`, a held send. It asserts the words per kind literally, then G8 (neutral words back to Claude words, ids, timestamps, nonces and e-mails normalised, byte equality with the claude scenario, same error flags and structured keys), `tools/list` per kind against both goldens, the unknown-account answer of all 12 tools per kind and for a legacy grant, and the log line.

## Legacy grant method (recorded as the plan asks)

Two methods, both without touching the OAuth library: (1) `callInProcess` / `listToolsInProcess` with no kind (the default of the extended helper builds props without `assistant`, the shape of a pre-phase-11 grant); (2) `mcpApiHandler.fetch` called with the context pattern of `durability.test.ts`: the real active grant and token of a Claude account, with the context props replaced by props without a kind. Method 2 proves the Claude words and the `assistant: "legacy"` log value end to end.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Plan assumption] RequestMeta.assistant optional instead of required**
- **Found during:** Task 1 plan reading
- **Issue:** the plan writes a new required field `assistant: AssistantWordsKind`; eleven test files (`in-process.ts`, `tool-surface.test.ts`, `pending-line`, `limits`, `phase8/10-interfaces`, ...) construct `{ era, clientCaps }` by hand, and `tool-surface.test.ts` must not change.
- **Fix:** optional field, absent = legacy; the handler fills it, `buildMcpServer` fills it from props when absent. Tools pass `meta.assistant` (a `legacy` default parameter absorbs `undefined`).
- **Files modified:** `src/mcp/server.ts`, `src/mcp/handler.ts`
- **Commit:** `0a31a75`

**2. [Rule 1 - Plan assumption] « user row deleted after connection » is not reachable through /mcp**
- **Found during:** Task 1 RED (the whoami test of phase 2 already documents it)
- **Issue:** the grant mirror cascades with the user, so a deleted account is refused with 401 before any tool runs.
- **Fix:** the unknown-account branch is driven in-process (`callInProcess` with an unknown user id and the kind in the props), for the 12 tools and the 5 kinds plus a legacy grant.
- **Commit:** `8519af5`

**3. [Rule 3 - Blocking] Test helper extended**
- **Issue:** the in-process helper could not carry a kind.
- **Fix:** optional trailing `assistant` parameter on `rpcInProcess`, `callInProcess` and `listToolsInProcess` (no existing call changes).
- **Files modified:** `test/helpers/in-process.ts`
- **Commit:** `8519af5`

### Plan notes

- Existing tests that went red and their edit: only `test/list-sent.test.ts` (the two state rows, Task 2 RED). `test/helpers/phase3.ts` needed no change (its « ce Claude » match is the type name `ClaudeAccount`). `installer.test.ts`, `whoami.test.ts`, `set-reminders.test.ts`, `list-inbox.test.ts`, `skill-reads.test.ts`, `recv03-guard.test.ts`, `skill-scan.test.ts`, `tool-surface.test.ts` stayed green unmodified. The pre-RED grep of `ce Claude`, `Rappels dans Claude`, `Déjà signalé à Claude`, `depuis Claude`, `pour Claude`, `son Claude`, `Claude du destinataire`, `UNKNOWN_ACCOUNT_TEXT` in `apps/server/test` found no other file asserting a changed model-facing string (`landing`, `securite`, `envois-pages`, `contact-pages`, `invite-confirm` assert web strings, which this plan leaves alone).
- Observed while writing the scenario: any tool answer that carries the pending-decision count already stamps the delivered rows as signalled, so the first `list_inbox` of a reader with pending messages already shows « Déjà signalé à … ». The tests do not assume an unsignalled first listing.
- `isoUtc` writes timestamps without milliseconds (`2026-12-03T05:33:26Z`); the placeholder regexes accept both.
- Tool titles, descriptions and annotations are untouched (F2), recorded as a known imprecision in 11-CONTEXT: « Régler les rappels dans Claude », « ce Claude » in the `whoami` and `ping` descriptions, « son Claude » in the read-once input description.

## TDD record

- **RED Task 1 (`8519af5`):** 36 failures in `assistant-words.test.ts` and `model-text.test.ts`, all assertions on the planned behaviour (neutral words per kind, the new functions, the `assistant` log field, the legacy log value); the G8 equality, the `tools/list` goldens and the Claude-kind words were green by design (they describe unchanged behaviour).
- **GREEN Task 1 (`0a31a75`):** plumbing, functions, call sites.
- **RED Task 2 (`5eecf7b`):** 9 failures: the list-sent state row and the per-kind neutral recipient-side case (5 kinds) plus the « no Claude in a neutral caller's list_sent » check (3 kinds).
- **GREEN Task 2 (`d2c4439`):** the two sentences.
- **REFACTOR:** none.

## Task Commits

1. Task 1 RED: `8519af5` (test) assistant words in model-facing text
2. Task 1 GREEN: `0a31a75` (feat) model-facing words follow the caller's assistant
3. Task 2 RED: `5eecf7b` (test) neutral recipient-side states in list_sent
4. Task 2 GREEN: `d2c4439` (feat) list_sent names the recipient's assistant neutrally

## Verification

- Targeted (plan lists): `assistant-words`, `model-text`, `whoami`, `set-reminders`, `list-inbox`, `skill-reads`, `recv03-guard`, `skill-scan`, `tool-surface`, `server-text-rules`, `installer`: 11 files, 620 tests passed; Task 2 set (`list-sent`, `assistant-words`, `model-text`, `sent`): 4 files, 279 tests passed.
- Full: `pnpm -r run test` 160 files, 4209 vitest tests and 92 `node --test` tests passed; `pnpm -r run typecheck` clean; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance: `grep -rc "reconnectez ce Claude" apps/server/src/mcp/tools | grep -v ":0"` empty; `git diff --quiet 58b2066` on both goldens, `oauth-conformance.test.ts` and `wrangler.jsonc` exits 0; `git diff 58b2066 -- apps/server/src/mcp/tools | grep -E '^[-+].*(title|description):'` empty; `grep -c "Claude du destinataire" src/read/model-text.ts` 0; `grep -rn "oauth/assistant" src/core src/mcp/register.ts` empty.
- Production safety: nothing deployed, no remote command, `wrangler.jsonc` untouched.

## Known Stubs

None.

## Threat Flags

None. Mitigations of the plan's register: T-11-10 (G8 equality on the full scenario for four non-claude kinds, error flags and structured keys too), T-11-11 (words from the closed table keyed by the enum; the declared name is not an input), T-11-12 (goldens byte-identical, no title or description diff), T-11-13 (Claude constants pinned in `model-text.test.ts`, `installer.test.ts` green).

## User Setup Required

None.

## Next Phase Readiness

- 11-04 reads the kind from grant metadata (absent = claude) for `/appareils`; nothing here depends on it.
- Any later plan that adds a sentence naming the caller's assistant (guides excluded) must take `meta.assistant` and extend the `assistant-words.test.ts` scenario; the preference phrase for ChatGPT custom instructions stays deferred (CONTEXT « Deferred »).
- Requirements MULTI-01 and MULTI-02 are not marked complete: later plans of the phase declare them and have no SUMMARY yet.

---
*Phase: 11-autres-ia*
*Completed: 2026-12-03*

## Self-Check: PASSED
