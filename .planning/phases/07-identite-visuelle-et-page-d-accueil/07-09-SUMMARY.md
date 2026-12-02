---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 09
subsystem: public-site-publication
tags: [legal, mentions-legales, seo, canonical, open-graph, check-site, site-local, deploy-gate, d101, d102, d107, d117]

requires:
  - phase: 07-01
    provides: publisherValues, unresolvedPublisherFields, PLACEHOLDER_FR, siteDeployProblems, check-site-config.ts
  - phase: 07-02
    provides: siteApp (host dispatch, theme POST, restricted asset map, robots, 404), SitePage, renderSite
  - phase: 07-08
    provides: complete landing and the footer link to /mentions-legales
provides:
  - GET /mentions-legales on the apex (P57): LegalPage and legalGet, with visible placeholders for every unresolved publisher value
  - SitePage kind (landing, legal, status), description and canonical props; meta description, canonical and five Open Graph tags on the landing and the legal page only, no og:image
  - scripts/check-site.ts (HTTP check of a site base, step names only) and scripts/site-local.sh (second wrangler dev on 8788, plain check then publish gate)
  - 07-USER-SETUP.md updated to the scripts as built (what the owner fills, exact deploy order and expected lines)
affects: [07-10]

requirements-completed: []

actuals:
  tokens: 11000
  tasks: 2
  commits: 3
plan_head_before: 3c6ae2d62cd3a7bf6d1a4464a75ebd44f47b4777
plan_head_after: 2fe4299f43a9a97f74144137b7e5d21f034b9f84

tech-stack:
  added: []
  patterns:
    - "A public page that names the owner shows a visible placeholder for every unresolved value and never a guessed one; the same page is the oracle of the post-deploy gate (check-site.ts --publish fails on the placeholder)"
    - "Real-HTTP check scripts print step names only (ok/FAIL), never a header, cookie or body (T-07-25)"
    - "Local apex preview = second wrangler dev with --local-upstream localhost:8788 and --var overrides, so the committed config never needs apex routes to be tested"

key-files:
  created:
    - apps/server/src/site/legal.tsx
    - apps/server/test/legal-seo.test.ts
    - apps/server/scripts/check-site.ts
    - apps/server/scripts/site-local.sh
  modified:
    - apps/server/src/site/layout.tsx
    - apps/server/src/site/app.tsx
    - apps/server/src/site/landing.tsx
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/css-classes.ts
    - .planning/phases/07-identite-visuelle-et-page-d-accueil/07-USER-SETUP.md

key-decisions:
  - "Legal values stay OWNER-ONLY: nothing in the repo, tests or scripts supplies a publisher, address, director or contact; wrangler.jsonc keeps the four LEGAL_* values empty and no apex or www route (grep of the pattern is 0)"
  - "The deploy gate is three-fold and tested: check-site-config.ts refuses routes with unresolved values (verified on a scratch copy: site config: legal values unresolved), the page renders the placeholder, check-site.ts --publish fails on it"
  - "The hosting block is the Cloudflare address only; the verify-at-publication note lives in a code comment of legal.tsx and in 07-USER-SETUP.md section 1 (decision B8), never in page text"
  - "Local preview flag is --local-upstream localhost:8788 with --upstream-protocol http (the wrangler.jsonc dev.host is localhost:8787); recorded in site-local.sh"
  - "The status pages of the apex no longer carry the landing class on main (spec: no landing class on status pages)"

patterns-established:
  - "SitePage kind prop decides the main class; the indexing head is emitted only when description and canonical are both given"

coverage:
  - id: D1
    description: "/mentions-legales names publisher, director, host, contact and trademarks; unresolved values render the placeholder, filled values are escaped, the contact is a mailto link only when resolved, no deploy note on the page"
    requirement: BRAND-02
    verification:
      - kind: integration
        ref: "apps/server/test/legal-seo.test.ts#the legal notice of the apex (P57, D107)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Landing and legal page are indexable with canonical, description and five Open Graph tags (no og:image); apex 404 and app pages stay noindex with no canonical"
    requirement: BRAND-02
    verification:
      - kind: integration
        ref: "apps/server/test/legal-seo.test.ts#the indexing head (D102, D117)"
        status: pass
    human_judgment: false
  - id: D3
    description: "The apex preview passes the real-HTTP site check (landing under CSP_PAGE, no script, no cross-origin asset, under 60 KB; legal 200; /mcp and OAuth endpoints 404 without WWW-Authenticate; robots; assets; theme POST and its 403) and the publish gate refuses the placeholder"
    requirement: BRAND-02
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/site-local.sh (ok landing .. ok theme, SITE OK, publish gate refuses placeholders)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The owner knows exactly what to fill and the orchestrator has one ordered deploy procedure, gated on the four values"
    requirement: BRAND-02
    verification: []
    human_judgment: true
    rationale: "Wording of the owner checklist and the real values (publisher, address, director, contact) are owner-supplied; the look of /mentions-legales and the host block address need the owner and a real browser. Recorded in .planning/WINDOWS.md."

duration: 16min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 09: Legal notice, indexing head and apex site check Summary

**hopbrief.com gets its LCEN legal notice (visible [À COMPLÉTER PAR LE PORTEUR] placeholders until the owner fills four values), canonical and Open Graph heads on the two public pages, and a real-HTTP site check with a local apex preview whose publish gate refuses the placeholder.**

## Performance

- **Duration:** about 16 min (start time not captured at launch, estimated from the first commit)
- **Completed:** 2026-12-02T01:57Z
- **Tasks:** 2 (Task 1 as RED then GREEN)
- **Files modified:** 10 (4 created)
- **Suite:** 2550 vitest (2536 + 14 new) and 46 node tests, typecheck and biome green

## Accomplishments

- `GET /mentions-legales` on the apex: h1, then Éditeur, Directeur de la publication, Hébergement, Contact, Données personnelles (link to `{PUBLIC_BASE_URL}/securite`), Marques. An empty, braced or bracketed value shows `[À COMPLÉTER PAR LE PORTEUR]`; filled values are escaped; the contact is `<a href="mailto:...">` only when resolved.
- Indexing head: the landing and the legal page carry `index, follow`, a canonical URL built from `SITE_BASE_URL` (trailing slash tolerated), a meta description and five Open Graph tags (title, description, url, type website, locale fr_FR), no `og:image`. The apex 404 and the app pages stay `noindex` with no canonical (tested).
- `scripts/check-site.ts <siteBase> [--www <wwwBase>] [--publish]`: steps landing, legal, isolation, robots, assets, theme, www, printing only `ok <name>` / `FAIL <name>` and `SITE OK`.
- `scripts/site-local.sh`: second `wrangler dev` on 8788 (own inspector port 9339, temp persistence dir, trap cleanup of the process group), waits for `/robots.txt`, runs the plain check then the publish check and enforces the right outcome for the current state. Run today: `ok landing`, `ok legal`, `ok isolation`, `ok robots`, `ok assets`, `ok theme`, `SITE OK`, `publish: ok landing`, `publish: FAIL legal`, `publish gate refuses placeholders`.
- The filled branch was verified once by hand (same flags plus test `LEGAL_*` vars): `SITE OK` with `--publish`, landing HTML 17 973 bytes (limit 60 000). Not committed anywhere.
- 07-USER-SETUP.md rewritten to the scripts as built: the four variables with where each is shown, the validity rule, the ordered deploy steps with the exact expected lines, a `FAIL <name>` guide and rollback.

## Task Commits

1. **Task 1 RED:** `d544063` (test) failing tests for legal notice and indexing head (12 failed, 2 guards already green)
2. **Task 1 GREEN:** `982e642` (feat) legal page, SitePage kind/description/canonical, `.legal` rules
3. **Task 2:** `2fe4299` (feat) check-site.ts, site-local.sh, 07-USER-SETUP.md

**Plan metadata:** the docs commit that carries this SUMMARY, WINDOWS.md, STATE.md, ROADMAP.md.

## Files Created/Modified

- `apps/server/src/site/legal.tsx` - LegalPage, legalGet, publisherDisplay, HOST_FR (with the deploy-checklist comment)
- `apps/server/src/site/layout.tsx` - SitePage kind/description/canonical, OpenGraph, main class by kind
- `apps/server/src/site/landing.tsx` - LANDING_DESCRIPTION_FR, canonical from SITE_BASE_URL, kind landing
- `apps/server/src/site/app.tsx` - `GET /mentions-legales` before the catch-all
- `apps/server/public/assets/relay.css` - `.legal` rules (prose rhythm var(--space-8), measure var(--measure), h1 var(--text-xl), h2 var(--text-lg), tokens only)
- `apps/server/test/legal-seo.test.ts`, `apps/server/test/helpers/css-classes.ts` - 14 tests, class `legal`
- `apps/server/scripts/check-site.ts`, `apps/server/scripts/site-local.sh` - the site check and the local preview
- `.planning/phases/07-identite-visuelle-et-page-d-accueil/07-USER-SETUP.md` - owner values and deploy steps

## Decisions Made

See `key-decisions`. In short: legal values owner-only, three-fold publish gate, B8 note kept out of page text, `--local-upstream` as the host flag, status pages lose the `landing` class.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] check-site.ts failed the typecheck (top-level await in a non-module)**
- **Found during:** Task 1 verification (typecheck covers scripts/)
- **Issue:** `tsc` reported TS1375 because the script had no import or export
- **Fix:** an empty `export {}` with a comment
- **Files modified:** apps/server/scripts/check-site.ts
- **Verification:** `pnpm -r run typecheck` green
- **Committed in:** 2fe4299

**2. [Rule 1 - Bug] Acceptance guard counted a comment**
- **Found during:** Task 1 acceptance (`grep -c 'og:image' layout.tsx` must be 0)
- **Issue:** my explanatory comment contained the string
- **Fix:** reworded the comment ("preview image")
- **Committed in:** 982e642

### Additions beyond the plan text (no conflict with it)

- The `assets` step of check-site.ts also requires `/assets/push/sw.js` to answer 404 on the apex (D101: only stylesheet, favicon, fonts, licence are served there; already covered in tests, now covered over real HTTP).
- The legal page meta description is a neutral sentence of mine (« Éditeur, directeur de la publication, hébergeur et contact de {productName}. »): the UI-SPEC gives a description only for the landing. Recorded below as a ledger deviation for the owner to ratify. It contains no publisher value.
- `LandingPage` takes `canonical` as optional so existing tests that render it directly are unchanged; `landingGet` always supplies it.
- Fixed copy fragments go through `fr()`, owner values do not (an owner address is never retypographed).

**Total deviations:** 2 auto-fixed (1 blocking, 1 bug), 4 small additions. **Impact:** none on scope or the locked copy.

## Issues Encountered

- `www` cannot be checked on the local preview: with `--local-upstream` wrangler rewrites the request host to `localhost:8788`, so a second host never reaches the Worker as an alias. The 301 is covered by `test/site-hosts.test.ts`; the real check is step 8 of the deploy (`--www https://www.hopbrief.com`). A hand run with an extra alias host confirmed this explanation (`FAIL www` only, every other step ok).
- Two defunct `workerd` zombie entries remain in the process table from my own manual runs; they hold no port.

## Authentication Gates

None.

## User Setup Required

Yes, and owner-only: the four publisher values. See `07-USER-SETUP.md` section 1 (and ledger entries 36 to 38 of `.planning/WINDOWS.md`). Until they are filled the apex is not routed and not deployable.

## Known Stubs

None. The placeholder text is an intentional owner-input marker, gated three ways (above), not a stub.

## Threat Flags

None new. `mailto:` takes an owner-supplied value after the fixed `mailto:` prefix and is escaped by the JSX renderer (no script scheme possible); T-07-22 to T-07-25 mitigations are in place and tested or exercised (placeholder visible, routes refused with unresolved values, noindex on app pages and the apex 404, scripts print step names only).

## Next Phase Readiness

Ready for 07-10 (final verification and owner checks). BRAND-02 is not marked complete: 07-10 also declares it and has no SUMMARY yet. Owner-pending: the four values, the host block check, the visual approval of `/mentions-legales`, and the production-only `www` check.

## Self-Check: PASSED

- Created files present: legal.tsx, legal-seo.test.ts, check-site.ts, site-local.sh, this SUMMARY.
- Commits `d544063`, `982e642`, `2fe4299` are ancestors of HEAD.
- Acceptance greps: PLACEHOLDER_FR 3, og:locale 1, og:image 0, "legal" in css-classes 1, SITE OK 2, SITE_HOSTS:localhost:8788 1, both publish-gate lines 1 each, `"pattern": "hopbrief.com"` in wrangler.jsonc 0.
- Plan verification: legal-seo, landing, site-hosts, site-tracer, design-invariants green; `site-local.sh` prints SITE OK and `publish gate refuses placeholders`; `check-site-config.ts` prints exactly `site config OK (apex routes: no)`; `pnpm -r run test` (2550 + 46), typecheck and `biome check .` green.

---
*Phase: 07-identite-visuelle-et-page-d-accueil*
*Completed: 2026-12-02*
