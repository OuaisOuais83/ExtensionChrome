---
phase: 06-invitation-par-lien-magique
plan: 09
subsystem: invitations-egress-gate
tags: [d1, migration, table-rebuild, taint-gate, held-send, confirmation-page, hono-jsx, vault]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 brief_invitation, INVITE_LIMITS and the pending_send as-built DDL; 06-03 createInvitation and the claim; 06-07 the address path of send_message, the caps inside the INSERT, invitationExistsWithheldText; 06-08 /partager/:id with its cree and deja-en-attente flashes
  - phase: 04-lecture-dans-claude-sans-danger
    provides: holdSend, the taint window, /confirmer/:id, /envois-en-attente, the caps of held sends and the « limit at confirmation » rendering
provides:
  - Migration 0014_pending_send_invitee (pending_send rebuilt: nullable recipient columns, invitee_hmac, exactly-one check, invitation dedupe index), applied and proven on a populated database at 0012
  - holdSend invitation variant (typed address only inside the Vault-sealed envelope, HMAC beside it), openPending and getPendingView and listOpenPendings for it
  - send_message for a tainted session: the held result (five lines, status pending) or the « link withheld » text, never a link and never a code
  - createInvitation option heldSend and createHeldInvitation (send units, then the creation that consumes the held request in the same batch)
  - /confirmer/:id invitation variant, its outcomes at confirmation (created, already open, caps, service limit, closed flag) and the invitation rows of /envois-en-attente
affects: [06-10, 06-11, 06-12]

actuals:
  tokens: 21800
  tasks: 2
  commits: 4
plan_head_before: 23e2c0d848f9cc31ece690600fd1d7cfc2659e97
plan_head_after: c70a2121126655336099ba6f8c973dceb6bbbff0

tech-stack:
  added: []
  patterns:
    - "A held send carries either a recipient user or an invitee HMAC (never both, never neither), enforced by a CHECK; the typed address exists only inside the sealed envelope"
    - "The pending list line builder is split by role (pendingResultLines) so the invitation text rewrites line 3 and the end of line 5 and takes the other lines from the phase-4 builder"
    - "The held request is consumed by the same D1 batch that creates the invitation (INSERT conditioned on the open request and its HMAC, UPDATE conditioned on the new row), so neither can exist without the other"

key-files:
  created:
    - apps/server/migrations/0014_pending_send_invitee.sql
    - apps/server/test/invite-egress.test.ts
    - apps/server/test/invite-confirmer.test.ts
  modified:
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/core/invite/create.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/mcp/register.ts
    - apps/server/src/read/invite-text.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/invite-tracer.test.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/block-oracle.test.ts
    - apps/server/test/read-log-canary.test.ts
    - apps/server/test/helpers/phase5.ts
    - apps/server/test/helpers/phase6.ts

key-decisions:
  - "The migration is 0014 (0013 is 0013_invitations of plan 06-01); the migration pin moved to 0014 on purpose (phase5-interfaces pins the highest file, phase4-interfaces pins the position of 0012 and 0013 and the count of fourteen)"
  - "The sealed envelope of a held invitation is { v: 1, address, brief } rather than the plan's { v: 1, address, canonical }: createInvitation seals the six fields under the message id, so the fields are what the confirmation needs; the canonical text is recomputed from them and proven against the stored SHA-256"
  - "Rebuild pattern: PRAGMA defer_foreign_keys = true, CREATE pending_send_v2, INSERT ... SELECT every column, DROP, RENAME, recreate both indexes under their names (the pattern of 0010_notification_send_pending.sql; D1 refuses PRAGMA foreign_keys = OFF)"
  - "A tainted session with a pending invitation to the address (any brief) gets the withheld text as a normal result with a structured invitation { outcome: exists, indice } and no link; a claimed one keeps the accepted-awaiting text; every other tainted address send is held, so nothing a tainted Claude can read depends on the state of the address"
  - "At confirmation an invitation already open (pending, claimed, same brief or another) closes the held request without creating anything and lands on /partager/<existing id>?msg=deja-en-attente; the loser of two parallel confirmations lands on the same share page"
  - "When the next slot of the 24-hour cap falls after the held request's validity, the limit rendering uses the phase-4 closing « Cette demande aura expiré » instead of the UI-SPEC sentence « tant que cette demande reste valable », which would promise the impossible"
  - "pending_decision log values are reused (confirmed, duplicate, refused_cap, already_decided): no new enum value; invitation_create carries the outcome"

patterns-established:
  - "A held-send variant is a new kind of the same row, opened by the same Vault subject (pnd_<id>); the page and the list branch on the opened view, never on a flag stored beside it"
  - "Oracle suites that sent to the address of an ex-contact while tainted now compare the held cost of that address with the held cost of a stranger's (same request, notice and bucket slot, nothing else) instead of asserting that nothing is written"

requirements-completed: []  # INV-01 is also declared by 06-10, 06-11 and 06-12, which have no SUMMARY yet (shared-ID gate, #2388)

coverage:
  - id: D1
    description: "A tainted session that names an address gets the held result of the phase-4 gate (invitation variant), writes no invitation and receives no link and no code, on every path (new address, same request again, pending invitation with the same or another brief, claimed invitation)"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#holds the send: five lines, status pending, no invitation, the address only sealed"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#answers the same call again with the same held request and no second row"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#gives an existing invitation's link to nobody: the withheld text, nothing written"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#keeps the accepted-awaiting text, with no link and no code, for a claimed invitation"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#never lets a link or a code reach a tainted session, on any path"
        status: pass
    human_judgment: false
  - id: D2
    description: "The typed address of a held send exists only inside its Vault-sealed envelope with its HMAC beside it; the phase-4 caps of held sends apply unchanged; held sends to contacts behave as before"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#seals a versioned envelope under the pending id and opens it back to the exact address"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#keeps the phase-4 caps of held sends for held invitations"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#creates nothing for a phase-4 held send to a contact: it is held exactly as before"
        status: pass
    human_judgment: false
  - id: D3
    description: "Migration 0014 keeps every row and every index of a populated pending_send (proven on a scratch copy of the 0007 table, on the local dev database and on a database at 0012 receiving 0013 and 0014 together) and refuses a row with both or neither recipient"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#keeps every row and every index of a populated phase-4 table, and refuses a row with both or neither recipient"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-egress.test.ts#is the rebuild of the 0007 table: both recipient columns nullable, invitee_hmac, exactly-one check, the invitation dedupe index"
        status: pass
      - kind: other
        ref: "wrangler d1 migrations apply (local dev database 46 rows before and after, identical checksums; scratch database at 0012 with 3 rows, 0013 and 0014 applied together, rows identical, foreign_key_check empty)"
        status: pass
    human_judgment: false
  - id: D4
    description: "/confirmer/:id for a held invitation shows the exact typed address labelled as unverified, the warning, the invitation consequence and decision line, the Claude-written text in the self-claude box and the phase-4 buttons in their order"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#shows the exact address, its warning, the invitation consequence and the phase-4 buttons"
        status: pass
    human_judgment: false
  - id: D5
    description: "Confirming creates the invitation with the untainted rules and the held request is closed in the same batch; the link appears first on /partager/:id; an invitation already open, a race, a cancel and a foreign origin or account behave as specified"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#creates the invitation on confirmation, closes the held send with it and shows the link on the share page"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#creates nothing new when an invitation for the address was created in the meantime"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#resolves two confirmations in parallel to one invitation and the same share page"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#cancels like a phase-4 held send: nothing is created"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#refuses a confirmation from another origin and another account, like phase 4"
        status: pass
    human_judgment: false
  - id: D6
    description: "A limit at confirmation (24-hour cap with date and time, young account, open invitations, service limit in the breaker's words, closed flag) renders the phase-4 limit page with the invitation rows, keeps the request open and writes nothing"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#refuses at the daily cap with the date and the time of the next slot, and writes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#says the request will have expired when the next slot is after its validity"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#refuses a young account at its smaller cap"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#refuses at the cap of invitations waiting for an answer"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#refuses with the service limit after three reports against the sender, in the words of the breaker"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#refuses while invitations are closed, and keeps the request"
        status: pass
    human_judgment: false
  - id: D7
    description: "/envois-en-attente lists a held invitation by its address with the invitation meta line and leaves contact rows as they are; reading /confirmer/:id and the list ten times writes nothing"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#lists a held invitation by its address, and leaves the contact rows as they are"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-confirmer.test.ts#writes nothing when /confirmer/:id and /envois-en-attente are read ten times"
        status: pass
    human_judgment: false

duration: 29min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 09: Held invitation sends, taint-first address path and the /confirmer invitation variant Summary

**A tainted session that names an address gets the phase-4 held result (the typed address only inside a Vault-sealed envelope, its HMAC beside it, in a rebuilt `pending_send`) and never a link or a code; the human sees the exact unverified address on `/confirmer/:id`, and confirming runs the untainted creation rules, closes the held request in the same batch and lands on `/partager/:id` where the link appears for the first time.**

## Performance

- **Duration:** 29 min
- **Started:** 2026-12-01T21:54:45Z
- **Completed:** 2026-12-01T22:23:37Z
- **Tasks:** 2
- **Files modified:** 19 (3 created, 16 modified)

## Accomplishments

- Migration `0014_pending_send_invitee.sql` rebuilds `pending_send` (nullable `recipient_id` and `recipient_contact_id`, `invitee_hmac` with a length check, `CHECK ((recipient_id IS NULL) <> (invitee_hmac IS NULL))`, the contact id travelling with the recipient, both original indexes recreated under their names, and `pending_send_invite_dedupe`). Row preservation is proven three ways: a test on a populated scratch copy of the 0007 table (rows, indexes, foreign keys and the two CHECKs), the local dev database (46 rows before and after, identical checksums of ids, statuses, sizes, times and ciphertext lengths), and a scratch database at 0012 populated with three rows that then received 0013 and 0014 together, as production will at deploy (rows identical, three indexes, `PRAGMA foreign_key_check` empty).
- `holdSend` takes an invitation variant (`senderId, inviteeHmac, address, brief, digest`); the payload is a versioned envelope sealed under the same Vault subject `pnd_<id>`. `openPending`, `getPendingView` (new `invitation` view with the opened address) and `listOpenPendings` (title = typed address, row kind) read it; a decided invitation request carries no address (it was sealed and is gone).
- `send_message` (flag open, tainted session): a claimed invitation keeps the accepted-awaiting text; a pending one (any brief) answers « une invitation existe déjà … il n'est pas affiché ici » as a normal result with no link; otherwise the send is held under the phase-4 caps and answered with the five lines of the UI-SPEC row (lines 1, 2 and 4 taken from the phase-4 builder through the new `pendingResultLines`), `status: "pending"`, a confirmation URL and no recipient. The `send_pending` notice is announced through `announceHeldSend`, now shared with the egress wrapper.
- `createInvitation` takes `{ heldSend: { pendingId } }`: the INSERT also requires the open request with the same HMAC, the batch ends with the `UPDATE pending_send ... confirmed` conditioned on the new row, and an invitation already open closes the request without creating anything. `createHeldInvitation` takes the phase-4 send units first and gives them back when nothing was created.
- `/confirmer/:id` renders the invitation variant (address at heading size, « Adresse indiquée par votre Claude, non vérifiée », the warning, the invitation consequence, the decision line, the self-claude box, the phase-4 buttons); the confirm POST maps created to `/partager/<id>?msg=cree`, an open invitation to `?msg=deja-en-attente`, and the 24-hour cap, young-account cap, open-invitation cap, service limit, send-unit caps and closed flag to the phase-4 limit page with the invitation rows (the request stays open). `/envois-en-attente` lists the row with « Invitation : cette adresse n'est pas dans vos contacts. ».

## Task Commits

1. **Task 1 RED: held invitation sends, taint-first tool paths and the 0014 rebuild** - `aaa278b` (test)
2. **Task 1 GREEN: migration 0014, holdSend invitation variant, the tool's tainted address path** - `de98fdf` (feat)
3. **Task 2 RED: /confirmer invitation variant, outcomes at confirmation and /envois-en-attente rows** - `31865dd` (test)
4. **Task 2 GREEN: createInvitation heldSend, /confirmer and /envois-en-attente invitation variants, adapted oracle suites** - `c70a212` (feat)

**Plan metadata:** recorded by the `docs(06-09)` commit that adds this file.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] Migration numbered 0014, not 0013**
- **Found during:** Task 1
- **Issue:** `0013_invitations.sql` (plan 06-01) already holds the number; the plan's file name `0013_pending_send_invitee.sql` would collide. The orchestrator carry-over asked for 0014.
- **Fix:** `0014_pending_send_invitee.sql`; the acceptance greps ran against that path (both equal 1); the interface pins moved to 0014 on purpose (`phase5-interfaces` pins the highest file and a count of fourteen, `phase4-interfaces` pins 0012 and 0013 by position and the same count).
- **Files modified:** migration, `test/phase4-interfaces.test.ts`, `test/phase5-interfaces.test.ts`
- **Commit:** `aaa278b`, `de98fdf`

**2. [Rule 1 - Bug] Envelope carries the brief fields, not the canonical text**
- **Found during:** Task 1
- **Issue:** the plan sealed `{ v: 1, address, canonical }`, but `createInvitation` seals the six brief fields under the message id and the confirmation page needs them as fields; the canonical Markdown has no parser back.
- **Fix:** the envelope is `{ v: 1, address, brief: { six fields } }`; the canonical text and its SHA-256 are recomputed on opening and compared with the stored hash before anything is shown or created.
- **Files modified:** `src/core/policy/egress.ts`
- **Commit:** `de98fdf`

**3. [Rule 1 - Bug] Tests that encoded the old tainted-address refusal were adapted**
- **Found during:** Task 1 and Task 2 full-suite runs
- **Issue:** a tainted session's address send used to be a refusal that writes nothing (06-07 safety branch, `INVITATION_WITHHELD_TEXT`); it is now a held send, by design. `invite-tracer` and `read-log-canary` asserted `isError`; `model-text` imported the removed constant; `block-oracle` (cases 1, 2 and 3) and `contact-end` compared texts or costs that now carry a random pending id, a validity time and one request, one notice and one bucket slot.
- **Fix:** `INVITATION_WITHHELD_TEXT` removed (the held text replaces it); the two suites assert the held result; `normaliseForCompare` and `addressShape` normalise the `/confirmer/<id>` and « jusqu'à HH:MM UTC » of a held answer; `block-oracle` case 3 now proves that an ex-contact's address and a stranger's cost exactly the same held request, notice and slot and write nothing else, and that a name that matches nobody still writes nothing. The account-existence oracle stays closed: no sender-visible difference was introduced.
- **Files modified:** `test/invite-tracer.test.ts`, `test/model-text.test.ts`, `test/read-log-canary.test.ts`, `test/block-oracle.test.ts`, `test/helpers/phase5.ts`, `test/helpers/phase6.ts`
- **Commit:** `de98fdf`, `c70a212`

**4. [Rule 1 - Bug] Limit closing sentence adjusted when the next slot is after the request's validity**
- **Found during:** Task 2 design
- **Issue:** the UI-SPEC sentence « Vous pourrez confirmer à nouveau à partir du {date} à {heure}, tant que cette demande reste valable » is false when the next slot of the 24-hour cap falls after the 30 minutes a held request stays valid (the usual case).
- **Fix:** the date-and-time sentence is shown when the slot is inside the validity; otherwise the phase-4 closing « Cette demande aura expiré : demandez à votre Claude de préparer l'envoi à nouveau » (both covered by tests).
- **Files modified:** `src/pages/confirmer.tsx`
- **Commit:** `c70a212`

**5. [Rule 2 - Missing critical] Decided and unreadable states of a held invitation**
- **Found during:** Task 2
- **Issue:** the decided page assumed a recipient e-mail, which an invitation request no longer has after confirmation (its address was sealed and purged), and « Il est parti » is wrong for an invitation.
- **Fix:** `PendingView` decided variant carries `recipientEmail: string | null` and `invitation`; the page omits the recipient row and says « L'invitation a été créée … Son lien figure dans la rubrique « Contacts » ». The list shows « Adresse non affichable » for an invitation row whose envelope cannot be opened, so the person can still close it.
- **Files modified:** `src/core/policy/egress.ts`, `src/pages/confirmer.tsx`, `src/pages/envois-en-attente.tsx`
- **Commit:** `c70a212`

**Total deviations:** 5 auto-fixed (1 blocker, 3 bugs, 1 missing critical). **Impact on plan:** none on scope; the behaviour of every phase-4 held send to a contact is unchanged (the whole phase-4 suites pass untouched).

## Issues Encountered

- `pnpm exec tsc --noEmit` is red between `de98fdf` and `c70a212` (the pages still switch on the old view kinds); it is green at HEAD. No hook runs a typecheck at commit.
- The first full-suite run after Task 2 failed five tests in three suites (item 3 above); all were consequences of the intended behaviour change and are fixed in `c70a212`.

## Known Stubs

None. Every value the pages render comes from the opened envelope or the database.

## Threat Flags

None. The new surface is the confirmation POST of a held invitation (same-origin, owner in the WHERE, unchanged phase-4 gate) and a table rebuild; both are in the plan's threat model (T-06-41 to T-06-45): no link or code reaches a tainted session (tested on every path), the address exists only inside the sealed envelope (scan of every column with a positive control), the rebuild preserves rows and indexes (three proofs above), the confirmation is forged-origin and foreign-account safe, and two confirmations create one invitation.

## Self-Check: PASSED

- Files exist: `apps/server/migrations/0014_pending_send_invitee.sql`, `apps/server/test/invite-egress.test.ts`, `apps/server/test/invite-confirmer.test.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `aaa278b`, `de98fdf`, `31865dd`, `c70a212`; `git rev-list --count 23e2c0d..HEAD` measured 4 at the time of writing.
- Acceptance greps: `pending_send_invite_dedupe` in the migration 1, `RENAME TO pending_send` 1, `inviteeHmac` in egress.ts 12, `invitationHeldText` in send-message.ts 2, `heldSend` in create.ts 14, `Adresse indiquée par votre Claude` in confirmer.tsx 1, `deja-en-attente` in confirmer.tsx 1, `cette adresse n'est pas dans vos contacts` in envois-en-attente.tsx 1.
- Verification: `wrangler d1 migrations apply relay-db --local` applied 0014; `pnpm -r run test` green (2208 vitest, 43 node tests); `pnpm -r run typecheck` and `pnpm exec biome check .` clean; `smoke-local.sh` printed `SMOKE OK` and `SMOKE PUBLIC OK`. Nothing was deployed and no remote Cloudflare or Resend command was run; `wrangler.jsonc` is untouched.
