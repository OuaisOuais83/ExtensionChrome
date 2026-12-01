---
phase: 05-suivi-rappel-et-blocage
plan: 06
subsystem: contact-lifecycle
tags: [contacts, block, silenced-claims, recontact, upsert, d1-batch, no-oracle, claim-expiry, tdd]

requires:
  - phase: 05-suivi-rappel-et-blocage
    provides: "05-01 migration 0012 (contact_invitation.silenced_at, contact.status_at); 05-03 closedGeneration and the closed-message pages; 05-04 list_sent; 05-05 endContact, unblockContact, getContactForOwner, test helpers contactIdOf, endContactOnWeb, normaliseForCompare"
  - phase: 04-lecture-dans-claude-sans-danger
    provides: "prepareSend / commitSend / admitAndCommit split, held sends, read taint, per-grant call bucket"
  - phase: 03-envoi-de-brief-entre-contacts
    provides: "invitation landing and claim, confirmRequest batch, notification outbox"
provides:
  - "Invitation kind blocked_by_viewer and the page « Vous avez bloqué cette personne » on GET and on both POSTs (nothing written, the link stays open)"
  - "Silenced claims: a claim by a person the inviter blocked is stored with silenced_at = claimed_at, never notified, never shown as a request, never confirmable, rendered and counted like an unanswered link"
  - "Read-time expiry of every unconfirmed claim at the invitation's expires_at (requests, accepted rows, request page, confirm, refuse, reopened landing)"
  - "contactFromInvitation exported and turned into INSERT ... ON CONFLICT (owner_id, contact_user_id) DO UPDATE ... WHERE contact.status = 'removed': a removed row comes back with a fresh id and the dates and invitation of the new confirmation, an active row is left alone, a blocked row is never touched"
  - "confirmRequest refuses any pair with a blocked row, in either direction"
  - "commitSend inserts the message only while both directed contact rows are active; otherwise the answer is unknown_recipient (decision P6)"
  - "Gate-6 proofs: block-rules, recontact and block-oracle suites; helper otherPersonView and the invitation helpers (invitationFor, claim, confirmOnWeb, becomeContacts, sectionRows) in test/helpers/phase5.ts"
affects: [05-07, 05-08, 05-09, phase-6]

actuals:
  tokens: 19700
  tasks: 3
  commits: 7
plan_head_before: 1ccaed2023b6af34c47a35137c207c0414ba6445
plan_head_after: 9295a5ef02d52994de5bf42117f5b5d7a44dec71

tech-stack:
  added: []
  patterns:
    - "The pair write is an upsert whose DO UPDATE has a WHERE: the status of the existing row decides, in one statement, between reactivate (removed), keep (active) and refuse (blocked)"
    - "A rule that must hold between a read and a write lives in the write's own WHERE (viewer-blocked guard in the claim and decline UPDATEs, active-pair guard in the message INSERT ... SELECT), the earlier read only chooses the page"
    - "A refusal that reveals nothing: the commit-time refusal is mapped to unknown_recipient before the waiting-cap mapping"
    - "otherPersonView: one string of everything the other person can read, compared with one equality, with the diff reported by position (diffOf)"

key-files:
  created:
    - apps/server/test/block-rules.test.ts
    - apps/server/test/recontact.test.ts
    - apps/server/test/block-oracle.test.ts
  modified:
    - apps/server/src/core/contacts.ts
    - apps/server/src/core/notify.ts
    - apps/server/src/core/send-message.ts
    - apps/server/src/pages/invitation.tsx
    - apps/server/src/pages/contact-request.tsx
    - apps/server/test/helpers/phase5.ts
    - apps/server/test/resolve-contact.test.ts

key-decisions:
  - "Pending-link predicate: a link counts, is listed as « Pas encore utilisé » and caps creation when it is open, or claimed with silenced_at set, and not past expires_at. One constant (PENDING_LINK) serves openInvitationsCount, createInvitation's in-statement count and listContactsPage, so the three cannot drift"
  - "The viewer-blocked guard sits inside the claim and decline UPDATEs (NOT EXISTS a blocked row owned by the viewer toward the inviter); the page also reads getInvitationForViewer first only to render the blocked page, so a block landing between the read and the write still writes nothing"
  - "acceptInvitation returns a notification id only when a contact_request row exists (readNotification after the batch): a silenced claim has none, so the page has nothing to dispatch"
  - "An unconfirmed claim ends where an unused link ends: getInvitationForViewer treats claimed like open for expiry, so the invitee reopening a claimed link past expires_at sees the invalid page, as the inviter does for an unused one"
  - "confirmRequest refuses a blocked pair in its read and in its UPDATE, both directions, so a request crafted or left over from before a block can never turn a blocked row into a contact"
  - "commitSend maps an absent message to unknown_recipient (either row not active) before the waiting-cap mapping; admitAndCommit then releases the admitted quota as for any non-created result"
  - "A silenced claim stays silenced after an unblock (silenced_at is permanent): the blocked person's claim never becomes a request retroactively"

patterns-established:
  - "Test fixtures that seed a confirmed contact seed both directed rows, like the confirmation does"
  - "normaliseForCompare ends an id with a lookahead, not a word boundary, because an id may end with - or _"

requirements-completed: [CONT-02]

coverage:
  - id: D1
    description: "The blocker opening the blocked person's link sees « Vous avez bloqué cette personne » with « Voir mes contacts » and no accept button; accepting or refusing writes nothing and the link stays open, so its creator keeps seeing « Pas encore utilisé »; an invalid, expired or foreign link keeps the phase-3 invalid page"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/block-rules.test.ts#shows « Vous avez bloqué cette personne », with no accept button, and writes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/block-rules.test.ts#keeps the phase-3 invalid page for an expired, a closed and an unknown link"
        status: pass
    human_judgment: false
  - id: D2
    description: "A claim by the blocked person is stored silenced: the claimer sees the normal accepted flow, the blocker sees no request, gets no e-mail, cannot open or confirm it, and the link renders exactly as an unanswered one and counts toward the open-link cap"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/block-rules.test.ts#is stored silenced, shown to nobody, e-mailed to nobody, and looks unanswered to the blocker"
        status: pass
      - kind: integration
        ref: "apps/server/test/block-rules.test.ts#renders for the blocked person exactly like a normal claim, a control pair serving as the model"
        status: pass
      - kind: integration
        ref: "apps/server/test/block-rules.test.ts#counts toward the open-link cap like an unanswered link"
        status: pass
    human_judgment: false
  - id: D3
    description: "Every unconfirmed claim, silenced or not, stops being shown or confirmable at expires_at; a normal claim still queues its e-mail and is confirmable before"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/block-rules.test.ts#the expiry of an unconfirmed claim"
        status: pass
    human_judgment: false
  - id: D4
    description: "A new confirmed contact after a delete or an unblock reactivates the removed rows on both sides (fresh id, dates and invitation of the new confirmation, both can send again); a blocked row is never reactivated and a request across a blocked pair can never be confirmed"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/recontact.test.ts#a contact that comes back after a delete"
        status: pass
      - kind: integration
        ref: "apps/server/test/recontact.test.ts#a contact that comes back after an unblock"
        status: pass
      - kind: integration
        ref: "apps/server/test/recontact.test.ts#a block is never undone by a confirmation"
        status: pass
      - kind: other
        ref: "static guard: rg -U --pcre2 count of INSERT OR IGNORE INTO contact in core/contacts.ts = 0"
        status: pass
    human_judgment: false
  - id: D5
    description: "No message is created between people who are no longer active contacts, even when the contact ends between the resolution and the commit, or before a held send is confirmed; the refusal is the unknown-recipient answer and the quota is given back"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/recontact.test.ts#answers the unknown-recipient refusal when the contact ends between the resolution and the commit, and writes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/recontact.test.ts#closes a held send whose contact ended before it was confirmed: 409, and no message"
        status: pass
    human_judgment: false
  - id: D6
    description: "Block oracle: after a delete and after a block of identical pairs everything the other person can read (rows, /contacts, /envois, /envois/:id, /messages, list_sent, find_contacts, send_message) is equal apart from ids and moments; a new link and a claim of theirs look unanswered in both cases until the viewer acts; after a block the viewer cannot accept or confirm, after a delete they can"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/block-oracle.test.ts#1. indistinguishability: what the other person can read"
        status: pass
      - kind: integration
        ref: "apps/server/test/block-oracle.test.ts#2. re-contact, route (a): a new link and a claim of the other person"
        status: pass
    human_judgment: false
  - id: D7
    description: "Send order: send_message to a deleted or blocked ex-contact, and from a blocked person, tainted and at the edge of every cap, returns the unknown-name text and leaves the send buckets, send_fanout, pending_send, message, credit_ledger and notification unchanged; only the per-grant call bucket moves, by exactly one, like an unknown name"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/block-oracle.test.ts#3. send order: a refused send costs what an unknown name costs"
        status: pass
    human_judgment: false
  - id: D8
    description: "An erased message closed by the action and one that ran out render the same fact (Texte = Effacé) and sentence; messages the blocker sent before the block stay with the blocked person, who can accept or refuse them, the blocker sees the outcome and can recall them while not transmitted; no e-mail for a delete, block or unblock"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/block-oracle.test.ts#4. erasure parity: a message closed by the action and one that ran out"
        status: pass
      - kind: integration
        ref: "apps/server/test/block-oracle.test.ts#5. messages sent before the block stay with the blocked person"
        status: pass
      - kind: integration
        ref: "apps/server/test/block-oracle.test.ts#6. no e-mail for a delete, a block or an unblock"
        status: pass
    human_judgment: false
  - id: D9
    description: "Tone and clarity of the « Vous avez bloqué cette personne » page, and the residual wording about what an answer reveals, read by a person at 320 px and with a screen reader"
    verification: []
    human_judgment: true
    rationale: "The test proves the exact copy, the absence of an accept control and the status; the visual pass and the critique gate are the phase-end review of 05-09"

duration: 40min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 06: Silent block rules, re-contact and the block oracle Summary

**A block now silently refuses the blocked person's invitations and silences their claims, a delete or an unblock can be followed by a new two-sided confirmation that reactivates the removed rows (blocked rows never), the send commit requires both directed rows active, and three suites prove that the other person cannot tell a block from a delete.**

## Performance

- **Duration:** about 40 min (17:20 to 18:00 UTC), 3 tasks, 10 files (3 created, 7 modified)
- **Commits:** 5 of this plan (RED then GREEN for tasks 1 and 2, tests for task 3) plus 2 commits of the phase-7 planner that landed on the same branch in the window (`5574243`, `27d7fd0`): `git rev-list --count` reads 7, the plan's own are `6dfe128`, `b573332`, `8c0f320`, `869f1bc`, `9295a5e`
- **Suite:** 71 test files, 1837 vitest tests (1812 before, plus 10 in `block-rules`, 8 in `recontact`, 7 in `block-oracle`), 43 node tests, typecheck and Biome clean

## Accomplishments

- **Blocker side.** `getInvitationForViewer` returns `blocked_by_viewer { inviterEmail }` after the invalid and expiry checks, with one read of the viewer's row. The page renders it for the GET and for both POSTs before any writer is called, and the claim and decline UPDATEs carry the same guard, so a block landing in between still writes nothing. The creator's link stays `open`, so their `/contacts` row is byte-identical before and after.
- **Blocked side.** The claim UPDATE sets `silenced_at = claimed_at` when the inviter holds a blocked row toward the claimer. The `contact_request` notification statement requires `silenced_at IS NULL`, so no row and no e-mail exist; `listContactsPage.requests`, `getRequestForInviter`, `confirmRequest` and `rejectRequest` ignore silenced claims; `pendingLinks`, `openInvitationsCount` and `createInvitation`'s in-statement count use one predicate that treats a silenced claim as an unanswered link.
- **Read-time expiry.** Requests, accepted rows, the request page, confirm, refuse, and the invitee reopening a claimed link all stop at `expires_at`, silenced or not, with no write.
- **Re-contact.** `contactFromInvitation` (now exported) is an upsert on `(owner_id, contact_user_id)` whose `DO UPDATE ... WHERE contact.status = 'removed'` reactivates a removed row with a fresh id, `created_at = status_at = confirmation time` and the new `invitation_id`, leaves an active row as it is, and never touches a blocked one. `confirmRequest` additionally refuses any pair with a blocked row.
- **Send commit.** The message `INSERT ... SELECT` (plain and held-send variants) is conditioned on both directed rows being active. When nothing is stored and either row is not active, the result is `unknown_recipient`, ahead of the waiting-cap mapping, and `admitAndCommit` releases the quota.
- **Gate-6 proofs.** `otherPersonView` collects what the other person can read (their contact, message, invitation and notification rows by role and relative time, the HTML of `/contacts`, `/envois`, each `/envois/:id`, `/messages`, and the answers of `list_sent`, `find_contacts`, `send_message`). Two mutation checks confirmed the tests catch a regression: making the other person's row mode-dependent fails the three oracle cases, and removing `silenced_at IS NULL` from the notification statement fails two `block-rules` cases.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] resolve-contact fixture seeded a contact in one direction only**
- **Found during:** Task 3 (full-suite run)
- **Issue:** `seedContact` in `resolve-contact.test.ts` inserted only the owner's row. A real confirmed contact has both directed rows, and since Task 2 the send commit requires both (decision P6), so three tests sending to a seeded contact were refused.
- **Fix:** an `active` seed also inserts the reverse active row; blocked and removed seeds are unchanged.
- **Files modified:** `apps/server/test/resolve-contact.test.ts`
- **Verification:** `resolve-contact.test.ts` 33 passed, full suite green
- **Commit:** `9295a5e`

**2. [Rule 1 - Bug] normaliseForCompare missed ids ending with - or _**
- **Found during:** Task 3 (full-suite run, one failure)
- **Issue:** the id pattern ended with `\b`, which does not match after `-` or `_` followed by a quote or slash, so an id such as `msg_...-` stayed in the compared text and two identical scenarios compared different (about 1 id in 32).
- **Fix:** the end of the id is a negative lookahead on the id alphabet; ISO moments are also normalised there.
- **Files modified:** `apps/server/test/helpers/phase5.ts`
- **Verification:** 40 further runs of the oracle suite (30 of them with `contact-end` and `contact-pages`, some under load) all green
- **Commit:** `9295a5e`

**Total deviations:** 2 auto-fixed (2 Rule 1, both test-side). **Impact:** none on product behaviour.

### Adaptations without a rule number

- `otherPersonView(person, viewer, at, replacements)` takes the viewer as an object and the action time, not `(person, viewerEmail)`: the helper needs the viewer's id, name and e-mail and the time of the action to express moments relative to it. It must be called only once the two are no longer contacts (it asks `send_message` to write to the viewer, refused without a write).
- `getRequestForInviter` gained a `now` parameter (read-time expiry); its one caller, `contact-request.tsx`, passes `Date.now()`.
- `acceptInvitation` reads the notification back after the batch so a silenced claim returns `notificationId: null`; the phase-3 callers need no change.
- The oracle cases run on two pairs built once; the re-contact case (2) is the last describe of the file because its delete-side path makes the pair contacts again, which would invalidate the send-order case if it ran first. The numbering of the plan is kept in the titles.
- The static guard on `INSERT OR IGNORE INTO contact` counts 0 in `contacts.ts` (it was 1 before Task 2).
- Case (4) compares the closed message with one that ran out by editing `expires_at` into the past (stored state `delivered`, bytes present), which is the read-time situation between `expires_at` and the hourly run; the hourly purge itself is 05-07.
- One oracle failure was seen once in about 45 runs after fix 2 (in a three-file run); it was not reproduced in 42 further runs and its cause was not identified. The suite is deterministic apart from random ids and timestamps, which the normaliser covers; if it reappears, `diffOf` prints the first differing position.

## Authentication Gates

None.

## Issues Encountered

None beyond the two fixes above. No Cloudflare or Resend command was run, and no production value was touched.

## Known Stubs

None.

## Threat Flags

None. No new table, endpoint or trust boundary beyond the plan's register. T-05-26 (claim and decline guards, silenced claims never shown, mailed or confirmable, blocked pairs unconfirmable), T-05-28 (upsert WHERE, direct statement test on a blocked, a removed and an active row), T-05-29 (message insert conditioned on both active rows, held send ends on the 409 page), T-05-30 (notification statement and outbox test), T-05-31 (resolution first, unknown-name text, row-count and content comparison) are mitigated and tested; T-05-27 is the accepted residual stated on the pages and proven as byte-identical until the viewer acts.

## Hand-offs

- **05-07 (hourly run):** the stored state of an unconfirmed claim stays `claimed` until the run sets it `expired` (P32 step 2); every surface already hides it from `expires_at`, so the run changes nothing visible. A silenced claim must be included in that step (it is `claimed` with `silenced_at` set).
- **05-08 (`/securite`):** the block rules and the residual (an answer shows « not blocked », silence shows nothing) are now implemented exactly as the UI-SPEC D44 text states.
- **05-09 (review gate):** the new page is `/invitations/:token` in the blocked state (status 200, focus shell, one primary action « Voir mes contacts »), for the accessibility and critique passes in light and dark.
- **Phase 6 (magic link):** the pair write is the single reactivating upsert; any new path that creates a contact must go through it.

## Self-Check: PASSED

- Created files exist: `apps/server/test/block-rules.test.ts`, `apps/server/test/recontact.test.ts`, `apps/server/test/block-oracle.test.ts`.
- Commits are ancestors of HEAD: 6dfe128, b573332, 8c0f320, 869f1bc, 9295a5e.
- Acceptance greps: `silenced_at` in contacts.ts 7 (at least 4), `blocked_by_viewer` 2, `silenced_at IS NULL` in notify.ts 1, `Vous avez bloqué cette personne` in invitation.tsx 1, `ON CONFLICT` 1, `contact.status = 'removed'` 1, `status = 'active'` in send-message.ts 3 (at least 2), `INSERT OR IGNORE INTO contact` 0, `otherPersonView` in block-oracle 2 or more, `export async function otherPersonView` 1.
- Plan verification: `pnpm -r run test` (1837 + 43), `pnpm -r run typecheck`, `pnpm exec biome check .` all green.
