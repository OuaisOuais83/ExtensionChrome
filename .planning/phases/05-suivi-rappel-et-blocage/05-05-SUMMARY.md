---
phase: 05-suivi-rappel-et-blocage
plan: 05
subsystem: contact-lifecycle
tags: [contacts, delete, block, unblock, d1-batch, no-oracle, confirmation-pages, tdd]

requires:
  - phase: 05-suivi-rappel-et-blocage
    provides: "05-01 migration 0012 (contact.status_at), log seam (contact_change), reconciliation table; 05-02 icons ban and undo-2, next allow-list for /contacts/<ct id>; 05-03 effectiveState and the closed-message pages; 05-04 list_sent"
  - phase: 03-envoi-de-brief-entre-contacts
    provides: "contacts by invitation, confirmRequest batch pattern, request page of 03-07, notification outbox, send_message resolution among active contacts"
  - phase: 04-lecture-dans-claude-sans-danger
    provides: "read_taint and pending_send (never written here), open_message"
provides:
  - "endContact(db, viewerId, contactId, 'removed' | 'blocked', now): one D1 batch of seven statements, identical on the other person's data for both modes"
  - "unblockContact, getContactForOwner, CONTACT_ID_PATTERN and the blocked section of listContactsPage (verified e-mail and block time, no name)"
  - "Pages P25 to P28: /contacts/:id (active and blocked), /contacts/:id/supprimer and /bloquer (GET confirmation, POST), /contacts/:id/debloquer (POST)"
  - "/contacts deltas: « Gérer le contact » on each contact row, « Contacts bloqués » last, three flashes"
  - "Test helpers contactIdOf, endContactOnWeb, normaliseForCompare (test/helpers/phase5.ts)"
affects: [05-06, 05-07, 05-08, 05-09]

actuals:
  tokens: 21253
  tasks: 2
  commits: 4
plan_head_before: 940fdbe75b45f10d376d02fd8aba32305d7cf9d3
plan_head_after: 662d93b8bebd9d78afc1761f5f24be163f313041

tech-stack:
  added: []
  patterns:
    - "Every statement after the first of an end-of-contact batch is conditioned on the viewer's row carrying the new status and status_at = now (VIEWER_ENDED): a second tab or a double submit changes nothing"
    - "One function, one set of statements on the other person's data; the mode only chooses the status of the viewer's own row, which nobody else can read"
    - "Pages whose target sits in the path and whose owner sits in the statement's WHERE: removed, unknown, foreign and malformed ids are one 404 body"

key-files:
  created:
    - apps/server/src/pages/contact-manage.tsx
    - apps/server/test/contact-end.test.ts
    - apps/server/test/contact-pages.test.ts
  modified:
    - apps/server/src/core/contacts.ts
    - apps/server/src/pages/contacts.tsx
    - apps/server/src/app.ts
    - apps/server/test/helpers/phase5.ts

key-decisions:
  - "endContact batch order: (1) viewer row to mode with status_at = now; then, each conditioned on that row, (2) other row to removed, (3) the other person's delivered messages to the viewer to expired (expires_at = now, ciphertext NULL, purged_at = now), (4) their key wraps deleted, (5) their pending arrival notices suppressed, (6) claimed requests between the two to expired (resolved_at = now), (7) their pending contact_request notices suppressed. The arrival e-mail and the push of an erased message also die at send time: the mailer and the push dispatch re-read state, validity and ciphertext (05-03)"
  - "status_at is now set on insert by contactFromInvitation (= created_at) and read as COALESCE(status_at, created_at) everywhere a time is shown, so rows seeded the old way still work (hand-off of 05-01)"
  - "getContactForOwner returns the chosen name only for an active contact: a blocked person is never given a display name at the core level, so no page can leak one"
  - "A POST that changes nothing (double submit, foreign, removed or malformed id) answers 303 /contacts with no flash and logs changeOutcome unchanged; only the 403 page and the confirmation pages answer other statuses, and the 404 is for GET pages"
  - "Flashes use the info kind (role status) for all three: ending a contact is a consequence to read, not a success to celebrate"

patterns-established:
  - "Comparing the other person's rows after two actions by role and relative time (NOW or OTHER) through normaliseForCompare: the block-oracle proof"
  - "Tool refusals are compared on their first content block: the last block is the caller's own pending-count line, which differs per user"

requirements-completed: [CONT-02]

coverage:
  - id: D1
    description: "A user deletes or blocks a contact from the web; both directed rows leave active; neither side can send to the other (refused with the exact unknown-name text) and find_contacts returns neither"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/contact-end.test.ts#refuses a send in both directions with the exact text of a name that matches nobody, after a delete and after a block"
        status: pass
      - kind: integration
        ref: "apps/server/test/contact-end.test.ts#makes both people invisible to find_contacts on either side"
        status: pass
      - kind: integration
        ref: "apps/server/test/contact-pages.test.ts#the POSTs"
        status: pass
    human_judgment: false
  - id: D2
    description: "Delete and block leave the other person with the same rows (messages, contact row, requests, notices) and no e-mail; the viewer's row is the only difference"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/contact-end.test.ts#leaves the other person with the same rows after a delete and after a block"
        status: pass
    human_judgment: false
  - id: D3
    description: "Accepted messages and the viewer's own sent messages are untouched; read_taint and pending_send tables are identical before and after; nobody is e-mailed"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/contact-end.test.ts#leaves the read taint and the held sends identical and e-mails nobody"
        status: pass
      - kind: other
        ref: "static guard: rg -U --pcre2 count of statements writing read_taint or pending_send in core/contacts.ts = 0"
        status: pass
    human_judgment: false
  - id: D4
    description: "Unblock turns a blocked row into removed with status_at = now and restores no contact; second calls and foreign rows change nothing"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/contact-end.test.ts#unblocks into removed, dated now, and restores no contact"
        status: pass
    human_judgment: false
  - id: D5
    description: "Contact page, the two confirmations (safe link first, one red button, verification line, full consequence lists), the blocked page and the 404 that is no oracle, exact UI-SPEC copy"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/contact-pages.test.ts#GET /contacts/:id"
        status: pass
      - kind: integration
        ref: "apps/server/test/contact-pages.test.ts#the confirmation pages"
        status: pass
    human_judgment: false
  - id: D6
    description: "/contacts deltas: « Gérer le contact » with the e-mail for screen readers, « Contacts bloqués » absent when empty and last otherwise with Tag, date, helper and no name, three flashes"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/contact-pages.test.ts#/contacts"
        status: pass
    human_judgment: false
  - id: D7
    description: "Cross-site POSTs refused with the 403 page and logged as origin_refused; double submit lands on /contacts without a flash; log lines carry enum fields only"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/contact-pages.test.ts#refuses a POST without a same-origin header with the 403 page, changes nothing and logs the refusal"
        status: pass
      - kind: integration
        ref: "apps/server/test/contact-pages.test.ts#changes nothing the second time and lands on /contacts without a flash"
        status: pass
      - kind: integration
        ref: "apps/server/test/contact-pages.test.ts#logs the change with enum fields only: no id, address or name"
        status: pass
    human_judgment: false
  - id: D8
    description: "Long text (254-character e-mail, 80-character name) wraps on the new pages; layout, order of the two buttons and tone at 320 px and with a screen reader"
    verification:
      - kind: integration
        ref: "apps/server/test/contact-pages.test.ts#wraps a 254-character e-mail and an 80-character name on the pages and in the blocked rows"
        status: pass
    human_judgment: true
    rationale: "The test proves the wrapping rule and the absence of inline style; the visual pass, the VoiceOver or TalkBack pass and the critique gate are the phase-end review of 05-09"

duration: 12min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 05: Delete, block and unblock a contact Summary

**One `endContact` batch closes both directed contact rows, erases the other person's undecided messages and closes pending requests identically for a delete and a block, with confirmation pages that restate the person and every consequence, an unblock that restores nothing, and a « Contacts bloqués » section.**

## Performance

- **Duration:** 12 min (17:10 to 17:22 UTC), 2 tasks, 7 files (3 created, 4 modified), 4 commits (RED then GREEN per task)
- **Suite:** 68 test files, 1812 vitest tests (1780 before, plus 13 in `contact-end` and 19 in `contact-pages`), 43 node tests, typecheck and Biome clean, `smoke-local.sh` ends on `SMOKE PUBLIC OK`

## Accomplishments

- `endContact(db, viewerId, contactId, mode, now)`: the seven statements are described in `key-decisions`; the first decides, the six others read the viewer's row (`status = mode AND status_at = now`), so a repeat or a race changes nothing. The block oracle is closed by construction and by test: two real scenarios (contacts built through the invitation and confirmation flow, a claimed request in each direction, an undecided message, an accepted message, a tainted reader with a held send), one deleted and one blocked, give the other person byte-identical rows.
- The send path needed no change: both rows leave `active`, so resolution refuses with the exact text of a name that matches nobody, in both directions, and `find_contacts` returns nothing on either side. The accepted message stays readable by the viewer through `open_message`.
- Pages P25 to P28 with the UI-SPEC copy tables verbatim, the focus shell for the confirmations, a single red button per confirmation after its safe link, no `btn--primary` and no outlined danger anywhere on them; `/contacts` gains the manage action, the blocked section and three flashes.

## Deviations from Plan

None - plan executed exactly as written.

### Adaptations without a rule number

- `contactFromInvitation` now writes `status_at = created_at` on insert (one more column in the existing statement), in addition to reading `COALESCE(status_at, created_at)`: both options of the 05-01 hand-off, since the cost is nil and the first one makes the stored data honest. `contact-end.test.ts` asserts it on rows created by the real confirmation.
- `getContactForOwner` returns an empty `name` for a blocked row (the plan lists `name` in the shape without saying so): the « never a display name » rule is then enforced in the core, not only by the page.
- Two assertions of my own tests were corrected after their RED commit, both test-side: a message the other person's Claude opened is `read`, not `accepted`; and refusals are compared on `blocks[0]`, because the last block is the caller's own pending-count line.

## Authentication Gates

None.

## Issues Encountered

None. The first GREEN run of each task had only test-side corrections (listed above, plus selectors that also matched the navigation `<li>` rows and a section the shared test viewer had filled with other blocked contacts).

## Known Stubs

None.

## Threat Flags

None. No new table, endpoint family or trust boundary beyond the plan's register: T-05-20 (same origin first, session, owner in every WHERE, no hidden field; tests 403, foreign id, signed-out POST), T-05-21 (id format first, owner in the WHERE, one 404 body for removed, unknown, foreign and malformed), T-05-22 (one function, same statements; rows of the other person compared), T-05-23 (both rows leave active in one batch; send refused with the unknown-name text), T-05-24 (taint and held-send tables identical before and after; static guard at 0), T-05-25 (enum-only `contact_change`; no id, e-mail or name in any log line).

## Hand-offs

- **05-06 (silent rules after a block, re-contact):**
  - `contact` is keyed `PRIMARY KEY (owner_id, contact_user_id)` and the row stays after a delete (`removed`) or an unblock. `contactFromInvitation` inserts with `INSERT OR IGNORE`, so a later confirmation between the same two people would silently leave both rows `removed`. The re-contact path must turn a `removed` row back to `active` (with `status_at = now`) instead of relying on that insert, and must never do it for a `blocked` row.
  - Open (unclaimed) invitations are not closed by `endContact` (D44); the blocked-side rules (blocker cannot accept, blocked person's claim stored with `silenced_at`) are not implemented here. `listContactsPage` does not yet exclude silenced claims from `requests`: 05-06 owns that.
  - If the other person had already blocked the viewer, their row stays `blocked` (only an `active` row is changed by statement 2).
- **05-07 (hourly run):** nothing was added to `runEgressMaintenance`; the erased messages and expired requests are already in their final state when the batch commits.
- **05-08 (`/securite`):** the delete and block consequence lists and the « Contacts bloqués » helper are in `contact-manage.tsx` and `contacts.tsx` as the single copy source.
- **05-09 (review gate):** `/contacts/:id` (active and blocked) and the two confirmation pages are the pages for the accessibility review and the critique, light and dark.

## Self-Check: PASSED

- Created files exist: `apps/server/src/pages/contact-manage.tsx`, `apps/server/test/contact-end.test.ts`, `apps/server/test/contact-pages.test.ts`.
- Commits are ancestors of HEAD: d18dfd7, 4075878, 1621d63, 662d93b (`git rev-list --count 940fdbe..HEAD` = 4 at write time).
- Acceptance greps: `endContact` 1, `unblockContact` 1, writes to the taint or held-send tables 0, `status_at` 9, `/contacts/:id/supprimer` 2, `/contacts/:id/bloquer` 2, `/contacts/:id/debloquer` 1, `Contacts bloqués` 1, `Gérer le contact` 2, `danger-outline` in the pages file 0, `isSameOriginPost` 2.
- Plan verification: `pnpm -r run test`, `pnpm -r run typecheck`, `pnpm exec biome check .` all green.
