---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 06
subsystem: illustration-system
tags: [svg, isometric, figures, empty-states, css, generator-test]

requires:
  - phase: 07-05
    provides: design-invariants.test.ts (no border token, no sunken, accent as stroke only) that the fig rules satisfy
  - phase: 07-03
    provides: --color-paper, --color-muted, --color-faint, --color-accent tokens in both themes
  - phase: 07-01
    provides: CURRENT_CSS_CLASSES / PHASE7_CSS_CLASSES single class-set definition; the five-page empty-state fact
provides:
  - FIG_PATHS, FigSimple, FigFiable, FigSur, FigEmpty (apps/server/src/ui/figures.tsx), pinned by a generator test
  - Stylesheet classes fig, fig-line, fig-faint, fig-accent, empty-figure
  - The empty-tray glyph above every empty state of the app (five pages)
affects: [07-07, 07-08, 07-09, 07-10]

requirements-completed: []

actuals:
  tokens: 21000
  tasks: 2
  commits: 5
plan_head_before: 3840c96d6c7601aa51324b0dc60d8e98659a0930
plan_head_after: b752e7e9ea9df7dac00a0fd2d36bf8aff33bfe02

tech-stack:
  added: []
  patterns:
    - "Drawings as literal path constants plus a generator that lives only in the test: a hand edit of a shape fails the suite"
    - "Figure colours only through classes in relay.css; the single paint attribute in markup is the open dashed hop arc of FigFiable (fill none, dasharray), which wins over the face fill inherited from .fig"

key-files:
  created:
    - apps/server/src/ui/figures.tsx
    - apps/server/test/figures.test.ts
    - apps/server/test/empty-states.test.ts
  modified:
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/src/pages/messages.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/pages/appareils.tsx
    - apps/server/src/pages/contacts.tsx
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/css-classes.ts

key-decisions:
  - "The empty tray is drawn unfilled (.empty-figure .fig-line { fill: none }) so the dashed ghost sheet, drawn first in the faint layer, is not painted over by the tray faces"
  - "Requirements BRAND-01 and BRAND-02 are not marked complete: plans 07-07 to 07-10 still declare them and have no SUMMARY"

coverage:
  - id: D1
    description: "The four figures are constants whose path data a test recomputes from the UI-SPEC projection and box lists, and the generator is itself checked against UI-SPEC literals"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/figures.test.ts#holds exactly the strings the projection produces, for every figure and layer"
        status: pass
      - kind: unit
        ref: "apps/server/test/figures.test.ts#embeds a generator that reproduces the UI-SPEC literals"
        status: pass
    human_judgment: false
  - id: D2
    description: "Each figure is decorative (aria-hidden, focusable false), draws faint then line then accent with one accent element at most, carries no script, href, xlink or style, and no paint attribute except the hop"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/figures.test.ts#the pillar figure / renders the empty tray / gives the hop its dash pattern / carries no script"
        status: pass
    human_judgment: false
  - id: D3
    description: "Every empty state (messages, sent list in both variants, contacts, connected Claudes, held sends) opens with the empty-tray glyph and its copy is unchanged (the page suites stay green untouched)"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/empty-states.test.ts"
        status: pass
      - kind: unit
        ref: "apps/server/test/inbox.test.ts, envois-pages.test.ts, contacts-flow.test.ts, connections.test.ts, pending-list.test.ts (unchanged)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The stylesheet class set equals CURRENT_CSS_CLASSES with fig, fig-line, fig-faint, fig-accent and empty-figure added on purpose; design invariants hold"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/phase3-interfaces.test.ts#the stylesheet; apps/server/test/design-invariants.test.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "The figures and the glyph read as HopBrief in both themes on the real pages"
    requirement: BRAND-01
    verification:
      - kind: other
        ref: "scratch screenshots of a standalone sample, light and dark (session scratchpad)"
        status: pass
    human_judgment: true
    rationale: "Visual approval on the real empty pages in the three themes and in Windows high-contrast mode is the owner's (recorded in .planning/WINDOWS.md)"

duration: 10min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 06: Isometric figures and the empty-tray glyph Summary

**Four isometric line figures (three landing pillars and an empty tray) held as path constants that a test regenerates from the UI-SPEC projection, and the empty-tray glyph above every « nothing yet » screen of the app with its copy untouched.**

## Performance

- **Duration:** 10 min
- **Tasks:** 2
- **Files modified:** 10 (3 created, 7 modified)

## Accomplishments

- `src/ui/figures.tsx` exports `FIG_PATHS` (literal strings copied mechanically from the UI-SPEC table by a scratch script, not retyped) and `FigSimple`, `FigFiable`, `FigSur`, `FigEmpty`. No runtime computation, no icon library, no third-party asset.
- `test/figures.test.ts` (12 tests) re-implements the projection (cos 30°, rounding to 0.1), `box`, `poly`, `line` and `textLines` of the plan and recomputes every layer of every figure; the generator is first checked against UI-SPEC literals (empty tray both layers, FigSimple line) so it cannot drift silently. Markup contract: viewBox, aria-hidden, focusable, layer order faint / line / accent, one accent element, hop with `fill="none"` and `stroke-dasharray="3 3"`, no `<script`, `href`, `xlink` or `style`.
- `FigEmpty` is the first child of the five `section.empty` (messages, sent list, contacts, connected Claudes, held sends), one import and one line each; no other JSX change. `test/empty-states.test.ts` (6 tests) reaches each state with a fresh account (the sent list in both variants).
- `relay.css`: `.fig`, `.fig path`, `.fig-line`, `.fig-faint`, `.fig-accent`, `.empty-figure` with tokens only; the five classes were added to `PHASE7_CSS_CLASSES` in the RED commit.
- Suite: 2482 vitest + 46 node tests (was 2464 + 46); typecheck 0 errors; biome clean.

## Task Commits

1. **Task 1 RED: figures recomputed from the projection** - `7be6c93` (test)
2. **Task 1 GREEN: the four figures as pinned constants** - `7e4c74e` (feat)
3. **Task 2 RED: glyph above every empty state, class set** - `4c2160b` (test)
4. **Task 2 GREEN: FigEmpty in five pages, fig rules** - `a257e31` (feat)
5. **Fix: ghost sheet visible on the empty tray** - `b752e7e` (fix)

## Files Created/Modified

- `apps/server/src/ui/figures.tsx` - constants and four components
- `apps/server/test/figures.test.ts`, `apps/server/test/empty-states.test.ts` - generator and markup contract; empty-state contract
- `apps/server/src/pages/{envois-en-attente,messages,envois,appareils,contacts}.tsx` - `<FigEmpty />` first child of `section.empty`
- `apps/server/public/assets/relay.css`, `apps/server/test/helpers/css-classes.ts` - figure rules and class set

## Decisions Made

- The empty-tray `.fig-line` is unfilled. The spec draws the faint layer first and fills faces with the page colour; for the empty tray the ghost sheet lies on top of the tray, so the tray's top face covered it completely and the glyph showed a bare tray. One CSS rule (`.empty-figure .fig-line { fill: none }`) restores the dashed ghost without touching markup, class set or test contract.
- Requirements BRAND-01 / BRAND-02 left open in REQUIREMENTS.md: 07-07 to 07-10 declare them and have no SUMMARY yet.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Ghost sheet hidden under the tray faces on the empty glyph**
- **Found during:** Task 2, visual check of a standalone sample (scratch screenshots)
- **Issue:** with `.fig { fill: var(--color-paper) }` and the layer order faint, line, the filled tray faces painted over the dashed ghost sheet; the glyph looked like an empty tray with no sheet outline
- **Fix:** `.empty-figure .fig-line { fill: none }` (no new class, markup and layer order unchanged)
- **Files modified:** `apps/server/public/assets/relay.css`
- **Commit:** `b752e7e`

No page beyond the five listed holds an empty section (07-01 « Facts »), so Task 2 touched exactly the planned files.

## Issues Encountered

- One full `pnpm -r run test` run reported 2 failed tests while I was running other vitest invocations on the same machine at the same time (shared worker and rate-limit pressure). The failing names were not captured (output tail only). A clean full re-run alone passed: 110 files, 2482 tests, and the 46 node tests passed. Not reproduced; recorded as a probable concurrency flake.
- The `.empty` grid already has a 16 px gap and the glyph adds `margin-bottom: var(--space-4)` as specified, so the glyph sits 32 px above its heading. Kept as written; the owner's visual pass may want to drop the margin.

## Authentication Gates

None.

## User Setup Required

None. Owner-pending (recorded in `.planning/WINDOWS.md`, not waited for): visual approval of the glyph on the real empty pages in the three themes and in Windows high-contrast mode.

## Known Stubs

None. The three pillar figures (`FigSimple`, `FigFiable`, `FigSur`) are exported and tested but not yet placed anywhere: placing them on the landing is plan 07-08, as stated in the plan (not a stub, no data path is missing).

## Threat Flags

None. Constants only, no runtime input, no new route or auth surface; CSP unchanged (T-07-16 mitigated by the no-script / no-href / no-style render assertions).

## Next Phase Readiness

Ready for 07-07. Facts for the next plans: `FigSimple`, `FigFiable`, `FigSur` render a `class="fig"` svg 240 x 200 sized by `.fig` (`width: 100%; max-width: 15rem`); the landing places them with the pillar titles (07-08). The class set now includes `fig`, `fig-line`, `fig-faint`, `fig-accent`, `empty-figure`. Suite at 2482 vitest + 46 node.

## Self-Check: PASSED

- Files found: `apps/server/src/ui/figures.tsx`, `apps/server/test/figures.test.ts`, `apps/server/test/empty-states.test.ts`, `apps/server/public/assets/relay.css`.
- Commits found: `7be6c93`, `7e4c74e`, `4c2160b`, `a257e31`, `b752e7e`.
- Verification: FigEmpty count equals `section class="empty"` count (5); `grep -c 'non-scaling-stroke'` is 1; full vitest 2482 passed, node 46 passed, `tsc --noEmit` 0 errors, `biome check .` clean.
