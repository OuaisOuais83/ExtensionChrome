---
phase: 02-compte-et-connecteur
plan: 02
subsystem: ui
tags: [hono-jsx, design-system, csp, workers-static-assets, geist, wcag-contrast, vitest-workerd]

requires:
  - phase: 02-compte-et-connecteur
    provides: owner approval of geist 1.9.2 (02-01 Task 1), vitest setup and log seam (02-01)
provides:
  - one same-origin stylesheet /assets/relay.css (Hallmark stamp, verbatim UI-SPEC token block light and dark, Geist @font-face and metric fallback, shell, card, button, field, alert, facts, tag, status rules)
  - Workers static assets binding ASSETS, public/_headers cache rules, placeholder favicon
  - vendored Geist 1.9.2 (sans variable, mono regular, OFL licence), integrity and SHA-256 checked
  - src/ui/page.tsx - CSP_PAGE, CSP_AUTHORIZE, pageHeaders, renderPage, fr, Page (app and focus shells), NAV_ITEMS, StatusPage, renderStatus
  - src/ui/components.tsx - Icon, Card, Button, Field, Alert, DefinitionList, Tag
  - /securite and /security restyled in the shell, every Phase 1 sentence unchanged
  - French 404 and 500 pages for browsers, plain text kept for machines
  - ui-contract tests (headers, head contract, no inline style or script, token rule, font integrity, contrast in both themes, status pages, components)
affects: [02-03, 02-04, 02-05, 02-06, 02-07, 02-08, phase-3, phase-4, phase-5, phase-6]

actuals:
  tokens: 20700
  tasks: 2
  commits: 3

plan_head_before: 609e28cf8f34fc1aaab76a304d92d4e3f0092e6b
plan_head_after: 4ad3a85f00be8e16ec10af88dcef7ea92a158754

tech-stack:
  added: ["geist 1.9.2 font files (vendored, no package installed)", "Lucide icon paths (ISC, copied by hand)"]
  patterns:
    - "Every HTML page is rendered through renderPage(<Page ...>): one head contract, one header set, CSP style-src 'self'"
    - "Colour literals only inside the token blocks; font stacks only in tokens and @font-face; enforced by a test"
    - "Contrast recomputed from the OKLCH tokens (OKLCH to linear sRGB to WCAG luminance) in a test, both themes"
    - "Content negotiation on Accept: text/html gets French status pages, everything else keeps plain text"
    - "Status pages use fixed copy only; the error handler never renders or logs the error"

key-files:
  created:
    - apps/server/public/assets/relay.css
    - apps/server/public/assets/favicon.svg
    - apps/server/public/_headers
    - apps/server/public/assets/fonts/geist-sans-1.9.2.woff2
    - apps/server/public/assets/fonts/geist-mono-regular-1.9.2.woff2
    - apps/server/public/assets/fonts/OFL.txt
    - apps/server/src/ui/page.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/test/ui-contract.test.ts
  modified:
    - apps/server/wrangler.jsonc
    - apps/server/worker-configuration.d.ts
    - apps/server/src/pages/securite.tsx
    - apps/server/src/app.ts
    - apps/server/scripts/smoke.ts
    - biome.json

key-decisions:
  - "biome.json ignores apps/server/public: the CSS formatter rewrote oklch chroma values (0.100 to 0.1), breaking the verbatim token block the UI-SPEC and the acceptance greps require"
  - "ui-contract.test.ts stays a .ts file (vitest includes test/**/*.test.ts), so components are exercised by calling the functions and reading the HTML string"
  - "StatusPage 500 action uses an empty href, which reloads the current URL without echoing any request data into the page"
  - "The 404 and 500 actions point to /installer, which exists only from 02-05; until then they land on the French 404 page"
  - "No error event is added to the log seam: the http_request line already records the 500 status, and the error text must never be logged"

patterns-established:
  - "Pages add a Page contract, never a style or script: tests reject <style, ' style=', <script and any cross-origin src or link href"
  - "Field always renders its helper slot (min-height 1lh) so an error does not move the page"
  - "Alert role mapping: error is alert, success and info are status, warn has no role"

requirements-completed: [AUTH-02, AUTH-03]

coverage:
  - id: D1
    description: "/securite and /security render in the shared app shell (skip link, wordmark, Sécurité nav item with aria-current, main#contenu, footer) with the statement in a card blockquote and every Phase 1 test unchanged"
    requirement: AUTH-03
    verification:
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#GET /securite in the shared shell"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every page rendered through the shared helper answers with the exact CSP, X-Frame-Options DENY, no-referrer, nosniff and no-store, with no inline style, script or cross-origin reference"
    requirement: AUTH-03
    verification:
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#answers with the exact header set of every shared page"
        status: pass
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#has no inline style, no script and no cross-origin reference"
        status: pass
    human_judgment: false
  - id: D3
    description: "Stylesheet, fonts and favicon are served same-origin by Workers static assets with the cache headers of public/_headers, over real HTTP"
    verification:
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#static assets"
        status: pass
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK, stylesheet 200 text/css)"
        status: pass
      - kind: other
        ref: "curl -I against wrangler dev: relay.css 3600 must-revalidate nosniff, fonts immutable one year"
        status: pass
    human_judgment: false
  - id: D4
    description: "Geist files are byte-identical to geist@1.9.2 (tarball integrity and per-file SHA-256 from the UI-SPEC) and the licence ships beside them"
    verification:
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#ships the two WOFF2 files byte-identical to geist@1.9.2"
        status: pass
    human_judgment: false
  - id: D5
    description: "relay.css keeps the token rule (no colour literal or raw font-family outside the token blocks, no catch-all transition) and every UI-SPEC contrast pair meets its threshold in light and dark when recomputed from the tokens"
    verification:
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#relay.css token rule"
        status: pass
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#contrast of the token pairs"
        status: pass
    human_judgment: false
  - id: D6
    description: "A browser navigation to an unknown path gets the French 404 page with one action and no echoed data; machine requests keep « Introuvable. »; an unexpected error renders the French 500 page for browsers and « Erreur interne. » otherwise, never echoing the error"
    verification:
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#status pages"
        status: pass
      - kind: integration
        ref: "apps/server/test/log.test.ts#answers 404 elsewhere and logs one metadata-only line without the query string"
        status: pass
    human_judgment: false
  - id: D7
    description: "Button, Field (text, email, code), Alert, DefinitionList and Tag render the markup, ARIA wiring and escaping the UI-SPEC specifies"
    verification:
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#components"
        status: pass
    human_judgment: false
  - id: D8
    description: "Visual result in a real browser at 320, 375, 414 and 768 px, in light and dark, with the font blocked then released (no layout shift), forced colours and 200 percent zoom"
    verification: []
    human_judgment: true
    rationale: "The UI-SPEC lists these as a manual phase-gate checklist and a critique review; no browser is available to the executor and no test asserts rendered layout."

duration: 9min
completed: 2026-11-30
status: complete
---

# Phase 2 Plan 02: Design system foundation Summary

**One same-origin stylesheet with the verbatim teal tokens (light and dark, contrast recomputed in a test), self-hosted Geist, a shared Page shell and header set under `style-src 'self'`, French 404 and 500 pages, and the Button, Field, Alert, Facts and Tag components the sign-in and consent pages will use; `/securite` already runs on it with every locked sentence unchanged.**

## Performance

- **Duration:** about 9 min (14:33 to 14:42 UTC; the start time was not recorded with the helper, estimated from the first command)
- **Tasks:** 2 (Task 1 tracer, Task 2 TDD)
- **Files:** 15 changed (3 vendored font and licence files, 1 generated Env type)

## Accomplishments

- Tracer: `/securite` and `/security` render through `renderPage(<Page shell="app" activeNav="securite">)`, with `CSP_PAGE` (`style-src 'self'`, `form-action 'self'`), `X-Frame-Options: DENY`, no-referrer, nosniff and no-store. The statement sits in a `Card` that keeps the `<blockquote>`. Checked in workerd and over real HTTP (`smoke-local.sh` prints `SMOKE OK`, the step now fetches the stylesheet).
- `wrangler.jsonc` gains `assets: { directory: ./public, binding: ASSETS }`; `public/_headers` was verified live with `curl -I` on `wrangler dev` (stylesheet one hour must-revalidate with nosniff, fonts immutable for a year, the `/assets/*.svg` splat works).
- `relay.css` carries the Hallmark stamp, the token blocks verbatim and the rules for shell, card, buttons (five variants, eight states, ring as outline, 48 px), fields (16 px, helper slot reserved, code input in mono Display size), alerts without a side stripe, facts, tags and status pages; colour changes only under `(hover: hover) and (pointer: fine)`, reduced-motion and forced-colors rules defined.
- Geist 1.9.2 vendored from `npm pack geist@1.9.2 --ignore-scripts` in the session scratch directory: tarball integrity equals the sha512 recorded in the UI-SPEC, and the three files match their SHA-256 (69 488 and 50 476 bytes). The metric fallback "Geist Fallback" uses the four values given by the plan.
- Status pages: 400, 403, 404, 429 (with `Retry-After`) and 500 with the exact copy table; the catch-all and `app.onError` serve them only when `Accept` contains `text/html`. A canary in the query string never reaches the 404 page and an error message never reaches the 500 page.

## Task Commits

1. **Task 1: tracer, /securite in the shared shell** - `f161a83` (feat)
2. **Task 2 RED: contract tests and vendored fonts** - `1e5c85b` (test, 18 failing tests)
3. **Task 2 GREEN: status pages, Geist rules, components** - `4ad3a85` (feat)

The tracer feedback gate ran in non-interactive mode: the tracer `<verify>` is automated-only, so it was re-run end to end (vitest, smoke, full suite, typecheck, Biome all green) before expanding.

## Decisions Made

See `key-decisions` in the frontmatter. In short: Biome ignores `public/` to protect the verbatim tokens; component tests call the functions because the suite file is `.ts`; the 500 action reloads through an empty `href`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Biome rewrote the verbatim token block**
- **Found during:** Task 1 (running `biome format` over the new files)
- **Issue:** Biome's CSS formatter normalises numbers (`oklch(78% 0.100 195)` became `0.1`), which broke the UI-SPEC "verbatim" contract and the acceptance grep `oklch(78% 0.100 195)`; the test of the dark accent failed.
- **Fix:** restored the three-decimal chroma values and added `!apps/server/public` to the Biome `files.includes` exclusions (static assets are served as written, like the vendored fonts).
- **Files modified:** `biome.json`, `apps/server/public/assets/relay.css`
- **Verification:** acceptance greps and the token tests pass; `biome check .` clean.
- **Committed in:** `f161a83`

**2. [Rule 1 - Bug] hono typings for three attributes**
- **Found during:** Task 2 (typecheck)
- **Issue:** `spellcheck` is typed boolean and `crossorigin` accepts `""` not `true`; the catch-all returned a union that Hono's handler type rejects; the error handler's `Context` type did not accept the app's bindings.
- **Fix:** `spellcheck={false}` (hono renders `spellcheck="false"`), `crossorigin=""`, an `async` catch-all, and a handler typed on the default `Context` with a cast to `Env` for `PRODUCT_NAME`.
- **Files modified:** `apps/server/src/ui/components.tsx`, `apps/server/src/ui/page.tsx`, `apps/server/src/app.ts`
- **Committed in:** `4ad3a85`

**3. [Rule 1 - Test bug] Escaping tests must not decode entities**
- **Found during:** Task 2 (GREEN run)
- **Issue:** the shared `render` helper decodes `&lt;`, so the "value is escaped" assertions saw `<b>` again.
- **Fix:** a `raw` helper for the two escaping tests.
- **Committed in:** `4ad3a85`

### Plan interpretation notes (not failures)

- The plan names the suite `ui-contract.test.ts` and says components are "called"; the vitest include is `test/**/*.test.ts`, so there is no JSX in the test and components are invoked as plain functions.
- `renderSecuritePage` is now async but `app.ts` needed no change for it: Hono awaits a returned promise.
- `Button` with `external` also renders the Lucide `external-link` icon (in the allowed icon set) before the new-tab notice.

---

**Total deviations:** 3 auto-fixed (1 Rule 3, 2 Rule 1). **Impact on plan:** none on scope; every behaviour of the plan is delivered.

## Authentication Gates

None. The precondition of Task 2 (owner approval of geist 1.9.2) is recorded in `02-01-SUMMARY.md` and was met.

## Issues Encountered

- `wrangler dev` leaves `apps/server/.wrangler/tmp` (gitignored) which Biome then scans and reports; removed after each manual run. `smoke-local.sh` itself is unaffected.
- A modified `.planning/phases/03-envoi-de-brief-entre-contacts/03-UI-SPEC.md` appeared in the working tree during execution. It is not part of this plan and was left untouched.

## Known Stubs

None. Two deliberate forward references, not stubs:

- `NAV_ITEMS` holds only « Sécurité »; 02-03, 02-05 and 02-07 insert Installer, Claudes connectés and the sign-in or sign-out controls in the UI-SPEC order.
- The 404 and 400 and 403 pages link to `/installer`, which 02-05 creates; until then that link answers with the French 404 page.

## Threat Flags

None beyond the plan register. T-02-SC (tarball integrity and SHA-256 checked), T-02-07 (strict CSP, no inline style or script, asserted per page), T-02-08 (frame-ancestors and X-Frame-Options on every shared page), T-02-09 (same-origin assets, asserted), T-02-10 (canary tests on the 404 and 500 pages) are all covered by tests.

## User Setup Required

None.

## Next Phase Readiness

Ready for 02-03 (sign-in pages): `Page` (focus shell), `Field` (email and code), `Alert`, `Button`, `StatusPage`/`renderStatus` and `pageHeaders` exist. The manual UI-SPEC phase-gate checks (real devices, zoom, forced colours, font-blocked layout shift) and the `critique` review remain for the end of the phase.

## Self-Check: PASSED

Files found: `relay.css`, `favicon.svg`, `_headers`, both WOFF2 files, `OFL.txt`, `page.tsx`, `components.tsx`, `ui-contract.test.ts`. Commits found on HEAD: `f161a83`, `1e5c85b`, `4ad3a85`. Final run: 157 tests passing, typecheck clean, Biome clean, `SMOKE OK`.

---
*Phase: 02-compte-et-connecteur*
*Completed: 2026-11-30*
