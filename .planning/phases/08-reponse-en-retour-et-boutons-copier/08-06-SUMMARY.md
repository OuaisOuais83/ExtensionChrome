---
phase: 08-reponse-en-retour-et-boutons-copier
plan: 06
subsystem: ui
tags: [copy, clipboard, csp, progressive-enhancement, static-assets, hono-jsx]

requires:
  - phase: 08-reponse-en-retour-et-boutons-copier
    provides: reply path, thread list and phase-8 class declarations (08-01 to 08-05)
provides:
  - "COPIER_SCRIPT: plain ES2019 IIFE in a String.raw constant, served at /assets/copier.js on the app host (200, text/javascript, no-cache, nosniff), 404 on the apex"
  - "CopyButton inside CopyField and CommandBlock (props copy and copyWhat, off by default, markup unchanged when off)"
  - "CSP_COPY and a content-driven renderPage: policy and one deferred script chosen from the rendered markup, never by a route"
  - ".copy-control CSS class declared in PHASE8_CSS_CLASSES"
affects: [08-07, 08-08]

actuals:
  tokens: 9000
  tasks: 2
  commits: 4

plan_head_before: 6ae3cdca5e7476389e4c5d87353dc4559ceec833
plan_head_after: df5f57b91ebc6bac83c9f7a62ac34780c8199ec0

tech-stack:
  added: []
  patterns:
    - "The script holds no sentence: every word, the success sentence and the failure sentence are rendered by the server into data attributes and read back"
    - "A script shipped as a TypeScript constant when wrangler.jsonc cannot take a new text rule (exact-path globs)"
    - "Policy follows content: a marker regexp on the rendered HTML picks CSP_COPY and appends the script tag before the last </body>"

key-files:
  created:
    - apps/server/src/ui/copier-script.ts
    - apps/server/scripts/copier-script.test.ts
    - apps/server/test/copy-render.test.ts
  modified:
    - apps/server/src/static-assets.ts
    - apps/server/src/ui/page.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/static-assets.test.ts
    - apps/server/test/site-hosts.test.ts
    - apps/server/package.json

key-decisions:
  - "The script finds buttons with getElementsByTagName and a data attribute test, not an attribute selector, so no string literal holds a bracket or a quote and the literal rules stay as strict as for activer.js"
  - "CommandBlock puts its id on the code element only when copy is on, so a block given an id without copy stays byte-identical to phase 7"
  - "renderPage inserts the script before the LAST </body> and throws copy_without_body if there is none, so a hostile text can never move the tag"
  - "The apex 404 of /assets/copier.js is proved end to end in site-hosts.test.ts (one additive test), on top of the SITE_SHARED_PATHS assertion"

patterns-established:
  - "Source-literal test on the served constant (closed list of identifier-shaped literals) plus a token ban on the TypeScript file comment (correction W2)"

requirements-completed: []

coverage:
  - id: D1
    description: "GET /assets/copier.js on the app host answers 200 text/javascript; charset=utf-8, no-cache, nosniff with exactly the bytes of COPIER_SCRIPT; the apex answers 404; wrangler.jsonc is untouched"
    requirement: COPY-01
    verification:
      - kind: integration
        ref: "apps/server/test/static-assets.test.ts#serves /assets/copier.js byte-identical to public/ with its headers"
        status: pass
      - kind: integration
        ref: "apps/server/test/site-hosts.test.ts#answers 404 for the copy script on the apex"
        status: pass
    human_judgment: false
  - id: D2
    description: "In a node:vm browser double the script reveals a hidden button only when navigator.clipboard.writeText exists, copies the textarea value or the code text exactly, swaps the labels for 2000 ms, writes the server-rendered success sentence into the status element, and on rejection selects the text and writes the failure sentence; without the API it changes nothing"
    requirement: COPY-01
    verification:
      - kind: unit
        ref: "apps/server/scripts/copier-script.test.ts#copier.js: reveal, copy, failure"
        status: pass
    human_judgment: false
  - id: D3
    description: "The script source holds no user-visible string, no HTML sink, no execCommand, eval or Function, no network or storage call; the TypeScript file comment names none of the banned tokens"
    requirement: COPY-01
    verification:
      - kind: unit
        ref: "apps/server/scripts/copier-script.test.ts#literal rules"
        status: pass
    human_judgment: false
  - id: D4
    description: "renderPage serves CSP_COPY and appends exactly one deferred copier script before </body> when, and only when, the HTML holds a copy button; a copy page asking for another policy throws; every other render is byte-identical; a forged marker in third-party text changes nothing"
    requirement: COPY-01
    verification:
      - kind: integration
        ref: "apps/server/test/copy-render.test.ts#renderPage follows the content"
        status: pass
    human_judgment: false
  - id: D5
    description: "The copy button works on real browsers and phones (tap, label swap, announcement, failure selection) and reads correctly with a screen reader"
    requirement: COPY-01
    verification:
      - kind: manual
        ref: "WINDOWS.md entry 60 (owner-pending); no page carries a copy button before 08-07"
        status: pending
    human_judgment: true

duration: 22min
completed: 2026-12-02
status: complete
---

# Phase 8 Plan 06: Mécanisme de copie Summary

**A text-free clipboard script served from a TypeScript constant on the app host, a server-rendered hidden CopyButton inside CopyField and CommandBlock, and a renderPage that grants script-src 'self' and the one script tag only to pages whose markup holds a copy button; nothing is switched on yet.**

## Performance

- **Duration:** about 22 min
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 3 created, 8 modified; `apps/server/wrangler.jsonc` unchanged versus `c08f375`; nothing deployed, no remote command run

## Accomplishments

- **Script** (`src/ui/copier-script.ts`): an IIFE with no backtick, backslash or template substitution. It returns at once without `navigator.clipboard.writeText`. For each `button` carrying `data-copier` whose target id exists it removes `hidden`, and on click reads the textarea value or the code text, calls `writeText` inside the handler (user gesture), then swaps the `repos` and `fait` spans, writes `data-copier-ok` into the status region and restores both after 2000 ms (a second click clears the previous timer). On rejection or a synchronous throw it selects the textarea, or a range over the code element, and writes `data-copier-echec`. It writes through `textContent` and `hidden` only.
- **Asset:** `static-assets.ts` serves `/assets/copier.js` with the `SCRIPT` headers from the constant; `SITE_SHARED_PATHS` excludes it, so the apex answers 404 (checked end to end).
- **CopyButton** (internal): the D127-D129 markup, server-rendered `hidden`, target name in an `sr-only` suffix (`copyWhat`, the label when absent), empty `role="status" aria-live="polite"` region with id `{id}-statut`. `CopyField` gains `copy` and `copyWhat`; `CommandBlock` gains `id`, `copy` and `copyWhat` (`copy` without `id` throws `copy_without_id`). Both default to off and render exactly as before (snapshot tests).
- **renderPage:** `CSP_COPY = CSP_PAGE + "; script-src 'self'"`, `COPY_SCRIPT_TAG`, marker `/<button\b[^>]*\sdata-copier="/`. A match gives `CSP_COPY` and the tag before the last `</body>`; a match with `csp` notifications or authorize throws `copy_with_other_csp`. `CspKind` is unchanged: no route can ask for the copy policy. A hostile text spelling the marker is escaped by hono and keeps `CSP_PAGE`.
- **CSS:** `.copy-control` (flex, wrap, centred, gap `--space-2`, margin-top `--space-2`), stamp line `/* 08-06 (phase 8) …` after the 08-04 line, class declared in `PHASE8_CSS_CLASSES`; design-invariants and ui-contract green.
- **Suite:** 2767 vitest tests (2749 at the start), 85 node tests (46 + 39 for the copy script), typecheck 0 errors, Biome 0 errors (two infos: `String.raw` without an escape, which the plan mandates).

## Task Commits

1. **Task 1 RED:** `54f9e68` (test) copy script in a browser double, asset and apex 404
2. **Task 1 GREEN:** `bef964a` (feat) script served as `/assets/copier.js` on the app host
3. **Task 2 RED:** `975d74b` (test) CopyButton markup and content-driven policy on synthetic pages
4. **Task 2 GREEN:** `df5f57b` (feat) CopyButton, CSP_COPY and a content-driven renderPage

**Plan metadata:** committed after this file (docs: complete plan).

## Files Created/Modified

- `apps/server/src/ui/copier-script.ts` - COPIER_SCRIPT and the rules in its header (written without the banned tokens, correction W2)
- `apps/server/scripts/copier-script.test.ts` - 39 node:vm and source-literal tests
- `apps/server/test/copy-render.test.ts` - 15 tests on markup, policy and a forged marker
- `apps/server/src/static-assets.ts`, `src/ui/page.tsx`, `src/ui/components.tsx`, `public/assets/relay.css`, `test/helpers/css-classes.ts` - mechanism
- `apps/server/test/static-assets.test.ts`, `test/site-hosts.test.ts`, `package.json` - asset proof, apex 404, node test script

## Additive edits to v1 tests

`static-assets.test.ts` (path added to EXPECTED, constant-sourced bytes compared with `COPIER_SCRIPT`, one test), `site-hosts.test.ts` (one apex 404 test), `css-classes.ts` (one class). `ui-pages.test.ts` not edited: no page carries a copy button, so no page changes policy (acceptance criterion checked: green).

## Decisions Made

See `key-decisions`. Elements are found by tag and data attribute, the id goes on the code element only with `copy`, and the tag goes before the last `</body>`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Apex 404 proved through the router**
- **Found during:** Task 1
- **Issue:** the plan's truth « the apex answers 404 » was only implied by `SITE_SHARED_PATHS`; `site-hosts.test.ts` is not in `files_modified`.
- **Fix:** one additive test in `site-hosts.test.ts` fetching `/assets/copier.js` on the apex (404) and on the app host (200).
- **Files modified:** `apps/server/test/site-hosts.test.ts`
- **Committed in:** `54f9e68` (RED), green with `bef964a`

**2. [Plan wording] Attribute selector replaced**
- The plan's pattern 7 uses `querySelectorAll("button[data-copier]")`. The script uses `getElementsByTagName("button")` and a `dataset.copier` test so the closed literal list holds only identifiers (same shape rule as activer.js). Behaviour is identical.

**3. [Rule 2] `copy_without_body` guard**
- renderPage throws if a copy page has no `</body>` instead of silently serving the policy without the script (the button would stay hidden but the policy would be widened for nothing). Not reachable with `Page`.

---

**Total deviations:** 1 added test, 2 notes. **Impact on plan:** none on the contract.

## Known Stubs

None. The copy props default to false by design in this plan; 08-07 switches the pages on.

## Owner-pending

- Real-browser and device check of the copy button (tap, 2 s swap, failure selection, polite announcement, VoiceOver and TalkBack): recorded as `.planning/WINDOWS.md` entry 60 (`unrun-verify`, phase 8). Not waited for.

## Threat Flags

None beyond the plan's register: T-08-21 (script-src 'self' only, one file, content-driven), T-08-22 (textContent and hidden only, source rules tested), T-08-23 (forged marker test) are covered; T-08-24 accepted.

## Self-Check: PASSED

Files found: copier-script.ts, copier-script.test.ts, copy-render.test.ts, this summary. Commits `54f9e68`, `bef964a`, `975d74b`, `df5f57b` are ancestors of HEAD.
