---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 02
subsystem: site-tracer
tags: [site-router, host-dispatch, theme, brand-mark, landing-hero, robots, apex-404]

requires:
  - phase: 07-01
    provides: siteHostKind, publisherResolved, SITE_BASE_URL and SITE_HOSTS bindings, CURRENT_CSS_CLASSES, the D114 exclusions
provides:
  - Host dispatch first in src/index.ts (a site host goes to siteApp only)
  - siteApp (src/site/app.tsx): www 301, request-scoped theme, GET /, POST /apparence, shared assets, robots.txt, 404
  - Theme seam (src/ui/theme.tsx) used by the site now and by the application layout in 07-03
  - BrandMark (src/ui/brand.tsx), SitePage / SiteStatusPage / renderSite (src/site/layout.tsx), LandingPage hero (src/site/landing.tsx)
  - isSameOriginTo(request, base) shared with isSameOriginPost
  - Site-only static map and fetcher (siteStaticAssets) and public/robots.txt
  - Log templates /apparence, /mentions-legales, /robots.txt
affects: [07-03, 07-04, 07-05, 07-06, 07-07, 07-08, 07-09, 07-10]

requirements-completed: []

actuals:
  tokens: 10500
  tasks: 2
  commits: 4
plan_head_before: a70bb48cdd2af611812cff011acbeec0b2ac1a0d
plan_head_after: a8ca140559601afb0304a12ef03c79e0eaeb76ce

tech-stack:
  added: []
  patterns:
    - "A second Hono router for the public hosts that imports no OAuth, MCP, consent, sign-in or page module (grep-guarded)"
    - "Request-scoped theme store (AsyncLocalStorage, pattern of nav-context.ts) filled by a middleware from the Cookie header only"
    - "No-JavaScript theme choice: POST form, 303, a strict-enum HttpOnly cookie"

key-files:
  created:
    - apps/server/src/site/app.tsx
    - apps/server/src/site/layout.tsx
    - apps/server/src/site/landing.tsx
    - apps/server/src/ui/theme.tsx
    - apps/server/src/ui/brand.tsx
    - apps/server/public/robots.txt
    - apps/server/test/site-tracer.test.ts
    - apps/server/test/site-hosts.test.ts
  modified:
    - apps/server/src/index.ts
    - apps/server/src/auth/internal.ts
    - apps/server/src/log.ts
    - apps/server/src/static-assets.ts
    - apps/server/test/log.test.ts

key-decisions:
  - "RETOUR_PATTERN is kept verbatim from the plan and UI-SPEC (^/(?!/)[A-Za-z0-9/_-]{0,200}$), which allows a path of 201 characters; the « 201-character path » of the plan's behavior list is tested as the first unsafe length (a slash plus 201 characters), and the 201-character boundary (a slash plus 200) is pinned as safe"
  - "The apex serves the stylesheet, the favicon, the two fonts and the font licence only; the two push scripts of /notifications are not served there (least surface; the plan's « staticAssets » would have exposed them)"
  - "The apex status pages (404 and 403) render their theme form with retour « / » instead of the current path, so a 404 never echoes the requested path into a hidden input"
  - "The grant-type read of /token is skipped on a site host, so no request body is read before the dispatch"

patterns-established:
  - "The site router reads nothing private: proven by a test that hands the Worker an env whose DB and OAUTH_KV throw on any access"

coverage:
  - id: T1
    description: "hopbrief.com answers the HopBrief hero dark by default under CSP_PAGE, no-cache and Vary Cookie, with the brand mark, one primary Créer un compte to the application host, and the theme form with Sombre pressed"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/site-tracer.test.ts#the apex landing (D95, D98, D106)"
        status: pass
    human_judgment: false
  - id: T2
    description: "The theme choice round-trips without JavaScript: 303 with the cookie attributes, then light and system renderings"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/site-tracer.test.ts#the theme choice without JavaScript (D95)"
        status: pass
    human_judgment: false
  - id: T3
    description: "www answers 301 to the apex without the query; /mcp on the apex is a 404 with no WWW-Authenticate; the application host is unchanged"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/site-tracer.test.ts#the hosts (D101)"
        status: pass
    human_judgment: false
  - id: T4
    description: "Every other path of the apex (connector, OAuth, discovery, sign-in, application pages) is a 404 and every path of www a 301, with no echo of the path or query"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/site-hosts.test.ts#every other path of the apex (D101, P58)"
        status: pass
    human_judgment: false
  - id: T5
    description: "The apex serves the shared assets byte-identically and robots.txt only on the apex (the application host keeps its 404)"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/site-hosts.test.ts#assets and robots on the apex (D102, P61)"
        status: pass
    human_judgment: false
  - id: T6
    description: "POST /apparence refuses a foreign or missing origin without a cookie, ignores an unknown value, an unsafe retour, a multipart or oversized body; the cookie is parsed strictly"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/site-hosts.test.ts#POST /apparence on the apex (D95, P59)"
        status: pass
      - kind: unit
        ref: "apps/server/test/site-hosts.test.ts#the theme cookie is parsed strictly (T-07-06)"
        status: pass
    human_judgment: false
  - id: T7
    description: "The apex reads nothing private: the Worker answers the landing, the theme form, /mcp and www with a DB and OAUTH_KV that throw on any access"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/site-hosts.test.ts#the apex reads nothing private (T-07-07)"
        status: pass
    human_judgment: false

duration: 12min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 02: Tracer (apex landing, host dispatch, theme and brand seams) Summary

**A second router for hopbrief.com and www, dispatched before the OAuth provider and reading nothing private, serves the HopBrief hero in the dark theme with a no-JavaScript Sombre / Clair / Comme l'appareil choice and the hop-h brand mark, redirects www with a 301, and answers 404 on every other path of the apex, /mcp and OAuth included; the application host is unchanged.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-02T00:02:00Z
- **Completed:** 2026-12-02T00:15:00Z
- **Tasks:** 2 (tracer, then hardening)
- **Files modified:** 13 (8 created, 5 modified)

## Accomplishments

- Host dispatch first in `src/index.ts`: `siteHostKind(env, request.url)` decides before `getOAuthProvider(env).fetch`; a site host goes to `siteApp.fetch` only. The log line is the same for both (route template, status, ms).
- `siteApp`: www alias 301 to `SITE_BASE_URL` + path (query dropped), `themeMiddleware`, `GET /` (HEAD follows), `POST /apparence`, exact shared assets, `/robots.txt`, and a catch-all 404 (HTML page for `Accept: text/html`, plain « Not found » otherwise). It imports nothing from the OAuth, MCP, consent, sign-in or page modules (acceptance grep 0).
- Theme seam: strict cookie parse (first cookie named `apparence`, three literals, default `sombre`), `ThemeMeta` (dark `#070A0A`, light `#F3F8F8`, system with two media metas), request-scoped store with D114 exclusion of the one-time link page, `ThemeSwitch`, and `handleApparence` (same-origin rule, bounded body read, 303, cookie only for a valid theme).
- `BrandMark` with the exact hop-h geometry, no colour attribute.
- `SitePage` (header with brand, nav and the `nav-cta` link, main, footer with the D108 sentence and the theme form), `SiteStatusPage` (403 and 404 fixed copy), `renderSite` (page headers, then `Cache-Control: no-cache` and `Vary: Cookie`), `LandingPage` hero (P55 § 1 copy).
- `isSameOriginTo(request, base)`; `isSameOriginPost` now delegates to it with `PUBLIC_BASE_URL`.
- `public/robots.txt` (`User-agent: *`, `Allow: /`) served by a site-only map, so the application host keeps its 404.
- Suite: 2407 vitest + 46 node tests (was 2332 + 46): +75 vitest.

## Task Commits

1. **Task 1 (tracer): host dispatch, apex landing, theme form, www redirect** - `c1a8f04` (test, RED), `a1b3377` (feat, GREEN)
2. **Task 2 (TDD): closed apex, assets, robots, error paths of the form** - `7c5b49f` (test, RED), `a8ca140` (feat, GREEN)

The tracer feedback gate (Task 1) was run: `<verify>` re-run end to end after the GREEN commit (tracer, log, sign-in and OAuth conformance suites plus typecheck) and passed before Task 2 started.

## Decisions Made

See the frontmatter `key-decisions`. In short: the retour pattern stays verbatim (off-by-one reading of the « 201 characters » case documented and pinned both sides), the apex serves no push script, status pages of the apex never echo a path, and no request body is read before the dispatch.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The apex 404 would have echoed the requested path through the theme form**
- **Found during:** Task 2 (writing the canary test `/CANARY7F3A91?q=CANARY7F3A91`)
- **Issue:** the theme form of a GET 404 page carried `retour` = the request pathname (it matches `RETOUR_PATTERN`), so the path appeared in a hidden input, contradicting « the apex 404 never echoes the path or the query » (T-07-07).
- **Fix:** `SitePage` takes an optional `retour`; `SiteStatusPage` passes `/`. The form stays available on the 404, and it sends the person to the landing.
- **Files modified:** `apps/server/src/site/layout.tsx`
- **Commit:** `a8ca140`

**2. [Rule 2 - Missing critical functionality] The plan's `staticAssets` on `/assets/*` would have served the two push scripts on the apex**
- **Issue:** `GET /assets/* → staticAssets` serves every bundled file, including `/assets/push/sw.js` and `activer.js`, which belong to `/notifications` of the application.
- **Fix:** `SITE_SHARED_PATHS` (the shared files minus `/assets/push/`) gates the apex; an unknown asset path falls through to the 404. The existing `FILES`, `STATIC_PATHS` and `staticAssets` are unchanged (their behaviour is the same code path, now built by one shared `fetcherOf`).
- **Files modified:** `apps/server/src/static-assets.ts`, `apps/server/src/site/app.tsx`
- **Commit:** `a8ca140`

**3. [Rule 1 - Plan inconsistency] « 201-character path » versus the pinned pattern**
- **Issue:** `^/(?!/)[A-Za-z0-9/_-]{0,200}$` allows 201 characters in total (the slash plus 200), while the behavior list calls a 201-character path unsafe.
- **Fix:** the pattern (the UI-SPEC P59 value) is kept; the unsafe case is a slash plus 201 characters, and a slash plus 200 is asserted safe.
- **Files modified:** `apps/server/test/site-hosts.test.ts`
- **Commit:** `7c5b49f`

**4. [Rule 3 - Blocking] `test/log.test.ts` needs a sample path per template**
- **Issue:** the loop over `ROUTE_TEMPLATES` fails for a template without a sample.
- **Fix:** samples added for `/apparence`, `/mentions-legales`, `/robots.txt`.
- **Files modified:** `apps/server/test/log.test.ts`
- **Commit:** `a1b3377`

---

**Total deviations:** 4 (2 Rule 1, 1 Rule 2, 1 Rule 3)
**Impact on plan:** none on scope; two tightenings (no echo, no push scripts on the apex) and two test-level clarifications.

## Issues Encountered

None.

## Authentication Gates

None.

## User Setup Required

None for this plan. Production is untouched: `wrangler.jsonc` keeps only `app.hopbrief.com`, `INVITATIONS_ENABLED` `"false"` and the empty `LEGAL_*` values; `node apps/server/scripts/check-site-config.ts` still prints `site config OK (apex routes: no)`. The apex and www go live only through the steps of `07-USER-SETUP.md`, after the four publisher values are filled. Owner-pending: nothing new to verify yet (the landing is unstyled until 07-04 to 07-07).

## Known Stubs

None. The landing carries the hero only by design; 07-06 to 07-08 add the other sections to `landing.tsx`. The classes used in the markup (`site-header--landing`, `wrap--wide`, `landing`, `hero`, `hero-title`, `hero-lead`, `hero-actions`, `hero-note`, `nav-cta`, `brand-*`, `theme-switch`, `theme-switch-label`, `theme-option`) have no CSS rule yet; the stylesheet and `PHASE7_CSS_CLASSES` are left unchanged on purpose and are filled by the styling plans.

## Threat Flags

None beyond the plan's threat model: T-07-03 (no OAuth, MCP or application code on a site host), T-07-04 (retour pattern and www Location built from the base and the pathname), T-07-05 (same-origin rule, 403 without cookie), T-07-06 (strict enum parse), T-07-07 (no echo, no private read) and T-07-08 (bounded body) are all covered by tests.

## Next Phase Readiness

Ready for 07-03: `currentTheme`, `currentThemeSwitch`, `currentSiteLinks`, `themeMiddleware`, `ThemeMeta`, `ThemeSwitch` and `handleApparence(request, env.PUBLIC_BASE_URL, forbidden)` are exported for the application layout (the app host does not yet serve `POST /apparence`). `BrandMark` is ready for the application wordmark. A theme form on an application page must go after the page content (`phase6-guards.test.ts:520`).

## Self-Check: PASSED

- Files found: `apps/server/src/site/app.tsx`, `src/site/layout.tsx`, `src/site/landing.tsx`, `src/ui/theme.tsx`, `src/ui/brand.tsx`, `public/robots.txt`, `test/site-tracer.test.ts`, `test/site-hosts.test.ts`.
- Commits found: `c1a8f04`, `a1b3377`, `7c5b49f`, `a8ca140`.
- Verification: `pnpm -r run test` (2407 vitest + 46 node), `pnpm -r run typecheck`, `pnpm exec biome check .` green; acceptance greps: `siteHostKind` in index.ts 2, `"/apparence"` in log.ts 2, brand path 1, `isSameOriginTo` 1, forbidden imports in the site router 0, `Allow: /` 1, `robots` in static-assets.ts 4, `CANARY7F3A91` in site-hosts.test.ts 2.
