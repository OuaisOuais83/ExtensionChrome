---
phase: 11-autres-ia
plan: 05
subsystem: ui-assistant-guides
tags: [assistants, chatgpt, le-chat, guides, installer, premiers-pas, invitation-landing, copy-csp, vitest, hono-jsx]

requires:
  - phase: 11-autres-ia
    provides: assistant kinds and words (11-01 to 11-03), the /appareils page and its /assistants link (11-04), the MULTI-RESEARCH record
provides:
  - "GET /assistants, /assistants/chatgpt, /assistants/le-chat: three public pages in the app shell (activeNav installer, no nav item), copy of D173-D175"
  - "apps/server/src/pages/assistants.tsx: AssistantsHubPage, AssistantGuidePage, GUIDES (strings only), connectorAddress, assistantsHubGet, assistantGuideGet, the shared D177 words"
  - "The D176 section on /installer and the D177 paragraph on /premiers-pas/:id and /i/:token, each with a link to /assistants"
  - "apps/server/test/assistants-pages.test.ts and the copy-csp rows (hub: page policy, no script; guides: copy policy, one copier script)"
affects: [11-06, 11-07]

requirements-completed: []

actuals:
  tokens: 11700
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "A guide is a per-assistant copy object (strings only) fed to one AssistantGuidePage composition of existing components; no CSS class, token, icon or component file added (D180)"
    - "The connector address comes from PUBLIC_BASE_URL (trailing slashes dropped) + /mcp, asserted equal to the page value and rendered with a custom base in a unit test"
    - "The copy policy follows the content: the guides hold one copy field so renderPage gives CSP_COPY and the one copier; the hub holds none"

key-files:
  created:
    - apps/server/src/pages/assistants.tsx
    - apps/server/test/assistants-pages.test.ts
  modified:
    - apps/server/src/app.ts
    - apps/server/src/pages/installer.tsx
    - apps/server/src/pages/premiers-pas.tsx
    - apps/server/src/pages/invite.tsx
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/installer.test.ts
    - apps/server/test/invite-guide.test.ts
    - apps/server/test/invite-landing.test.ts
    - .planning/phases/11-autres-ia/11-UI-SPEC.md
    - .planning/WINDOWS.md

key-decisions:
  - "The step label is the step sentence of D174 / D175 rendered as the h3 of the step (no invented short titles), so the [À CONFIRMER] marker sits on the label it qualifies"
  - "The confirmation paragraph of D174 / D175 is rendered as two paragraphs (the settings advice, then the server hold) with the exact words of the contract"
  - "D177 words live once in assistants.tsx (otherAssistantsEntryText, OTHER_ASSISTANTS_LINK); premiers-pas and invite each render their own paragraph with the literal link to /assistants"
  - "On /premiers-pas/:id the D177 paragraph ends the waiting and released pages (connected or not, after the install guidance); the ended page has none"
  - "On /i/:token the D177 paragraph closes the first section (the explanation, after « En savoir plus sur vos données »), before the refuse / report section"

patterns-established:
  - "An unverified interface label is marked with the literal [À CONFIRMER] and tracked by a WINDOWS owner-check row; the research record is cited per sentence in the file header"

coverage:
  - id: D1
    description: "The hub, the ChatGPT guide and the Le Chat guide answer 200 signed out and signed in with every string of D173, D174, D175, five ordered steps, the G11 limits and the G12 vocabulary note; no affiliation word, image or inline style"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/assistants-pages.test.ts#the three public pages answer without and with a session, #the hub, #the guides, #honesty"
        status: pass
    human_judgment: false
  - id: D2
    description: "The connector address of the guides is built from PUBLIC_BASE_URL + /mcp (never written by hand, trailing slashes dropped); the guides serve CSP_COPY with exactly one copier script, the hub serves CSP_PAGE with no script; copy-csp triple equivalence holds route by route"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/assistants-pages.test.ts#one copy field holding the connector address, #the address follows the configured base"
        status: pass
      - kind: integration
        ref: "apps/server/test/copy-csp.test.ts#the copy policy, route by route"
        status: pass
    human_judgment: false
  - id: D3
    description: "/installer carries the D176 section between the organisation disclosure and « Être prévenu d'un nouveau message »; /premiers-pas/:id and /i/:token carry the D177 paragraph; the ended page and everything else are unchanged; no nav item added"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#the « Vous utilisez ChatGPT ou Le Chat ? » section (D176)"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#D177, apps/server/test/invite-landing.test.ts#points to the other assistants"
        status: pass
    human_judgment: false
  - id: D4
    description: "Visual rendering of the three pages and of the new /installer section (320 px, both themes); the exact interface labels of ChatGPT and Le Chat behind every [À CONFIRMER]"
    verification: []
    human_judgment: true
    rationale: "Visual approval and real-account label checks are owner-only; recorded in .planning/WINDOWS.md rows 109 and 110 (unrun-verify, phase 11)"

duration: 29min
completed: 2026-12-03
status: complete
plan_head_before: b5030001315b67157639eec33f426d2e990baf64
plan_head_after: c2775d1a26e942a2eeaab4c27ee23cfaaf82c2d3
---

# Phase 11 Plan 05: Guides for ChatGPT and Le Chat Summary

**Three public guides (hub, ChatGPT, Le Chat) say exactly what works, what does not and why, with the connector address built from the configured base, and are reachable from /installer, the first-steps page and the invitation landing without any nav change.**

## Performance

- **Duration:** 29 min
- **Started:** 2026-12-03T06:03:30Z
- **Completed:** 2026-12-03T06:33:00Z
- **Tasks:** 2
- **Files modified:** 10 code and test files (2 created), plus the UI-SPEC and WINDOWS ledger

## Accomplishments

- `src/pages/assistants.tsx`: one `GUIDES` object keyed `chatgpt` | `le-chat` (strings only), an `AssistantGuidePage` composing `Card`, `DefinitionList`, `Steps`, `CopyField`, plain lists and a `caption`, and the hub; every sentence is traced to a MULTI-RESEARCH section in the file header.
- Three GET routes registered next to `/installer` in `app.ts`; `/assistants/gemini` and `/assistants/copilot` fall through to the 404 page.
- `[À CONFIRMER]` on ChatGPT steps 1 and 3 and on Le Chat's Plans answer, steps 1 and 3 (6 occurrences in the file with the header note); limits of G11 and the G12 note on the three pages; no logo, image, brand colour or affiliation word (tested on the page content).
- `/installer` section D176, `/premiers-pas/:id` and `/i/:token` paragraph D177 with a link each; the existing tests of those pages pass unmodified (B2: « ends the page after the two existing disclosures » untouched).
- Suite: 4254 vitest + 92 node, typecheck and Biome clean (4 pre-existing infos).

## Task Commits

1. **Task 1: Hub and the two guides** - `fe583ec` (test RED), `41be0b8` (feat GREEN)
2. **Task 2: Entry links on /installer, /premiers-pas/:id and /i/:token** - `c61dd69` (test RED), `c2775d1` (feat GREEN)

**Plan metadata:** committed after this file (docs: complete plan)

## Files Created/Modified

- `apps/server/src/pages/assistants.tsx` - hub, guides, copy objects, D177 words
- `apps/server/src/app.ts` - three routes
- `apps/server/src/pages/installer.tsx` - D176 section (COPY `otherHeading`, `otherBody`, `otherLink`)
- `apps/server/src/pages/premiers-pas.tsx`, `apps/server/src/pages/invite.tsx` - D177 paragraph
- `apps/server/test/assistants-pages.test.ts` - new suite (23 tests)
- `apps/server/test/copy-csp.test.ts` - rows for `/assistants` (signed out, signed in: page) and the two guides (copy); `COPY_ROUTES` gains them
- `apps/server/test/installer.test.ts`, `invite-guide.test.ts`, `invite-landing.test.ts` - new cases for D176 / D177
- `.planning/phases/11-autres-ia/11-UI-SPEC.md` - D176 corrected (B2)

## Existing tests that went red and their edit (plan table plus the grep of F11)

| File | Edit |
|------|------|
| `copy-csp.test.ts` | rows for the three routes, two entries in `COPY_ROUTES` (the « every GET route covered or excluded » test) |
| `installer.test.ts` | no edit of an existing case: it does not enumerate the h2 sequence of `/installer` beyond « no h2 after #etre-prevenu », and the new section sits before it; new `describe` only |
| `invite-guide.test.ts`, `invite-landing.test.ts` | no existing assertion broke; new cases, plus one assertion added to the connected-waiting, connected-released and ended tests |
| not red, not touched | `log.test.ts` (11-01 samples), `nav-installer.test.ts`, `ui-pages.test.ts`, `design-invariants.test.ts`, `static-assets.test.ts`; the grep of `app.routes`, `COPY_ROUTES`, `H2`, `toEqual([` and `/installer` heading enumerations found no other file |

## Decisions Made

See `key-decisions` above. Protected files: `tool-surface.golden.json`, `tool-surface.invitations.golden.json`, `oauth-conformance.test.ts`, `wrangler.jsonc` and `css-classes.ts` are byte-identical to `58b2066`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Orchestrator correction B2] D176 placement**
- **Found during:** Task 2
- **Issue:** the plan and D176 say « before the approval details », which live inside the « Être prévenu » section, the end of the page that `installer.test.ts` pins
- **Fix:** the section sits between the organisation `Details` and the `flow-section` of `#etre-prevenu`; D176 corrected in the UI-SPEC; the pinned test passes unmodified
- **Files modified:** apps/server/src/pages/installer.tsx, .planning/phases/11-autres-ia/11-UI-SPEC.md
- **Commit:** c2775d1

**2. [Test adjustment] The copy button icon is the only svg of a guide**
- **Found during:** Task 1 GREEN
- **Issue:** the RED « no svg » assertion also matched the hidden « Copié » check icon of the copy button
- **Fix:** the assertion ignores the `copy-control` block (same pattern as installer.test.ts)
- **Commit:** 41be0b8

**3. Scratch note:** the plan-head ledger file was created after the first RED commit (from its parent `b503000`), so `commits: 4` is the measured count from that base.

**Total deviations:** 2 (1 orchestrator correction, 1 test adjustment). **Impact:** none on scope or copy.

## Issues Encountered

One full-suite run showed 15 failures in `assume-breach.test.ts` (c-089 to c-103, ~79 s under load); the file passes alone (322 tests) and the next full run was green (4254 vitest + 92 node). Treated as a load flake of the last corpus rows, not a regression of this plan (no code of that path changed); worth watching in 11-06 which adds a per-assistant replay.

## Known Stubs

None.

## Threat Flags

None. T-11-17: the address is built from `PUBLIC_BASE_URL` and asserted equal (page and unit render with a custom base); T-11-18: every limit is sourced, « dépend d'OpenAI / de Mistral AI » sentences present, unverified labels marked; T-11-19: copy-csp triple equivalence green route by route, hub without script; T-11-20: the guides advise not to remember approval of the outgoing tools and state that the server hold does not depend on it.

## Owner-pending

- WINDOWS.md row 109: the `[À CONFIRMER]` labels (ChatGPT steps 1 and 3, Le Chat Plans, steps 1 and 3) and the two confirmation-setting labels quoted without a marker by the contract (ChatGPT « avant les modifications », Le Chat « Toujours autoriser »); ChatGPT Plus and mobile statements (owner checks O1, O4, O5, O6).
- WINDOWS.md row 110: visual check of the three pages and of the new /installer section (320 px, both themes, address wrapping in its copy field).

## Next Phase Readiness

11-06 (cross-assistant tracer and assume-breach per assistant) is independent of these pages; 11-07 adds the `/securite` section that links `/assistants`, the landing FAQ item and the remaining owner-check rows. No blocker.

## Self-Check: PASSED

- Created files exist (`assistants.tsx`, `assistants-pages.test.ts`); commits `fe583ec`, `41be0b8`, `c61dd69`, `c2775d1` are ancestors of HEAD.
- Acceptance criteria: `grep -c "\[À CONFIRMER\]" assistants.tsx` = 6 (at least 4); `grep -c "https://app.hopbrief.com" assistants.tsx` = 0; `grep -c 'href="/assistants"'` = 1 (installer), 2 (premiers-pas), 1 (invite); `git diff --quiet 58b2066 -- css-classes.ts wrangler.jsonc tool-surface.golden.json tool-surface.invitations.golden.json oauth-conformance.test.ts` = 0.
- Verification: targeted files green (7 files, 125 tests), full suite (4254 vitest + 92 node), typecheck, Biome (0 errors).

---
*Phase: 11-autres-ia*
*Completed: 2026-12-03*
