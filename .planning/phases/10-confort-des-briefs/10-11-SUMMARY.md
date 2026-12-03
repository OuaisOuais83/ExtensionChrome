---
phase: 10-confort-des-briefs
plan: 11
subsystem: web-composer
tags: [composer, templates, lists, versions, read-once, actions, hold, confirmation, hono-jsx, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-03 prepareSend with options and holdSend options check, 10-06 prepareVersion and the version confirmation, 10-08 lists core, 10-09 prepareListSend and the list confirmation, 10-10 actions"
provides:
  - "GET/POST /briefs/nouveau: the web composer (template links, destination among the owner's active mutual contacts then lists with an eligible member, six fields, actions, read once); always held, always ends on /confirmer/:id"
  - "version mode ?version_de=<id>: destination as a fact, prefill from the sender's own proven text, template preselected, no read once"
  - "versionEligibility(db, previousId, senderId, now) in core/version.ts, the single non-content read of prepareVersion and the web"
  - "briefRuleSentence / optionRuleSentence in read/model-text.ts, shared by the tool refusals and the web"
  - "/envois header link « Écrire un brief » and /envois/:id button « Envoyer une nouvelle version »"
affects: [10-12]

actuals:
  tokens: 21800
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Web composer = the tools' preparation functions + holdSend: no web-only send path, T-10-55 holds by construction"
    - "Body bound sized from the brief limits at four bytes per character and three characters per byte (I4): 281 536 bytes, read before parsing, declared or counted while streaming"
    - "Destination resolved by id among the caller's own contacts (CONTACT_ID_PATTERN, prepareSend) and own lists (getListForOwner, then prepareListSend); anything else is one sentence"

key-files:
  created:
    - apps/server/src/pages/brief-composer.tsx
    - apps/server/test/brief-composer.test.ts
  modified:
    - apps/server/src/app.ts
    - apps/server/src/core/version.ts
    - apps/server/src/pages/envois.tsx
    - apps/server/src/read/model-text.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/ui/components.tsx
    - apps/server/test/copy-csp.test.ts

key-decisions:
  - "I4 supersedes the plan's 200 000 bytes: COMPOSER_MAX_BODY_BYTES = 12 x (20 000 + 120 + 3 000) + 4 096 = 281 536; a maximal brief of four-byte characters is accepted (tested), 300 001 bytes or a longer stream answer 413"
  - "In version mode no template links are shown: the previous brief's template stays in a hidden field and is shown as a fact; a version whose previous brief closed between display and post re-renders as a plain composer with the typed text and the UI-SPEC sentence"
  - "A forged read_once is ignored in version mode (a version is never read once, G7)"
  - "Already-sent-today (existing receipt) answers 409 with a link to /envois/<id>, holding nothing, as the skill deposit does"
  - "TextAreaField gains an optional rows prop (default 16) so the six fields show 8 rows as D164 says, without any CSS class"

patterns-established:
  - "Shared refusal wording: briefRuleSentence and optionRuleSentence live once in model-text.ts; the tool prefixes « Brief refusé : » and suffixes « Rien n'a été envoyé. », the web puts the same sentence on the field"

requirements-completed: []

coverage:
  - id: D1
    description: "Composer page: templates (links, aria-current and « (choisi) », skeleton prefill, guidance helpers), destination radio (contacts then usable lists, hollow list hidden, « n membres »), six fields, actions, read once, one primary button, empty state, visitor sent to sign-in"
    requirement: BRIEF-05
    verification:
      - kind: integration
        ref: "apps/server/test/brief-composer.test.ts#GET /briefs/nouveau: the page"
        status: pass
    human_judgment: false
  - id: D2
    description: "POST holds a templated brief with actions (canon_v 4, template freelance), a plain brief (canon_v 1), a read-once brief and a list send; 303 to /confirmer, nothing in message before the confirmation, no brief character in any log line; identical request deduped, option mismatch refused, duplicate already sent answered 409"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/brief-composer.test.ts#POST /briefs/nouveau: a contact, a list"
        status: pass
    human_judgment: false
  - id: D3
    description: "Refusals 422 with values kept: missing template heading, empty title, 11 actions, read once with actions, no or forged destination (another user's contact or list, malformed), unknown template; 413 by length and by stream, 409 cap with phase-4 wording, 403 cross-origin, visitor to sign-in; maximal four-byte brief accepted"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/brief-composer.test.ts#POST /briefs/nouveau: the refusals"
        status: pass
    human_judgment: false
  - id: D4
    description: "Version mode: prefill of fields and actions, destination fact, no read once, template preselected, held version (supersedes_id, D162 page, version 2 after confirmation), unchanged text refused, 404 for read-once, recalled, expired, earlier-with-newer-open, skill, reply, received, recipient's own view, malformed and unknown ids (nothing prefilled), closed-after-display re-render"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/brief-composer.test.ts#the composer of a new version"
        status: pass
    human_judgment: false
  - id: D5
    description: "Entry links: « Écrire un brief » once on /envois with or without messages; « Envoyer une nouvelle version » on a delivered, accepted or latest-version brief only; absent for read-once, reply, skill, recalled, expired, superseded and on the recipient's page; envois-pages.test.ts unchanged and green"
    requirement: BRIEF-05
    verification:
      - kind: integration
        ref: "apps/server/test/brief-composer.test.ts#the entry links of the sender pages"
        status: pass
      - kind: integration
        ref: "apps/server/test/copy-csp.test.ts#holds the triple equivalence on every state of every covered route"
        status: pass
    human_judgment: false
  - id: D6
    description: "Visual and wording approval of the composer and its version mode at 320 px and on desktop"
    requirement: BRIEF-05
    verification: []
    human_judgment: true
    rationale: "Owner-only visual approval (recorded as OWNER CHECK PENDING in .planning/WINDOWS.md)"

duration: 15min
completed: 2026-12-03
plan_head_before: 14ef10a8dfe965d2cac8eed16ff089a393415349
plan_head_after: 7a3df808562fa1401e49326e217adede0cf3b5cc
commits: 4
status: complete
---

# Phase 10 Plan 11: The web composer Summary

**/briefs/nouveau lets Léa write a brief on the site (template, contact or list, actions, read once) or a new version of one she sent, through the very preparation functions of the tools; it only ever holds the request, so every web-composed brief ends on /confirmer.**

## Performance

- **Duration:** about 15 min
- **Started:** 2026-12-03T03:14:07Z
- **Completed:** 2026-12-03T03:29Z
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 9 (2 created, 7 modified)

## Accomplishments

- `pages/brief-composer.tsx`: GET shows D164 (template links with `aria-current` and « (choisi) », contacts then usable lists in one radio group, six fields at 8 rows with the template guidance as helpers and the skeleton prefilled, actions, read once, one primary button, the empty state). POST checks the origin and the session, bounds the body before parsing, then calls `prepareSend` (contact id only), `prepareListSend` (list found by id among the caller's own lists) or `prepareVersion`, and `holdSend`; the 303 goes to `/confirmer/:id`. Every refusal re-renders 422 with the summary `Brief refusé : …`, the same sentence on its field and every typed value; the held-request cap answers 409 with the phase-4 wording; `options_differ` and an already-sent brief are told, not merged.
- Version mode (`?version_de=`): only the sender's own open, latest, not read-once, text-proven brief; otherwise the 404 page with nothing prefilled. The destination is a fact, the template of the previous brief is kept, read once is neither offered nor read.
- `versionEligibility` extracted from `prepareVersion` (one SQL, sender in the WHERE) and shared by the composer and `/envois/:id`; `briefRuleSentence` / `optionRuleSentence` extracted so the tool and the web say each refusal once.
- Entry links on `/envois` (« Écrire un brief ») and `/envois/:id` (« Envoyer une nouvelle version », only where the composer would accept it and the text is shown and proven).

## Task Commits

1. **Task 1 RED** - `3de6dee` (test)
2. **Task 1: The composer for a contact or a list** - `5d057a9` (feat)
3. **Task 2 RED** - `baff320` (test)
4. **Task 2: New version from the web and the entry links** - `7a3df80` (feat)

## Files Created/Modified

- `apps/server/src/pages/brief-composer.tsx` - the composer (GET, POST, version mode)
- `apps/server/src/core/version.ts` - `versionEligibility`; `prepareVersion` uses it
- `apps/server/src/pages/envois.tsx` - header link and version button
- `apps/server/src/read/model-text.ts`, `apps/server/src/mcp/tools/send-message.ts` - shared refusal sentences (tool output unchanged)
- `apps/server/src/ui/components.tsx` - `TextAreaField` optional `rows`
- `apps/server/src/app.ts` - the two routes
- `apps/server/test/brief-composer.test.ts` (32 tests), `apps/server/test/copy-csp.test.ts` (three rows)

## Decisions Made

See the frontmatter. The two non-obvious ones: I4 replaces the plan's 200 000-byte bound by 281 536 (a legal maximal brief of four-byte characters is 277 440 bytes once percent-encoded), and version mode shows no template links.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Body bound is not 200 000 bytes**
- **Found during:** Task 1 (orchestrator correction I4, binding)
- **Issue:** a legal maximal non-ASCII brief percent-encodes to about 277 000 bytes, above the plan's 200 000.
- **Fix:** bound computed from the brief limits (`COMPOSER_MAX_BODY_BYTES`, 281 536); the 413 tests use 300 001 bytes and a streamed 600 000; a maximal four-byte brief is accepted.
- **Files modified:** apps/server/src/pages/brief-composer.tsx, apps/server/test/brief-composer.test.ts
- **Commit:** 5d057a9

**2. [Rule 3 - Blocking] `versionEligibility` and version mode landed in Task 1**
- **Found during:** Task 1
- **Issue:** the composer shares one page for both modes, so its Task 1 commit already imports `versionEligibility`; the version tests of Task 2 therefore passed at their RED commit and only the entry-link tests failed there.
- **Fix:** `versionEligibility` and the version mode shipped in the Task 1 GREEN commit; Task 2 added the links and the tests.
- **Commit:** 5d057a9, baff320, 7a3df80

**3. [Rule 2 - Missing critical] Refusal wording shared instead of copied**
- **Issue:** the web needed the brief and option rule sentences the tools already write.
- **Fix:** `briefRuleSentence` and `optionRuleSentence` exported from `read/model-text.ts`; `briefRefusalText` now composes them (same output; model-text and tool tests green).
- **Commit:** 5d057a9

**4. [Rule 3 - Blocking] `TextAreaField` rows**
- **Issue:** D164 asks for 8 rows; the component fixed 16 and no file of the plan covers it.
- **Fix:** optional `rows` prop, default 16 (no CSS class, D153).
- **Commit:** 5d057a9

Sentences beyond the UI-SPEC (413, duplicate, failure, summary links) and the two product decisions are recorded in `.planning/WINDOWS.md` (OWNER CHECK PENDING). `envois-pages.test.ts` and `ui/page.tsx` are byte-identical to baseline 528e646.

## Issues Encountered

Test fixtures: more than a few unaccepted messages from one sender to one recipient hit `waiting_cap`; the tests accept as they go and use one pair per scenario. A held-request test counts only `status = 'pending'` rows (a confirmed reply keeps its row).

## Known Stubs

None.

## Threat Flags

None: the composer adds a route on the trust boundaries already modelled (T-10-51 to T-10-55); no new endpoint family, no new storage.

## Verification

- `pnpm -r run test`: 3912 vitest (3880 + 32) and 92 node, all passing; `pnpm -r run typecheck` clean; `pnpm exec biome check .` no error (4 pre-existing infos).
- `wrangler.jsonc` untouched; nothing deployed.

## Self-Check: PASSED

- apps/server/src/pages/brief-composer.tsx and apps/server/test/brief-composer.test.ts exist.
- Commits 3de6dee, 5d057a9, baff320, 7a3df80 are ancestors of HEAD.
