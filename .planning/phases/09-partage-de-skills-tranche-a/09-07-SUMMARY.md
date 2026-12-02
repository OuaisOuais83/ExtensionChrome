---
phase: 09-partage-de-skills-tranche-a
plan: 07
subsystem: skill-reads
tags: [skills, mcp-reads, web-lists, sender-view, skills-list, vitest]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-06: getInstall, openInstalledCopy, installSubject, the B3 gate in markTransmitted, /skills/:id. 09-05: /skills/envoyer. 09-04: SkillSource, SkillManifest, share_skill. 09-03: MessageContent kind skill. 09-01: log seam"
provides:
  - "apps/server/src/read/model-text.ts: SKILL_INBOX_SENTENCE, SKILL_SENT_SENTENCE, SKILL_HEADER_LINE, skillNotExaminedText, the « installée » phrase"
  - "apps/server/src/core/skill-install.ts: listInstalls (owner in every WHERE, name opened from the sealed copy), INSTALL_LIST_SIZE"
  - "apps/server/src/pages/skill.tsx: skillsGet (GET /skills)"
  - "apps/server/src/core/sent.ts: recallMessage excludes canon_v 3 (S15, T-09-36); SentRow.isSkill"
affects: [09-08, 09-09, 09-10]

actuals:
  tokens: 31000
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "A list row of a skill carries only fixed sentences and the plain tag « Skill »: the name, the description and the text never leave the install page, the sender's own page and the envelope"
    - "isSkill is optional on every list row type (W7), so a brief or reply row is byte-identical to phase 8"

key-files:
  created: []
  modified:
    - apps/server/src/read/model-text.ts
    - apps/server/src/core/messages.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/core/skill-install.ts
    - apps/server/src/mcp/tools/list-inbox.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/pages/messages.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/pages/skill.tsx
    - apps/server/src/app.ts
    - apps/server/src/auth/next-url.ts
    - apps/server/test/skill-reads.test.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/inbox.test.ts
    - apps/server/test/envois-pages.test.ts
    - apps/server/test/ui-pages.test.ts
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/next-url.test.ts
    - .planning/WINDOWS.md

key-decisions:
  - "open_message on a skill goes through the B3 gate of markTransmitted: a delivered (not installed) skill answers the not-examined text with the preview URL and records no read; an installed one returns the sanitised text in the untrusted envelope (one part « SKILL.md »), after the fixed declarative header line, with no « Titre : » line"
  - "The generic recall is closed to a skill at the SQL level (AND canon_v <> 3 in recallMessage) and at the page level (SentRow.recallable is false for a skill, so GET /envois/<skill>/rappeler redirects to the message and the POST changes nothing); the skill withdrawal is its own act (09-09)"
  - "The sender's skill view reuses the phase-5 page: D145 status words (En attente de décision, Installée, Refusée, Retirée, Expirée), the manifest and the numbered raw text worded for the sender, no size in characters, no « Lu dans Claude » fact, no jump links, no HashSection when the manifest is shown"
  - "The /messages action of a skill is « Examiner la skill » while to decide, « Voir la skill » otherwise; the header link « Vos skills reçues » is always shown, even to a person who received none"
  - "/skills lists up to 50 installs (INSTALL_LIST_SIZE) newest first; an erased copy shows « nom effacé », an unopenable or unproven one « nom indisponible », and without a keyring no name is invented"
  - "safeNext allows the exact path /skills (no slash, no query, no fragment, no sub-page)"

patterns-established:
  - "A row-level flag (isSkill) derived from canon_v is the one switch for tags, wording and sentences on every list"

requirements-completed: []

coverage:
  - id: D1
    description: "list_inbox lists a skill like any message plus « Ce message est une skill : elle s'examine et s'installe sur une page web, jamais depuis Claude. »; name, description and text never appear; brief and reply rows byte-identical"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-reads.test.ts (tools), apps/server/test/model-text.test.ts, list-inbox.test.ts unchanged"
        status: pass
    human_judgment: false
  - id: D2
    description: "open_message: a delivered skill answers « Cette skill n'a pas encore été examinée… » and records no read or taint; an installed skill returns the sanitised text in the envelope with the fixed header line and no title; canary name, description and body never appear outside the markers; assertServerAuthoredText holds"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-reads.test.ts (tools), open-message.test.ts and envelope.test.ts unchanged"
        status: pass
    human_judgment: false
  - id: D3
    description: "list_sent: « Skill partagée. » and the state phrase « installée » once accepted or read"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-reads.test.ts (tools), list-sent.test.ts unchanged"
        status: pass
    human_judgment: false
  - id: D4
    description: "/messages and /envois rows of skills carry Tag « Skill » after the status tag; /messages header link « Vos skills reçues »; /envois/<id> of a skill shows the status words of D145, the manifest with its one copy button, the numbered sender-worded source, no « Rappeler »; the generic recall changes nothing for a skill"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-reads.test.ts (web), inbox.test.ts, envois-pages.test.ts, recall-tracer.test.ts"
        status: pass
    human_judgment: true
  - id: D5
    description: "GET /skills: title « Vos skills reçues — HopBrief », sender, name as untrusted inline text, the four state tags, install date, « Voir », hold banner only while one install is active, empty state with the way to send a skill, only the viewer's installs, visitor sent to sign in and back, CSP_PAGE"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-reads.test.ts (web), ui-pages.test.ts (phase 9 pages, 16 states), copy-csp.test.ts (rows for /skills and /envois/:id)"
        status: pass
    human_judgment: true

duration: 45min
completed: 2026-12-02
plan_head_before: e2acb3c04172cdd39959c9ebe8b331326af67f13
plan_head_after: 66ef26cef6bfda3ce58d492f8bab1da3118eb32b
status: complete
---

# Phase 9 Plan 07: What Claude and the web lists show of a skill Summary

**A skill is now visible everywhere a message is: Claude sees a fixed sentence and, only after the web install, the text as data inside the untrusted envelope; the web lists tag it, the sender sees its manifest and numbered text without a recall, and `/skills` lists what a person installed.**

## Performance

- **Duration:** about 45 min (resumed after a container restart; the uncommitted Task 2 work was reviewed and kept)
- **Completed:** 2026-12-02
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 0 created, 19 modified (plus WINDOWS.md)

## Accomplishments

- **What Claude sees (T-09-32, T-09-33, T-09-34).** `list_inbox` and `list_sent` carry fixed sentences only; `open_message` refuses a delivered skill with the preview URL (no read, no taint) and, once installed, hands the sanitised text in one « SKILL.md » part under a declarative header line. No tool can install, enable, accept or apply a skill.
- **Web lists.** Tag « Skill » after the state tag on `/messages` and `/envois`, skill-worded actions, the always-present header link « Vos skills reçues ».
- **Sender's view.** `/envois/<skill>` shows the D145 status word, the manifest with the single copy button and the numbered source, never a « Rappeler » action. `recallMessage` excludes canon_v 3 (T-09-36); the GET recall page redirects, the POST changes nothing.
- **`/skills`.** `listInstalls` (owner in both WHERE clauses, name re-validated from the opened copy) and `skillsGet`: four states, banner while one install is active, empty state, 50-row bound with a caption; `/skills` joins the `safeNext` allow-list.
- **Tests.** Tasks 1 and 2 added about 70 test cases (tools and web describes, model-text, inbox, envois, next-url), plus rows in the copy-csp, page sweep and next-url tables. Suite: 3339 vitest + 92 node (was 3267 + 92).

## Task Commits

1. **Task 1 RED:** `d9ed62f` (test) model-facing reads
2. **Task 1 GREEN:** `1d0abb2` (feat) what Claude sees of a skill
3. **Task 2 RED:** `2edcf54` (test) web lists, sender's view, /skills (16 tests confirmed failing against the previous source)
4. **Task 2 GREEN:** `66ef26c` (feat) web lists, sender's skill view and /skills

**Plan metadata:** the `docs(09-07)` commit that follows this file.

## Existing tests edited (deliberate, listed, none weakened)

| File | Change |
|------|--------|
| `model-text.test.ts` | additive cases for the skill sentences; one line adjusted for the optional `isSkill` |
| `inbox.test.ts`, `envois-pages.test.ts` | additive cases (Skill tag, header link, sender's skill view) |
| `ui-pages.test.ts` | three rows in PHASE9_CASES (16, six refusals), `senderSkillId` in the world |
| `copy-csp.test.ts` (W8) | rows for `/skills` (with installs, empty) and `/envois/:id` (delivered, installed skill); `/skills/:id/telecharger` stays EXCLUDED from 09-06 with its headers asserted in `skill-install.test.ts` |
| `next-url.test.ts` | `/skills` exact path and its fall-back vectors |
| `skill-reads.test.ts` | `ZERO_WIDTH` written as `\u200B` (the edit tool had turned the escape into a raw character) |

`list-inbox.test.ts`, `list-sent.test.ts`, `open-message.test.ts` are unchanged against `a1e19a9` (acceptance criterion checked).

## Deviations from Plan

None in behaviour. Process note: after the restart the Task 2 tests and source were uncommitted and mixed; they were split (the source set aside as a patch outside the repo, the tests committed after seeing 16 failures, the source re-applied) so RED and GREEN are separate commits.

## Verification

- `pnpm -r run test`: 135 files, 3339 vitest tests passed; node 92 passed, 0 failed.
- `pnpm -r run typecheck`: clean. `pnpm exec biome check .`: 0 errors (4 infos, pre-existing).
- [VALIDATED: `pnpm --filter @relay/server exec vitest run test/skill-reads.test.ts test/inbox.test.ts test/envois-pages.test.ts test/ui-pages.test.ts test/copy-csp.test.ts test/recall-tracer.test.ts test/design-invariants.test.ts test/next-url.test.ts` ran: 8 files, 333 tests passed]
- Acceptance: `grep -c "elle s'examine et s'installe sur une page web"` gives 1; the three phase-3/4/5 test files are unchanged; `apps/server/wrangler.jsonc` unchanged against `a1e19a9`. Nothing deployed.

## Known Stubs

None. WINDOWS #67 (interim brief wording for a held skill) is closed as fixed: the dedicated skill views now exist on `/confirmer`, `/envois-en-attente`, the recipient pages (09-06) and the sender pages (this plan).

## Owner-pending

Visual and screen-reader review of `/skills`, the Skill tag and the sender's skill page is part of the phase-end owner checks (UI-SPEC human_judgment on D4 and D5); recorded under the phase's existing owner-check entries.

## Notes for later plans

- 09-08: the withdraw-by-the-recipient route and the B3 content erase (+ W4); `listInstalls` already reads the `removed`, `replaced` and `withdrawn` columns for the tags.
- 09-09: the sender's withdrawal action replaces the missing « Rappeler » on `/envois/<skill>` (`RecallSection` returns null for a skill and is the place); `SKILL_TAGS` already carries « Retirée ».

## Self-Check: PASSED

- Commits `d9ed62f`, `1d0abb2`, `2edcf54`, `66ef26c` are ancestors of HEAD.
- `apps/server/src/pages/skill.tsx` exports `skillsGet`; `apps/server/src/app.ts` registers `"/skills"`; `apps/server/src/pages/messages.tsx` carries « Vos skills reçues ».
