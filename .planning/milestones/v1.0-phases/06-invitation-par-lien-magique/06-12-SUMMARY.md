---
phase: 06-invitation-par-lien-magique
plan: 12
subsystem: invitations-closure
tags: [smoke, page-contract, confinement, guards, log-canary, review-gate, hallmark]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 to 06-11 (the whole invitation family: tool, link page, proof, claim, refusal, report, guide, share page, confirmation, history, maintenance)
provides:
  - Local smoke steps invite, landing, proof, claim, confirm, read-invite, share (two-sided journey over real HTTP)
  - One phase-6 world builder (every page and state) shared by the page sweep, the confinement suite and the guards
  - Phase-6 pages in the page-contract sweep and the confinement suite
  - phase6-guards (gates 4, 5, 6, 14, double submit, class and icon sets, privacy scan) and phase6-log-canary
  - UI-SPEC Hallmark stamp in the stylesheet header
  - Post-build review gate (Playwright renders, measurements, Critique scores)
affects: []

actuals:
  tokens: 23000
  tasks: 2
  commits: 4
plan_head_before: 906eda6
plan_head_after: bd628a609ae5bf7306d457b98fa149d1a7d1913b

tech-stack:
  added: []
  patterns:
    - "One fixture builder for three suites: every page and stored state of the family is built once through the real tool and routes (real briefs) or seeded D1 rows (stored states only)"
    - "Byte-equality guards report the first differing offset in the assertion label while the comparison stays a boolean"
    - "A privacy scan runs before and after the hourly run, with a positive control (the digest of a live link is found)"

key-files:
  created:
    - apps/server/test/helpers/phase6-journey.ts
    - apps/server/test/phase6-guards.test.ts
    - apps/server/test/phase6-log-canary.test.ts
  modified:
    - apps/server/scripts/smoke.ts
    - apps/server/test/ui-pages.test.ts
    - apps/server/test/trust-confinement.test.ts
    - apps/server/public/assets/relay.css

key-decisions:
  - "The stylesheet header carries the UI-SPEC stamp verbatim once: it replaces the interim phase-6 line left by 06-05/06-06 (the acceptance count of « phase 6: no new token » is exactly 1); the four classes stay locked by PHASE6_CSS_CLASSES"
  - "The share page of the sender legitimately carries the sender's own display name in the WhatsApp and e-mail links; the confinement suite exempts exactly those two hrefs on the share pages and nothing else"
  - "The privacy scan's needles exclude any address that asked for a sign-in code (it then has an account and a pending sign-in code under it, by design, phase 2); the address typed by someone else on a link is a needle"

patterns-established:
  - "A guard that needs a service-wide state (the breaker) goes last in its file"

requirements-completed: [INV-01, INV-02, INV-03, INV-04]

coverage:
  - id: D1
    description: "The local smoke runs the two-sided journey over real HTTP: A's Claude invites a fresh .invalid address, the link page answers 200 and HEAD with the generic title, the invitee proves the mailbox through the dev mailbox, names the account and accepts, A confirms, the invitee downloads the brief with the SHA-256 of the canonical brief, A's share page shows the confirmed variant; only step names and timings are printed"
    requirement: INV-01
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (ok invite, landing, proof, claim, confirm, read-invite, share; SMOKE OK; SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every phase-6 page and state (42 rows) meets the page contract: security headers, exact CSP, lang, one h1, skip link, noindex, footer, no inline style or script, same-origin assets, shell, exact primary count, btn--danger only on P43, no outlined danger button, link-page headers and no description or card meta on /i/*, guarded pages redirect without a cookie"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#phase 6 pages"
        status: pass
    human_judgment: false
  - id: D3
    description: "Canaries of the sender's name, the invitees' names and every brief part stay inside .untrusted elements on 32 pages and in both e-mail variants; the pre-proof landing holds exactly the five facts; the decision and confirmation pages hold no brief text"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/trust-confinement.test.ts#phase 6: the names and the brief of an invitation stay inside the untrusted boxes"
        status: pass
    human_judgment: false
  - id: D4
    description: "Guards: ten scanner GETs and HEADs of the seven routes write nothing; the uniformity pairs (proof request, backup code, neutral page, share and guide 404, existing account against unknown address, report against refusal on four surfaces, suspension against breaker on the tool, the /contacts helper and the /confirmer row); wording; button order and colours; one winner for seven double-submit rounds; class set, stamp and icon set; no address, token, code or brief text at rest before and after the hourly run"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/phase6-guards.test.ts (24 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "No log line of the whole journey carries an address, token, code, name, id or brief text; every line is JSON, an event of the enum, and a route of ROUTE_TEMPLATES"
    requirement: INV-04
    verification:
      - kind: integration
        ref: "apps/server/test/phase6-log-canary.test.ts#never carry an address, a token, a code, a name, an id or a brief"
        status: pass
    human_judgment: false
  - id: D6
    description: "The post-build review gate: Playwright renders of 26 pages and states at 375 and 1280 px in light and dark (112 renders), measured for overflow, headings, names, contrast and target size; Critique scores at least 7 on every dimension but Innovation on P33, P35, P44 and P43"
    requirement: INV-01
    verification:
      - kind: manual_procedural
        ref: "Revue après construction (this file)"
        status: pass
    human_judgment: true
    rationale: "Scores are the executor's reading of rendered pages; real devices, screen readers, forced colours and the live Claude surfaces are the owner's checks (WINDOWS 27 and 28)"

duration: 16min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 12: Closure Summary

**The two-sided invitation journey runs over real HTTP in the local smoke, 42 phase-6 pages and states are held to the page contract and the confinement rules, the guards and the log canary prove uniformity, wording, one-winner double submits and nothing sensitive at rest or in logs, and the review gate passes with no product change.**

## Performance

- **Duration:** 16 min (2026-12-01T23:07Z to 23:23Z), 4 task commits
- **Tasks:** 2 (both autonomous; the human check is recorded as owner-pending, not waited on)
- **Files modified:** 7 (3 created, 4 modified)
- **Tests:** 2266 -> 2298 vitest (+32) and 43 node tests, all passing; `tsc` and Biome clean; `check-invitation-config.ts` prints « invitation config OK (flag false) »

## Accomplishments

- **Smoke (Task 1).** Seven steps between `unblock` and `revoke`, local mode only (public mode unchanged): `invite` (A's Claude calls `send_message` with an unknown `.invalid` address and a fixed brief; the answer starts « Invitation créée. », carries a link and a backup code; A's `/contacts` lists the invitation), `landing` (GET 200 with the title « Un message vous attend — HopBrief », HEAD same status and empty body), `proof` (code request on the link, code read from the dev mailbox, `/connexion/code`, `/bienvenue`), `claim` (decision page without the brief, POST accepter, 303 to `/premiers-pas/<id>`), `confirm` (A takes « Examiner la demande », POSTs confirmer, 303 `?msg=invitation-confirmee`), `read-invite` (guide « Votre message est prêt », `original.md` SHA-256 equal to the canonical brief the smoke computes with the shared package), `share` (« Invitation acceptée »). Only names and timings are printed. First run passed; the run took 12 s.
- **Page contract (Task 2).** `PHASE6_CASES` in `ui-pages.test.ts`: 42 rows (landing signed out and with another address, P34, P35, P35-X, own invitation, neutral page for four causes, closed page 503, P37 and P38 before and after proof, P38 error, P39 and its error, P40, P36 W1 W2 R1 R2 E and 404, P42 in nine variants and 404, P43, P44, and the deltas `/contacts`, `/envois`, `/envois/:id`, `/securite`, `/connexion?next=/i/...`). Exact primary counts are asserted per page (landing, code entry, decision, W1, R1, refuse, report, backup code, P44: one; the connected and ended guides, share pages, outcome, closed, neutral, own and blocked pages: none); exactly one `btn--danger`, on P43 only; no outlined danger button; the link-page headers (`X-Robots-Tag: noindex`) and no description or card meta on `/i/*`; six guarded pages redirect to `/connexion` without a cookie, with the path when it is allow-listed.
- **Confinement.** The sender's name and the invitees' chosen names and every part of the brief appear on 32 pages only inside `.untrusted` elements (outside text, title, headings, aria attributes, buttons, links, tags, alerts, status regions and the nav are searched), never in a link or image inside a box; the landing holds exactly the five facts and the one inline box; the decision page and P44 hold no brief text and P44 names the invitee only in a box next to the full verified address; neither e-mail variant carries a name or a word of the brief.
- **Guards.** Gate 4 (14 routes x GET and HEAD x ten visits with four scanner User-Agents leave every table byte-identical), gate 5 (pairs listed in D4), gate 6 (« Vous avez retiré » only for the retired state, « Vous n'avez pas confirmé » only for the sender's refusal, none of `/signal|suspen|opposition|bloqu/i` on the share pages, retire, P44, the `/contacts` section and five tool texts), gate 14 (P35, P37, P38, P44 and P43 order; the refusal never red; danger nowhere else), seven double-submit rounds (accept, refuse, report, retire, confirm, sender refusal, proof request), the class set equal to `PHASE6_CSS_CLASSES`, the exact stamp once, the 13 icon names, and the privacy scan (every column of every table, about 40 needles: never-proven addresses, the address typed by someone else, link tokens, backup codes in both shapes, the brief canary), run before and after the hourly run a month on with a positive control.
- **Logs.** One journey covers create, replay, another brief while pending, invalid and own address, the link page (GET, HEAD, refuse and report pages), backup code, proof requests, claim, share page, confirmation page, confirmation, guide, refusal (twice), report, retire, sender refusal, a cap, a held send and its confirmation, and the hourly run: no address, token, code, name, id or brief in any line; every line parses against `LogEventSchema`; the events `invitation_create`, `invitation_step`, `invitation_maintenance`, `tool_outcome`, `http_request` and six phase-6 routes all appear.

## Task Commits

1. **Task 1: smoke steps** - `8406368` (feat)
2. **Task 2: page contract, confinement, world builder** - `81c96ba` (test)
3. **Task 2: guards, log canary, stylesheet stamp** - `fe945ee` (test)
4. **Task 2: world builder options for the review** - `bd628a6` (test)

**Plan metadata:** the docs commit that carries this SUMMARY, WINDOWS.md and the state files.

## Files Created/Modified

- `apps/server/scripts/smoke.ts` - seven phase-6 steps (local mode)
- `apps/server/test/helpers/phase6-journey.ts` - new: the shared phase-6 world (sender with a Claude, pending, proven, claimed with and without a Claude, confirmed with and without a Claude, blocked invitee, seven stored states, an ended claim, a stranger)
- `apps/server/test/ui-pages.test.ts` - `PHASE6_CASES` and three sweeps
- `apps/server/test/trust-confinement.test.ts` - phase-6 confinement block
- `apps/server/test/phase6-guards.test.ts` - new
- `apps/server/test/phase6-log-canary.test.ts` - new
- `apps/server/public/assets/relay.css` - header comment only: the UI-SPEC phase-6 stamp

## Decisions Made

See the frontmatter. No product change: no sweep, guard or review finding is a defect of this phase.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] A shared fixture file beyond the file list**
- **Found during:** Task 2
- **Issue:** the page, confinement and guard suites need the same large state; three copies would drift.
- **Fix:** `apps/server/test/helpers/phase6-journey.ts` (test-only, nothing in `src/` imports it), the practice of 05-09.
- **Commit:** `81c96ba`, `bd628a6`

**2. [Rule 1 - Bug] Stylesheet stamp replaced, not appended**
- **Found during:** Task 2
- **Issue:** the header already had an interim line « phase 6: no new token · classes added: … » (06-05, 06-06); appending the UI-SPEC stamp would make the acceptance count of « phase 6: no new token » 2 instead of 1.
- **Fix:** the interim line is replaced by the UI-SPEC stamp verbatim (comment only, no rule change). The class names stay locked by `PHASE6_CSS_CLASSES`.
- **Files modified:** `apps/server/public/assets/relay.css`
- **Commit:** `fe945ee`

**Total deviations:** 2 (1 blocking, 1 bug in a comment). **Impact:** none on behaviour.

## Issues Encountered

None. Test-side findings fixed in the tests themselves (not product defects): the share page legitimately carries the sender's own name in its WhatsApp and e-mail links; the address field's placeholder is a format example; a person who asks for a code at the invited address has an account and a pending sign-in code, so such addresses are not privacy needles.

## Revue après construction

Method: the in-process app with data built through the real tool and routes (the world builder, plain names: « Sylvie Martin », « Camille Durand » style), 26 pages and states rendered to HTML, posted to a local receiver, then 112 renders through Playwright (Chromium, `chromium.launch()` with no option, deviceScaleFactor 1) at 375 and 1280 px, light and dark, with `/assets` served from `public/` (fonts and stylesheet), measured in the page and screenshotted, into the session scratch directory (not committed). Screenshots viewed: P33 (375 light, 1280 dark), P35 (375 light), P44 (375 light), P43 (375 dark), P42 pending (375 light), P38 with error (375 light), P36 R1 (375 light). The other pages are scored from the measurements, the DOM and the same components; they were not all looked at one by one.

### Critique scores (Philosophy / Hierarchy / Detail / Functionality / Innovation)

| Page | Phil. | Hier. | Detail | Func. | Innov. | Gate |
|------|-------|-------|--------|-------|--------|------|
| **P33** landing, signed out and other-address session | 8 | 8 | 7 | 8 | 5 | at least 7 met (Innovation excepted) |
| **P35** decision after proof | 8 | 8 | 7 | 8 | 5 | met |
| **P44** sender's confirmation, invitation variant | 8 | 8 | 7 | 8 | 5 | met |
| **P43** retire confirmation | 8 | 8 | 7 | 8 | 5 | met |
| P34 code entry | 8 | 7 | 7 | 7 | 5 | at least 6 met |
| P35-X blocked invitee | 8 | 7 | 7 | 7 | 5 | met |
| P36 W1, W2, R1, R2, E | 7 | 7 | 6 | 7 | 5 | met |
| P37 refuse (pre-proof, proven) | 8 | 8 | 7 | 8 | 5 | met |
| P38 report (pre-proof, proven, error) | 8 | 7 | 7 | 8 | 5 | met |
| P39 backup code, P40 outcome, neutral page, own invitation | 7 | 7 | 7 | 7 | 5 | met |
| P42 pending | 8 | 7 | 6 | 7 | 5 | met |
| P42 claimed, confirmed, revoked, expired | 8 | 7 | 7 | 7 | 5 | met |

No page needed a fix, so there is no before/after.

Evidence (short): one direction held with phases 2 to 5 (one wordmark, accent only on the single primary, the teal button on P33, P35, P44 and P38, none on P43 and P42). P33 states what the service is in one sentence, then a bordered fact list with the sender's name in an inline labelled box, then one primary and a secondary Google path, then refuse and report as equal-size secondaries at the bottom (side by side at 1280). P35 and P44 restate the verified address at heading size, list consequences before the buttons, bold the verification sentence, and put the safe action first at equal size (« Refuser l'invitation » before « Accepter l'invitation », « Refuser cette demande » before « Confirmer ce contact »). P43 puts « Garder l'invitation » (outlined) before the one solid danger button, which stays legible in dark (salmon fill, dark ink). P38 shows the error summary and the group error with red-bordered choice rows, the native radios aligned on the first text line. The Detail 6 to 7 comes from items that are style only (below). Innovation 5 is appropriate conservatism on trust pages.

### Measured (112 renders)

- Horizontal overflow or clipped element: none, any page, width or theme. `lang="fr"`, exactly one h1 on every page.
- Contrast: worst text pair 6.04:1 (4.5:1 required), 0 failures, light and dark.
- Names and labels: 0 controls without an accessible name.
- Target size: every button, choice row and input at least 44 px tall (48 px by token).
- Button order in the DOM, read from the renders: P35 refuse then accept; P37 and P38 back link then submit; P44 refuse then confirm; P43 keep then retire; P36 W1 the one primary in step 2.
- Forced colours and VoiceOver or TalkBack: not measurable here (Playwright's forced-colors emulation proves nothing, as noted in WINDOWS 19): owner check.

### Hallmark slop-test gates checked

5, 6, 8, 11 to 16, 24 to 29, 36, 38, 41 to 50, 53, 56 to 59, 61 to 63, 66: pass. Greps on `relay.css`: no `transition: all`, no `background-clip: text`, no overshoot easing, no zero-chroma neutral (every oklch has chroma), `overflow-x: clip` on `html` and `body`, one reduced-motion block, `:focus-visible` rules present, colour literals only in the token blocks, no pixel literal or `calc()` in the `.choice*` rules; the phase adds four classes, no token, no icon and no inline style (tests); measurements cover 36, 38, 43, 46 to 50, 59, 61 to 63; no invented figure (56: sizes and dates come from runtime values), no re-drawn chrome (57), no eyebrow beside a heading (66), no centred hero (53).

### Accessibility findings (WCAG 2.1 AA)

- Contrast, reflow (375 and 1280 px; 320 and 200 % zoom left to the owner), structure (one h1, fieldset and legend on the reasons, `dl` facts, real lists), names and labels, equal-size decision pairs, safe option first in DOM order, flashes and errors as status or alert regions: 0 failures found.
- Not covered here, needs a person on a device: VoiceOver or TalkBack on P33, P35, P38, P44 (announcement of the framed name and the reasons legend), 200 % zoom and 320 px on a real device, forced colours and grayscale on choice rows, inline untrusted names and P43, throttled double submit on every POST, the WhatsApp in-app browser and the code read from a mail app on the same phone, preview cards (WINDOWS 27 and 28).

### Keep / Fix / Quick-wins

- **Keep:** the shared decision pattern on P35, P37, P38, P43 and P44 (restated target, consequences, safe button first at equal size); the five-fact landing with the name in an inline box; the one solid red button on P43 only; the uniform P34 and neutral pages; the labelled boxes for every third-party name.
- **Fix:** none (no defect of this phase).
- **Quick-wins (style only, for the phase-7 restyle):** add space between the caption « Ce que nous pouvons vous montrer pour l'instant » and the first fact of the P33 card (it reads as part of the first term); the caption under the masked address on P42 inherits the bold of its `dd`; the long P36 R1 page repeats « Lire le message ici » inside a collapsed detail; the nav wraps to three rows at 375 px on the app-shell pages (known since phase 5).

## À vérifier par le porteur

Recorded as owner-pending, not waited on (WINDOWS 27 and 28).

**Now, in local** (`pnpm --filter @relay/server run dev`, invitations opened by `.dev.vars`, two browsers: yours and a private window for the invitee, Claude Code on A's account):

1. From A's Claude Code: « envoie ce brief à prenom@exemple.invalid ». Claude returns the link, the backup code and the proposed text; no e-mail goes to that address (dev mailbox). « Contacts » > « Invitations avec un message » > « Transmettre l'invitation »: link, WhatsApp and e-mail buttons, code; the proposed text holds only the hint.
2. Private window: open the link (only the chosen name in its box, « Un brief, en texte », size, dates); ask a code with a wrong then the right address (same page); enter the code, give a name, then « Accepter l'invitation » (placed after « Refuser l'invitation ») to « Encore une étape, côté expéditeur ».
3. Account A: the e-mail « … a accepté votre invitation », the confirmation page with the verified address in full, « Refuser cette demande » before « Confirmer ce contact »; confirm; the invitee receives the e-mail, sees « Votre message est prêt », « Lire le message ici » shows the brief; « lis mes messages HopBrief » in a Claude linked to the invitee's account reads it.
4. Refusal, report, retire: a second invitation refused without an account, a third reported, a fourth retired by A; A sees « Refusée » for the first two, never « signalée ».
5. Manual list on P33, P35, P38, P43 and P44: widths 320, 375, 414 and 768 px; 200 % zoom; keyboard only; VoiceOver or TalkBack (button order, framed name announced, reasons legend); dark theme; forced-colors (choice rows, framed names, the red button of P43); throttled network with a double click on every button (one effect).

**After the deploy (plan 01-07) and the legal review** (prerequisites to open invitations in production): fill `LEGAL_RESPONSABLE` and `LEGAL_CONTACT_RGPD`, have the notice of the link page and `/securite#invitations` reviewed, apply remote migrations 0013 and 0014 before the code, and only then set `INVITATIONS_ENABLED` to « true »; link sent by WhatsApp and opened in WhatsApp's in-app browser, code read from the Mail app on the same phone; link preview in WhatsApp and iMessage (generic title, no image); wording « emplacement gratuit déjà pris » and « membre non propriétaire d'une organisation » on real accounts; both e-mail variants opened on a phone; install from `/premiers-pas` on a phone and a computer.

## Known Stubs

None.

## Threat Flags

None: this plan adds tests, a smoke step and a comment. Production values are untouched (`INVITATIONS_ENABLED` "false", `LEGAL_*` empty; the check script prints « invitation config OK (flag false) »); `.dev.vars` (gitignored) is unchanged.

## Requirements traceability

| Requirement | Code criteria | Status |
|-------------|---------------|--------|
| INV-01 | the smoke journey, share page, history and the sender-side guards | complete |
| INV-02 | link page and decision page under the page contract, confinement, uniformity | complete |
| INV-03 | guide, confirmation, double-submit rounds, privacy scan | complete |
| INV-04 | caps, breaker and suspension read alike, log canary | complete |

## Deploy checklist for the orchestrator (phase 6)

Production is live at https://app.hopbrief.com. Nothing below was run by this plan.

- Remote migrations 0013 and 0014 before the code; hourly cron unchanged (`maintainInvitations` runs inside `runEgressMaintenance`).
- `INVITATION_SECRET` set with `wrangler secret put` before the flag is opened; `INVITATIONS_ENABLED` stays "false" and `LEGAL_*` empty until the legal review.
- Public smoke on the deployed host (`node apps/server/scripts/smoke.ts --public <base>`): the invitation steps are local mode only.

## Self-Check: PASSED

- Created files exist: `phase6-journey.ts`, `phase6-guards.test.ts`, `phase6-log-canary.test.ts`.
- Commits exist: `8406368`, `81c96ba`, `fe945ee`, `bd628a6`.
- `pnpm --filter @relay/server run test`: 100 files, 2298 tests passed, node tests 43 passed; `pnpm -r run typecheck` and `pnpm exec biome check .` clean; smoke prints SMOKE OK and SMOKE PUBLIC OK; `check-invitation-config.ts` prints « invitation config OK (flag false) ».
