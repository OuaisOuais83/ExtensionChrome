---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 07
subsystem: landing-first-screen
tags: [landing, hero, header, demo, motion, css, inert, d97, d103, d105, d106]

requires:
  - phase: 07-02
    provides: SitePage, LandingPage hero markup, host dispatch, BrandMark
  - phase: 07-05
    provides: design-invariants.test.ts (shape lock for .demo, .chat-msg--user, .chat-tool; keyframes rule), Card/Tag/Untrusted restyle
  - phase: 07-06
    provides: figures and the class-set discipline (PHASE7_CSS_CLASSES)
provides:
  - Landing shell rules (quiet header on the right at every width, wide wrap, section rhythm 64/96/128 px, landing h2 at the Display size)
  - Hero rules (display headline, muted lead, stacked then row buttons, faint note)
  - DemoStage (src/site/demo.tsx) placed after the hero in section.section[aria-labelledby=demo-legende]
  - Frame, chat and arrival-motion rules (@keyframes arrive, three steps at 300/700/1100 ms, nothing moves under reduced motion)
  - test/landing.test.ts (26 tests)
affects: [07-08, 07-09, 07-10]

requirements-completed: []

actuals:
  tokens: 8900
  tasks: 2
  commits: 4
plan_head_before: b63699c4146479f722d794291ae8e01b7946187a
plan_head_after: a4a885f3f9480269b93eb3d5476eb804f2fd5568

tech-stack:
  added: []
  patterns:
    - "Media-aware stylesheet reader in the test (rules tagged with the @media query they sit in) so responsive contracts (40/48/64 rem) are asserted, not only base rules"
    - "A decorative mock of the product: aria-hidden + inert stage with no heading, id or interactive element; the one id sits in the figcaption outside it"

key-files:
  created:
    - apps/server/src/site/demo.tsx
    - apps/server/test/landing.test.ts
  modified:
    - apps/server/src/site/landing.tsx
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/site-tracer.test.ts

key-decisions:
  - "Task 1 needed no markup change: the 07-02 header and hero already matched the behavior list (order, aria-label, copy, one primary, one h1), so layout.tsx and landing.tsx were left untouched in Task 1 and the commit is stylesheet-only"
  - "The arrival delays use :nth-of-type(1..3) on .demo-step instead of :nth-child: Paul's panel holds the caption paragraph first, so :nth-child would be 2, 3, 4 and silently break if the caption moved"
  - "The figcaption sits inside figure.demo (below the stage, inside the frame) because the frame is the figure itself; the plan puts both the frame rules on figure.demo and the caption in the same figure"
  - "The hero-to-mock gap is fixed at 64 px (.hero + .section) at every width, as the UI-SPEC spacing table says (CTA row to mock); the 64/96/128 px rhythm applies from the next section on (07-08)"
  - "The user bubble carries a 1px --color-rule hairline: in the light theme --color-raised equals --color-surface, so the bubble was invisible on the frame without it"
  - "Paul's second step is wrapped in a .chat so the user bubble aligns to the end like Lea's; the third step is a div.untrusted (no role, no id) mirroring UntrustedBlock's classes with p instead of h3"

patterns-established:
  - "Class-set discipline: the nine demo/chat classes went into PHASE7_CSS_CLASSES in the RED commit"

coverage:
  - id: L1
    description: "The landing header holds the logo and wordmark then the three links and the secondary pill in order; below 48 rem only the logo and the pill show"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#the landing header (UI-SPEC Landing shell, N9)"
        status: pass
      - kind: unit
        ref: "apps/server/test/landing.test.ts#the landing shell rules (UI-SPEC Landing shell, Typography) > keeps the logo and the pill below 48 rem"
        status: pass
    human_judgment: false
  - id: L2
    description: "The hero reads the UI-SPEC copy at the display size (tight, left aligned, balanced), with one accent-filled button, buttons stacked below 40 rem and in a row from 40 rem"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#the hero (D97, D106, UI-SPEC P55 § 1)"
        status: pass
    human_judgment: false
  - id: L3
    description: "The product is shown in situation: Lea's generic chat and Paul's real decision card, request and Untrusted box, .example addresses only, no Claude colour, typeface, logo or avatar"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#the product in situation (D103, UI-SPEC P55 § 2)"
        status: pass
      - kind: other
        ref: "scratch screenshots at 320, 375, 800, 1440 px in dark and light (session scratchpad)"
        status: pass
    human_judgment: true
    rationale: "That the mock reads as the product and not as an imitation of Claude's interface is a visual judgement; owner approval recorded in .planning/WINDOWS.md"
  - id: L4
    description: "The stage is aria-hidden and inert with no heading, link, button, input, image, script or id inside; the figcaption carries the visible legend and the sr-only description"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#holds nothing to focus, read as a heading or load inside the stage (T-07-18, T-07-19)"
        status: pass
      - kind: unit
        ref: "apps/server/test/landing.test.ts#describes the whole scene in the figcaption"
        status: pass
    human_judgment: false
  - id: L5
    description: "Paul's three steps fade and rise once (400 ms at 300, 700 and 1100 ms); with prefers-reduced-motion: reduce nothing moves and everything is visible"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#the frame, the chat and the arrival motion (D103, D105)"
        status: pass
      - kind: other
        ref: "headless Chromium: step opacity 0,0,0 at load then 1,1,1 after 1.9 s; with reducedMotion reduce 1,1,1 at load (session scratchpad)"
        status: pass
    human_judgment: false
  - id: L6
    description: "No rule of the landing, mock or chat targets an .untrusted* class (B16); D100 invariants and the D17 confinement test stay green"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#never lets a rule of the landing, the mock or the chat target an .untrusted* class (B16)"
        status: pass
      - kind: unit
        ref: "apps/server/test/design-invariants.test.ts, apps/server/test/trust-confinement.test.ts"
        status: pass
    human_judgment: false

duration: 13min
completed: 2026-12-02
---

# Phase 7 Plan 07: Landing header, hero and product in situation Summary

**The hopbrief.com first screen: a quiet N9 header, a 72 px tight headline with the page's single teal button, and a framed figure that shows Lea's chat and Paul's real decision card and « non vérifié » box, with one calm 400 ms arrival that vanishes under reduced motion.**

## Performance

- **Duration:** about 13 min (2026-12-02T01:09:09Z to 01:22Z)
- **Tasks:** 2 (both TDD, RED then GREEN each)
- **Files:** 2 created, 4 modified

## Accomplishments

- Landing shell in `relay.css` (tokens only, no sticky or fixed element): `.site-header--landing` keeps the logo left and the nav right at every width (no wrapping), the three links are `display: none` below 48 rem and the pill stays; `.wrap--wide` caps at `--w-site` with 16/32/48 px gutters; `.landing h2` at `--text-xl`; `.section` spaced 64/96/128 px; `.section-head` gives heading-to-content 32/48 px.
- Hero rules: headline at `--text-display` / `--lh-hero`, -0.035em, `22ch`, balanced, `overflow-wrap: anywhere`; lead muted at `--measure-lead`; faint 14 px note; actions column below 40 rem, row from 40 rem; padding-top 64 then 96 px. The 07-02 markup already matched, so Task 1 is stylesheet-only.
- `DemoStage` (`src/site/demo.tsx`): Lea's generic chat (user bubble, tool pill with the 16 px mark, answer) and Paul's real `Card`, `DefinitionList`, `Tag ok/check`, inert `span.btn--secondary` pills, request bubble and `div.untrusted` mirroring the real classes. `1 240` through `fmtInt` (U+00A0). Placed in `section.section[aria-labelledby=demo-legende]` right after the hero.
- Frame (`.demo`: surface, 1px rule, radius 12, `--shadow-raised`, padding 16/24/32), stage (stacked, then `5fr 7fr` from 64 rem, hairline between panels), chat rules, `@keyframes arrive` (opacity + translateY only), delays 300/700/1100 ms, `animation: none` under reduced motion.
- `test/landing.test.ts`: 26 tests with a media-aware stylesheet reader (rules tagged with the `@media` they sit in). Markup read from the apex answer, large HTML compared as booleans.
- Visual checks (scratch screenshots in the session scratchpad, never in the repo): 320, 375, 800 and 1440 px in dark and light, no horizontal scroll at 320 / 375 / 800 / 1000 / 1440 (`scrollWidth == clientWidth`); animation measured in headless Chromium.
- Suite: 2508 vitest + 46 node (was 2482 + 46); typecheck 0 errors; biome clean.

## Task Commits

1. **Task 1 RED: header and headline contract, ten shell classes** - `6b79395` (test)
2. **Task 1 GREEN: shell and hero rules** - `b56f642` (feat)
3. **Task 2 RED: demo contract, nine demo/chat classes** - `b16adae` (test)
4. **Task 2 GREEN: DemoStage, frame, chat and arrival rules** - `a4a885f` (feat)

## Files Created/Modified

- `apps/server/src/site/demo.tsx` - `DemoStage`
- `apps/server/src/site/landing.tsx` - renders `DemoStage` after the hero
- `apps/server/public/assets/relay.css` - landing shell, hero, demo, chat, arrival rules, reduced-motion override
- `apps/server/test/landing.test.ts` - landing contract (header, hero, demo, motion, B16)
- `apps/server/test/helpers/css-classes.ts` - nineteen classes added to `PHASE7_CSS_CLASSES`
- `apps/server/test/site-tracer.test.ts` - ink-stem count scoped to the header

## Decisions Made

See `key-decisions` above. In short: `:nth-of-type` for the delays, figcaption inside the frame, hero-to-mock gap fixed at 64 px, a rule hairline on the user bubble for the light theme, a `.chat` wrapper around Paul's request so it aligns like Lea's.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] site-tracer pinned two brand-ink elements on the whole page**
- **Found during:** Task 2 GREEN (full targeted run)
- **Issue:** `site-tracer.test.ts` asserted `class="brand-ink"` exactly twice on the apex page; the plan's own demo chip adds a second brand mark (4 occurrences), so the 07-02 assertion became wrong for a page that is correct
- **Fix:** the assertion now counts the ink stems inside `<header>` only (still 2); the mark's exact shape assertions are unchanged
- **Files modified:** `apps/server/test/site-tracer.test.ts`
- **Commit:** `a4a885f`

### Interpretation choices (not deviations from a rule)

- `:nth-of-type` instead of `:nth-child` for the three delays (see key-decisions); the behavior (300, 700, 1100 ms) is as specified and asserted.
- The plan's task 1 lists `layout.tsx` and `landing.tsx` in `<files>`; neither needed a change.

**Total deviations:** 1 auto-fixed (1 Rule 1). **Impact:** none on scope; one test of an earlier plan made precise.

## Issues Encountered

- A full vitest run started in the background while I was editing test files produced contaminated output; I discarded it and relied on targeted runs, then one clean full run at the end (111 files, 2508 tests; 46 node tests).
- The local preview needed `wrangler dev --local-upstream site.localhost:8799` plus `--var SITE_BASE_URL/SITE_HOSTS/PUBLIC_BASE_URL` to make the apex answer on a local port (the request URL host is the upstream host). The process was started and stopped by this plan; nothing remote was touched and `wrangler.jsonc` is unchanged.

## Authentication Gates

None.

## User Setup Required

None. Owner-pending (recorded in `.planning/WINDOWS.md`, not waited for): visual approval of the header, hero and mock on hopbrief.com in the three themes, at 200% zoom, in Windows high-contrast mode and with a screen reader reading the figcaption description.

## Known Stubs

None. The hero secondary button « Voir comment ça marche » links to `#comment-ca-marche`, which does not exist yet: the section that carries that id is plan 07-08 (stated in the plan, not a missing data path).

## Threat Flags

None. No new route, input, auth path or dependency (T-07-SC-07). Mitigations asserted by tests: T-07-17 every address of the page ends in `.example`; T-07-18 the stage holds only `brand-mark` and `icon` SVGs and no Claude colour, typeface, logo or avatar; T-07-19 the stage is `aria-hidden` and `inert` with no interactive element, heading, `tabindex` or id.

## Next Phase Readiness

Ready for 07-08 (pillars, steps, security, questions, closing). Facts for it: `.section` is the landing section class (margin-top 64/96/128 px, `.hero + .section` fixed at 64 px) and `.section-head` is a grid with gap 16 and a bottom margin of 32/48 px; `.landing h2` is already at `--text-xl`; `FigSimple`, `FigFiable`, `FigSur` still wait to be placed. The class set now holds 19 more classes (hero*, demo*, chat*, landing, section, section-head, site-header--landing, wrap--wide). Suite at 2508 vitest + 46 node.

## Self-Check: PASSED

- Files found: `apps/server/src/site/demo.tsx`, `apps/server/test/landing.test.ts`, `apps/server/public/assets/relay.css`, `apps/server/src/site/landing.tsx`, `apps/server/test/helpers/css-classes.ts`.
- Commits found: `6b79395`, `b56f642`, `b16adae`, `a4a885f` (ancestors of HEAD; `git rev-list --count b63699c..HEAD` = 4 before this SUMMARY).
- Acceptance: `var(--text-display)` 1 in relay.css; `hero-title` 1 in css-classes.ts; headline string 1 in landing.tsx; `@keyframes arrive` 1; `atelier-sud.example` 1 in demo.tsx; `demo-step` 1 in css-classes.ts.
- Verification: `pnpm -r run test` 2508 vitest + 46 node passed, `pnpm -r run typecheck` 0 errors, `pnpm exec biome check .` clean.
