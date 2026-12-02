---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 05
subsystem: component-restyle
tags: [css, shape-lock, untrusted, d99, d100, forced-colours, design-invariants]

requires:
  - phase: 07-04
    provides: brand mark, quiet nav, footer links, the .nav-cta and theme-switch classes in the control allow-list
  - phase: 07-03
    provides: dark-first tokens, --color-raised, --shadow-edge, --radius-lg, --radius-pill
  - phase: 07-01
    provides: CURRENT_CSS_CLASSES (no class is added by this plan)
provides:
  - design-invariants.test.ts, the D100 four invariants and the D99 shape lock as tests over the parsed stylesheet
  - Component restyle of phases 2 to 6 to the HopBrief surfaces and shapes (CSS only, no markup, no class, no copy)
  - A forced-colours border for the theme group
affects: [07-06, 07-07, 07-08, 07-09, 07-10]

requirements-completed: []

actuals:
  tokens: 5900
  tasks: 2
  commits: 2
plan_head_before: e8cb7ca42fcf7d36061005d135064ab2a705c1d5
plan_head_after: 3fbbd1fd2ee11e767756bfad0fec0de49693f516

tech-stack:
  added: []
  patterns:
    - "Design rules as tests over the parsed stylesheet: flatten the rules (comments out, innermost blocks, @media bodies in, @font-face and @keyframes apart, the forced-colours block read on its own), resolve var() chains against the base :root block"
    - "The subject of a selector is its last compound; a bare non-control element (div, img) is the visible part of the component before it"
    - "Later plans' classes (.demo, .chat-msg--user, .chat-tool) are covered by the shape lock the moment they declare a radius"

key-files:
  created:
    - apps/server/test/design-invariants.test.ts
  modified:
    - apps/server/public/assets/relay.css

key-decisions:
  - "The forced-colours block is excluded from the author rules the tests read, so « the last declaration of .untrusted » means the author's value, not the system-colour override"
  - "Secondary button hover keeps the raised fill (light: raised and surface are the same colour) and changes the border to --color-muted plus --shadow-edge; the plan's « hover fill surface » would have darkened the button in dark"
  - "The Untrusted label strip rounds its top corners to calc(var(--radius) - 1px) so the raised strip follows the inner curve of the 8 px outline without overflow: hidden"
  - "The command block radius is asserted on .cmd (the box), not .cmd-block (the wrapper the plan names)"

patterns-established:
  - "A rule whose border uses --color-border must have a control or .untrusted* subject; the failure names the offending selector"

coverage:
  - id: D1
    description: "The control border token is used only by controls and the .untrusted family (D100 invariant 1)"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/design-invariants.test.ts#uses var(--color-border) only on a control of the allow-list or on .untrusted*"
        status: pass
    human_judgment: false
  - id: D2
    description: "The sunken fill is reserved to .untrusted*, the command block and the screenshot frame; hover fills are raised (D100 invariant 2)"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/design-invariants.test.ts#D100 invariant 2"
        status: pass
    human_judgment: false
  - id: D3
    description: "The Untrusted label strip is on raised above a 1px rule hairline; the family carries no shadow, pill radius, accent, gradient or filter; third-party text stays 16 px / 400 / ink (D17 test unchanged)"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/design-invariants.test.ts#D100 invariant 3 and invariant 4"
        status: pass
      - kind: unit
        ref: "apps/server/test/trust-confinement.test.ts (git diff empty)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Shape lock: pills, 8 px, 12 px and 4 px by component class; accent fill only on .btn--primary; no gradient, blur or text shadow; forced-colours borders"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/design-invariants.test.ts#D99 shape lock"
        status: pass
      - kind: unit
        ref: "apps/server/test/design-invariants.test.ts#forced colours"
        status: pass
    human_judgment: false
  - id: D5
    description: "Every component reads as HopBrief on the real pages in both themes (pill buttons, 12 px cards with a lit edge, raised hovers, a two-toned Untrusted box)"
    requirement: BRAND-01
    verification:
      - kind: other
        ref: "scratch screenshots of a component sample, dark and light, 560 px (session scratchpad)"
        status: pass
    human_judgment: true
    rationale: "Visual approval on the real pages and in Windows high-contrast mode is the owner's (recorded in .planning/WINDOWS.md)"

duration: 7min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 05: Component restyle and the Untrusted invariants Summary

**The « text written by someone else » box is now provably unlike anything we write (thirteen stylesheet tests: control-border allow-list, reserved sunken fill, two-toned label strip, no decoration, shape lock), and every component of phases 2 to 6 wears pills, 12 px cards with a lit edge and raised hovers through CSS alone.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-12-02T00:47:45Z
- **Completed:** 2026-12-02T00:54:00Z
- **Tasks:** 2
- **Files modified:** 2 (1 created, 1 modified)

## Accomplishments

- `design-invariants.test.ts` (13 tests) reads `/assets/relay.css` through `SELF` and asserts: D100 invariant 1 (border token allow-list, the failure names the selector), invariant 2 (sunken reserved, hovers raised), invariant 3 (label strip raised over a rule hairline, body sunken, 1px border, 8 px, inline 4 px), invariant 4 (no shadow, pill, accent, gradient, filter or text shadow on any selector involving `.untrusted*`), the D99 shape lock (20 selectors, classes of later plans checked as soon as they declare a radius), accent fill only on `.btn--primary`, no gradient/blur/backdrop-filter/text-shadow, `@keyframes` bodies limited to opacity and transform, and the forced-colours block.
- Restyle in `relay.css`: buttons pills (secondary on the raised fill), tags pills on raised, card, details, alert and choice rows 12 px, cards and details with `--shadow-edge`, alerts and the skip link on the `--color-rule` hairline (info alert on the surface), hover fills of inputs, copy field and choice rows on raised, Untrusted label strip on raised, app `h1` tracking -0.02em, `.theme-switch > div` in the forced-colours block.
- No markup, class, token, copy or test pin changed: `ui-contract.test.ts` needed no edit, `trust-confinement.test.ts` is byte-identical (D17).

## Task Commits

1. **Task 1: stylesheet invariants, RED** - `3f745a9` (test)
2. **Task 2: component restyle, GREEN** - `3fbbd1f` (feat)

**Plan metadata:** the docs commit that carries this file, STATE.md and ROADMAP.md.

### RED evidence (Task 1, against the stylesheet of 07-04)

Six of the thirteen tests failed, for the reasons the plan predicted:

| Test | Failure |
|---|---|
| invariant 1 | `.skip-link`, `.alert` outlined with `--color-border` |
| invariant 2 (reserved set) | `.alert--info`, `.tag`, `.btn--secondary:hover`, `.input:hover`, `.copyfield:hover`, `.choice:hover` filled with sunken |
| invariant 2 (hovers) | `.btn--secondary:hover` hover fill is sunken |
| invariant 3 (strip) | `.untrusted-label` has no `background` |
| shape lock | `.btn` 8 px, `.tag` 4 px, `.card`, `.alert`, `.details`, `.choice` 8 px instead of pill or 12 px |
| forced colours | `.theme-switch > div` has no CanvasText border |

The seven others (parser self-check, untrusted body and inline radii, invariant 4, accent reservation, no decoration, keyframes, radius tokens) already held and now guard the restyle.

## Files Created/Modified

- `apps/server/test/design-invariants.test.ts` - D100 invariants, D99 shape lock, reservations, motion, forced colours
- `apps/server/public/assets/relay.css` - component restyle (38 insertions, 19 deletions)

## Decisions Made

See `key-decisions` above. In short: the forced-colours block is read apart from the author rules; the secondary hover does not darken in dark; the label strip follows the inner curve of the outline; the command block is asserted on `.cmd`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Plan/as-built mismatch] Command block radius asserted on `.cmd`, not `.cmd-block`**
- **Found during:** Task 1
- **Issue:** the plan lists `.cmd-block` for the 8 px lock; as built `.cmd-block` is the grid wrapper and the sunken box with its radius is `.cmd`.
- **Fix:** the shape lock asserts `.cmd` (and `.shot img` for the screenshot frame); the sunken reservation accepts `cmd-block`, `cmd` and `shot` as the plan says.
- **Files modified:** `apps/server/test/design-invariants.test.ts`
- **Commit:** `3f745a9`

**2. [Rule 1 - Bug avoided] Secondary hover fill**
- **Found during:** Task 2
- **Issue:** the plan's « hover fill var(--color-surface) » is an identical colour in light and would darken the button in dark (surface 17.5% against raised 21%), the opposite of « brightened by --shadow-edge ».
- **Fix:** the hover keeps the raised fill, takes `border-color: var(--color-muted)` (visible in both themes, border-color is an allowed transition) and `--shadow-edge` (lit edge in dark).
- **Files modified:** `apps/server/public/assets/relay.css`
- **Commit:** `3fbbd1f`

**3. [Rule 2 - Missing critical] Rounded corners for the raised label strip**
- **Found during:** Task 2 (screenshot check)
- **Issue:** a raised strip inside the 8 px outlined box would paint square corners over the rounded border.
- **Fix:** `border-start-start-radius` and `border-start-end-radius` of `calc(var(--radius) - 1px)` on `.untrusted-label` (no `overflow: hidden`, which could clip focus rings of links inside the box); invariant 4 still passes (not a pill).
- **Files modified:** `apps/server/public/assets/relay.css`
- **Commit:** `3fbbd1f`

**Total deviations:** 3 (2 Rule 1, 1 Rule 2). **Impact on plan:** none on scope; the tests pin the plan's rules and the stylesheet satisfies them.

## Issues Encountered

None. The first RED run showed the forced-colours override of `.untrusted` hiding the author border; the helper was fixed in the same RED commit (author rules exclude the forced-colours block).

## Authentication Gates

None.

## User Setup Required

None. Owner-pending (recorded in `.planning/WINDOWS.md`, not waited for): visual approval of the restyle on the real pages in both themes and in Windows high-contrast mode.

## Known Stubs

None.

## Threat Flags

None. CSS and one test file; no network, auth or schema surface.

## Next Phase Readiness

Ready for 07-06. Facts for the next plans: `design-invariants.test.ts` already covers `.demo`, `.chat-msg--user` (12 px) and `.chat-tool` (pill) once they declare `border-radius`; any new rule that outlines a non-control with `--color-border`, fills a non-reserved selector with `--color-sunken`, or fills with the accent outside `.btn--primary` fails the suite and names the selector. Landing frames use `--color-rule` and `--shadow-raised`, never the control border. Suite: 2464 vitest + 46 node.

## Self-Check: PASSED

- Files found: `apps/server/test/design-invariants.test.ts`, `apps/server/public/assets/relay.css`.
- Commits found: `3f745a9`, `3fbbd1f`.
- Verification: `vitest run test/design-invariants.test.ts test/trust-confinement.test.ts test/ui-contract.test.ts test/phase6-interfaces.test.ts test/shell-identity.test.ts test/theme-app.test.ts` 164 passed; `git diff --exit-code -- apps/server/test/trust-confinement.test.ts` clean; `pnpm -r run test` 2464 vitest + 46 node, `pnpm -r run typecheck`, `pnpm exec biome check .` green; acceptance greps: `var(--radius-pill)` 8, `var(--shadow-edge)` 4, `forced-colors: active` 1, test greps 4 / 2 / 2.
