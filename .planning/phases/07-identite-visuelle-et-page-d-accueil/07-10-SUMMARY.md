---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 10
subsystem: closure-review
tags: [site-sweep, contract, review-gate, critique, hallmark, accessibility, owner-check, d100, d109]

requires:
  - phase: 07-01 to 07-09
    provides: the complete identity (tokens, shells, restyle, figures, landing, legal notice, apex host, check scripts)
provides:
  - test/site-sweep.test.ts: every apex page (landing, legal notice, 404, cross-origin theme 403) in three theme values under the site contract, stylesheet without remote load, landing weight budget
  - The post-build review of the new identity on rendered pages (dark and light, 320 to 1440 px), with three product fixes
  - Owner-facing screenshots (scratchpad p7-shots) and the owner checklist
affects: [phase-7 verification]

requirements-completed: [BRAND-01, BRAND-02]

actuals:
  tokens: 60000
  tasks: 2
  commits: 4
plan_head_before: d2a3fee10a8db4d5cc22d7539efd612da50ea301
plan_head_after: 68df1ba6495dc2f56e53585c0c6fed41f093faa2

tech-stack:
  added: []
  patterns:
    - "Contract sweep: one table of pages x one table of theme values, four assertions per cell (headers, document structure, no script / style attribute / image / cross-origin reference, one stylesheet and one font preload)"

key-files:
  created:
    - apps/server/test/site-sweep.test.ts
  modified:
    - apps/server/public/assets/relay.css

key-decisions:
  - "The canonical link of the two public pages is absolute but same-origin: the sweep accepts a reference that starts with the apex origin followed by a path, and still refuses any other host and any protocol-relative reference"
  - "Innovation is scored 7 on the four app scorecards only because each page carries one earned, product-serving move; it is the lowest-confidence number of the review and 6 would be defensible (see the table notes). No decoration was added to trust-critical pages to raise it (T-07-28)"
  - "Gate 59 (two-line clickable text): the installer primary button and the FAQ / disclosure questions still wrap at 320 to 414 px; accepted and recorded, not fixed (locked copy, full-width control, the wrap reads as intended in the screenshots)"

patterns-established: []

coverage:
  - id: D1
    description: "Every apex page in every theme meets the site contract; the stylesheet loads nothing remote; the landing is under 60 KB"
    requirement: BRAND-02
    verification:
      - kind: integration
        ref: "apps/server/test/site-sweep.test.ts (52 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Both hosts pass over real HTTP (SMOKE OK, SMOKE PUBLIC OK; SITE OK; site config OK (apex routes: no))"
    requirement: BRAND-02
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh; bash apps/server/scripts/site-local.sh; node apps/server/scripts/check-site-config.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "The restyled app and the landing render in both themes from 320 to 1440 px with no horizontal scroll; the landing renders exactly four font sizes; motion, forced colours and tab order behave as specified"
    requirement: BRAND-01
    verification:
      - kind: e2e
        ref: "Playwright review of 35 scenarios x 2 themes x 6 widths = 420 renders (section Revue après construction)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Twelve Critique scorecards, every dimension at least 7"
    requirement: BRAND-01
    verification:
      - kind: other
        ref: "section Revue après construction, table of scores"
        status: pass
    human_judgment: true
    rationale: "The scores are the executor's reading of rendered pages and screenshots. The look of the identity, the favicon in a real tab, a real phone, screen readers and the deployed hosts are the owner's, recorded in .planning/WINDOWS.md and in the section À vérifier par le porteur."

duration: 25min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 10: Closure Summary

**A 52-test sweep holds every apex page to the site contract in the three theme values, both hosts pass over real HTTP, and the identity was rendered in both themes from 320 to 1440 px, scored on twelve scorecards (all dimensions at least 7) and corrected in three places; the owner's visual approval is recorded as pending.**

## Performance

- **Duration:** about 25 min (start not captured at launch; estimated from the first test run, 01:57Z, to 02:22Z)
- **Tasks:** 2 (Task 1 committed before the review; Task 2 produced three one-by-one fixes; the human check is recorded as owner-pending, not waited on)
- **Files modified:** 2 (1 created)
- **Suite:** 2602 vitest (2550 + 52) and 46 node tests; typecheck, Biome and the fixtures check green after the last fix

## Accomplishments

- **Site sweep (Task 1).** `test/site-sweep.test.ts`: GET `/`, `/mentions-legales`, an absent path and a cross-origin POST `/apparence`, each with no cookie, `apparence=clair` and `apparence=systeme` (12 cells x 4 assertions) plus the weight budget and three stylesheet scans (no `@import`, every `url()` under `/assets/fonts/`, no remote host). Exact CSP_PAGE, `Cache-Control: no-cache`, `Vary: Cookie`, DENY, no-referrer, nosniff; `html lang="fr"` with the expected `data-theme`; one h1, first heading level 1, no skipped level; skip link and `main#contenu`; no `<script`, no `style=`, no `<img`; every `src` and link `href` same-origin; one stylesheet and one font preload; landing under 60 000 bytes (17 973 measured). It passed on its first run (a characterisation of 07-02 to 07-09); the only adjustment was to the sweep itself (see decisions).
- **Phase invariants as acceptance gates.** D17 test and `src/email` untouched by any `(07-` commit (counts 0 and 0), no `brand-mark` in `src/email` (0), `hopbrief.com` in the sweep (2).
- **Real HTTP.** `smoke-local.sh`: `SMOKE OK` and `SMOKE PUBLIC OK`; `site-local.sh`: `SITE OK` and `publish gate refuses placeholders`; `check-site-config.ts`: `site config OK (apex routes: no)`.
- **Review gate (Task 2).** See « Revue après construction ». Three product fixes, all in `relay.css`, one commit each.

## Task Commits

1. **Task 1:** `14198b8` (test) site sweep
2. **Task 2 fix 1:** `01a39d0` (fix) disclosure summaries get vertical padding
3. **Task 2 fix 2:** `636b374` (fix) the decision button pair keeps one line per label from 40 rem
4. **Task 2 fix 3:** `68df1ba` (fix) 12 px restored between a card caption and its facts list

**Plan metadata:** the docs commit that carries this SUMMARY, WINDOWS.md, STATE.md, ROADMAP.md, REQUIREMENTS.md.

## Revue après construction

### Method and limits

`pnpm --filter @relay/server run dev` (8787) and the apex preview (second `wrangler dev` on 8788 with the flags recorded in `site-local.sh`) started in the background and stopped afterwards (only the two process groups started here). Five accounts created through the real sign-in (dev mailbox read from local D1), three contact pairs through the real invitation flow, nine briefs through the real `send_message` tool (refused, accepted, recalled, delivered twice, read through a real `open_message`, two invitations to addresses that are no contact), a held send of the tainted reader, a blocked contact. 35 scenarios (landing, legal notice, apex 404, `/connexion`, `/installer`, `/securite`, `/contacts` populated and empty, `/contacts/:id` active, blocked and delete-confirmation, `/messages` populated and empty, `/messages/:id` decision, reading, accepted and recalled, `/confirmer/:id`, `/envois-en-attente`, `/envois` populated and empty, `/envois/:id` delivered and refused, `/envois/:id/rappeler`, `/appareils`, `/notifications`, phase-6 `/i/:token` stranger and own, `/i/:token/refuser`, `/i/:token/signaler`, `/invitation`, `/invitation-fermee`, `/partager/:id`, `/partager/:id/retirer`, the app 404) x sombre and clair x 320, 375, 414, 768, 1024, 1440 px = 420 renders through Playwright (Chromium, `chromium.launch()` without option, deviceScaleFactor 1), measured in the page; screenshots at 320, 375 and 1440 px. Review copies and scripts live in a new directory of the session scratchpad, nothing is committed. The Critique rubric was applied by hand to the screenshots (the HTML report of the skill was not produced, as in 03-10 and 04-12).

Limits: not rendered because they need a state this session could not reach cleanly, or were not worth the cost: `/authorize` (consent), `/bienvenue`, `/connexion/code`, `/premiers-pas/:id` (invitee after a claim), `/appareils/:id/retirer`, `/contacts/demandes/:id`, `/envois/:id/rappeler` in the accepted state, the invitation `/confirmer/:id` variant and the closed-invitations 503 page. They share the shell, tokens and components of the pages that were rendered and are covered by the 2602 tests, but they were not looked at. Screenshots looked at by me: the landing at 1440 (dark in four slices, light as one sheet) and 375 (dark, four columns), `/messages/:id` reading at 375 (dark and light) and 1440 (light), `/confirmer/:id` at 375 (dark and light) and 1440 (dark), `/installer` at 375 (dark and light) and 1440 (dark), `/contacts` at 375 (dark and light) and 1440 (light), the decision page at 1440 and 375, `/i/:token`, `/partager/:id`, `/envois`, `/contacts` empty, `/mentions-legales`, the apex 404, `/connexion`, `/messages` empty, the forced-colours renders of the landing and the reading page, the favicon at 16, 32 and 64 px.

### Critique scores (Philosophy / Hierarchy / Detail / Functionality / Innovation)

| Page | Theme | Phil. | Hier. | Detail | Func. | Innov. |
|------|-------|-------|-------|--------|-------|--------|
| Landing, 1440 px | sombre | 8 | 8 | 7 | 8 | 7 |
| Landing, 1440 px | clair | 8 | 8 | 7 | 8 | 7 |
| Landing, 375 px | sombre | 8 | 8 | 7 | 8 | 7 |
| Landing, 375 px | clair | 8 | 8 | 7 | 8 | 7 |
| `/installer` | sombre | 8 | 7 | 7 | 7 | 7 |
| `/installer` | clair | 8 | 7 | 7 | 7 | 7 |
| `/messages/:id` (reading variant) | sombre | 8 | 7 | 7 | 8 | 7 |
| `/messages/:id` (reading variant) | clair | 8 | 7 | 7 | 8 | 7 |
| `/confirmer/:id` | sombre | 8 | 8 | 7 | 8 | 7 |
| `/confirmer/:id` | clair | 8 | 8 | 7 | 8 | 7 |
| `/contacts` (populated) | sombre | 8 | 7 | 7 | 7 | 7 |
| `/contacts` (populated) | clair | 8 | 7 | 7 | 7 | 7 |

All twelve scorecards meet the gate (every dimension at least 7). After the three fixes below the same pages were re-rendered and re-read; the scores in the table are the post-fix ones (before the fixes Detail was 6 on `/confirmer/:id` and on the decision page, see the fixes).

Evidence, short and honest:

- **Philosophy 8 everywhere.** One direction held from the landing to the deepest app page: Geist, one teal used for the single primary pill, hairline cards at 12 px, pill buttons and tags, the same mark and wordmark in both shells, dark base and a tinted light theme, the isometric line figures reused as the empty-state glyph. The Untrusted frame is the same two-toned object on the landing demo, the reading page and the confirmation page, and stays visibly different from our own cards in both themes. Not 9: the app shell is a single narrow column on a wide screen with a header wider than its content, which the landing does not do.
- **Hierarchy 8 on the landing and the confirmation page, 7 on the others.** Landing: the 72 px h1, then the lead, then one teal pill, then the demo; the eye goes in that order without help. Confirmation page: card, amber alert, framed text, consequences, one bold verification sentence directly above « Annuler » then « Confirmer » (safe option first). `/installer`, `/messages/:id` reading and `/contacts` are long (3 400 to 4 050 px at 375) with many bold facts of equal weight, so the first screen does not say which of them matters; 7.
- **Detail 7.** Misses an expert eye finds, kept on the Quick-wins list: the landing demo's left column is empty under the chat on desktop (about 300 px); between the three pillar figures at 375 px there are about 150 px gaps; the hairline before « Se déconnecter » hangs at the start of the second nav row from 40 rem when the nav wraps (every app page for a connected user); the favicon arch has a small kink at the right stem at 64 px; the installer primary button wraps on two lines up to 414 px.
- **Functionality 8 / 7.** No horizontal scroll or clipped element at any width, one h1 per page, every control named, focus outline solid 2 px on every tab stop, contrast at least 5.59:1 on the landing and 6.48:1 on the app pages. The two 7s: `/installer` and `/contacts` put six steps or three lists on a phone, and the nav takes three rows at 375 px for a connected user (known since 03-10).
- **Innovation 7 (lowest confidence).** Landing: the staged Léa to Paul demonstration built from the product's own states (aria-hidden, one-sentence caption, three arrivals then still) and the isometric line figures with one teal keyline are the one memorable move; earned, since it shows the product's mechanism. App pages: only one earned move each and no added decoration: the person-icon framed Untrusted box and the recomputed-fingerprint verdict (`/messages/:id`), the sentence that binds the decision to the exact text and address (`/confirmer/:id`), status as icon + word pills and the inline Untrusted name chip (`/contacts`), the six-step ring list with a checked state and tap-to-select fields (`/installer`). On the scale of the skill ("one memorable moment, the rest solid") that is a 7 at the floor; before phase 7 the same pages were scored 5 or 6 in 03-10, 04-12 and 05-09. If the owner reads these four as 6, the gate is not met for Innovation on them and the remedy is not decoration (UI-SPEC gate 5) but a decision to accept conservatism there.

### Fixes made during the review (recorded deviations)

1. **[Rule 1 - Bug] Disclosure summaries had no vertical padding.** `.details summary` had a 48 px minimum height and no block padding, so a question wrapping to two lines (`/installer` « Votre Claude fait partie d'une organisation ? » at 320 to 414 px) touched the border. `padding-block: var(--space-3)` (single line stays exactly 48 px). Found by reading the installer screenshot. Files: `relay.css`. Commit `01a39d0`.
2. **[Rule 1 - Bug] « Accepter ce message » wrapped to two lines at 768 and 1440 px.** In the 28 rem column each of the two equal buttons is 218 px wide; 24 px side padding left 168 px for a 166 px label plus the border. 16 px side padding for the pair from 40 rem. Found by the clickable-text wrap measure, then the screenshot. Re-measured: no wrap. Files: `relay.css`. Commit `636b374`.
3. **[Rule 1 - Bug] The caption « Adresse vérifiée par HopBrief » ran into the next label on `/confirmer/:id` and on the decision page.** `.facts { margin: 0 }` (later in the file, same specificity) cancelled the card's `> * + *` 12 px spacing. `.card > * + .facts { margin-block-start: var(--space-3) }`. Found by reading the confirmation screenshot (it cost Detail one point on two scorecards). Files: `relay.css`. Commit `68df1ba`.

Each fix was followed by the design-invariants, shell-identity, ui-contract and ui-pages suites (plus confirm-page and message-page for the third), and by a re-render of the affected pages. The full suite, typecheck, Biome and the site preview were re-run green after the last one.

### Overflow, per width

No horizontal scroll and no element clipped beyond the viewport on any of the 35 scenarios, in either theme, at 320, 375, 414, 768, 1024 and 1440 px (document `scrollWidth` against the viewport, plus the count of elements whose right edge passes it): 0 of 420 renders.

### Landing computed font sizes (D97)

Every rendered element with text outside `.sr-only` and `svg`, in both themes: at 375 px exactly **14, 16, 28 and 40 px**; at 1440 px exactly **14, 16, 28 and 72 px**.

### Motion, forced colours, keyboard

- Reduced motion: the three demo steps are at opacity 1 from the first frame, no animation exists (0 `getAnimations`). Normal motion: opacity 0, 0, 0 at the start, then 1, 0.58, 0 around 0.7 s, all three at 1 by about 1.5 s (so « visible after 1.6 s » holds).
- Forced colours (Playwright emulation, which matched `forced-colors: active` in this run): the landing and the reading page stay legible, buttons keep their outline, nav links keep their underline. One oddity: the « Se déconnecter » button is drawn as a rounded bordered pill in that mode with its text close to the border. Owner check on Windows.
- Tab order on the landing at 1440 px: skip link, wordmark, three nav links, header pill, hero pill, « Voir comment ça marche », the guide link, the security link, the seven FAQ questions, the closing pill, the footer links, the three theme options. At 375 px the same without the three header links. Focus never enters the demo stage (`inert`). Outline solid 2 px on every stop.
- Favicon: at 16 px it reads as a teal tile with a light « n » arch in both a light and a dark tab background; the kink at 64 px is on the Quick-wins list.

### Hallmark slop-test gates checked

5, 6, 8, 11, 12, 13, 15, 16, 24, 25, 26, 27, 28, 29, 36, 46 to 50, 53, 56 to 59, 61 to 63, 66. Pass by grep of the stylesheet (no `background-clip`, no side stripe, no pure `#000` / `#fff`, no `transition: all`, no overshoot easing, no uniform hover scale, no animated layout property, colour literals only inside the token blocks, one reduced-motion block, `:focus-visible` rules present, `overflow-x: clip` on `html` and `body`, `overflow-wrap` on display text) and by measurement (36, 46, 47 with the contrast numbers above, 59 below). 53: the hero is left-aligned. 56: no invented figure (the demo's « 1 240 caractères » and « 15 janvier » are sample content inside a mock, the « 2 heures » is a runtime value). 57: the demo is a conversation, not a re-drawn browser, phone or code frame. 66: no eyebrow beside a heading. **Gate 59 (two-line clickable text) is not fully met and is accepted:** the installer primary button « Ouvrir Claude et préparer le connecteur » wraps up to 414 px (a full-width control with locked copy; the wrap reads as intended), the FAQ and « Que signifient ces états ? » disclosure questions wrap on a phone (they are questions, not labels), and two in-sentence links (« Votre Claude n'est pas encore relié ? Voir l'installation », « Ce n'est pas vous ? Changer de compte ») wrap at 320 px.

### design-taste-frontend pre-flight (landing only)

AI tells: none found (no gradient, glow, glass, generic stock icons or invented logos; original figures; no emoji; no exclamation mark). Em and en dash in the visible landing text: 0. CTA wrap: none on the landing at 320 to 1440 px. Duplicate CTA intent: « Créer un compte » appears three times (header pill, hero, closing) with one destination and one intent; kept as the single conversion action, the second hero button (« Voir comment ça marche ») is a different intent. No `[À COMPLÉTER` on the landing; HTML 17 973 bytes.

### Accessibility findings (WCAG 2.1 AA)

Landing, legal notice and the four app pages, both themes: `lang="fr"`, one h1 and an ordered heading outline, skip link and `main#contenu`, every input labelled (the measure flags `INPUT.input` as « without name » where the name comes from a `<label for>`: false positive, checked on `/connexion`), contrast at least 5.59:1 (landing) and 6.48:1 (app) on every text pair, status never by colour alone (icon + word), reflow at 320 px without horizontal scroll (the 1.4.10 case), 2 px focus ring on every stop, reduced motion honoured, the demo hidden from assistive technology with its meaning in one caption sentence. Not testable here: screen readers, a real 200 % browser zoom (the 320 px reflow is the proxy), Windows high contrast on a real device.

### Keep / Fix / Quick-wins

- **Keep:** the single teal pill per page and the pill/12 px vocabulary; the Untrusted frame and inline chip (never decorated, never targeted by landing rules); the demo built from product states; « Annuler » before « Confirmer » with the verification sentence above; four font sizes on the landing; the footer sentence and the Apparence form at the end of every page.
- **Fix (done):** the three items above.
- **Quick wins (not done, listed in WINDOWS.md):** the nav hairline at the start of a wrapped row; the favicon kink; a shorter label for the installer button (copy decision); the empty block under the demo chat on desktop; the gaps between pillar figures at 375 px.

## Files Created/Modified

- `apps/server/test/site-sweep.test.ts` - the sweep (52 tests)
- `apps/server/public/assets/relay.css` - three fixes (summary padding, pair padding, card facts spacing)

## Decisions Made

See `key-decisions`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Disclosure summary without vertical padding** - Found during Task 2 (review of `/installer`) - Fixed in `relay.css` - Commit `01a39d0`
**2. [Rule 1 - Bug] Decision button label wrapped at 768 and 1440 px** - Found during Task 2 (wrap measure) - Fixed in `relay.css` - Commit `636b374`
**3. [Rule 1 - Bug] Card caption ran into its facts list** - Found during Task 2 (review of `/confirmer/:id`) - Fixed in `relay.css` - Commit `68df1ba`

### Other

- The sweep needed one allowance the plan text did not spell out: the canonical link of the landing and the legal page is absolute (`https://hopbrief.com/...`), which is same-origin. The sweep accepts that form and still refuses every other host.
- The plan lists six files; only two were touched (`landing.tsx`, `demo.tsx`, `layout.tsx`, `page.tsx` needed no change).
- Task 1 has no RED commit: it is a characterisation sweep of behaviour built in 07-02 to 07-09 and it passed on its first run; a failing run would have been a product defect.

**Total deviations:** 3 auto-fixed (bugs), 3 notes. **Impact:** CSS only, no copy, DOM or contract change.

## Issues Encountered

- Phase-4.1 and phase-6 pages the plan names (`/premiers-pas/:id`, the invitation `/confirmer/:id` variant, the 503 closed page) could not be reached without a long invitee journey and were not rendered (see Limits).
- The `www` redirect cannot be checked on the local preview (07-09); it is part of the deployed-host checks.

## Authentication Gates

None.

## User Setup Required

Owner-only values and deploy order are in `07-USER-SETUP.md` (unchanged here). Nothing new.

## À vérifier par le porteur

The human check of Task 2 is recorded, not waited on (the owner was asleep). Entries are in `.planning/WINDOWS.md` (kind `unrun-verify`, phase 7).

1. **Visual approval.** The screenshots are in `/tmp/claude-0/-home-user-ExtensionChrome/4338f156-8cbf-5829-a203-445772f26c2f/scratchpad/p7-shots/` (deviceScaleFactor 2, full page, not in the repository): `accueil-1440-sombre.png`, `accueil-1440-clair.png`, `accueil-375-sombre.png`, `accueil-375-clair.png`, `mentions-legales-sombre.png` / `-clair.png`, `page-introuvable-*`, `installer-*` (and `-375-*`), `message-*` (reading variant; `message-a-decider-*` for the decision page), `confirmer-*`, `contacts-*`, `envois-*`, `connexion-*`. Does the identity suit you (logo, teal, large type, Léa to Paul demo, three figures), and does nothing recall Linear, Claude or Anthropic beyond inspiration? Is the « Écrit par …, contenu non vérifié » box clearly distinct from our own elements?
2. **The look of Innovation on the app pages** (scored 7 at the floor, see above) and the five Quick-wins.
3. **Manual list:** the landing on a real phone; keyboard only; VoiceOver or TalkBack on the landing (the demo is one sentence); reduced motion on a device; 200 % zoom; Windows forced colours (the « Se déconnecter » pill); the favicon in a real tab (light and dark browser); theme round trip on both hosts.
4. **After the deploy of hopbrief.com** (steps of `07-USER-SETUP.md`, the four LEGAL_* values filled): `node apps/server/scripts/check-site.ts https://hopbrief.com --publish --www https://www.hopbrief.com` prints `SITE OK`; `https://hopbrief.com/mcp` answers 404; `www` redirects to the apex; the connector `https://app.hopbrief.com/mcp` still works from Claude; the landing on a real phone.

## Known Stubs

None. (The `[À COMPLÉTER PAR LE PORTEUR]` placeholders of the legal notice are the intentional owner-input marker of 07-09, gated three ways.)

## Threat Flags

None. The sweep strengthens T-07-27 (no script, style attribute, image, cross-origin reference or remote `url()` after any fix); T-07-26 holds (screenshots and review copies live only in the session scratchpad, `git status` clean); T-07-28 holds (no decoration added to a trust-critical page, `design-invariants` and the D17 test green after every fix); T-07-SC-10: nothing installed, no lockfile change.

## Next Phase Readiness

The phase is ready for the orchestrator's verification and the independent review. BRAND-01 and BRAND-02 are marked complete here (every plan declaring them now has a SUMMARY). Owner-pending: visual approval, the manual list and the deployed-host checks above; the four publisher values still gate the apex deploy.

## Self-Check: PASSED

- Created files present: `apps/server/test/site-sweep.test.ts`, this SUMMARY.
- Commits `14198b8`, `01a39d0`, `636b374`, `68df1ba` are ancestors of HEAD.
- Acceptance greps: D17 test commits `(07-` 0, `src/email` commits `(07-` 0, `brand-mark` in `src/email` 0, `hopbrief.com` in the sweep 2.
- Plan verification: sweep, site-hosts, legal-seo, landing, ui-pages, trust-confinement, design-invariants green; `smoke-local.sh` printed `SMOKE OK` and `SMOKE PUBLIC OK`; `site-local.sh` printed `SITE OK`; `check-site-config.ts` printed `site config OK (apex routes: no)`; `pnpm -r run test` 2602 + 46, typecheck, Biome and the fixtures check green after the last fix; both dev servers stopped.
