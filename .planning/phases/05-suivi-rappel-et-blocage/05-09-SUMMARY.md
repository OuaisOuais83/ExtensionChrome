---
phase: 05-suivi-rappel-et-blocage
plan: 09
subsystem: closure-tests-and-review
tags: [smoke, page-contract, trust-confinement, log-canary, read-gate, review-gate, closure]

requires:
  - phase: 05-suivi-rappel-et-blocage
    provides: 05-01..05-08 (sender pages, recall, list_sent, contact end and block, hourly erasure, nav and public promise)
provides:
  - Local smoke steps sent, envois, recall, resend, block, unblock over real HTTP (Claude-style client plus browser sessions)
  - Page-contract sweep of 43 phase-5 pages and states, redirect sweep, focus/primary/danger rules
  - Confinement sweep of Claude-written sent text and contact names (six brief-part canaries, display-name canary)
  - phase5-guards: no write on GET, uniform 404s, read_taint and pending_send untouched by every phase-5 action, class and icon sets
  - phase5-log-canary: content-free logs over every phase-5 journey
  - Hallmark stamp of phase 5 in relay.css; post-build review gate recorded below
affects: [phase-6, phase-7]

actuals:
  tokens: 19000
  tasks: 2
  commits: 3
plan_head_before: 9d01d1b7f307e38ce429bf44fe1f5b03161e035f
plan_head_after: 6c41896bf7c5c07e2ebc2fc4045d4719890c4460

tech-stack:
  added: []
  patterns:
    - "One phase-5 fixture (buildPhase5Journey) shared by the page, confinement and guard suites; built through the real routes and tools"
    - "Smoke steps print step names and timings only"

key-files:
  created:
    - apps/server/test/phase5-guards.test.ts
    - apps/server/test/phase5-log-canary.test.ts
    - apps/server/test/helpers/phase5-journey.ts
  modified:
    - apps/server/scripts/smoke.ts
    - apps/server/test/ui-pages.test.ts
    - apps/server/test/trust-confinement.test.ts
    - apps/server/public/assets/relay.css

key-decisions:
  - "No product file changed: every sweep and the review gate passed against the code of 05-01..05-08"
  - "SEND-04 « lu » is delivered as « Transmis à Claude » (UI-SPEC D38) on /envois, /envois/:id and in list_sent, because the server only knows the text was handed to the recipient's Claude"
  - "The plan wording « btn--primary only on the /envois empty state » is applied to the pages phase 5 builds; the inherited status page (404 pages, blocked-invitation state) keeps its single primary action, as in phases 2-3"

requirements-completed: [CONT-02, SEND-04, RECV-07]

coverage:
  - id: D1
    description: "Phase-5 journey over real HTTP: list_sent reports a message, /envois lists it, a fresh brief is recalled on the web and B's Claude gets the uniform not-found, the same brief resent leaves as a new message, a block refuses the next send like an unknown name, an unblock succeeds"
    requirement: SEND-04
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (ok sent, envois, recall, resend, block, unblock; SMOKE OK; SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every phase-5 page and state under the page contract, focus shell, primary and danger rules, sign-in redirects with allow-listed paths"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#phase 5 pages"
        status: pass
    human_judgment: false
  - id: D3
    description: "Claude-written sent text and contact names stay inside .untrusted; blocked-contact page and row render no display name"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/trust-confinement.test.ts#phase 5"
        status: pass
    human_judgment: false
  - id: D4
    description: "GETs write nothing, wrong ids give one 404, no recall, delete, block, unblock, list_sent, hourly run or e-mail retry touches read_taint or pending_send"
    requirement: RECV-07
    verification:
      - kind: integration
        ref: "apps/server/test/phase5-guards.test.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "No log line of any phase-5 journey carries a canary or an id; every line is an enum event with a route template"
    verification:
      - kind: integration
        ref: "apps/server/test/phase5-log-canary.test.ts"
        status: pass
    human_judgment: false
  - id: D6
    description: "Post-build review gate: slop gates, accessibility measurements, Critique scores at or above the thresholds"
    verification:
      - kind: automated_ui
        ref: "Playwright review of 28 pages x 8 renders (see Revue après construction)"
        status: pass
    human_judgment: true
    rationale: "Scores are the executor's reading of rendered pages; real devices, screen readers, forced colours and the live Claude surfaces remain the owner's end-of-phase checks (WINDOWS 20-22)"

duration: 18min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 09: Closure Summary

**The local smoke runs the whole phase-5 journey over real HTTP (report, list, recall, resend, block, unblock), 43 phase-5 pages and states are held to the page contract, Claude-written text and names stay inside their boxes, no phase-5 action touches the read gate or held sends, logs stay content-free, and the review gate passes with no product change.**

## Performance

- **Duration:** 18 min (2026-12-01T18:29Z to 18:47Z)
- **Tasks:** 2 (both autonomous; the human check is recorded as pending owner checks, not waited on)
- **Files modified:** 7 (3 created, 4 modified)
- **Tests:** 1890 -> 1907 vitest (+17) and 43 node tests, all passing; `tsc` and Biome clean; fixtures check ok

## Accomplishments

- **Smoke (Task 1).** Six steps after the phase-04.1 steps, local mode only: `sent` (A's Claude calls `list_sent`, the phase-3 message is on a line with « État : » and no title), `envois` (A's browser `/envois` links to `/envois/<id>`), `recall` (fresh brief, GET then same-origin POST of `/rappeler`, 303 to `?msg=rappele`, then B's Claude `open_message` gets the uniform not-found text), `resend` (same brief again, status sent, new id), `block` (B blocks A from « Gérer le contact », 303 to `?msg=contact-bloque`, A's next send is refused as an unknown name), `unblock` (303 to `?msg=contact-debloque`). It prints step names and timings only. First run: all ok, `SMOKE OK`, `SMOKE PUBLIC OK`.
- **Page contract (Task 2).** `ui-pages.test.ts` gains `PHASE5_CASES` (43 rows: `/envois` in six variants, `/envois/:id` in six states plus two flashes, 404, recipient 404 and 500, the recall confirmation in two states, `/contacts` with its three flashes, `/contacts/:id` active, blocked and 404, the two confirmations, four cross-origin 403s, the blocked-invitation state, `/messages` and its P15 variants, `/appareils`). Focus shell only on P24, P26, P27, the blocked invitation and the decision page; `btn--primary` count 1 only on the `/envois` empty state without a contact; exactly one solid `btn--danger` on P24, P26, P27 and none elsewhere; no `btn--danger-outline` outside `/appareils` (phase-2 scope); every guarded GET without a cookie answers 302 to `/connexion?next=` with an allow-listed path.
- **Confinement.** Six distinct brief-part canaries and a display-name canary appear on `/envois/:id` only inside `.untrusted` elements (positive control: the splitter finds all seven inside), never on `/envois`, in `<title>`, our headings, `aria-label`, flashes or the nav, never in an erased state or the 500; no `<a>`, `<img>`, `<script>` in a box; the blocked contact page, its row and the blocked-invitation page render no display name; recipient pages that show no text carry none of it.
- **Guards.** Ten GETs of every sender and contact page, in every state and for the recipient, a stranger and a visitor, leave every table of the schema identical; the 404s of `/envois/:id` (stranger, recipient, unknown, malformed) and `/contacts/:id` (removed, unknown, foreign, malformed) are byte-identical after the viewer's own facts are removed; a tainted reader with a held send sees `read_taint` and `pending_send` identical after a recall, a delete, a block, an unblock, `list_sent` (both accounts), the hourly run and the e-mail retry (and `read_taint` after a run a month on); the stylesheet class set equals `PHASE3_CSS_CLASSES`, the header carries the stamp, the Icon set is the phase-4 set plus `undo-2` and `ban`.
- **Logs.** One journey covers send, `list_sent`, sender pages, recall (recalled, already closed, cross-origin, unknown, too late), resend, delete (twice), block, blocked link, silenced claim, unblock (twice), e-mail retry and the hourly run a month on: no body, title, name, local part, message, contact or invitation id, link token or e-mail in any line; every line parses against `LogEventSchema`; the events and the five phase-5 routes and five recall outcomes all appear.

## Task Commits

1. **Task 1: smoke steps** - `f2bc4d3` (feat)
2. **Task 2: sweeps** - `9d78275` (test: pages, confinement, guards, log canary, shared fixture)
3. **Task 2: stylesheet stamp** - `6c41896` (chore, header comment only)

**Plan metadata:** the docs commit that carries this SUMMARY, WINDOWS.md and the state files.

## Files Created/Modified

- `apps/server/scripts/smoke.ts` - six phase-5 steps (local mode)
- `apps/server/test/ui-pages.test.ts` - `PHASE5_CASES`, contract, rules and redirect sweeps
- `apps/server/test/trust-confinement.test.ts` - phase-5 confinement block
- `apps/server/test/phase5-guards.test.ts` - new
- `apps/server/test/phase5-log-canary.test.ts` - new
- `apps/server/test/helpers/phase5-journey.ts` - new: the shared phase-5 fixture, `browse` (with `Accept: text/html`) and `allTables`
- `apps/server/public/assets/relay.css` - Hallmark stamp in the header comment, no rule change

## Decisions Made

- No product change: nothing the sweeps or the review found is a defect of this phase.
- The fixture is one shared builder (a sender with six states and a corrupted message, a tainted reader with a held send, a stranger, people with no contact, a 51-message sender, a blocked person with the link they made, a silenced claim, a deleted contact) so the three suites test the same state.
- A signed-in recipient's navigation can carry « Envois en attente (n) » (a fact of the viewer, not of the page); the byte comparison of 404 pages removes that item and the `next` hidden field (present only for an id of the right shape), as the earlier page suites do for the viewer's e-mail.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] A shared fixture file beyond the file list**
- **Found during:** Task 2
- **Issue:** the page, confinement and guard suites need the same large state; duplicating it three times would drift.
- **Fix:** `apps/server/test/helpers/phase5-journey.ts` (test-only, nothing in `src/` imports it), the same practice as 05-01's `helpers/phase5.ts`.
- **Commit:** 9d78275

**2. [Rule 1 - Test assumption] Inherited status pages and `/appareils` in the primary and danger rules**
- **Found during:** Task 2 (first sweep run)
- **Issue:** the plan sentence « btn--primary only on the /envois empty state » and « no outlined danger button on any phase-5 page » met three inherited facts: the 404 pages and the blocked-invitation state are the phase-2 status page whose single action « Changer de compte » / « Voir mes contacts » is its primary button (UI-SPEC P29 asks for that action and no accept button); `/appareils` keeps its phase-2 outlined danger rows (UI-SPEC D46: the scope stays).
- **Fix:** the rule is asserted on every page phase 5 builds (primary count 0 except the `/envois` empty state, exactly one solid danger on the three confirmations, none elsewhere); status pages assert at most one primary; `/appareils` is exempt from the danger rows and tested for its new line elsewhere (05-08).
- **Commit:** 9d78275

**Total deviations:** 2 (1 blocking addition, 1 test assumption). **Impact:** none on scope; no product file touched.

## Revue après construction

Method: `pnpm --filter @relay/server run dev` started in the background (stopped afterwards), five accounts created through the real sign-in (dev mailbox), contacts through the real invitation flow, six sent messages through the real `send_message` tool (refused, accepted, recalled, expired by a local D1 update, delivered, handed to Claude by a real `open_message`), a held send of the tainted reader, a block of a contact whose link was made before. 28 pages x light and dark x 320, 375, 414 and 768 px = 224 renders through Playwright (Chromium, `chromium.launch()` with no option, deviceScaleFactor 1) against the live dev server, measured in the page; screenshots at 320 and 768 px, plus forced-colours, reduced-motion and dark forced-colours renders and the keyboard tab order of the three confirmation pages; review copies with `relay.css` inlined written to a new directory of the session scratch directory (not committed). Screenshots viewed: P24 delivered (light, forced colours), P27, `/envois/:id` delivered, `/envois` populated at 320 px, `/contacts` with the blocked section (dark), P15-D recalled.

### Critique scores (Philosophy / Hierarchy / Detail / Functionality / Innovation)

| Page | Phil. | Hier. | Detail | Func. | Innov. | Gate |
|------|-------|-------|--------|-------|--------|------|
| P24 `/envois/:id/rappeler` (delivered and accepted) | 8 | 8 | 7 | 8 | 5 | at least 7 met (Innovation excepted) |
| P26 `/contacts/:id/supprimer` | 8 | 8 | 7 | 8 | 5 | met |
| P27 `/contacts/:id/bloquer` | 8 | 7 | 7 | 8 | 5 | met |
| `/envois/:id` (delivered, accepted, transmitted; recallable, read) | 8 | 8 | 7 | 8 | 6 | met |
| `/envois/:id` refused, recalled, expired, flashes | 8 | 7 | 6 | 7 | 5 | at least 6 met |
| `/envois` populated (six states), 51 rows, held-sends line | 8 | 8 | 7 | 7 | 5 | met |
| `/envois` empty without contact (one primary) and with contact | 8 | 7 | 7 | 7 | 5 | met |
| `/contacts` with « Gérer le contact », « Contacts bloqués », flashes | 8 | 7 | 7 | 7 | 5 | met |
| `/contacts/:id` active and blocked | 8 | 8 | 7 | 7 | 5 | met |
| Blocked-invitation state, 404 pages (envois, contacts) | 8 | 7 | 6 | 7 | 5 | met (Innovation alone is low) |
| `/messages` (« Rappelé », « Expiré »), P15-A transparency, P15-B lines, P15-D recalled and expired | 8 | 7 | 6 | 7 | 5 | met |

Evidence (short): one direction held with phases 2-4: one wordmark, accent used only for the `/envois` empty-state link, the three confirmation pages carry the one solid red button as their emphasised action under the same order (target card, consequence list, bold verification line, « Garder … » then the red button, equal size 288x48 at 320 px, safe option first in DOM and tab order). Status is icon + word + colour with a legend in a `Details`. Claude-written text sits in the labelled self-claude box, the contact's chosen name in an inline labelled box, the blocked contact shows only the verified e-mail. Functionality: no horizontal scroll or clipped element at any width, one h1, heading order valid, every control named. The Detail 6-7 comes from style items already known (centred « Retour » link) and from a long e-mail breaking inside the word at 320 px. Innovation 5-6 is appropriate conservatism for destructive and tracking pages.

### Measured (224 renders)

- Horizontal overflow or clipped element: none, any page, width or theme. `lang="fr"`, one h1, one main on every page.
- Contrast: worst text pair 6.48:1 on 28 pages (4.5:1 required), 0 failures, light and dark.
- Names and labels: 0 controls without a name, 0 label pointing at a missing id; « Gérer le contact » and « Voir l'envoi » carry the e-mail for a screen reader.
- Buttons: P24 (both states), P26, P27 have exactly one `btn--danger`, no primary; safe link before the red button in DOM and tab order (tab stops: skip link, wordmark, « Garder … », « Rappeler/Supprimer/Bloquer … », footer link), focus outline solid 2 px on every stop; no phase-5 page carries `btn--danger-outline` (`/appareils` keeps its phase-2 rows).
- Nav at 320 px: 3 rows for a connected user, 4 rows with the « Envois en attente (n) » item (UI-SPEC expected 3 or fewer: measured, recorded as a style item; the 04-12 limit of four holds).
- The « wrapped clickable text » metric flags every 48 px target (padding is not counted in it): measurement artefact as in 04-12 and 04.1-07; the screenshots show one-line labels everywhere except the two-word nav items that wrap across rows by design.
- Forced colours: Playwright's emulation did not change the render (as noted in WINDOWS 19): it proves nothing; owner check.

### Hallmark slop-test gates checked

5, 6, 8, 11 to 16, 24 to 29, 36, 38, 41 to 50, 53, 56 to 59, 61 to 63, 66: pass. The stylesheet changed only in its header comment (greps: no `transition: all`, no `background-clip: text`, no colour literal outside tokens, no overshoot easing, no side stripe, `overflow-x: clip` on `html` and `body`, one reduced-motion block, `:focus-visible` rules present, no zero-chroma neutral); phase 5 adds no class, no token and no inline style; the measurements cover 36, 38, 43, 46 to 50, 59, 61 to 63; no invented figure (56: every date and the validity come from runtime values), no re-drawn chrome (57), no eyebrow beside a heading (66).

### Accessibility findings (WCAG 2.1 AA)

- Contrast, reflow (320 to 768 px), structure, names and labels, equal-size decision pair, safe option first, status messages after PRG: 0 failures.
- Not covered here, needs a person on a device: VoiceOver or TalkBack on P24, P26, P27, 200 % zoom on a real device, forced colours and grayscale, touch behaviour, throttled-network double submit, nav rows on a real phone (WINDOWS 20).

### Keep / Fix / Quick-wins

- **Keep:** the shared confirmation pattern (restated target, consequences, verification sentence, safe button first at equal size, red only on the irreversible click); the status legend; the labelled boxes for Claude-written text and names; the blocked contact shown by e-mail only.
- **Fix:** none (no defect of this phase).
- **Quick-wins (style-only, WINDOWS 20 for phase 7, Linear-inspired restyle):** left-align the « Retour aux envois » and « Retour aux messages » links; avoid the mid-word break of a long e-mail in the identity card at 320 px; group the eight consequences of P27 under two sub-headings; keep the JumpLinks row on one line; trim the nav to three rows with a held send.

## Requirements traceability

| Requirement | Code criteria | Status |
|-------------|---------------|--------|
| SEND-04 | `list_sent` and `/envois` report each message with its state; a fresh brief is recalled on the web while not handed to a Claude; the recalled message cannot be opened (smoke `recall`, 05-01 tracer); the « lu » of the requirement is the state « Transmis à Claude » (UI-SPEC D38), because the server only knows the text was handed to the recipient's Claude, not that a person read it | complete, with that mapping |
| CONT-02 | delete and block end a contact for both sides, a block refuses the next send like an unknown name, unblock works (smoke `block`, `unblock`; 05-05, 05-06 suites, indistinguishability tests) | complete |
| RECV-07 | messages are unreadable from their exact `expires_at` on every surface, erased within the hour, and the public promise states it (05-03, 05-07, 05-08); no phase-5 action touches the read gate (`phase5-guards`) | complete |

## Deploy checklist for the orchestrator (phase 5)

Production is live at https://app.hopbrief.com (phases 1-4 and 04.1; remote migrations 0001-0011; cron `17 * * * *` already in `wrangler.jsonc`; `SPIKE_TOOLS` is `"off"`). Nothing below was run by this plan.

1. **Remote migration first, before the new code:** `0012_lifecycle.sql` (`pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --remote`). It adds `contact.status_at` (nullable, existing rows read as `created_at`), `contact_invitation.silenced_at` and three indexes (`message_purge_idx`, `message_generation_idx`, `contact_invitation_state_idx`); nothing is rebuilt, no data is rewritten. The new Worker reads and writes these columns, so the order matters. Confirm 0001-0011 are already applied (the apply command lists only unapplied ones).
2. **Nothing else to configure:** no new secret, binding, variable, cron, queue or e-mail kind (D53: recall, expiry, delete and block send no e-mail); the existing hourly cron now also erases closed messages, aligns expired ones, expires unconfirmed requests and retries stuck notifications.
3. **Deploy** the Worker (`wrangler deploy`, orchestrator only).
4. **Post-deploy checks:**
   - `node apps/server/scripts/smoke.ts --public https://app.hopbrief.com` prints `SMOKE PUBLIC OK` (the six phase-5 steps need the dev mailbox and run locally only: `bash apps/server/scripts/smoke-local.sh`).
   - `tools/list` of the connector shows 8 production tools including `list_sent` and neither spike tool.
   - `/securite` shows the two new sections (« Durée de conservation et rappel », « Suivi des envois et contacts ») and the new statement wording.
   - Signed in: `/envois` answers 200, a visitor without a session is sent to `/connexion?next=%2Fenvois`.
   - After the next hour mark: a `purge` event in the Worker logs with integer counts only (no id, address or text).
5. **Owner checks, pending, none waited for** (WINDOWS 21 local, 22 production): the live-Claude row (« où en sont mes envois ? » on claude.ai web, Desktop and mobile, how the `/envois` link is relayed), recall and block from a phone, devices, screen readers and forced colours.

## Issues Encountered

- The review state builder first hit the per-recipient waiting cap (5 delivered messages): the messages are now decided between sends. A product behaviour, not a defect.
- Sign-in rate limit: sign-ins of the review waited out the documented window.
- `smoke-local.sh` ran once (first run green); it was not re-run after the test-only commits because no product or script file changed since.

## Known Stubs

None.

## Threat Flags

None. T-05-41 (log canary), T-05-42 (confinement sweep), T-05-43 (smoke prints step names and timings only) and T-05-44 (taint and held-send comparison over every action) are all covered by tests listed above.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 5 has all nine summaries; verification and the deploy follow the checklist above.
- Phase 7 (Linear-inspired restyle) starts from WINDOWS 14, 16 and 20.
- Phase 6 inherits UI-SPEC rule (d): every path that can create a contact or deliver a message consults the block row.

---
*Phase: 05-suivi-rappel-et-blocage*
*Completed: 2026-12-01*

## Self-Check: PASSED

- Files exist: `smoke.ts`, `phase5-guards.test.ts`, `phase5-log-canary.test.ts`, `helpers/phase5-journey.ts`, `relay.css` (stamp count 1, `[ -f ]` checked).
- Commits reachable from HEAD: `f2bc4d3`, `9d78275`, `6c41896`; `git rev-list --count` from the plan base is 3.
- Acceptance greps: `list_sent` 4, `/rappeler` 2, `/bloquer` 2 in `smoke.ts`; `/envois` in `ui-pages.test.ts` at least 1; `/contacts/` in `phase5-guards.test.ts` at least 1; `phase 5: no new token` 1 in `relay.css`.
- Verification: `vitest` 1907 passed, 43 node tests passed, `tsc` clean, Biome clean, fixtures check ok.
