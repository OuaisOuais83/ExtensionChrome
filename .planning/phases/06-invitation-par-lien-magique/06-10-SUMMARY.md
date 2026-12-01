---
phase: 06-invitation-par-lien-magique
plan: 10
subsystem: invitations-two-sided-ending
tags: [d1, batch, hono-jsx, e-mail, p44, p36, read-time-expiry, invitee-guide]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-03 invitationForRequest and confirmInvitationRequest (release batch); 06-04 the claim and its contact_request notice; 06-08 /partager/:id, effectiveInvitationState and the /contacts flashes; 06-09 held invitation sends
  - phase: 02-compte-et-connecteur
    provides: INSTALL_STEPS, the install link and the manual fallback, the connected-Claude predicate of /appareils
  - phase: 03-envoi-de-brief-entre-contacts
    provides: the P13a request page, rejectRequest, the contact_request and contact_confirmed kinds and their one-link rule
provides:
  - getInvitationRequestView and rejectInvitationRequest (sender confirmation of an invitation-born request, refusal that erases the held brief in the same batch)
  - P44 invitation variant of /contacts/demandes/:id, with the D77 redirect to the expired share page on GET and both POSTs
  - Invitation variants of the contact_request and contact_confirmed e-mails (same kinds and subjects, one link each, no content)
  - getGuideView and GET /premiers-pas/:id (P36 W1, W2, R1, R2, E and the uniform 404), the invitee's guide
  - installStepItems (phase-2 steps shared with the guide), rejectRequestStatement, claimByTool test helper
affects: [06-11, 06-12]

actuals:
  tokens: 20300
  tasks: 3
  commits: 7
plan_head_before: b57eb610f8a32314c868e8acc7ba90a301ef0079
plan_head_after: 4e22848094490693be010d83c88f817cb0032c48

tech-stack:
  added: []
  patterns:
    - "A refusal that ends more than the request exports the phase-3 statement (rejectRequestStatement) and runs it first in one batch; the second statement acts only when the first one applied (same resolved_at)"
    - "An invitation-born request never falls back to the phase-3 page: the variant is chosen by invitationForRequest, then the view answers expired, silenced or foreign without a second oracle"
    - "The guide's connected-Claude predicate is passed in by the caller (it needs the OAuth store), so the D1 read stays a pure function"

key-files:
  created:
    - apps/server/src/pages/premiers-pas.tsx
    - apps/server/test/invite-confirm.test.ts
    - apps/server/test/invite-mail.test.ts
    - apps/server/test/invite-guide.test.ts
  modified:
    - apps/server/src/core/contacts.ts
    - apps/server/src/core/invite/sender.ts
    - apps/server/src/core/notify.ts
    - apps/server/src/email/notifications.ts
    - apps/server/src/pages/contact-request.tsx
    - apps/server/src/pages/installer.tsx
    - apps/server/src/app.ts
    - apps/server/test/helpers/phase6.ts

key-decisions:
  - "The contact_confirmed invitation variant links /premiers-pas/<invitation id> (the brief invitation's id), not the request id; contact_request keeps /contacts/demandes/<request id>. Builders take an optional variant (request) and guideInvitationId (confirmed); a plain call is byte for byte the phase-3 mail"
  - "The invitee may receive contact_confirmed: by then the address has proven itself (account created at the code) and the person asked to become a contact by accepting; nothing is ever written to an unproven address (ROADMAP SC1). Recorded as the plan asked"
  - "An invitation-born request whose time ran out while stored claimed is a 303 to /partager/<invitation id> on GET and both POSTs; a silenced one is the phase-3 404 whatever the time"
  - "The guide treats every state other than an unexpired claim and a confirmation as ended (sender_declined, expired, revoked silenced claim): one neutral text, no reason"
  - "The malformed id with no session is a plain 404 (never carried in a next), as on /partager/:id"

patterns-established:
  - "Mail variants are chosen in dispatchNotification from the invitation of the request, never from a flag stored on the notification row"

requirements-completed: []  # INV-03 is also declared by 06-11 and 06-12, which have no SUMMARY yet (shared-ID gate, #2388)

coverage:
  - id: D1
    description: "The sender sees the claimer's verified address in full with the verification sentence, the chosen name only in the untrusted inline box, the dates and the size of the retained brief, and never the brief text; refusal comes before confirmation, same size, never red"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#shows who accepted, the verified address in full and the facts, never the brief"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#says what happens on each side and asks to check the address before the actions"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#puts the refusal before the confirmation, same size, the refusal never red"
        status: pass
    human_judgment: false
  - id: D2
    description: "Confirming releases the brief in one batch and lands on the invitation flash; refusing ends the invitation as sender_declined, erases the ciphertext and wrap in the same batch, creates no contact and writes no notification or e-mail; double submits, foreign accounts and a missing origin change nothing"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#confirms: one batch releases the brief, the flash is the invitation one and the invitee is told once"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#refuses: the invitation ends, the brief is erased in the batch, no contact and nothing is written to anyone"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#answers a second confirmation or refusal with a plain redirect and changes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#refuses a decision from another account or without the origin, and writes nothing"
        status: pass
    human_judgment: false
  - id: D3
    description: "Read-time expiry (D77): once expires_at has passed with the stored state still claimed, the request page and both POSTs redirect to the expired share page and write nothing; a silenced claim and a plain phase-3 request keep their own answers"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#sends the sender to the expired share page, on GET and on both POSTs, the second the claim runs out"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#refuses to refuse a claim whose time ran out, at the function level"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#answers the phase-3 404 for a silenced claim and lets no decision change anything"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#keeps the phase-3 page and outcomes for a request that did not come from an invitation"
        status: pass
    human_judgment: false
  - id: D4
    description: "The sender receives the invitation variant of contact_request (verified address, one link to the request page) and the invitee the invitation variant of contact_confirmed (one link to the guide, text not included); subjects unchanged, no brief text and no chosen name in any mail; the invited address receives only the sign-in code it asked for and the confirmation; plain phase-3 mails stay byte for byte; a silenced claim writes nothing"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-mail.test.ts#tells the sender which verified address accepted, with one link to the request page and no content"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-mail.test.ts#tells the invitee, once the sender confirmed, that the message waits, with one link to the guide and no content"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-mail.test.ts#writes to the invited address the sign-in code it asked for and the confirmation, nothing else"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-mail.test.ts#keeps the phase-3 request mail byte for byte for a plain request"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-mail.test.ts#keeps the phase-3 confirmation mail byte for byte for a plain request"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-mail.test.ts#writes no request mail for a claim the sender had silenced"
        status: pass
    human_judgment: false
  - id: D5
    description: "D66: the released brief produces no message_received notice and no Web Push to anyone; a later message to the same person is pushed (positive control)"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-confirm.test.ts#never pushes the released brief to a browser: no arrival notice, no Web Push (D66)"
        status: pass
    human_judgment: false
  - id: D6
    description: "The guide shows W1 (waiting, no Claude, one primary in step 2 of the phase-2 steps), W2 (a Claude connected, no primary), R1 and R2 (released, the web reader above the Claude path, the « déjà » flash), and one neutral E for a refusal, a lapse and a silenced lapse alike; ten GETs write nothing"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#W1: says the invitation waits for the sender and offers the install steps, with one primary in step 2"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#answers ten GETs without writing anything"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#R1: after the sender confirms, offers the web reader first and the Claude path second"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#R2: once a Claude is connected, shows the prompt and no primary, the web reader still first"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#W2 and the already-contacts variant of the released page"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#renders one neutral text for a refusal, a lapse and a silenced lapse alike"
        status: pass
    human_judgment: false
  - id: D7
    description: "The invitee reads the released brief on the web inside the untrusted box with the SHA-256 of the creation, and in Claude after connecting one (list_inbox lists it, open_message returns it inside the untrusted envelope)"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#reads the brief on the web inside the untrusted box, with the SHA-256 of the creation"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#R2: once a Claude is connected, shows the prompt and no primary, the web reader still first"
        status: pass
    human_judgment: false
  - id: D8
    description: "/premiers-pas/:id is claimer-only: no session redirects to /connexion with the allow-listed next, the sender, another account, an unknown and a malformed id are one 404 with bodies identical apart from the signed-in e-mail"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts#redirects a visitor without a session, and answers one 404 to the sender, another account and an unknown id"
        status: pass
    human_judgment: false
  - id: D9
    description: "Real-device feel of the guide and of the sender page: install from a phone and a computer, a Free account whose slot is taken, the e-mails opened in real mail clients, screen reader on P44 (UI-SPEC phase-gate checklist)"
    requirement: INV-03
    human_judgment: true
    rationale: "No test asserts how the pages read on a phone, in WhatsApp's in-app browser or with VoiceOver/TalkBack; the UI-SPEC manual gate covers it"

duration: 12 min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 10: Two-sided ending, e-mail variants and the invitee's first steps Summary

**The sender confirms or refuses an invitation-born request on a page that shows the claimer's verified address (refusal erases the held brief in the same batch, an expired claim can no longer be decided), both sides get the invitation variant of the phase-3 e-mail with one link and no content, and `/premiers-pas/:id` guides the invitee from waiting to reading the brief on the web or in their Claude.**

## Performance

- **Duration:** 12 min
- **Completed:** 2026-12-01T22:40Z
- **Tasks:** 3
- **Files modified:** 12 (4 created, 8 modified)

## Accomplishments

- `rejectInvitationRequest` runs the phase-3 refusal (now the exported `rejectRequestStatement`) and, in the same `db.batch`, ends the invitation as `sender_declined` with `ciphertext`, `wrap`, `wrap_ref` NULL and `erased_at` set; the second statement acts only when the first applied (same `resolved_at`) and the invitation is still unexpired. No notification statement exists in it.
- `getInvitationRequestView` answers the P44 facts (verified address, chosen name, claim and send dates, retained size, deadline) or `expired` (read-time rule D77) or null for silenced, handled, foreign and unknown requests. `contactRequestGet` and `decide()` choose the variant by `invitationForRequest`: P44 for an invitation, the untouched phase-3 page otherwise; an expired claim is a 303 to `/partager/<invitation id>` on GET and both POSTs; flashes `invitation-confirmee` and `invitation-non-confirmee`; `invitation_step` log lines with the existing `confirm` and `sender_decline` values.
- `buildContactRequestMail` and `buildContactConfirmedMail` gain the invitation variant (verbatim UI-SPEC copy, same subjects, one link, every value escaped). `dispatchNotification` looks the invitation up through `invitationForRequest`: request mail link `/contacts/demandes/<request id>`, confirmation mail link `/premiers-pas/<invitation id>`. Plain requests keep the phase-3 bytes (tested through the dispatch path).
- `getGuideView` reads the invitation for its claimer only (waiting / released / ended, read-time expiry, `alreadyContacts`, connected predicate injected by the page) and `premiersPasGet` renders W1, W2, R1, R2, E and the 404 on `GET /premiers-pas/:id`, mounted outside the closed-flag gate (the person is a member). The phase-2 steps come from a new `installStepItems` extracted from `InstallerPage` with no behaviour change (installer and nav tests untouched and green).

## Task Commits

1. **Task 1 RED: sender confirmation, refusal with erasure, expiry and silenced claim** - `7c8da6e` (test)
2. **Task 1 GREEN: P44 invitation variant, rejectInvitationRequest, expiry redirect** - `bc887ad` (feat)
3. **Task 2 RED: invitation variants of the two e-mails** - `01b22c8` (test)
4. **Task 2 GREEN: builders and dispatch** - `795cba0` (feat)
5. **Task 3 RED: invitee guide P36** - `6119b2d` (test)
6. **Task 3 GREEN: getGuideView, premiersPasGet, route, installStepItems** - `e66e706` (feat)
7. **Carry-over D66: no arrival notice and no Web Push for the released brief** - `4e22848` (test)

**Plan metadata:** recorded by the `docs(06-10)` commit that adds this file.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] The phase-2 steps had to be shared, so `installer.tsx` changed**
- **Found during:** Task 3
- **Issue:** the steps and their per-step extras (the primary and manual fallback of step 2, the verify block) were built inline in `InstallerPage`; the plan requires the guide to reuse them unchanged and lists no change to `installer.tsx`.
- **Fix:** extracted the item builder as `installStepItems({ env, account, steps, screenshots })`; `InstallerPage` calls it. The guide passes no screenshots (the page stays light; a captured step image remains an installer-page feature).
- **Files modified:** `apps/server/src/pages/installer.tsx`
- **Verification:** `installer.test.ts` and `nav-installer.test.ts` unchanged and green (40 tests).
- **Commit:** `e66e706`

**2. [Rule 1 - Bug] Mail count assertion raced the post-answer dispatch**
- **Found during:** Task 1
- **Issue:** the first draft of the confirm test compared the whole outbox length; the `contact_request` mail of the claim and the confirmation mail are both sent after the answer, so the count moved late.
- **Fix:** the tests count mails to the invited address and wait for the confirmation mail with `vi.waitFor`.
- **Files modified:** `apps/server/test/invite-confirm.test.ts`
- **Commit:** `bc887ad`

### Notes (no code deviation)

- **Task 3 RED.** The guide code was written before its test file; the RED state was proven by disabling the route line for one run (7 of 8 tests failed), then restored, and the test commit precedes the code commit. Tasks 1 and 2 were strictly test first.
- **Typecheck.** `tsc --noEmit` is red at the three RED commits (the tests import symbols the GREEN commit adds); it is green at every GREEN commit and at HEAD.
- **Carry-over « connexion e-mail for an invitee arriving via /i/ ».** The UI-SPEC defines no variant of the sign-in code mail (D66: the invitee receives the phase-2 code unchanged); its only invitation-specific e-mails are the two contact kinds built here, so no sign-in mail variant was added. If a variant was intended it needs copy first.
- **Copy not in the UI-SPEC.** The signed-out 404 of `/premiers-pas/:id` for a malformed id reuses the `/partager/:id` wording (« Connectez-vous avec le compte qui a reçu cette invitation pour la retrouver. », « Se connecter »); the P44 invitation variant adds the muted account line « Vous êtes connecté(e) avec {e-mail}. » that the phase-3 page of this codebase does not carry (the phase-3 page is untouched).
- **WINDOWS.md.** Entry 23 (the acceptance redirect target, the own-invitation action and `/securite#invitations` pointing at later pages) is marked fixed: `/premiers-pas/<id>` is built here and every other target landed earlier.

**Total deviations:** 2 auto-fixed (1 blocker, 1 bug). **Impact on plan:** none on scope or behaviour.

## Issues Encountered

None beyond the notes above. The full suite (`pnpm -r run test`: 2236 vitest, 43 node tests), `pnpm -r run typecheck`, `pnpm exec biome check .` and `smoke-local.sh` (SMOKE OK, SMOKE PUBLIC OK) were green at HEAD (the full suite was re-run after the last test-only commit).

## Known Stubs

None. Every value rendered comes from the database or the environment.

## Threat Flags

None. The only new surface is `GET /premiers-pas/:id` (T-06-49: claimer in the WHERE, uniform 404, tested for the sender, another account, unknown and malformed ids) and the invitation variants of existing e-mails (T-06-48: fixed bodies, one link, escaped values, canary test over every mail written to the sender and the invited address). T-06-46 and T-06-47: the page shows the verified address with the verification sentence and refusal erases the brief (ciphertext and wrap NULL, asserted). T-06-50: every decision path refuses at `expires_at <= now` (function-level and HTTP tests, tables byte-identical).

## Next Phase Readiness

- 06-11 and 06-12 can rely on `/premiers-pas/:id`, `getGuideView`, `claimByTool` and the invitation e-mail variants. INV-03 is left open on purpose until they have summaries.
- Real-device checks of the UI-SPEC phase gate (D9) remain manual.

## Self-Check: PASSED

- Files exist: `apps/server/src/pages/premiers-pas.tsx`, `apps/server/test/invite-confirm.test.ts`, `apps/server/test/invite-mail.test.ts`, `apps/server/test/invite-guide.test.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `7c8da6e`, `bc887ad`, `01b22c8`, `795cba0`, `6119b2d`, `e66e706`, `4e22848`; `git rev-list --count b57eb61..HEAD` measured 7 before this file.
- Acceptance greps: `export async function rejectInvitationRequest` 1, `invitation-non-confirmee` in contact-request.tsx 1, `Brief retenu` 1, `premiers-pas` in notifications.ts and notify.ts 1, `invitationForRequest` in notify.ts 2, `export async function premiersPasGet` 1, `INSTALL_STEPS` in premiers-pas.tsx 3, `"/premiers-pas/:id"` in app.ts 1, `export async function getGuideView` 1.
- Verification: full vitest 2236 passed (2208 before, plus 28), `pnpm -r run typecheck` and `pnpm exec biome check .` clean, `smoke-local.sh` printed `SMOKE OK` and `SMOKE PUBLIC OK`. Nothing was deployed, no remote Cloudflare or Resend command was run, `wrangler.jsonc` and `public/assets/relay.css` are untouched, no migration was added.
