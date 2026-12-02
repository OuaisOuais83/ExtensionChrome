---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 03
subsystem: theme-app
tags: [tokens, dark-default, data-theme, contrast, theme-form, post-apparence, d114]

requires:
  - phase: 07-02
    provides: theme.tsx seams (currentTheme, currentThemeSwitch, themeMiddleware, ThemeMeta, ThemeSwitch, handleApparence)
  - phase: 07-01
    provides: CURRENT_CSS_CLASSES / PHASE7_CSS_CLASSES, the D114 exclusions, the Pins table
provides:
  - Revised token blocks in relay.css (dark base, clair, systeme), D118 stamp and phase-7 line
  - Every app page rendered with html data-theme and the matching color-scheme / theme-color metas
  - The theme form in the app-shell footer, only where a 303 back to the page is harmless
  - POST /apparence on the application host
  - theme-switch, theme-switch-label, theme-option rules and class declarations
affects: [07-04, 07-05, 07-06, 07-07, 07-08, 07-09, 07-10]

requirements-completed: []

actuals:
  tokens: 10900
  tasks: 2
  commits: 4
plan_head_before: 8ceba1e97403ef4ff29296ad99869edd82edf861
plan_head_after: 2fa827930350306374290d89bf70eebaeced9a12

tech-stack:
  added: []
  patterns:
    - "Theme by attribute selector only (data-theme on the root element): no inline style, no script, CSP unchanged"
    - "Base :root is the dark theme and the only place that declares non-colour tokens; light is one block overriding colours"
    - "Page-contract tests that scan « the page » for form controls are scoped to the content before </main>, since the footer now holds the theme form"

key-files:
  created:
    - apps/server/test/theme-app.test.ts
  modified:
    - apps/server/public/assets/relay.css
    - apps/server/src/ui/page.tsx
    - apps/server/src/app.ts
    - apps/server/test/ui-contract.test.ts
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/ui-pages.test.ts
    - apps/server/test/image-probe.test.ts
    - apps/server/test/tracer.flow.test.ts
    - apps/server/test/installer.test.ts
    - apps/server/test/invite-guide.test.ts
    - apps/server/test/notifications-page.test.ts

key-decisions:
  - "Status pages (StatusPage) pass themeRetour « / » to Page, so a 404 never echoes the requested path into the hidden retour input (same fix as the apex 404 of 07-02); every other app page sends the person back to its own path"
  - "The pressed theme option carries a 1 px --color-border outline on its pill: in the light theme --color-raised and --color-surface are the same colour, so fill alone would not show the current choice (WCAG 1.4.1: weight, ink colour and border, not colour alone)"
  - "The option group wraps (flex-wrap) so it never overflows at 320 px; the 320 px layout is two rows, to be restyled by 07-05"

patterns-established:
  - "A Page prop (themeRetour) lets a page override the way back of the footer theme form without touching the theme context"

coverage:
  - id: D1
    description: "relay.css declares dark in the base :root, light under data-theme clair and, byte-identical, under systeme inside prefers-color-scheme: light; no dark media query remains; every UI-SPEC colour and the new non-colour tokens are present once"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#relay.css token rule"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every contrast pair of the UI-SPEC table, including the new raised and faint pairs, meets its ratio in dark and in light, recomputed from the stylesheet; anchors 17.73, 10.35, 16.82, 6.67"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#contrast of the token pairs"
        status: pass
    human_judgment: false
  - id: D3
    description: "Line 1 is the D118 stamp, line 2 the phase-3 line, the phase-7 line appears once after the last phase line"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#carries the D118 stamp on line 1 and the phase-7 line once, after the phase lines"
        status: pass
    human_judgment: false
  - id: D4
    description: "Every app page renders html lang fr data-theme from the apparence cookie (dark without one, unknown value reads dark) with the matching metas"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/theme-app.test.ts#the head of every app page follows the cookie (D95)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The theme form is in the footer of the app-shell GET pages only; absent from the focus shell, P12a (shown and already shown) and pages answering a POST; a 404 never echoes the path"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/theme-app.test.ts#the theme form of the app footer (D114)"
        status: pass
    human_judgment: false
  - id: D6
    description: "POST /apparence on the app host answers 303 with the cookie without a session after the same-origin check, the phase-2 403 page otherwise, logs only the route template"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/theme-app.test.ts#POST /apparence on the application host (P59)"
        status: pass
    human_judgment: false
  - id: D7
    description: "Third-party text keeps its D17 rules: trust-confinement.test.ts is byte-identical and green"
    requirement: BRAND-01
    verification:
      - kind: other
        ref: "git diff --exit-code -- apps/server/test/trust-confinement.test.ts (exit 0) and vitest run test/trust-confinement.test.ts"
        status: pass
    human_judgment: false
  - id: D8
    description: "The look of the dark-by-default application and of the footer theme switch in both themes"
    requirement: BRAND-01
    verification:
      - kind: other
        ref: "scratch screenshots of the real stylesheet at 320 and 1024 px in sombre and clair (no horizontal overflow, 48 px targets)"
        status: pass
    human_judgment: true
    rationale: "Visual approval is owner-only; recorded in .planning/WINDOWS.md as owner-pending"

duration: 15min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 03: Theme on the application (tokens, shell, footer form) Summary

**The whole service is dark by default with the revised teal palette, light and « Comme l'appareil » one cookie away, AA contrast proven in both themes by the test, every app page rendering `data-theme` with its metas, a no-JavaScript Apparence form in the app footer only where a 303 back is harmless, and `POST /apparence` served by the application host.**

## Performance

- **Duration:** 15 min
- **Started:** 2026-12-02T00:15:30Z
- **Completed:** 2026-12-02T00:31:00Z
- **Tasks:** 2 (both TDD: RED then GREEN)
- **Files modified:** 12 (1 created, 11 modified)

## Accomplishments

- Token blocks rewritten (D95, D96): base `:root` = dark (every colour of the UI-SPEC table plus `--color-raised`, `--color-faint`, `--color-highlight`, `--color-shadow`, and every non-colour token, the new ones included, declared once); `:root[data-theme="clair"]`; `:root[data-theme="systeme"]` with the light block under `@media (prefers-color-scheme: light)` byte-identical to clair. The phase-2 dark media query is gone. Non-colour tokens are read from the base block by `resolve()` and the untouched D17 test.
- D118 stamp on line 1 (prefix and `tokens: locked */` suffix kept), phase-3 line still line 2, phase-7 line once after the phase-6 line.
- Contrast test rewritten on purpose: dark = base block, light = dark overridden by clair; 10 new pairs (ink, muted, faint, accent, ok, warn, danger on raised; faint on paper and surface; border on raised); anchors 17.73, 10.35, 16.82, 6.67; systeme light block equal to clair; non-colour tokens asserted by value and declared once; no colour literal outside the four token blocks.
- `Page` renders `<html lang="fr" data-theme>` and `ThemeMeta` from the request theme; the two private theme-colour constants are deleted (THEME_COLOR of theme.tsx is the single source). The footer renders `ThemeSwitch` after the unchanged sentence and link, only in the app shell and only when `currentThemeSwitch()` allows it.
- `themeMiddleware` registered before `navContextMiddleware`; `POST /apparence` on the app host through `handleApparence` and the phase-2 403 page.
- `.theme-switch`, `.theme-switch-label`, `.theme-option` rules: label above a raised pill group with a 1 px border, 48 px hit box with a 40 px pill drawn by `::before`, pressed = surface fill + border + ink 700, hover (hover and fine pointer only), focus ring hugging the pill, active scale 0.97 removed under reduced motion. Tokens only.
- Suite: 2431 vitest + 46 node tests (was 2407 + 46): +24 vitest.

## Task Commits

1. **Task 1 (TDD): revised palette, dark default, light and device themes, D118 stamp** - `1169e8b` (test, RED), `81f799d` (feat, GREEN)
2. **Task 2 (TDD): theme on every app page, footer form, POST /apparence** - `5844066` (test, RED), `2fa8279` (feat, GREEN)

## Decisions Made

See the frontmatter `key-decisions`. In short: status pages send the theme form back to `/` (no path echo), the pressed option has a border because raised and surface are one colour in light, and the option group wraps at 320 px.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The 404 page would have echoed the requested path through the theme form**
- **Found during:** Task 2 (the existing « echoes nothing » test of the 404 page, `ui-contract.test.ts`, and my own canary case)
- **Issue:** the footer form carries `retour` = the request pathname, so `/nope?canary=…` wrote `/nope` into a hidden input of the 404 page (same defect 07-02 fixed on the apex).
- **Fix:** `Page` takes an optional `themeRetour`; `StatusPage` passes `/`. The form stays available on status pages and sends the person to the front door.
- **Files modified:** `apps/server/src/ui/page.tsx`
- **Commit:** `2fa8279`

**2. [Rule 1 - Plan/as-built mismatch] Three more page-contract tests counted form controls on the whole page**
- **Found during:** Task 2 full suite (the 07-01 « Pins » table said no test counts forms or buttons on an app page; three do)
- **Issue:** `installer.test.ts` (« no `<button` in the Être prévenu section », the section ran to the end of the HTML, footer included), `notifications-page.test.ts` (« no `type="hidden"` » on the page) and `invite-guide.test.ts` (the three neutral « Cette invitation a pris fin » pages must be byte-identical; the footer form's `retour` holds each invitation id).
- **Fix:** deliberate pin updates: the installer section stops at `</main>`; the notifications check reads the content before `</main>`; the invite-guide comparison blanks the `retour` value. The no-oracle property (the three pages are the same except the id of the person's own URL) is unchanged.
- **Files modified:** `apps/server/test/installer.test.ts`, `notifications-page.test.ts`, `invite-guide.test.ts`
- **Commit:** `2fa8279`

### Plan-listed pin updates (not deviations)

`ui-contract.test.ts` (head contract, tokens, stamp, contrast), `ui-pages.test.ts`, `image-probe.test.ts` and `tracer.flow.test.ts` (root element) were updated as the plan says; `trust-confinement.test.ts` is byte-identical.

---

**Total deviations:** 2 (both Rule 1)
**Impact on plan:** none on scope; the 404 fix preserves the existing no-echo contract and the three test scopings preserve what each test meant to prove.

## Issues Encountered

None.

## Authentication Gates

None.

## User Setup Required

None. Production is untouched: `apps/server/wrangler.jsonc` is unchanged (only `app.hopbrief.com`, `INVITATIONS_ENABLED` `"false"`, empty `LEGAL_*`); nothing was deployed. Owner-pending (recorded in `.planning/WINDOWS.md`): visual approval of the dark-by-default application and of the footer theme switch in both themes on a real browser and device.

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat model: T-07-09 (form absent from P12a, focus shell and POST-rendered pages; `retour` pathname-only, tested), T-07-10 (contrast test over every pair in both themes, systeme equal to clair), T-07-11 (theme by attribute selector only; CSP constants and no-style, no-script assertions unchanged; D17 file byte-identical), T-07-SC-03 (no package added).

## Next Phase Readiness

Ready for 07-04: the application is dark and themeable; `--color-raised`, `--color-faint`, `--shadow-edge`, `--shadow-raised`, `--radius-lg`, `--radius-pill` and the new motion tokens exist but no component uses them yet (component restyle is 07-05, landing styling 07-04 to 07-07). The landing and brand classes of 07-02 still have no CSS rule and are not in `PHASE7_CSS_CLASSES`; only `theme-switch`, `theme-switch-label` and `theme-option` are (the apex footer form shares them, so it is styled now). A page that must not echo its path sets `themeRetour="/"` on `Page`.

## Self-Check: PASSED

- Files found: `apps/server/test/theme-app.test.ts`, `apps/server/public/assets/relay.css`, `apps/server/src/ui/page.tsx`, `apps/server/src/app.ts`.
- Commits found: `1169e8b`, `81f799d`, `5844066`, `2fa8279`.
- Acceptance greps: clair block 1, dark media query 0, `--color-paper: oklch(14% 0.006 195)` 1, line 1 `Workbench (landing)` 1, phase-7 line 1; `THEME_COLOR_LIGHT` in page.tsx 0, `data-theme` in page.tsx 1, `app.post("/apparence"` 1, `<html lang="fr">` in tests 0, `theme-option` in css-classes.ts 1.
- Verification: `pnpm -r run test` (2431 vitest + 46 node), `pnpm -r run typecheck`, `pnpm exec biome check .` green; `git diff --exit-code -- apps/server/test/trust-confinement.test.ts` exit 0; `git diff --exit-code -- apps/server/wrangler.jsonc` exit 0.
