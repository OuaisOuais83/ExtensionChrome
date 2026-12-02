---
phase: 04-lecture-dans-claude-sans-danger
plan: 10
subsystem: recipient-pages
tags: [messages, inbox, securite, installer, hono-jsx, copy, honesty, taint-window]

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: "state read and read_at written by open_message (04-01), TAINT_TTL_MS and fmtDuration in the egress policy, /confirmer linking to /securite#limites (04-07)"
provides:
  - "listInbox row tag read; getRecipientView meta.readAt"
  - "/messages Tag « Transmis à Claude » and the lead sentence « Pour les lire dans Claude… » once a message is accepted"
  - "Decision page consequence item and reading page fact row, section #claude and fourth jump link"
  - "/securite two present-tense sections, the second under id limites"
  - "/installer phase-of-service sentence for phase 4"
affects: [04-11, 04-12, 04.1]

actuals:
  tokens: 9000
  tasks: 2
  commits: 4

# Measured instrument (#3968): git rev-list --count plan_head_before..plan_head_after is 5. Four commits
# are this plan's; 74ec81b (docs(04.1): create phase plan) was written concurrently by the 04.1 planner.
plan_head_before: 6874b42d9431bf95ab061a448571be5cfb745e08
plan_head_after: 9cd26d9d46951a7d3bf17d7cc19dc2dd4d6e7e9d
commits: 5

tech-stack:
  added: []
  patterns:
    - "A page that states a duration takes it from fmtDuration(TAINT_TTL_MS); a test reads the page source (?raw import) and refuses a literal « 2 heures »"
    - "Section of the security page may carry an id; new paragraphs go through fr(), existing ones stay byte-identical"

key-files:
  created:
    - apps/server/test/raw-imports.d.ts
  modified:
    - apps/server/src/core/messages.ts
    - apps/server/src/pages/messages.tsx
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/securite.tsx
    - apps/server/src/pages/installer.tsx
    - apps/server/test/inbox.test.ts
    - apps/server/test/message-page.test.ts
    - apps/server/test/securite.test.ts
    - apps/server/test/installer.test.ts

key-decisions:
  - "A read message stays in the « Déjà traités » section with its own tag; getRecipientView still reports kind accepted and adds readAt, so no caller of the view changes"
  - "The lead sentence about reading in Claude is decided from the rows listed (at most 50 per section), not from a separate count"
  - "The new /securite paragraphs go through fr(); phase-3 paragraphs are not touched, so their bytes stay identical (UI-SPEC P21)"
  - "The existing /securite sentence « Où en est le service » (phase-3 version) is kept unchanged: D31 forbids rewriting existing sentences, and the two new sections carry the phase-4 facts"
  - "The no-injection-proof test forbids affirmative « est garanti » forms, not the word « garantie » itself, because the exact UI-SPEC text says « ce n'est pas une garantie absolue » and « ne garantissent pas »"

requirements-completed: [RECV-04, SEC-02]

coverage:
  - id: D1
    description: "/messages shows « Transmis à Claude » (Tag ok, icon check) for a read message, and the lead sentence about « Lis mes messages » only once a message is accepted"
    requirement: RECV-04
    verification:
      - kind: integration
        ref: "apps/server/test/inbox.test.ts#tells the four tags apart on the page: « Transmis à Claude » is an ok tag with a check icon"
        status: pass
      - kind: integration
        ref: "apps/server/test/inbox.test.ts#says how to read in Claude once a message is accepted, and not before"
        status: pass
      - kind: integration
        ref: "apps/server/test/inbox.test.ts#gives a read message its own row tag, in the same section as an accepted one"
        status: pass
    human_judgment: false
  - id: D2
    description: "Decision page: consequence item between the two decisions, with the window from the policy constant"
    requirement: RECV-04
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#explains between the two decisions what a read in Claude changes, with the window from the constant"
        status: pass
    human_judgment: false
  - id: D3
    description: "Reading page: fact row « Transmis à votre Claude le » only when read_at is set, section #claude with the install link before « Retour aux messages », fourth jump link, readAt in the recipient view"
    requirement: RECV-04
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#adds the fact « Transmis à votre Claude le » only once the message was read"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#records the read of a real open_message call and then shows its date"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#ends every reading page with the section « Le lire dans Claude », before the way back"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#gives the jump links a fourth entry that leads to the section"
        status: pass
    human_judgment: false
  - id: D4
    description: "/securite states in the present tense what phase 4 delivers and, under #limites, what it does not guarantee; window from the constant; phase-3 sentences unchanged; no forbidden or injection-proof wording"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/securite.test.ts#states in the present tense what phase 4 delivers, between « Ce que nous ne faisons pas » and « Où sont vos données »"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#computes the window from the constant and never writes a literal duration"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#keeps every phase-3 sentence of the page unchanged"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#makes no promise of injection-proofing in the new sections"
        status: pass
    human_judgment: false
  - id: D5
    description: "/installer phase-of-service sentence describes reading accepted briefs and held sends"
    requirement: RECV-04
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#states the title, the computed step count, the phase of service and the Free-plan notice"
        status: pass
    human_judgment: false
  - id: D6
    description: "Whether the wording of the new /securite sections and the « Le lire dans Claude » section is understood by a non-technical reader, and the rendering at 320 px"
    requirement: SEC-02
    verification: []
    human_judgment: true
    rationale: "Comprehension and visual rendering of copy are judged by a person at the 04-12 gate; the tests pin the exact strings, not whether people understand them"

duration: 11min
completed: 2026-12-01
status: complete
---

# Phase 4 Plan 10: Message pages, security page and install guide say what phase 4 delivers Summary

**A message that Claude has read is shown as « Transmis à Claude » (never « lu ») with its date, every message page explains how to read in Claude and what a read changes for later sends, and `/securite` states the delivered rules in the present tense with the window taken from `fmtDuration(TAINT_TTL_MS)`, plus an honest `#limites` section.**

## Performance

- **Duration:** about 11 min (start time not captured at launch; estimated from the first test run)
- **Completed:** 2026-12-01T10:31Z
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 10 (9 modified, 1 created)

## Accomplishments

- `listInbox` gives state `read` its own tag and `getRecipientView` reports `meta.readAt`; the view still answers kind `accepted`, so the 04-01 reconciliation gap (read reported as accepted, no `readAt`) is closed without touching other callers.
- `/messages`: Tag `ok` « Transmis à Claude » (icon check) in « Déjà traités »; the lead gains « Pour les lire dans Claude, dites-lui : « Lis mes messages ». » only when a message is accepted or read.
- Decision page: new second consequence item (window from the policy constant). Reading page: fact « Transmis à votre Claude le » only when `read_at` is set, `h2#claude` « Le lire dans Claude » with the install link before « Retour aux messages », and a fourth jump link.
- `/securite` and `/security`: two sections inserted between « Ce que nous ne faisons pas » and « Où sont vos données », exact UI-SPEC paragraphs, the second under `id="limites"` (the anchor `/confirmer` links to, 04-07). The page source holds no literal « 2 heures ».
- `/installer`: phase-of-service sentence replaced by the UI-SPEC one. Section structure kept, so 04.1 can insert its `/securite` notifications section and `/installer` preference sentence at the stated places (04.1 D90).

## Task Commits

1. **Task 1: message pages**
   - `0adc739` test (RED): inbox, decision page and reading page cases
   - `216172d` feat: `core/messages.ts`, `pages/messages.tsx`, `pages/message.tsx`
2. **Task 2: security page and install guide**
   - `5990f69` test (RED): `/securite` sections, `/installer` sentence, `?raw` module declaration
   - `9cd26d9` feat: `pages/securite.tsx`, `pages/installer.tsx` (and a tightened wording regex in `securite.test.ts`)

**Plan metadata:** the `docs(04-10)` commit that carries this SUMMARY, STATE.md, ROADMAP.md and `.planning/state.json`.

## Files Created/Modified

- `apps/server/src/core/messages.ts` - tag `read`, `readAt` in the view
- `apps/server/src/pages/messages.tsx` - Tag « Transmis à Claude », conditional lead sentence
- `apps/server/src/pages/message.tsx` - consequence item, fact row, `#claude` section, jump link
- `apps/server/src/pages/securite.tsx` - Section `id`, two sections, tense-rule comment extended
- `apps/server/src/pages/installer.tsx` - phase-of-service sentence
- `apps/server/test/inbox.test.ts`, `message-page.test.ts`, `securite.test.ts`, `installer.test.ts` - the behavior cases
- `apps/server/test/raw-imports.d.ts` - types a `?raw` source import so a test can assert the page source

## Phase-3 assertions updated

Each is recorded as the plan asked:

- `test/installer.test.ts`: the phase-3 sentence of 03-10 (« …qui le lit sur le web après l'avoir accepté. La lecture directement dans Claude ouvrira ensuite. ») is replaced by the phase-4 sentence, and the old one is asserted absent.
- `test/securite.test.ts`: the phase-3 test « makes no claim about Claude reading messages or about deletion » no longer forbids the phrase « lire dans Claude » (phase 4 now delivers it); it keeps the deletion and phase-1 phrases, renamed accordingly.
- `test/message-page.test.ts`: the comment on the phase-3 consequence assertion now says the Claude item sits between the two decision items; the two decision items still must not mention Claude, and the new item has its own test.

## Decisions Made

See `key-decisions` in the frontmatter. In short: a read message keeps kind `accepted` in the view; the lead sentence is decided from the listed rows; only the new `/securite` paragraphs go through `fr()`; the phase-3 « Où en est le service » sentence is left as is.

## Deviations from Plan

None - plan executed exactly as written. Two small implementation choices that the plan left open: the test-only `raw-imports.d.ts` (needed to type the `?raw` import that proves the page source has no literal duration) and the use of `fr()` on the new `/securite` paragraphs only.

## Issues Encountered

- First draft of the injection-proof regex rejected « garantie absolue » and « garantissent », which the exact UI-SPEC text contains in negated form. Narrowed to affirmative forms (`est|sont garanti`) in the same task; no source change.
- The `commits:` count measured by `rev-list` is 5 because the 04.1 planner committed `74ec81b` on the same branch during this plan, as the dispatch warned. This plan's own commits are the four listed above.

## Known Stubs

None. The only gap is the lead-sentence edge case below.

## Known Limitations

- The lead sentence « Pour les lire dans Claude… » is decided from the rows shown (50 most recent per section). A user whose 50 newest « Déjà traités » rows are all refused or unavailable, with an older accepted message beyond them, does not see it. Negligible at milestone-1 volumes; a count in `listInbox` would remove it.

## Threat Flags

None. No new endpoint, auth path or trust boundary. T-04-49 (overclaiming) is covered by the exact UI-SPEC sentences, the limits section, the forbidden-wording tests and the constant-derived window; T-04-51 by the « Transmis à Claude » wording and the test that no new string uses « lu ». T-04-50 (sender text outside the Untrusted block): the phase-3 confinement tests (`keeps everything the sender wrote inside the box…`) pass on the changed reading page, and the new section is asserted free of the sender's text.

## Verification

- `pnpm --filter @relay/server exec vitest run test/inbox.test.ts test/message-page.test.ts test/phase3-interfaces.test.ts` and `test/securite.test.ts test/installer.test.ts`: all pass.
- `pnpm -r run test`: 1051 passed (1030 before this plan, 21 added).
- `pnpm -r run typecheck`: clean. `pnpm exec biome check .`: no errors.
- Acceptance greps: `Transmis à Claude` 1, `Le lire dans Claude` 2, `readAt` 3, `limites` 2, `fmtDuration(TAINT_TTL_MS)` 1, `2 heures` 0, `Après une lecture` 1.
- `apps/server/scripts/smoke-local.sh` run once locally: ends with `SMOKE PUBLIC OK`.
- Nothing was deployed; no remote Cloudflare or Resend command was run; `wrangler.jsonc` untouched.

## Next Phase Readiness

04-11 (live injection protocol) and 04-12 (phase sweep) can rely on `/securite#limites`, the `#claude` section and the « Transmis à Claude » wording. For 04.1, the `/securite` sections array has the insertion point after « Où sont vos données » and before « Qui sommes-nous », and `/installer` keeps a single `COPY.phase` sentence.

## Self-Check: PASSED

- Files exist: `apps/server/test/raw-imports.d.ts`, the five source files and four test files listed above.
- Commits exist on the branch: `0adc739`, `216172d`, `5990f69`, `9cd26d9`.

---
*Phase: 04-lecture-dans-claude-sans-danger*
*Completed: 2026-12-01*
