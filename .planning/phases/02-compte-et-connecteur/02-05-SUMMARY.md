---
phase: 02-compte-et-connecteur
plan: 05
subsystem: ui
tags: [install-guide, prefill-link, hono-jsx, static-assets, ui-components]

requires:
  - phase: 02-compte-et-connecteur
    provides: readSession (02-03), whoami tool answering the step-6 question (02-04), Page, Button, Alert, Icon, fr, renderPage, NAV_ITEMS (02-02), resourceMetadata.resource in src/oauth.ts (01-02)
provides:
  - "/installer (UI-SPEC P5), public install guide built from the INSTALL_STEPS data list; the announced step count is INSTALL_STEPS.length (6 today), never a literal"
  - "installLink(env): official claude.ai prefill link whose decoded connectorUrl equals the protected-resource metadata resource; claudeCodeCommand(env) with the slug of PRODUCT_NAME"
  - "GET / answers 302 /installer (UI-SPEC D5); Installer is the first navigation item for everyone"
  - "Steps, CommandBlock, Figure and Details components with their styles in relay.css"
  - "presentScreenshots: a dropped public/installer/etape-{n}.png appears with no code change, only for steps that have an alt sentence"
  - "smoke step installer (302 from /, 200 on /installer, prefill link carrying this host's /mcp URL)"
affects: [02-06, 02-07, 02-08]

actuals:
  tokens: 9400
  tasks: 2
  commits: 2

plan_head_before: 0545b36abd899f7ab02cf1ddbdb2df2d03b62ef9
plan_head_after: c763f372ac9e8aed07b3ed3862f5713379a4fc38

tech-stack:
  added: []
  patterns:
    - "Install steps are a typed data list (id, title, body, optional done and alt); the extra elements of a step are chosen by its id, so a shorter or longer list changes the announced count with no other edit"
    - "Placeholders {PRODUCT_NAME} and {EMAIL} are filled in one regex pass, so an e-mail can never be re-read as a placeholder; hono/jsx escapes the result"
    - "Optional static artefacts are probed per request through env.ASSETS.fetch (HEAD), accepted only when the answer is ok and an image; a failing lookup reads as absent"
    - "Unconfirmed strings carry a code comment [À CONFIRMER] and are never rendered as such"

key-files:
  created:
    - apps/server/src/pages/installer.tsx
    - apps/server/test/installer.test.ts
  modified:
    - apps/server/src/ui/components.tsx
    - apps/server/src/ui/page.tsx
    - apps/server/src/app.ts
    - apps/server/public/assets/relay.css
    - apps/server/test/log.test.ts
    - apps/server/test/securite.test.ts
    - apps/server/scripts/smoke.ts

key-decisions:
  - "The step number is text in the DOM (accessibility row of UI-SPEC Steps), so relay.css has no CSS counter for the steps; the plan wording \"CSS counter\" is superseded by that rule"
  - "Reduced motion removes the chevron transition with transition-duration: 0ms (an existing contract test only allows five properties in transition declarations); the open chevron stays rotated, only the animation goes"
  - "The connected-Claudes banner of P5 is not built here: it arrives with /appareils in 02-07, as the plan states"
  - "Step 3 to 5 screenshots have no alt sentence yet, so they can never render; the executor writes the alt when a capture is supplied"

patterns-established:
  - "A page that needs optional assets exports its probe (presentScreenshots) so tests can drive it with a stub ASSETS binding"
  - "Test the same page two ways: through SELF.fetch for the real route and by calling the exported page function for list-driven variants (5 steps, forced screenshots)"

requirements-completed: [AUTH-02]

coverage:
  - id: D1
    description: "A visitor opening the service lands on /installer (GET / is a 302), reads « Relier votre Claude à Relay », a lead stating the step count computed from INSTALL_STEPS, the phase-of-service line and the Free-plan notice, then six ordered steps; no « un clic », « en un instant », « minute » or « seconde » anywhere"
    requirement: AUTH-02
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#GET / and #GET /installer signed out (headers, title, lead, six steps, honesty regex)"
        status: pass
      - kind: integration
        ref: "apps/server/test/log.test.ts#redirects to the install guide, apps/server/test/securite.test.ts#redirects to the install guide, which links to the security page"
        status: pass
    human_judgment: false
  - id: D2
    description: "The single primary button of step 2 is an <a target=_blank rel=\"noopener noreferrer\"> to the official prefill link whose decoded connectorUrl equals the protected-resource metadata resource; the manual fallback shows the connector name and address as selectable blocks; step 6 shows the question for whoami"
    requirement: AUTH-02
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#installLink has the documented format and a connectorUrl equal to the protected resource, #puts the official prefill link on the one primary button, #shows the connector name and address as selectable command blocks, #shows the question to ask Claude in step 6"
        status: pass
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (ok installer, SMOKE OK) over real HTTP against wrangler dev"
        status: pass
    human_judgment: false
  - id: D3
    description: "Step 1 is done with « Connecté en tant que {e-mail}. », the check icon and the hidden « Étape terminée » when signed in, and a « Se connecter » link-button to /connexion?next=%2Finstaller otherwise; steps 2-6 are never done and the step-2 button stays the only btn--primary"
    requirement: AUTH-02
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#GET /installer signed in, #offers a Se connecter link-button to the sign-in page in step 1, #escapes the e-mail of the account and never reads it as a placeholder"
        status: pass
      - kind: other
        ref: "mutation: forcing done=false makes the signed-in and escape tests fail"
        status: pass
    human_judgment: false
  - id: D4
    description: "A screenshot appears only when its file exists under /installer/ and the step has an alt sentence; otherwise no <figure> and no empty frame; the lookup uses the step number only and survives a failing or non-image answer"
    requirement: AUTH-02
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#shows no screenshot when no file exists, #renders the figure of a step only when its file is reported present and it has an alt sentence, #never renders a figure without alt text, #presentScreenshots (two tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Claude Code users find « claude mcp add --transport http relay {PUBLIC_BASE_URL}/mcp » in a collapsed « Vous utilisez Claude Code ? » section; organisation members find the Owner-only note in a collapsed « Votre Claude fait partie d'une organisation ? » section; command blocks wrap and never scroll sideways"
    requirement: AUTH-02
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#Claude Code and organisation sections; relay.css token and overflow tests in apps/server/test/ui-contract.test.ts"
        status: pass
    human_judgment: false
  - id: D6
    description: "The guide is understandable and trustworthy to a non-technical founder on a phone and a desktop: step wording, Claude's real button labels and warning for steps 3-5, the Free-plan limit, the Owner-only rule and the number of steps"
    verification: []
    human_judgment: true
    rationale: "Steps 3-5, the unverified-service warning, the Free-plan limit and the Owner rule are [À CONFIRMER] strings drafted from research, not measured on a real account; the 02-08 human check reconciles them with the SPIKE-LOG before the first external user. Layout at 320-768 px, dark theme and screen-reader reading are the manual end-of-phase checklist."
---

# Phase 2 Plan 05: Install guide Summary

**Public install guide at /installer: a data-driven six-step list whose announced count is computed, the official claude.ai prefill link built from PUBLIC_BASE_URL (equal to the protected-resource `resource`), selectable command blocks, Claude Code and organisation sections, and screenshot slots that render only when a file is dropped in.**

## Performance

- **Duration:** about 5 min of wall clock in this run (15:06 to 15:11 UTC)
- **Started:** 2026-11-30T15:06:13Z
- **Completed:** 2026-11-30T15:11:19Z
- **Tasks:** 2 (1 tracer, 1 TDD)
- **Files:** 9 (2 created, 7 modified)

## Accomplishments

- `/` now answers 302 to `/installer`; `/installer` is the front door in the app shell with « Installer » first in the navigation and `aria-current` on it.
- `INSTALL_STEPS` (6 entries) drives the lead « Voici les N étapes » and the list; a test builds the page from five entries and gets « Voici les 5 étapes ».
- `installLink(env)` yields `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Relay&connectorUrl=…`; its decoded `connectorUrl` equals `/.well-known/oauth-protected-resource/mcp` `resource`, tested in the Worker and checked over real HTTP by the smoke step `installer`.
- Step 2 carries the page's only primary button (new tab, `noopener noreferrer`, hidden new-tab notice) and, under it, the connector name and address as `CommandBlock`s; step 6 shows « À quel compte Relay suis-je relié ? » for the `whoami` tool of 02-04.
- Signed in, step 1 reads « Votre compte est créé » / « Connecté en tant que {e-mail}. » with the check icon; signed out it offers « Se connecter » to `/connexion?next=%2Finstaller`; steps 2-6 are never done.
- `presentScreenshots` probes `ASSETS` (HEAD) for `/installer/etape-{n}.png` only for steps with an alt sentence; absent, non-image or failing lookups render nothing.
- New shared components `Steps`, `CommandBlock`, `Figure`, `Details` with flat, token-only styles (wrap, never scroll; 48 px summaries; reduced motion drops the chevron animation).

## Task Commits

1. **Task 1: Tracer, install guide with the official prefill link, `/` redirects to it** - `e811d7f` (feat)
2. **Task 2: The guide adapts to the visitor (TDD)** - `c763f372` (test; implementation of its behaviours shipped with the tracer, see Deviations)

**Plan metadata:** the docs commit follows this summary.

## Files Created/Modified

- `apps/server/src/pages/installer.tsx` - INSTALL_STEPS, installLink, claudeCodeCommand, InstallerPage, presentScreenshots, installerGet
- `apps/server/src/ui/components.tsx` - Steps, CommandBlock, Figure, Details
- `apps/server/public/assets/relay.css` - .install, .steps, .step, .cmd, .shot, .details styles
- `apps/server/src/ui/page.tsx` - « Installer » nav item (first, always)
- `apps/server/src/app.ts` - GET /installer, GET / → 302 /installer
- `apps/server/test/installer.test.ts` - 24 tests
- `apps/server/test/log.test.ts`, `apps/server/test/securite.test.ts` - GET / assertions became redirects (D5)
- `apps/server/scripts/smoke.ts` - step `installer`

## Decisions Made

See `key-decisions` above. None required the owner: all follow UI-SPEC rules (step number in the DOM, five-property transition contract) or the plan text (no connected banner before 02-07).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Reduced-motion rule broke the existing transition contract test**
- **Found during:** Task 1 (full suite run)
- **Issue:** `transition: none` under `prefers-reduced-motion` made `ui-contract.test.ts` fail (it only allows transform, opacity, background-color, border-color and color in transition declarations).
- **Fix:** `transition-duration: 0ms` on the chevron under reduced motion (instant state change, same intent); the open chevron stays rotated.
- **Files modified:** `apps/server/public/assets/relay.css`
- **Verification:** full suite green (263 then 265 tests)
- **Commit:** `e811d7f`

### Process deviation

**2. [TDD ordering] Task 2's RED phase was not a failing run of its own**
- The page is one component: reading the session, the `Details` sections and the `ASSETS` probe are part of the same render function the tracer needed, so the Task 2 behaviours were implemented together with Task 1. To keep the commit history faithful, the Task 2 test cases were held back and added in their own commit (`c763f372`).
- RED was proved by mutation instead: forcing `done=false`, ignoring the `screenshots` set and renaming the organisation summary made 5 of the Task 2 tests fail; the original code was restored and all 24 pass.
- **Impact:** no behaviour gap; the gate sequence `test -> feat` is inverted for this one task.

**Total deviations:** 1 auto-fixed (Rule 1), 1 process note. **Impact:** none on the delivered behaviour.

## Authentication Gates

None.

## Issues Encountered

None open. `smoke-local.sh` was run once in full (after the tracer) to respect the Better Auth rate limit; it printed `ok installer` and `SMOKE OK`.

## Known Stubs

None. Steps 3-5 have no screenshot alt sentence on purpose: they cannot render a figure until a capture exists (UI-SPEC "Static assets"), and `/installer/etape-{n}.png` files are later drop-ins. No empty or placeholder value flows to the UI.

## Open item for the owner (not a blocker)

The strings marked `[À CONFIRMER]` in `installer.tsx` (steps 3 and 4, the Free-plan notice, the Owner-only note, the six-step count) are drafts. The real-account measurement of 02-08 must reconcile them before the first external user; the code comments name the SPIKE-LOG as the source.

## Threat Flags

None beyond the plan's `<threat_model>`: the only new surface is the public `GET /installer` and the same-origin HEAD probe of `/installer/etape-{n}.png` (T-02-25 to T-02-28 mitigations applied: link built from PUBLIC_BASE_URL only and compared to the metadata resource in a test, count computed, paths derived from step numbers, figure never without alt, fixed relative redirect from `/`).

## Next Phase Readiness

Ready for 02-06. The `Details`, `Steps`, `CommandBlock` and `Figure` components and the `Installer` nav item are available to later pages; 02-07 adds the « Un Claude est déjà relié à votre compte. » banner and the « Claudes connectés » nav item next to « Installer ».

## Self-Check: PASSED

- Files found: `apps/server/src/pages/installer.tsx`, `apps/server/test/installer.test.ts`
- Commits found on HEAD: `e811d7f`, `c763f372`
- Verification re-run: `pnpm -r run test` (265 passed), `pnpm -r run typecheck`, `pnpm exec biome check .` green; acceptance greps (1, 1, 0, 3, 0, 9, 1, 1, 1) match; smoke `ok installer` and `SMOKE OK`.
