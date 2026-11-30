---
phase: 03-envoi-de-brief-entre-contacts
plan: 07
subsystem: contacts
tags: [contacts, confirmation, d1-batch, outbox, e-mail, hono-jsx, untrusted-text]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: invitations in state claimed and UI blocks (03-06), notification outbox and dispatchNotification (03-05), log seam and console guard (03-02)
provides:
  - "Inviter confirmation page /contacts/demandes/:id with confirm and refuse POSTs; a contact exists only after the inviter's same-origin confirmation, as two directed rows written in one D1 batch"
  - "« Demandes à confirmer » section first on /contacts (50 newest, absent when empty), flashes contact-confirme and demande-refusee"
  - "contact_request e-mail to the inviter on acceptance and contact_confirmed e-mail to the invitee on confirmation, written in the same batch as the state they report and never throttled"
affects: [03-08, 03-09, 03-10, phase-5-contacts-management]

actuals:
  tokens: 31000
  tasks: 2
  commits: 7
plan_head_before: 009f2fd6561fd0941dbdfcf107a73c5a4a139948
plan_head_after: 0d4bf660c2c72e874ae6404996279ca6aad69066
commits: 7

tech-stack:
  added: []
  patterns:
    - "Directed contact rows by INSERT OR IGNORE ... SELECT from the invitation row itself, conditioned on state confirmed and resolved_at equal to this batch's timestamp: no row unless the UPDATE of the same batch took effect"
    - "Notification EXISTS clause per kind checks the exact invitation state, inviter and invitee the e-mail reports (claimed by the actor, confirmed for the invitee)"
    - "Core mutators return { changed, notificationId } with the id only on a change; the page dispatches with c.executionCtx.waitUntil after the redirect is decided"
    - "Uniform 404 StatusPage for unknown, malformed, foreign, open, confirmed or refused ids (no oracle); POSTs that change nothing redirect to /contacts with no flash"

key-files:
  created:
    - apps/server/src/pages/contact-request.tsx
    - apps/server/test/contacts-confirm.test.ts
  modified:
    - apps/server/src/core/contacts.ts
    - apps/server/src/core/notify.ts
    - apps/server/src/email/notifications.ts
    - apps/server/src/pages/contacts.tsx
    - apps/server/src/pages/invitation.tsx
    - apps/server/src/app.ts
    - apps/server/test/contacts-flow.test.ts

key-decisions:
  - "confirmRequest reads the claimed invitation first (to know the invitee for the notice), then runs one batch of the conditional UPDATE, the two INSERT ... SELECT and the notification; the pair is conditioned on state confirmed and resolved_at = now, so a refusal in between or a replay writes no row"
  - "acceptInvitation and confirmRequest return notificationId only when the UPDATE changed a row: a repeat, a rival or a stranger gets null and nothing is dispatched"
  - "A POST that changes nothing (repeat, someone else's id, unknown or malformed id) redirects 303 to /contacts with no flash, uniformly; only the GET shows the 404 page"
  - "The request page carries no « Heures de Paris. » caption (not in the P13a contract); /contacts shows it once as before, now also when only requests carry times"
  - "The 404 of the request page uses the app shell with the signed-in navigation, as UI-SPEC P13a states, unlike the invitee's focus-shell 404"

patterns-established:
  - "A list test that counts rows must scope to its own section: the requests section now sits above the others on /contacts"

requirements-completed: [CONT-01]

coverage:
  - id: D1
    description: "After the invitee accepts, the inviter sees the request first on /contacts (verified e-mail, « À confirmer » tag, date and time, chosen name only in the inline box, « Examiner la demande »); the section, heading included, is absent without a request; 50 newest with the limit note; fixed section order; no name row for a nameless requester"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-confirm.test.ts#« Demandes à confirmer » on /contacts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Request page: identity card with the verified e-mail first, hostile name confined to its box, consequences, two equal decisions in two POST forms; a uniform 404 for the invitee, a stranger, unknown, malformed, open, confirmed and refused ids; ten GETs change nothing"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-confirm.test.ts#GET /contacts/demandes/:id"
        status: pass
    human_judgment: false
  - id: D3
    description: "Confirm creates exactly two directed active contact rows in one batch and ends quietly on repeats; refuse creates nothing; cross-site 403, no-session redirect, IDOR no-ops; a refusal in between or parallel confirm and refuse never leave half a contact; two tabs give exactly two rows; log lines carry no identifier or address"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-confirm.test.ts#POST /contacts/demandes/:id/confirmer and /refuser"
        status: pass
    human_judgment: false
  - id: D4
    description: "A contact created by this flow lets both Claudes send a brief; before the confirmation send_message is refused"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-confirm.test.ts#a contact made by this flow"
        status: pass
    human_judgment: false
  - id: D5
    description: "contact_request e-mail to the inviter (subject, verified address, request link, no name, one URL and one href, not throttled, one per invitation) and contact_confirmed e-mail to the invitee (nothing after a refusal); notices exist only for the state change that happened; an unknown transport leaves the flow intact with the notification failed"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-confirm.test.ts#the e-mail to the inviter when the invitation is accepted"
        status: pass
      - kind: integration
        ref: "apps/server/test/contacts-confirm.test.ts#the e-mail to the invitee when the contact is confirmed"
        status: pass
      - kind: unit
        ref: "apps/server/test/contacts-confirm.test.ts#buildContactRequestMail and buildContactConfirmedMail"
        status: pass
    human_judgment: false
  - id: D6
    description: "Look of the request page and of the requests section at 320 to 768 px, in dark mode and with forced colours; rendering of the two mails in real mail clients"
    verification: []
    human_judgment: true
    rationale: "Layout, wrapping of a long e-mail address in the identity card and mail-client rendering cannot be asserted by a test; UI-SPEC assigns them to the post-build review gate of 03-10"

duration: 6min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 07: Inviter confirmation and contact e-mails Summary

**The inviter confirms or refuses an accepted invitation on a dedicated page (verified e-mail first, same-origin POST), a confirmation writes both directed contact rows and the invitee's notice in one D1 batch while a refusal writes nothing, requests lead /contacts, and the inviter and the invitee are each told by one factual, single-link e-mail through the 03-05 outbox.**

## Performance

- **Duration:** 6 min
- **Started:** 2026-11-30T16:45:22Z
- **Completed:** 2026-11-30T16:51:30Z
- **Tasks:** 2 (each a RED then a GREEN commit)
- **Files modified:** 9 (2 created, 7 modified)

## Accomplishments

- `confirmRequest`: one `db.batch` of a conditional `UPDATE ... WHERE state = 'claimed' AND inviter_id = me`, two `INSERT OR IGNORE ... SELECT` that take owner and contact from the invitation row and require state `confirmed` with this batch's `resolved_at`, and the `contact_confirmed` notice. A refusal in between, a repeat or a foreign id writes no contact row (tested directly and with parallel confirm and refuse over three rounds; two simultaneous confirms leave exactly two rows).
- `/contacts/demandes/:id` (focus shell): identity card with the invitee's verified e-mail as the heaviest text, chosen name only in the inline untrusted box (row omitted when empty), the three consequences, refuse note, verification sentence, primary « Confirmer ce contact » and secondary « Refuser cette demande » in two POST forms. GET never writes (ten GETs leave four tables byte-identical). The inviter's id is inside every WHERE; seven kinds of non-matching id share one 404 page « Cette demande n'existe plus ».
- `/contacts`: « Demandes à confirmer » is the first section when non-empty (absent, heading included, otherwise), rows with the « À confirmer » tag (user icon), date and time, boxed name and « Examiner la demande » with the requester's address in an `sr-only` suffix; 50 newest with the limit note; flashes `contact-confirme` and `demande-refusee`. After confirmation both books list the other person and the invitee's « Invitations acceptées » entry disappears.
- E-mails: `buildContactRequestMail` and `buildContactConfirmedMail` follow P17 to the sentence (fixed subjects, verified address only, one button-styled link on our host, no name, no image). `notificationStatement` now checks the exact invitation state each kind reports, so a notice cannot exist without its state change. `acceptInvitation` (batch of its UPDATE and the `contact_request` notice) and `confirmRequest` return the notification id only on a change; the pages dispatch with `waitUntil` after the redirect is decided. The contact kinds stay outside the message throttle (tested with ten `message_received` rows in the last hour).
- Both Claudes of a freshly confirmed pair send each other a brief (`status: sent`); before confirmation `send_message` is refused.
- Suite 623 passing (592 before, 31 new), typecheck and Biome clean, smoke prints `SMOKE OK` then `SMOKE PUBLIC OK`.

## Task Commits

1. **Task 1 RED: request page, atomic pair, requests section** - `14d44c0` (test)
2. **Task 1 GREEN: inviter confirms or refuses; pair in one batch** - `ffd8900` (feat)
3. **Task 2 RED: contact e-mails through the outbox** - `ffe8c1e` (test)
4. **Task 2 GREEN: contact_request and contact_confirmed e-mails** - `0d4bf66` (feat)

The measured `commits: 7` (`git rev-list --count` from the ledger base) also counts three documentation commits of the phase 5 and 6 planning agents that landed on this branch meanwhile (`e6bcad4`, `77d11c4`, `fd1b10d`); four commits are this plan's. `plan_head_after` is the last feature commit; the metadata commit that follows is not counted.

**Plan metadata:** committed after this summary (docs: complete plan).

## Files Created/Modified

- `apps/server/src/core/contacts.ts` - `getRequestForInviter`, `confirmRequest`, `rejectRequest`, `requests` in `listContactsPage`, notice in `acceptInvitation`
- `apps/server/src/pages/contact-request.tsx` - P13a page, confirm and refuse POSTs, uniform 404
- `apps/server/src/pages/contacts.tsx` - requests section, two flashes
- `apps/server/src/pages/invitation.tsx` - dispatch after acceptance
- `apps/server/src/core/notify.ts` - state-conditioned EXISTS per kind, contact mails built in `dispatchNotification`
- `apps/server/src/email/notifications.ts` - the two contact builders
- `apps/server/src/app.ts` - three routes
- `apps/server/test/contacts-confirm.test.ts` - 31 cases
- `apps/server/test/contacts-flow.test.ts` - one list test scoped to its section

## Decisions Made

See `key-decisions` above; each is a reading of an ambiguous line of the plan or a small hardening, none changes a contract.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] 03-06 list test counted all rows of the page**
- **Found during:** Task 1 (GREEN run of `contacts-flow.test.ts`)
- **Issue:** « lists the links not used yet for the inviter » counted every `<li class="row card">`, and the invitation accepted inside the test is now a request row above the pending section.
- **Fix:** the count is taken inside the « Invitations en attente » section.
- **Files modified:** `apps/server/test/contacts-flow.test.ts`
- **Verification:** `contacts-flow.test.ts` 50 passing
- **Committed in:** `ffd8900`

---

**Total deviations:** 1 auto-fixed (1 bug in a test made stale by the planned change)
**Impact on plan:** none on behaviour.

## Issues Encountered

None. The plan's `/connexion` context for `next = /contacts/demandes/...` and the `next` allow-list entry for `inv_` ids already existed (03-05), so the sign-in round trip needed no change.

## Known Stubs

None.

## Threat Flags

None. The three new routes and the two mails are the surfaces of T-03-39 to T-03-43; no new boundary.

## Authentication Gates

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 03-08 and later can rely on contacts being created only by this flow (two `active` rows, `invitation_id` set). The pair insert is `INSERT OR IGNORE`: if phase 5 introduces `removed` or `blocked` rows, a re-invitation of that person would leave the old status untouched, so phase 5 must decide how a re-contact reactivates the row (the 03-06 accept already refuses only when an `active` row exists).
- Manual checks left to the 03-10 gate (D6): 320 px wrapping of a long address in the identity card, dark mode and forced colours, rendering of the two mails in real clients.

## Self-Check: PASSED

- Files present: `src/pages/contact-request.tsx`, `test/contacts-confirm.test.ts`, `src/core/contacts.ts`, `src/core/notify.ts`, `src/email/notifications.ts`.
- Commits `14d44c0`, `ffd8900`, `ffe8c1e`, `0d4bf66` are ancestors of HEAD.
- Acceptance greps: `export async function confirmRequest` 1, `"/contacts/demandes/:id"` in app.ts 1, `Confirmer ce contact` in contact-request.tsx 2, `Demandes à confirmer` in contacts.tsx 1, `buildContactRequestMail` 1, `buildContactConfirmedMail` 1, `dispatchNotification` in contact-request.tsx 2, `contact_confirmed` in contacts.ts 2.
- Verification: full suite 623 passed, `pnpm -r run typecheck` no error, `pnpm exec biome check .` clean, `smoke-local.sh` prints `SMOKE OK` and `SMOKE PUBLIC OK`. No `console.*` outside the log seam.

---
*Phase: 03-envoi-de-brief-entre-contacts*
*Completed: 2026-11-30*
