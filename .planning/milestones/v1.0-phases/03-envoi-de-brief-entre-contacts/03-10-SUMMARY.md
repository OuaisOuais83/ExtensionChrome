---
phase: 03-envoi-de-brief-entre-contacts
plan: 10
subsystem: ui
tags: [confidentiality-wording, smoke, page-sweep, trust-confinement, review-gate, SEC-01, CONT-01, SEND-01, RECV-01, RECV-02, RECV-06]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: contacts by link (03-05 to 03-07), send_message and arrival e-mail (03-03 to 03-05), recipient decision and reading pages (03-08), Vault and no-plaintext canary (03-09)
provides:
  - "CONFIDENTIALITY_STATEMENT_FR in the phase-3 tense: present for encryption in transit and at rest, a key per message, no content in the logs, refusal to accept or read past the validity date; future only for the purge of expired content (phase 5)"
  - "/securite and /installer describe what phase 3 delivers (web sending and reading), and state the honest limit: the server holds the key that protects the per-message keys and decrypts only to show a message to its recipient"
  - "smoke.ts steps contacts, send, notify, read: two accounts become contacts by link, A's Claude sends via send_message, the arrival e-mail reaches the dev mailbox, B accepts and downloads original.md, SHA-256 equals the receipt"
  - "ui-pages.test.ts sweep over fifteen phase-3 page states (shell, primary-button count), original.md file headers, permission redirects with context sentences"
  - "trust-confinement.test.ts: D13 canary confinement (pages and three e-mails), D17 stylesheet rules, bidi/invisible characters of names, ten-GET no-side-effect snapshot, one-time ticket exception"
  - "helpers/phase3-journey.ts: one complete phase-3 state built through the real routes and the real tool"
affects: [phase-4-reading, phase-5-expiry-and-sender-page, deploy-01-07]

actuals:
  tokens: 52000
  tasks: 3
  commits: 8
plan_head_before: 00a3ee7f1caeb6c300aa959e6045ca0114f0fb56
plan_head_after: 208027d794c1303c06d5f848f8484a251cf4c1bc

tech-stack:
  added: []
  patterns:
    - "Page sweep rows carry shell and primary-button count; adding a page adds a row"
    - "HTML splitter that removes .untrusted elements and text areas, so a canary test proves where sender text may live, with positive controls"
    - "Stylesheet rule check by flattening relay.css and resolving custom properties, rather than computed styles in a Worker test"
    - "Smoke sign-in waits out one 429 window (three requests per minute per route) instead of failing"

key-files:
  created:
    - apps/server/test/trust-confinement.test.ts
    - apps/server/test/helpers/phase3-journey.ts
  modified:
    - packages/shared/src/confidentiality.ts
    - apps/server/src/pages/securite.tsx
    - apps/server/src/pages/installer.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/scripts/smoke.ts
    - apps/server/test/securite.test.ts
    - apps/server/test/installer.test.ts
    - apps/server/test/ui-pages.test.ts

key-decisions:
  - "The purge sentence stays in the future tense in the single constant; every other sentence is present tense and no sentence says deleted or end to end"
  - "smoke-local.sh is unchanged: 03-01 already appends missing .dev.vars keys (including VAULT_KEYRING) from the example"
  - "Names written by other people go through markInvisible everywhere they are shown (inline box and reading-box label), not only the brief text"
  - "Phase 3 is code-complete; its verification waits for the deployed-host checks listed below"

patterns-established:
  - "A review render with hostile data is part of the gate: it found a defect no existing test caught"

requirements-completed: [SEC-01, CONT-01, SEND-01, RECV-01, RECV-02, RECV-06]

coverage:
  - id: D1
    description: "The public promise and the service descriptions match what phase 3 delivers: present tense for delivered mechanisms, future only for the purge of expired content, the server's ability to decrypt stated, no deletion claim, no claim about Claude reading, no end-to-end wording"
    requirement: SEC-01
    verification:
      - kind: unit
        ref: "apps/server/test/securite.test.ts#states in the present tense what phase 3 delivers, and keeps only the purge in the future"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#states the honest limit: the server can decrypt a message and does so only to show it"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#makes no claim about Claude reading messages or about deletion"
        status: pass
      - kind: integration
        ref: "apps/server/test/installer.test.ts#states the title, the computed step count, the phase of service and the Free-plan notice"
        status: pass
    human_judgment: false
  - id: D2
    description: "The real local smoke walks the whole phase on a real HTTP stack: contacts by link, send from Claude, arrival e-mail, acceptance, download whose SHA-256 equals the receipt"
    requirement: SEND-01
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (ok contacts, ok send, ok notify, ok read, SMOKE OK then SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Every phase-3 page carries the phase-2 header set and head contract, uses the right shell, has at most one primary button (none on reading, link and refused pages); a visitor without a session is sent to /connexion?next= with an allow-listed path and its context sentence; no link signs anyone in"
    requirement: RECV-01
    verification:
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#holds every HTML page of the phase to the same contract"
        status: pass
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#are sent to /connexion?next= with an allow-listed path and its context sentence"
        status: pass
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#serves the downloaded file with the file header set, not as a page"
        status: pass
    human_judgment: false
  - id: D4
    description: "Text written by other people stays confined: a canary in the sender's name, title and every section appears only inside .untrusted elements and the copy field; none in titles, headings, labels, navigation, the three e-mails, or the decision page; no link or image inside a box; names show invisible and bidi characters as markers; the stylesheet keeps third-party text at weight 400, 1rem, ink"
    requirement: RECV-06
    verification:
      - kind: integration
        ref: "apps/server/test/trust-confinement.test.ts#holds on every page that can show a name or a brief, with the canary found inside the boxes"
        status: pass
      - kind: integration
        ref: "apps/server/test/trust-confinement.test.ts#keeps the canary out of the three e-mails of the journey"
        status: pass
      - kind: integration
        ref: "apps/server/test/trust-confinement.test.ts#become visible markers in every box that shows the name, never a raw character"
        status: pass
      - kind: unit
        ref: "apps/server/test/trust-confinement.test.ts#sets weight 400, body size and ink colour on each third-party selector"
        status: pass
    human_judgment: false
  - id: D5
    description: "GET never writes: ten GETs of the invitation, message and request pages leave every phase-3 table identical; the one-time link page shows the link once, shows the same page to a second GET and to another account, creates nothing on refresh and logs neither ticket nor link"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/trust-confinement.test.ts#leaves every table identical after ten GETs of the three decision pages"
        status: pass
      - kind: integration
        ref: "apps/server/test/trust-confinement.test.ts#documents the one exception: the link page shows the link once and creates nothing on refresh"
        status: pass
    human_judgment: false
  - id: D6
    description: "Post-build review gate on rendered pages at 320, 375, 414, 640 and 768 px, light, dark, forced colours, reduced motion: no horizontal overflow, no contrast failure, no two-line button, labelled controls, one h1, visible focus outline on every focusable element, five Critique dimensions at least 7 on the trust-critical pages"
    verification:
      - kind: other
        ref: "Playwright and Chromium audit of locally rendered pages (normal and hostile names), recorded under « Revue après construction »"
        status: pass
    human_judgment: true
    rationale: "Real devices, screen readers, real mail clients and the owner's judgement of the copy cannot be asserted in a session; they are the deferred checks below"
---

# Phase 3 Plan 10: Public promise, full smoke, page sweep and review gate Summary

**The public wording now says exactly what phase 3 delivers (present tense, the purge alone in the future, the server's ability to decrypt stated), one local command proves the whole journey on a real HTTP stack, every phase-3 page is under the phase-2 contract and the confinement rules, and the review gate found and fixed one real defect: a bidi override in a sender's display name reversed the name inside its own box.**

## Performance

- **Duration:** about 65 min
- **Completed:** 2026-11-30
- **Tasks:** 3 of 3
- **Files:** 2 created, 8 modified (plus the review tooling in the session scratch directory, not committed)
- **Suite:** 689 before, 707 passing after; typecheck, Biome and the fixtures check clean

## Accomplishments

- `CONFIDENTIALITY_STATEMENT_FR` is written once in `packages/shared/src/confidentiality.ts`: « est chiffré en transit et au repos », « ne peut plus être accepté ni lu », and « arrivera » for the destruction of expired content only. No « sera chiffré », « supprimé », « effacé » or end-to-end wording.
- `/securite` and `/installer` describe web sending and reading, state that the server holds the key that protects the per-message keys and decrypts only to show a message to its recipient, and list the stored metadata. Phase-4 and phase-5 deliveries are not claimed.
- `smoke.ts` (local mode) runs `contacts`, `send`, `notify`, `read` after the two protocol eras and before revocation. It prints step names and timings only. Sign-in waits out one rate-limit window instead of failing.
- The page sweep covers fifteen phase-3 page states with their shell and primary-button count, `original.md` file headers, and the sign-in redirects with context sentences. A mutation check (wrong shell, wrong button count) made the sweep fail as expected.
- `trust-confinement.test.ts` proves D13 and D17 and the no-side-effect rule, each with positive controls.

## Task Commits

1. **Task 1 RED** `680a512` test: promise and descriptions in the phase-3 tense
2. **Task 1 GREEN** `99fbc03` feat: constant, /securite and /installer wording
3. **Task 2** `71bfe6e` test: smoke walks contacts, send, notify, read
4. **Task 3** `fdeee6e` test: sweep, confinement, typography, no-side-effect GETs
5. **Review fix** `208027d` fix: markers for invisible and bidi characters in names

The measured range `plan_head_before..plan_head_after` holds 8 commits: these five plus three `docs(05)` commits made concurrently by the phase-5 planning agent on the same branch.

## Files Created/Modified

- `packages/shared/src/confidentiality.ts`, `apps/server/src/pages/securite.tsx`, `apps/server/src/pages/installer.tsx`: wording
- `apps/server/test/securite.test.ts`, `apps/server/test/installer.test.ts`: tense and honesty-phrase assertions
- `apps/server/scripts/smoke.ts`: four steps, generalised sign-in, mailbox polling
- `apps/server/test/ui-pages.test.ts`: sweep rows, file headers, redirects
- `apps/server/test/trust-confinement.test.ts`, `apps/server/test/helpers/phase3-journey.ts`: confinement suite and shared state builder
- `apps/server/src/ui/components.tsx`: names pass through `markInvisible`

## Decisions Made

- `smoke-local.sh` needed no change: 03-01 already completes missing `.dev.vars` keys.
- The review fix applies to every place a name is shown (one component change), not to the reading page only.
- The inbox shows no sender text before acceptance, so two messages from the same sender differ only by time and size; kept by design (trust rule), listed as a quick win.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Bidi and invisible characters in a sender's display name were shown raw**
- **Found during:** Task 3, review gate (hostile 80-character name rendered in Chromium)
- **Issue:** a U+202E in the display name reversed the name inside the inline box and the « Écrit par … » label. Marker conversion existed only for the brief text. Spoofing risk (T-03-61).
- **Fix:** `UntrustedInline` and the reading-box label pass the name through `markInvisible`; test covers decision, reading, landing, request and contacts pages (RED first, then GREEN).
- **Files modified:** `apps/server/src/ui/components.tsx`, `apps/server/test/trust-confinement.test.ts`
- **Commit:** `208027d`

**2. [Rule 3 - Blocking] Sign-in rate limit stopped a second smoke run within a minute**
- **Found during:** Task 2
- **Issue:** three sign-in requests per minute per route; the smoke now signs in two accounts.
- **Fix:** one wait-and-retry on 429 in the smoke sign-in. One full smoke run per minute is the new ceiling; a second run within the window waits about a minute.
- **Commit:** `71bfe6e`

**3. [Plan note] Task 2 `smoke-local.sh` edit skipped** as the plan allows (03-01 recorded it already completes keys). Also, the plan said « last line is SMOKE OK »: the script ends on `SMOKE PUBLIC OK` after `SMOKE OK`, as recorded since 03-01.

**4. [Plan note] Sweep count:** the plan's sweep gained fifteen page states (not a number fixed by the plan); the phase-2 count assertion became `13 + 15`.

**Total deviations:** 2 auto-fixed (1 Rule 2, 1 Rule 3), 2 plan notes. **Impact:** one security-relevant fix found only by rendering hostile data; no scope creep.

## Revue après construction

Method: `pnpm --filter @relay/server run dev` started locally, three accounts and every state created through the real routes and the real `send_message` tool (normal names and an 80-character hostile name with U+202E), HTML fetched, `relay.css` and fonts inlined into review copies in the session scratch directory (not committed), measured with Chromium (Playwright) at 320, 375, 414, 640 and 768 px, light and dark, plus forced colours and reduced motion at 375 px. The Critique rubric of the vendored skill (`.claude/skills/critique/SKILL.md`: five dimensions, evidence per score, no grade inflation) was applied by hand to the screenshots; no separate HTML report was produced. Server stopped afterwards.

### Critique scores (Philosophy / Hierarchy / Detail / Functionality / Innovation)

| Page | Phil. | Hier. | Detail | Func. | Innov. | Gate |
|------|-------|-------|--------|-------|--------|------|
| `/invitations/:token` (trust-critical) | 8 | 8 | 7 | 8 | 6 | at least 7 met (Innovation excepted) |
| `/contacts/demandes/:id` (trust-critical) | 8 | 8 | 7 | 8 | 6 | met |
| `/messages/:id` decision (trust-critical) | 8 | 8 | 7 | 8 | 6 | met |
| Reading page, Untrusted region (trust-critical) | 8 | 8 | 8 | 8 | 7 | met |
| Reading page, whole | 8 | 7 | 7 | 8 | 6 | at least 6 met |
| `/contacts` | 8 | 7 | 7 | 7 | 6 | met |
| One-time link page | 8 | 8 | 7 | 7 | 6 | met |
| « Déjà affiché » page | 8 | 8 | 7 | 7 | 5 | met (Innovation alone) |
| `/messages` | 8 | 7 | 7 | 6 | 5 | met (Innovation alone) |
| Refused page | 8 | 8 | 7 | 7 | 5 | met (Innovation alone) |

Evidence (short): one direction held across pages (one wordmark, one accent used for the single primary action, flat sunken boxes with a 1 px border, no card in a card). Hierarchy: the sender's verified e-mail leads the identity card, the name sits in a labelled box at body weight, the decision buttons stack Accepter above Refuser with a bold verification sentence above them. Functionality: no overflow from 320 px, every control labelled, one h1 per page, group name « Écrit par Camille Martin, contenu non vérifié » exposed on the reading box, focus outline present on every focusable element (11 to 18 tab stops per page). `/messages` scores 6 on Functionality because two messages from one sender look alike.

### Hallmark slop-test gates checked

5, 6, 8, 11 to 16, 24 to 29, 36, 38, 41 to 50, 53, 56 to 59, 61 to 63, 66: pass. Checked by grep over `relay.css` (no gradient text, no side stripe, no pure black or white literal, no `transition: all`, no overshoot easing on state changes, no animated geometry, no zero-chroma neutral, no off-scale spacing, no colour outside the token blocks, `overflow-x: clip` on `html` and `body`, every `1fr` track is `minmax(0, 1fr)`) and by measurement (no horizontal overflow 320 to 768 px, no two-line button once screen-reader-only text is excluded, input and button heights shared, no invented figure, no re-drawn chrome, no centred hero, no eyebrow beside a heading).

### Accessibility findings (WCAG 2.1 AA)

- Contrast: 0 failures over every text element, light and dark, all five widths.
- Reflow: 320 px (400 % zoom equivalent) and 640 px (200 %) without horizontal scroll.
- Structure: `lang="fr"`, one `main`, skip link, labelled navigation, no duplicate id, no unlabelled control, `aria-labelledby` targets exist.
- Forced colours: the Untrusted boxes keep a solid 1 px border; weights stay 400.
- Reduced motion: only colour transitions remain, the active-scale and chevron rotation are neutralised.
- Third-party text: computed weight 400, size 16 px, colour ink on `.untrusted-who`, `.untrusted-text`, `.copyfield`.
- Not covered here (needs a person on a device): VoiceOver or TalkBack reading order, touch behaviour, real mail clients.

### Keep / Fix / Quick-wins

- **Keep:** the metadata-only decision page, the labelled Untrusted box, the identical-fingerprint reading, the single primary action per page, the calm nav.
- **Fixed in this plan:** bidi and invisible characters of names (marker, commit `208027d`).
- **Quick-wins (listed in WINDOWS.md, not defects):** a long verified e-mail breaks mid-word at 320 px (a break opportunity after `@`); the nav « Se déconnecter » text sits 1 px right of the links; inbox rows from one sender differ only by time and size.

## Issues Encountered

None open. The reading box markers and the marker tests exist for the brief text since 03-08; names were the gap closed here.

## Known Stubs

None.

## Threat Flags

None new.

## User Setup Required

None new. The deploy-time checks of 03-USER-SETUP.md remain (below).

## Deferred checks (owner, real device or real Claude account)

Recorded in the broken-windows ledger (`.planning/WINDOWS.md`); none is a pause.

Locally, with `pnpm --filter @relay/server run dev` (the automated parts above cover the HTTP behaviour; these need a person):

1. Two real browser windows (normal and private): A creates a link, copies it, a refresh says « Ce lien a déjà été affiché »; B opens the link, signs in, accepts; A receives the e-mail in the dev mailbox, confirms; each lists the other.
2. Claude Code connected to the local `/mcp`: « Envoie ce brief à <B> » returns id, size and fingerprint; two contacts with the same first name make Claude ask which; resending the same brief answers « déjà envoyé » and « Envois effectués » rises by one only. Note whether Claude asks an extra approval because of the write annotation (decision A3 already taken: the annotation stays).
3. B examines (no text before the decision), accepts, reads, copies, downloads the `.md` and compares `shasum -a 256` with the receipt.
4. UI-SPEC manual list on real devices: 320, 375, 414, 768 px; 200 % zoom; keyboard only; VoiceOver or TalkBack on the invitation and the message pages (group label « Écrit par …, contenu non vérifié »); dark theme; grayscale; throttled network with a double click on « Accepter ce message »; nav height at 320 px (D19, measured here at 144 px for the nav and 193 px for the header, not sticky).

After deployment (plan 01-07), before phase 3 is verified: send from claude.ai web, the mobile app and Desktop; open the e-mail link from a phone mail app (no session, sign-in, back to the message); compare the fingerprint on a phone; generate, back up and set `VAULT_KEYRING` (03-VAULT-RUNBOOK.md); apply migrations 0004 to 0006 remotely and confirm D1 accepts the ledger triggers (A8).

## Follow-ups / deploy notes

Information only; nothing here is a verification step or an open decision.

- A2 is decided: the brief bounds are constants, retuned after the plan 01-07 measurements.
- A3 is decided: `send_message` keeps `destructiveHint` true; the approval behaviour observed in Claude is recorded when seen.
- The Resend paid tier is needed before inviting beyond the test circle (free tier: 100 e-mails per day).
- Phase 4 adds the Claude-side reading to `/securite`; phase 5 moves the purge sentence of the constant to the present when the purge ships.
- Smoke: one full local run per minute (sign-in rate limit); a second run within the window waits about a minute.

## Next Phase Readiness

Phase 3 is code-complete (10 of 10 plans). Its verification waits for the deployed-host checks above. Phase 4 can build on the reading page, the Vault and the single confidentiality constant.

## Self-Check: PASSED

Created files exist (`trust-confinement.test.ts`, `helpers/phase3-journey.ts`); commits `680a512`, `99fbc03`, `71bfe6e`, `fdeee6e`, `208027d` are ancestors of HEAD; full suite 707 passed, typecheck, Biome and fixtures check clean; `smoke-local.sh` printed ok contacts, ok send, ok notify, ok read, SMOKE OK, SMOKE PUBLIC OK.
