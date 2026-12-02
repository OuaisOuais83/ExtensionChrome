---
phase: 02-compte-et-connecteur
plan: 08
subsystem: testing
tags: [smoke, deploy-plan, spike-removal, page-contract, ui-review, post-build-gate, hono-jsx]

requires:
  - phase: 02-compte-et-connecteur
    provides: shared UI shell, stylesheet and page contract (02-01, 02-02); sign-in (02-03, 02-06); consent (02-04); installer (02-05); durable connection, /appareils and revocation (02-07)
provides:
  - smoke.ts with a full local mode (SMOKE OK) and a public mode for the deployed host (SMOKE PUBLIC OK); smoke-local.sh runs both
  - the spike identity (SPIKE_ACCESS_CODE, SPIKE_ACCOUNT_EMAIL, the bad_code decision value) removed from code, configuration, tests and scripts
  - plan 01-07 patched so the deployment uses the phase-2 mechanism and measures phase 2 on real accounts
  - /spike/sonde/:id in the shared shell with the DefinitionList figures variant
  - ui-pages.test.ts, the page-contract sweep over the 13 HTML pages of the phase
  - the post-build review (Hallmark gates, accessibility checks, Critique scores) recorded below
affects: [01-07, phase-2-verification, phase-3]

actuals:
  tokens: 22000
  tasks: 2
  commits: 5

plan_head_before: d3c276179fd2b4f7405bdb0b4b1e5bed74785409
plan_head_after: 2b248b9022f2b9a4005e541bcc14b5fe788c1721

tech-stack:
  added: []
  patterns:
    - "Smoke mode is derived from the base: a non-local base can only run the public steps, so a deployed host can never be asked for a mailbox or a secret"
    - "One data table of pages against one rule set (ui-pages.test.ts): a new page joins the contract by adding a row"
    - "Review copies of rendered pages live in the session scratch directory and are never committed"

key-files:
  created:
    - apps/server/test/ui-pages.test.ts
  modified:
    - apps/server/scripts/smoke.ts
    - apps/server/scripts/smoke-local.sh
    - apps/server/wrangler.jsonc
    - apps/server/vitest.config.ts
    - apps/server/worker-configuration.d.ts
    - apps/server/.dev.vars.example
    - apps/server/src/log.ts
    - apps/server/test/log.test.ts
    - apps/server/src/pages/sonde.tsx
    - apps/server/src/pages/installer.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/src/app.ts
    - apps/server/public/assets/relay.css
    - biome.json
    - .planning/phases/01-spike-de-plateforme-et-choix-fondateurs/01-07-PLAN.md

key-decisions:
  - "Public smoke mode is selected by --public or by any base that is not localhost/127.0.0.1, so --from-config on the deployed host runs it with no mailbox and no secret"
  - "The page CSP is written out in smoke.ts rather than imported: the smoke is an independent check of what the host sends, not a re-export of the constant under test"
  - "Plan 01-07 generates BETTER_AUTH_SECRET inside the executor (openssl rand -base64 48 piped into wrangler secret put) and does not regenerate it on a re-run when the secret is already listed"
  - "The probe page keeps its Phase 1 content and ISO timestamps; only its shell, headers and counters styling change (UI-SPEC P9)"

patterns-established:
  - "Post-build review gate executed on pages rendered by the real worker (wrangler dev) and screenshotted by headless Chrome in light and dark at 375 and about 1000 px, with an iframe probe for horizontal overflow at 320, 375, 414 and 768 px"

requirements-completed: [AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05]

coverage:
  - id: D1
    description: "smoke-local.sh runs the full mode (sign-in through the dev mailbox, consent naming the account, token, both MCP eras with whoami, revocation) and the public mode (security page and stylesheet, sign-in page with the exact CSP, install page and prefill link, 401 challenge, discovery, registration, anonymous /authorize sent to /connexion) and prints SMOKE OK then SMOKE PUBLIC OK"
    requirement: AUTH-03
    verification:
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (run twice: SMOKE OK and SMOKE PUBLIC OK, exit 0)"
        status: pass
    human_judgment: false
  - id: D2
    description: "No file of the server, its configuration, tests or scripts, nor the unexecuted plan 01-07, refers to the spike access code, the spike account variable, the bad_code decision value or the old French wording; the removed log value is rejected by the log schema"
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#rejects the removed Phase 1 access-code decision value; grep gates of the plan (all 0)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Plan 01-07 deploys with BETTER_AUTH_SECRET (generated, never printed), RESEND_API_KEY, EMAIL_TRANSPORT resend, EMAIL_FROM, optional Google, remote migrations 0001-0003, expects SMOKE PUBLIC OK, and carries the phase-2 real-account check; it still passes verify.plan-structure"
    verification:
      - kind: other
        ref: "node .claude/gsd-core/bin/gsd-tools.cjs query verify.plan-structure 01-07-PLAN.md (valid: true, no errors, no warnings)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Every HTML page of the phase (13 rows) carries its exact CSP, X-Frame-Options DENY, no-referrer, nosniff, no-store, one h1, no skipped heading rank, lang fr, skip link, footer sentence, noindex, at most one primary button, no inline style, script or cross-origin asset"
    verification:
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#holds every HTML page of the phase to the same contract (RED on the probe page, then on the installer heading ranks, before each fix)"
        status: pass
    human_judgment: false
  - id: D5
    description: "/spike/sonde/:id renders in the app shell with its two counters as Display figures in dl.facts facts--figures and the Phase 1 image-probe tests pass unchanged"
    verification:
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#shows its two counters as figures inside dl.facts; apps/server/test/image-probe.test.ts (unchanged)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Post-build review gate (Hallmark slop gates, accessibility checks, Critique five dimensions): every dimension at least 7 on /authorize, the revoke confirmation and the code page, at least 6 elsewhere"
    verification:
      - kind: other
        ref: "section « Revue après construction » below: scores 7 to 8 on the trust-critical pages, 7 elsewhere; Innovation 4 to 5 alone does not fail"
        status: pass
    human_judgment: true
    rationale: "Scores are one reviewer's judgement on rendered pages (screenshots, DOM probes); the owner's real-device and assistive-technology pass (item 4 of the human check) is what closes it"
  - id: D7
    description: "Real-device layout, a real browser's Origin: null, real Claude surfaces, the 24 hours on each surface, revocation seen from Claude, and the owner decisions"
    verification: []
    human_judgment: true
    rationale: "Cannot be produced by the container; recorded as pending deploy-time verification in plan 01-07 (see « Vérifications en attente du déploiement »)"

duration: 15min
completed: 2026-11-30
status: complete
---

# Phase 2 Plan 08: Phase close-out Summary

**The smoke script gets a mailbox-free public mode for the deployed host (both modes run locally), the spike identity is gone from code, configuration and plan 01-07 (which now deploys the phase-2 mechanism and measures it on real accounts), every one of the 13 pages of the phase passes one contract sweep, and the post-build review gate ran on the rendered pages. Phase 2 is code-complete, not verified.**

## Performance

- **Duration:** about 15 min (about 15:31 to 15:46 UTC; the start was not timestamped, taken from the first tool call)
- **Tasks:** 2 (Task 1 tracer, Task 2 TDD)
- **Files:** 16 changed (1 created, 15 modified), 4 task-level commits plus this summary commit
- **Tests:** 332 passing (329 before, +3 net: the sweep, its count guard and the probe-page test; the `bad_code` accepted-value case became a rejected-value case)

## Accomplishments

- Tracer: `smoke.ts` has two modes. A local base without `--public` runs the full phase over real HTTP and prints `SMOKE OK`; `--public` or any non-local base runs only the mailbox-free steps and prints `SMOKE PUBLIC OK <base>`. New steps `connexion-page` (200 with the exact page CSP and the stylesheet link, both modes) and `anonymous-authorize` (public mode: the registered client's `/authorize` answers 302 to `/connexion?next=%2Fauthorize…`). `smoke-local.sh` runs the full mode then the public mode against the same `wrangler dev` and fails if either fails. The tracer feedback gate was re-run end to end (its `<verify>` is automated-only): smoke-local (both lines), full suite, typecheck, Biome, `verify.plan-structure`, then expansion.
- Spike identity removed: `SPIKE_ACCOUNT_EMAIL` and its comment from `wrangler.jsonc`, both bindings from `vitest.config.ts`, the access-code line from `.dev.vars.example` and from the local gitignored `.dev.vars`, `worker-configuration.d.ts` regenerated (0 occurrences), the `bad_code` decision value dropped from the log enum (a new test pins that it is now rejected). `apps/server/.wrangler/state` was deleted once so no Phase 1 spike grant survives locally; the next smoke run recreated it from the migrations.
- Plan 01-07 patched by scoped replacements only: Cloudflare, Resend (sending domain SPF and DKIM, sender « {nom} <connexion@{domaine}> », free-tier cap noted) and optional Google replace the access code in `user_setup` and in the owner checkpoint; the deploy task sets `EMAIL_TRANSPORT "resend"`, `EMAIL_FROM`, `GOOGLE_CLIENT_ID`, generates `BETTER_AUTH_SECRET` without printing it, pipes the two provider secrets, applies remote migrations 0001 to 0003 and expects `SMOKE PUBLIC OK https://{host}`; the KV truth and the threat rows T-01-20 and T-01-34 cite the strict `{ userId, authorizedAt }` props, the pseudonymous id and the phase-2 KV scan test; a new must-have and a new human check carry every phase-2 item that needs real surfaces (consent naming the account on each surface, whoami, 24 h and restarts, revocation seen from Claude, real step count and Claude wording against `INSTALL_STEPS` and its `[À CONFIRMER]` strings, confidential CIMD document use (A7), refresh race (Pitfall 8), owner decisions). All grep gates of the plan are met and `verify.plan-structure` returns `valid: true` with no warnings.
- Probe page: `/spike/sonde/:id` goes through `renderPage` in the app shell with no inline style; the last `'unsafe-inline'` in `src` is gone; its counters use `DefinitionList figures` (Display size, tabular digits, modifier class on the `dl` only) so the Phase 1 `</dt>\s*<dd>1</dd>` regexes still match. The Phase 1 probe tests pass unchanged.
- `ui-pages.test.ts`: one data table of 13 pages (sign-in, code page, welcome, consent, installer signed out and in, connected Claudes, revoke confirmation, security, `/security`, probe status, 403, 404) against one rule set (exact CSP per page type, header set, one h1, no skipped heading rank, lang, skip link, footer sentence, noindex, at most one primary button, no `<style`, ` style=`, `<script`, no cross-origin `src` or `<link href>`). RED commit first: only `/spike/sonde/:id` failed (7 violations); a later rule (heading ranks) failed on both installer pages before its fix.
- Post-build review gate run on pages rendered by the local worker: see « Revue après construction ».

## Task Commits

1. **Task 1 (tracer): public smoke mode, spike configuration removed, plan 01-07 patched** - `bdac1ac` (feat)
2. **Task 2 RED: page-contract sweep (only the probe page fails)** - `0ad79ea` (test)
3. **Task 2 GREEN: probe page in the shared shell, DefinitionList figures** - `d697544` (feat)
4. **Review fixes: installer heading ranks, flat surface tag, sweep rule** - `2b248b9` (fix)

**Commit count note:** the measured range `d3c2761..2b248b9` holds 5 commits; the fifth, `c2cb1ec docs(04)`, belongs to the concurrent phase-4 UI researcher. The four commits above are this plan's.

**Plan metadata:** committed with STATE.md, ROADMAP.md, REQUIREMENTS.md and `.planning/state.json` (docs commit after this summary).

## Files Created/Modified

- `apps/server/scripts/smoke.ts`, `smoke-local.sh` - two modes, two new steps, both modes run by the local script
- `apps/server/wrangler.jsonc`, `vitest.config.ts`, `.dev.vars.example`, `worker-configuration.d.ts`, `src/log.ts`, `test/log.test.ts` - spike keys and the `bad_code` value removed
- `apps/server/src/pages/sonde.tsx`, `src/ui/components.tsx`, `src/app.ts`, `public/assets/relay.css` - probe page in the shell, figures variant, `PRODUCT_NAME` passed to the renderer
- `apps/server/src/pages/installer.tsx`, `public/assets/relay.css` - review fixes
- `apps/server/test/ui-pages.test.ts` - page-contract sweep
- `biome.json` - generated `.wrangler` directories ignored
- `.planning/phases/01-spike-de-plateforme-et-choix-fondateurs/01-07-PLAN.md` - deploy plan moved to the phase-2 mechanism

## Decisions Made

See `key-decisions`. The smoke mode follows the base (a deployed host cannot be asked for a mailbox), the smoke repeats the page CSP instead of importing it, 01-07 generates the session secret in the executor and never regenerates an existing one.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Biome linted a generated `.wrangler/tmp` bundle**
- **Found during:** Task 1 verification (`pnpm exec biome check .`)
- **Issue:** an older `wrangler dev` process (started before this plan, see Issues Encountered) regenerated a 3.3 MiB bundle under the gitignored `apps/server/.wrangler/tmp`; Biome (VCS integration off, `apps/**` included) reported 4 errors in it, failing the plan's verify.
- **Fix:** `"!**/.wrangler"` added to the Biome `files.includes` list; generated directories are never linted.
- **Files modified:** `biome.json`
- **Verification:** Biome clean (59 files), full suite, typecheck.
- **Committed in:** `bdac1ac`

**2. [Rule 3 - Blocking] The probe renderer needs the product name**
- **Found during:** Task 2
- **Issue:** the shared shell needs `PRODUCT_NAME` for the wordmark, title and footer; `renderSondePage(probe)` had no access to it and `app.ts` is outside the plan's file list.
- **Fix:** `renderSondePage(probe, productName)` and a one-argument change at its single call site (`c.env.PRODUCT_NAME`); the route still returns the renderer's promise.
- **Files modified:** `apps/server/src/pages/sonde.tsx`, `apps/server/src/app.ts`
- **Verification:** `image-probe.test.ts` unchanged and green, sweep green.
- **Committed in:** `d697544`

**3. [Rule 1 - Bug] Installer skipped a heading rank (review finding)**
- **Found during:** Task 2 post-build review (accessibility checks)
- **Issue:** `/installer` went from h1 straight to the step titles (h3); screen-reader heading navigation lost a level.
- **Fix:** a visually hidden `h2` « Les N étapes » before the steps; the sweep gained a rule (heading ranks never skip), RED on both installer pages first.
- **Files modified:** `apps/server/src/pages/installer.tsx`, `apps/server/test/ui-pages.test.ts`
- **Commit:** `2b248b9`

**4. [Rule 1 - Bug] The surface tag read as a button (review finding)**
- **Found during:** Task 2 post-build review (Critique, Detail)
- **Issue:** on `/appareils` the bordered bold tag « claude.ai, Desktop ou mobile » looked like the secondary button below it.
- **Fix:** `.tag` uses the sunken fill and a transparent border (token only).
- **Files modified:** `apps/server/public/assets/relay.css`
- **Verification:** installer, connections, contrast and sweep suites green; screenshot re-checked.
- **Commit:** `2b248b9`

### Plan interpretation notes (not failures)

- The tracer's `bad_code` removal turned the log test's accepted-value case into a rejected-value case, so the removal is pinned, not just absent.
- Plan 01-07 verification now expects the `PRODUCT_NAME`, `EMAIL_TRANSPORT "resend"` and `relay.invalid` absence in `wrangler.jsonc` at deploy time (the `porteur@relay.invalid` placeholder criterion could no longer hold once the variable is removed); `plan-criteria` required a guard mutation or a tightened criterion, so the GOOGLE_CLIENT_ID criterion carries one.
- The Critique skill's output contract is a standalone HTML artifact; the scores, evidence and the three lists are recorded here instead, as this plan requires.

---

**Total deviations:** 4 auto-fixed (2 Rule 3, 2 Rule 1). **Impact on plan:** none on scope; two review findings fixed in the phase's own pages.

## Revue après construction

**Method.** The pages were rendered by the real worker (`wrangler dev`, local mailbox sign-in, one connected Claude) and saved as review copies (HTML plus a copy of `public/`, served from a throwaway static server) in the session scratch directory, never committed. They were reviewed from headless Chrome screenshots (375 px and about 1000-1100 px, light and dark), a DOM structure pass, and an iframe probe measuring horizontal overflow at 320, 375, 414 and 768 px. Limits stated plainly: one reviewer (the executor), no screen reader, no real phone; those are items 4 of the owner's human check.

### Hallmark slop test (gates checked)

Gates 5, 6, 8, 11-16, 24-29, 36, 38, 41-45, 46-50, 53, 56-59, 61-63 and 66 were checked on `relay.css` and the rendered pages. All pass:

- 5, 6, 8: no `background-clip`, no side-stripe border, no pure `#000`/`#fff` (tinted neutrals `#F1F6F6`, `#070C0C`, oklch chroma 0.008, so 24 also passes).
- 11-15: no `transition: all`, one uniform `scale(0.97)` on `.btn:active` only, no overshoot easing, no box-property transitions; 16: the focus ring is an `outline` colour change, never faded in.
- 25-29: accent only on primary buttons, links and the active nav underline; spacing on tokens; measure 65 ch; default, hover, focus-visible, active and disabled present on `.btn` and `.input` (disabled has opacity, cursor and the native or `aria-disabled` attribute); every transform has a reduced-motion rule.
- 36, 59: no horizontal overflow at any probed width on any of the 11 rendered pages, and no clickable text wrapping.
- 38, 41-45: `align-items: center` on the header and button rows, `border-width` constant across input states, ring by `outline`, 48 px controls, helper slot with `min-height: 1lh`.
- 46-50: contrast is held by the token-pair test of `ui-contract.test.ts` (green); no button or dark section with ink on ink in the renders.
- 53, 56, 57, 58, 61-63, 66: no hero, no invented metric, no re-drawn chrome, token test green, `minmax(0, 1fr)` tracks, `overflow-x: clip` on `html` and `body`, display headings wrap, no eyebrow beside a heading (the « Étape N sur 2 » caption sits above the heading in one column).

### Accessibility review (WCAG 2.1 AA, light and dark)

Pages: /connexion, the code page, /authorize, /installer, /appareils, the revoke confirmation, the 404 page (plus /bienvenue and /securite on the structural pass).

- Structure: one `main`, one h1, labels bound to every field, every `aria-describedby` target exists, no duplicate ids, no empty buttons or links, no image without alt, decorative SVGs hidden. Finding: installer heading rank skipped (fixed, deviation 3).
- Layout: no horizontal scroll at 320 to 768 px; text reflows; targets at 48 px. Light and dark themes both render with sufficient contrast in the screenshots.
- Noted, not defects: the code page autofocuses its single field (UI-SPEC states it); /appareils repeats « Se déconnecter » in the nav and the account line (UI-SPEC lists both).
- Not covered here (owner, item 4 of the human check): VoiceOver or TalkBack reading of /authorize, keyboard-only pass, 200 % zoom, forced colours, reduced motion on a device.

### Critique (five dimensions, 0 to 10)

Scores are the worst sustained band; Innovation is deliberately low (appropriate conservatism) and does not fail a page. Pre-fix Detail scores were 6 on /installer and /appareils; the table gives post-fix values.

| Page | Philosophy | Hierarchy | Detail | Functionality | Innovation | Gate |
|------|-----------|-----------|--------|---------------|-----------|------|
| /authorize (trust-critical) | 8 | 7 | 7 | 7 | 5 | pass (min 7) |
| Revoke confirmation (trust-critical) | 8 | 8 | 7 | 8 | 5 | pass (min 7) |
| Code page (trust-critical) | 8 | 8 | 7 | 8 | 5 | pass (min 7) |
| /connexion | 8 | 8 | 7 | 7 | 5 | pass (min 6) |
| /installer (signed in) | 7 | 7 | 7 | 7 | 5 | pass (min 6) |
| /appareils | 7 | 7 | 7 | 7 | 5 | pass (min 6) |
| 404 page | 7 | 8 | 7 | 7 | 4 | pass (min 6) |

Evidence in one line per page:

- /authorize: the account card (name, address, « Changer de compte ») is the anchor and the single primary « Autoriser l'accès » sits last under the bolded « Vérifiez que le compte… » line; hierarchy loses a point because the three fact values and that line share one bold weight; the decision buttons sit below the fold on a 667 px phone by design (the page must be read).
- Revoke confirmation: question headline, consequence paragraph, three facts, « Garder l'accès » first and the only solid red button last; the focus shell has no navigation, so nothing competes.
- Code page: the 6-digit field is the largest control, one primary, resend and change-address as secondary row; the field spans the full width on a phone where six digits need less.
- /connexion: one field, one primary, honest « il n'y a pas de mot de passe » lead; the empty lower half of a short page is fine.
- /installer: six steps with numbered circles and one external primary; the intro stack (two paragraphs and an info alert) pushes step 1 down on a phone.
- /appareils: row card with title, tag, two metadata lines and a danger-outline action; the nav wraps to two rows at 375 px, leaving « Se déconnecter » alone on the second.
- 404: one headline, one sentence, one action.

**Keep**
- The shared shell, token-only stylesheet and one-family typography: every page reads as the same product in light and dark.
- The consent page order (account card, facts, consequences, verify line, decision) and the revoke page's « Garder » before « Retirer ».
- Same-origin CSP with no inline anything, enforced by the sweep.
- The code page's single Display-size field and the one-primary-per-page rule.

**Fix**
- None open at P0 or P1 after the two fixes above.

**Quick wins (not done, 5 to 15 minutes each)**
- Give the 4-item signed-in nav a layout that does not orphan « Se déconnecter » on a 375 px phone (smaller gap, or the sign-out into the account line only on that page).
- Align the nav's « Se déconnecter » link-button with the other nav items (it sits about 1 px right of them).
- Shorten the installer intro on a phone (fold the « phase de test » paragraph under the info alert).
- Cap the code field width near six digits on a phone.

## Vérifications en attente du déploiement (plan 01-07)

Phase 2 is **code-complete, not verified**. Order, as the plan states it:

1. Build phase 2 (plans 02-01 to 02-08): done with this plan, including everything checkable in the container (329 earlier tests and the new sweep, both smoke modes over real HTTP against `wrangler dev`, the rendered-page review).
2. Execute plan 01-07 (owner decisions, domain, Cloudflare and Resend setup, deployment, real-account task). After this plan's patch it records the phase-2 items below in `SPIKE-LOG.md` (« Phase 2 : compte et connecteur ») and in its SUMMARY.
3. Verify phase 2 (`/gsd-verify-work 2`): it closes only when those results exist and every item below is marked passed or carries an owner decision.

Pending, none of it runnable from the container:

- ROADMAP criterion 2 and 3: the consent page names the account, and whoami answers with name and e-mail, on claude.ai web (Free and paid), Claude Desktop, mobile and Claude Code.
- ROADMAP criterion 3 (durability): the connector still answers 24 h later and after restarting the browser and the app, on each surface; whether a surface used the confidential CIMD document (research A7); whether a refresh race forced a reconnection (research Pitfall 8).
- ROADMAP criterion 4 (AUTH-05): revoking from `/appareils` makes the next tool call on that Claude ask for reconnection while the others continue.
- The real install step count, Claude's button labels and warning text, reconciled with `INSTALL_STEPS` and its `[À CONFIRMER]` strings.
- The local end-of-phase check of Task 2, for the owner on their machine with `pnpm --filter @relay/server run dev`: (1) real browser (Chrome, then Safari or Firefox) through sign-in, code and welcome to the install page with step 1 ticked and no « Cette action a été bloquée » page (a real browser's `Origin: null`); (2) Claude Code against `http://localhost:8787/mcp`, consent naming the account, whoami; (3) « Claudes connectés » lists « Claude Code, sur un ordinateur », removal then forces a reconnection; (4) the UI-SPEC manual checklist (320, 375, 414, 768 px, 200 % zoom, keyboard only, VoiceOver or TalkBack on /authorize, reduced motion, dark theme, throttled network with the font blocked, a phone as install device); (5) the owner decisions below.
- Owner loading and accessibility consideration from the plan's backstop truths: native navigation indicator as the only sending feedback on a throttled network; reduced motion, 200 % zoom and forced colours.

Owner decisions carried (none blocks this phase, all before the first external user): whether `/securite` should say that e-mail addresses and names are stored in the EU database (the page's claims were not touched); confirmation that the pseudonymous Better Auth id in the global OAuth KV is acceptable (02-04); the A2 lifetimes (3 600 s, 90 days sliding, 365 days cap, 02-07); the paid Resend tier before the public launch (100 e-mails per day, research A5); publishing the Google consent screen (02-06).

## Authentication Gates

None.

## Issues Encountered

- A `wrangler dev` process (pid 11387 and its workerd children) started before this plan was found running, orphaned and not listening on 8787. A request to stop it was refused by the permission layer, so it was left alone; `smoke-local.sh` started its own instance each time and stopped it, and the review server started for this plan was stopped afterwards. The orphan is what regenerated the `.wrangler/tmp` bundle that Biome linted (deviation 1). Whoever owns that process may want to stop it.
- Headless Chrome enforces a 500 px minimum window in dump mode, so the 320 px overflow probe used iframes of the target width instead of window sizes.
- `smoke-local.sh` ran twice in total (after the tracer and as the final check), spaced out, within Better Auth's sends-per-minute bucket.

## Known Stubs

None.

## Threat Flags

None beyond the plan register. T-02-SC: no package installed (the lockfile is unchanged). T-02-43: the smoke never prints a code, cookie, proof or token, and the public mode needs no secret. T-02-44: plan 01-07 patched, grep gates all met, `verify.plan-structure` valid. T-02-45 and T-02-46: written into 01-07 (generated secret piped without echo, provider keys from the environment only, `EMAIL_TRANSPORT resend`, public smoke never reads a mailbox; `selectSender` fail-closed from 02-03). T-02-47: the sweep and the `unsafe-inline` grep (0 files) guard against regressions.

## User Setup Required

Resend and optional Google setup are deploy-time owner steps, already written into plan 01-07 (`user_setup`, Task 2 steps 6 to 7): Resend account, verified sending domain, `RESEND_API_KEY`; optional Google OAuth client with redirect `{PUBLIC_BASE_URL}/api/auth/callback/google`.

## Next Phase Readiness

Ready for plan 01-07 (the owner decides name and domain, opens the accounts; the executor deploys and runs `smoke -- --from-config`, expected `SMOKE PUBLIC OK https://{host}`), then `/gsd-verify-work 2` once its real-account results are recorded.

## Self-Check: PASSED

Files found: `apps/server/test/ui-pages.test.ts`, `apps/server/scripts/smoke.ts`, `apps/server/src/pages/sonde.tsx`, `01-07-PLAN.md`. Commits found on HEAD: `bdac1ac`, `0ad79ea`, `d697544`, `2b248b9`. Final run: 332 tests passing, typecheck clean, Biome clean, fixtures check clean, `SMOKE OK` and `SMOKE PUBLIC OK` from `smoke-local.sh`, `verify.plan-structure` valid, `grep -rl unsafe-inline apps/server/src` empty.

---
*Phase: 02-compte-et-connecteur*
*Completed: 2026-11-30*
