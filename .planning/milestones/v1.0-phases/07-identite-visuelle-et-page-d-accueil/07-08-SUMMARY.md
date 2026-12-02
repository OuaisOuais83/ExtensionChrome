---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 08
subsystem: landing-below-the-fold
tags: [landing, pillars, faq, honesty, flags, footer, css, d97, d104, d110, d116, d117]

requires:
  - phase: 07-06
    provides: FigSimple, FigFiable, FigSur
  - phase: 07-07
    provides: LandingPage hero and demo, landing shell rules, .section rhythm
  - phase: 07-01
    provides: FREE_PLAN_SENTENCE, invitationsOpen path, facts (no dash in the confidentiality statement)
provides:
  - Pillars, how it works (#comment-ca-marche), security promises, seven questions, closing call on the landing
  - FREE_PLAN_CONFIRMED (false) and the flag-driven FAQ (LandingPage props invitationsOpen, freePlanConfirmed)
  - Complete site footer (logo, sentence, three links, theme form)
  - Page-wide honesty, outline, link and single-accent tests over four variants and the real route
affects: [07-09, 07-10]

requirements-completed: []

actuals:
  tokens: 14000
  tasks: 2
  commits: 4
plan_head_before: 2ffb318f2059b50e0375daecd1293d986d74f379
plan_head_after: 892009190bc310c45a528bc90ff1801ac90adb53

tech-stack:
  added: []
  patterns:
    - "Every variable sentence of the landing is built from the constant that enforces it (TAINT_TTL_MS, MESSAGE_TTL_MS, CONFIDENTIALITY_STATEMENT_FR); the tests recompute it from the imports"
    - "A flag-gated sentence (FREE_PLAN_CONFIRMED) is absent, never a placeholder, and is tested in both values"
    - "Section groups styled by structure selectors (.pillars .section-head + div, .faq .section-head + div) so no class outside the locked set is added"

key-files:
  created: []
  modified:
    - apps/server/src/site/landing.tsx
    - apps/server/src/site/layout.tsx
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/landing.test.ts

key-decisions:
  - "The confidentiality statement is rendered verbatim without fr(): the other items go through fr(), the statement is quoted as written in @relay/shared (07-01 recorded it has no dash)"
  - "The FAQ 1 Free-plan sentence is inserted after the first answer sentence and before « Le guide d'installation ... » (decision B10)"
  - "The footer link « Mentions légales » is always present in the site footer (relative /mentions-legales): the apex is only routed once the legal values are resolved (D107); the page itself arrives in 07-09"
  - "#contenu (skip link) added to the href allow-list of the page test; the plan list omitted it"

patterns-established:
  - "Class-set discipline: nine classes (pillars, pillar, how-steps, how-step, how-num, trust, trust-list, faq, closing) declared in PHASE7_CSS_CLASSES in the RED commits"

coverage:
  - id: P1
    description: "Three figure-led pillar columns without cards, hairlines from 64 rem, one column on a phone, two from 40 rem"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#the three pillars"
        status: pass
      - kind: other
        ref: "scratch screenshots 375, 800, 1440 px dark and light (session scratchpad)"
        status: pass
    human_judgment: true
    rationale: "The look of the figures in their columns is a visual judgement; owner approval recorded in .planning/WINDOWS.md"
  - id: P2
    description: "Three numbered steps titled by their verb with the anchor #comment-ca-marche, link to the install guide; five security promises (fourth from TAINT_TTL_MS, fifth the shared statement) and link to the security page"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#how it works, #what protects the recipient"
        status: pass
    human_judgment: false
  - id: P3
    description: "Seven closed questions; invitation answer follows invitationsOpen(env); Free-plan sentence only when FREE_PLAN_CONFIRMED; lifetime from MESSAGE_TTL_MS; no price"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#the questions (four variants and the real route with an env copy)"
        status: pass
    human_judgment: false
  - id: P4
    description: "Closing call with one secondary button, complete footer, exactly one accent button, four font sizes, no dash and no unshipped claim in any variant"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/landing.test.ts#the closing call, #the footer, #the whole page tells nothing that is not shipped"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 08: Pillars, steps, security, questions, closing and footer Summary

**The hopbrief.com landing is complete below the fold: three figure-led pillars, three numbered steps, five security promises built from the real constants, seven closed questions whose invitation and Free-plan answers follow flags, one secondary closing call and a full footer, with page-wide tests that hold every sentence to the honesty and dash rules.**

## Accomplishments

- `landing.tsx`: `Pillars`, `HowItWorks`, `Trust`, `Questions` (local `FaqItem` reusing the `.details` classes with an h3 in the summary) and `Closing`; `FREE_PLAN_CONFIRMED = false` exported with the PLAT-01 comment; `LandingPage` takes `invitationsOpen` and `freePlanConfirmed` (default the constant); `landingGet` passes `invitationsOpen(c.env)`.
- `layout.tsx`: site footer is logo and wordmark, the Anthropic sentence, `.footer-links` (Sécurité et confidentialité, Mentions légales, Se connecter), then the theme form.
- `relay.css`: pillar, step, trust, FAQ, closing and footer rules, tokens only, no card around a pillar, `.how-num` added to the forced-colors border list; the landing still renders exactly four sizes.
- Tests: 28 new in `landing.test.ts` (outline 1/5/13, every `aria-labelledby` resolves, one `btn--primary`, href allow-list, forbidden wording scan over four variants and the real route, env-copy route test for both invitation values).
- Suite: 2536 vitest + 46 node (was 2508 + 46); typecheck 0 errors; biome clean.
- Visual check on a local `wrangler dev` (started and stopped by this plan, nothing remote): 375, 800, 1440 px dark and light, no horizontal scroll.

## Task Commits

1. **Task 1 RED** - `46ba896` (test)
2. **Task 1 GREEN** - `c2b18ac` (feat)
3. **Task 2 RED** - `72a5f3a` (test)
4. **Task 2 GREEN** - `8920091` (feat)

## Deviations from Plan

None - plan executed as written. Interpretation notes: the href allow-list also admits `#contenu` (the skip link, absent from the plan's list); `.pillars .section-head + div` and `.faq .section-head + div` select the unclassed group elements because the locked class list has no group class.

## Issues Encountered

- Local preview: `SITE_HOSTS` must carry the port (`site.localhost:8799`) because `siteHostKind` compares `host`, not `hostname`; a first attempt without it hit the OAuth provider. No repo change.

## Authentication Gates

None.

## User Setup Required

None. Owner-pending (recorded in `.planning/WINDOWS.md`, not waited for): visual approval and copy re-read on hopbrief.com in the three themes, at 200% zoom and in high-contrast mode; recording the PLAT-01 Free-plan measurement before flipping `FREE_PLAN_CONFIRMED`.

## Known Stubs

None. The footer link `/mentions-legales` points at the page created by 07-09 (planned, not a data stub).

## Threat Flags

None. T-07-20 mitigated by the four-variant honesty tests (no surface list, Free-plan sentence gated, constants from the code, no price); T-07-21 by the href allow-list (own paths and PUBLIC_BASE_URL paths only); no package added (T-07-SC-08), CSP unchanged.

## Next Phase Readiness

Ready for 07-09 (legal notice page at `/mentions-legales`, which the footer already links to) and 07-10 (sweep). Suite at 2536 vitest + 46 node.

## Self-Check: PASSED

- Files found: `apps/server/src/site/landing.tsx`, `apps/server/src/site/layout.tsx`, `apps/server/public/assets/relay.css`, `apps/server/test/landing.test.ts`, `apps/server/test/helpers/css-classes.ts`.
- Commits found: `46ba896`, `c2b18ac`, `72a5f3a`, `8920091` (`git rev-list --count 2ffb318..HEAD` = 4 before this SUMMARY).
- Acceptance greps: `FigFiable` 2, `TAINT_TTL_MS` 3, `CONFIDENTIALITY_STATEMENT_FR` 2, `trust-list` 1 in css-classes, `export const FREE_PLAN_CONFIRMED = false` 1, `invitationsOpen` 7, `FREE_PLAN_SENTENCE` 2, `Questions fréquentes` 1.
