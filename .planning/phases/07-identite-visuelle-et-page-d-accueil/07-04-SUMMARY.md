---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 04
subsystem: shell-identity
tags: [logo, wordmark, favicon, nav, pill, footer, legal-link, d97, d98, d108, d111]

requires:
  - phase: 07-03
    provides: dark-by-default tokens, theme form in the app footer, themeRetour prop
  - phase: 07-02
    provides: BrandMark, currentSiteLinks
  - phase: 07-01
    provides: CURRENT_CSS_CLASSES / PHASE7_CSS_CLASSES, publisherResolved
provides:
  - The hop-h mark (24 px, decorative) beside the 16 px wordmark on every app page, both shells
  - favicon.svg replaced by the UI-SPEC file (deep teal tile, light glyph)
  - Quiet nav (14 px muted, ink on hover), signed-out pill .nav-cta, sign-out separator .nav-sep
  - Footer links row .footer-links with « Mentions légales » only when the four publisher values are filled
  - shell-identity.test.ts (mark geometry, favicon bytes, nav, footer, brand rules)
affects: [07-05, 07-06, 07-07, 07-08, 07-09, 07-10]

requirements-completed: []

actuals:
  tokens: 6600
  tasks: 2
  commits: 4
plan_head_before: 89ac5508f343b0b40fc4f022cd6b552ff3e8f3f0
plan_head_after: 7e01dc8679b86056e6186873caa206b5212da900

tech-stack:
  added: []
  patterns:
    - "A 40 px pill inside a 48 px target is drawn by ::before inset var(--space-1) 0 on an isolated anchor, the anchor itself keeps the target and the focus ring hugs the pill (negative outline-offset)"
    - "A footer link to another host is rendered from a request-scoped flag (publisherResolved) and the SITE_BASE_URL variable, never from request data"

key-files:
  created:
    - apps/server/test/shell-identity.test.ts
  modified:
    - apps/server/src/ui/page.tsx
    - apps/server/public/assets/favicon.svg
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/ui-contract.test.ts

key-decisions:
  - "The pill hover moves its border from --color-border to --color-muted (hover devices only): in the light theme raised and surface are one colour, so a fill change would show nothing"
  - "The legal link strips trailing slashes of SITE_BASE_URL, like the apex app does, so a base written with a slash never produces a double slash"
  - "The nav li became a flex row (the separator and the sign-out form side by side); single-child items are unaffected"

patterns-established:
  - "Stylesheet tests read a rule by its exact selector list (ruleBody), so each rule the plan pins is written as its own rule"

coverage:
  - id: D1
    description: "Every app page, in both shells, opens with svg.brand-mark (24 px, aria-hidden, focusable false, three shapes, no colour attribute) then a span with the product name; the link has no aria-label"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/shell-identity.test.ts#the wordmark carries the hop-h mark (D97, D98)"
        status: pass
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#titles the page and shows the product wordmark"
        status: pass
    human_judgment: false
  - id: D2
    description: "/assets/favicon.svg is the UI-SPEC string byte for byte; no terracotta, no radiating shape, no asterisk; the public file hash matches"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/shell-identity.test.ts#the favicon (D98, O3, T-07-13)"
        status: pass
      - kind: unit
        ref: "apps/server/test/static-assets.test.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "Signed out the last nav item is a.nav-cta « Se connecter » (href before class); signed in the sign-out li starts with the aria-hidden nav-sep; relay.css carries the D111 rules"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/shell-identity.test.ts#the quiet nav (D111)"
        status: pass
      - kind: unit
        ref: "apps/server/test/auth-signin.test.ts#navigation follows the session"
        status: pass
    human_judgment: false
  - id: D4
    description: "The footer keeps the locked sentence, then div.footer-links with the security link, then the theme form; « Mentions légales » to {SITE_BASE_URL}/mentions-legales only with the four publisher values filled and then the only absolute URL of the page; focus shell has the row and no theme form"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/shell-identity.test.ts#the footer (D108, B7, T-07-12)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The stylesheet class set equals CURRENT_CSS_CLASSES with brand-mark, brand-tile, brand-ink, brand-stroke, nav-cta, nav-sep and footer-links added on purpose"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/phase6-interfaces.test.ts#serves /assets/relay.css with exactly that class set"
        status: pass
    human_judgment: false
  - id: D6
    description: "The look of the header (mark, wordmark, pill, separator, muted nav) and of the footer in both themes at 320 and 1024 px"
    requirement: BRAND-01
    verification:
      - kind: other
        ref: "scratch screenshots of the real stylesheet at 320 and 1024 px, sombre and clair, signed out and signed in (no horizontal overflow, wordmark 16 px, mark 24 px, 48 px targets, separator 1 x 24 px from 40 rem)"
        status: pass
    human_judgment: true
    rationale: "Visual approval is owner-only; recorded in .planning/WINDOWS.md as owner-pending"

duration: 12min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 04: Shell identity (mark, wordmark, quiet nav, footer links, favicon) Summary

**Every app page now opens with the hop-h mark beside a 16 px HopBrief wordmark, a quiet 14 px muted nav with a single pill for « Se connecter » and a hairline before « Se déconnecter », a footer links row whose « Mentions légales » link appears only once the four publisher values are filled, and the new favicon in the tab.**

## Performance

- **Duration:** 12 min
- **Completed:** 2026-12-02
- **Tasks:** 2 (both TDD: RED then GREEN)
- **Files modified:** 6 (1 created, 5 modified)

## Accomplishments

- `Page` header: `a.wordmark` holds `BrandMark` (24 px, decorative) then `<span>{productName}</span>`; no aria-label, the name is the visible word. Same on the focus shell.
- `favicon.svg` is the UI-SPEC file with one trailing newline (the only file where hex colours are allowed); the static-asset hash test follows automatically.
- Brand rules in `relay.css`: tile, ink and stroke from the accent tokens, the mark sized by `--logo-size`, the wordmark at `--text-base` 700 with `-0.01em` (the former 20 px rule is gone, D97).
- Nav (D111): 14 px muted labels, ink on hover (hover and fine pointer only), the current item keeps ink, 700 and the 2 px accent underline; `.nav-cta` is a 48 px target with a 40 px raised pill behind the text; `.nav-sep` is hidden below 40 rem and a 1 x 24 px `--color-rule` bar from there; header padding 8 px with a hairline, never sticky; skip link on the raised fill with the pill radius.
- Footer (D108, B7): locked sentence, `div.footer-links` (gap 24 px, 48 px tall links), then the theme form of 07-03. « Mentions légales » is built from `currentSiteLinks()` and only when `legalLink` is true; in the default and test environments no absolute URL appears on any app page.
- Suite: 2451 vitest + 46 node tests (was 2431 + 46 at 07-03: +20 in `shell-identity.test.ts`).

## Task Commits

1. **Task 1 (TDD): hop-h mark beside the wordmark, favicon** - `24403db` (test, RED), `ce508b8` (feat, GREEN)
2. **Task 2 (TDD): quiet nav with a pill, footer links row, gated legal link** - `0c6b2f3` (test, RED), `7e01dc8` (feat, GREEN)

## Decisions Made

See the frontmatter `key-decisions`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The RED test file of Task 1 failed `biome check` formatting**
- **Found during:** Task 1 verification (the commit hook did not flag it, `pnpm exec biome check .` did)
- **Issue:** one formatting error and one lint hint (optional chain) in `shell-identity.test.ts`.
- **Fix:** formatted and rewrote the `has` helper; included in the Task 1 GREEN commit.
- **Files modified:** `apps/server/test/shell-identity.test.ts`
- **Commit:** `ce508b8`

**Plan interpretation (not a deviation):** the plan lists `shell-identity.test.ts` and `css-classes.ts` in both tasks, so Task 1's RED carries only the mark, favicon and brand rules, and Task 2's RED extends it with nav and footer and adds the three remaining classes.

---

**Total deviations:** 1 (Rule 3, formatting only)
**Impact on plan:** none.

## Issues Encountered

None. The sign-out item became a fragment inside the `li` (separator then form); `auth-signin.test.ts` and the nav extractions of the other suites stayed green without edits.

## Authentication Gates

None.

## User Setup Required

None. Production is untouched: `apps/server/wrangler.jsonc` is unchanged (`git diff` against the 07-01 head is empty), nothing was deployed, `INVITATIONS_ENABLED` stays `"false"`, the `LEGAL_*` values stay empty, so « Mentions légales » does not render on the live application yet. Owner-pending (recorded in `.planning/WINDOWS.md`): visual approval of the header, the favicon in a real tab and the footer in both themes on a real browser and device.

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat model: T-07-SC-04 (no package added, favicon written from the UI-SPEC), T-07-12 (legal link gated by `publisherResolved`, href from `SITE_BASE_URL` only, tested in three cases: default, filled, one value missing), T-07-13 (mark geometry and favicon bytes pinned: three shapes, no circle, line, group or text, no asterisk, no terracotta hex, no colour attribute on the inline mark).

## Next Phase Readiness

Ready for 07-05 (components): the shell is final; `.nav-cta`, `.theme-option`, `.theme-switch` are the control allow-list entries of D100 (the nav pill border is `--color-border`). The landing header (`site-header--landing`, `wrap--wide`) and the landing footer classes still have no rule; they share `.wordmark`, `.nav`, `.nav-cta`, `.footer-links` styled here.

## Self-Check: PASSED

- Files found: `apps/server/test/shell-identity.test.ts`, `apps/server/src/ui/page.tsx`, `apps/server/public/assets/favicon.svg`, `apps/server/public/assets/relay.css`, `apps/server/test/helpers/css-classes.ts`.
- Commits found: `24403db`, `ce508b8`, `0c6b2f3`, `7e01dc8`.
- Acceptance greps: `rx="9" fill="#006262"` 1, `BrandMark` in page.tsx 2, `brand-stroke` in css-classes.ts 1, `nav-cta` in page.tsx 1, `mentions-legales` in page.tsx 1, `currentSiteLinks` in page.tsx 2, `footer-links` in css-classes.ts 1.
- Verification: `pnpm -r run test` (2451 vitest + 46 node tests), `pnpm -r run typecheck`, `pnpm exec biome check .` green; `git diff` of `apps/server/wrangler.jsonc` and `test/trust-confinement.test.ts` empty.
