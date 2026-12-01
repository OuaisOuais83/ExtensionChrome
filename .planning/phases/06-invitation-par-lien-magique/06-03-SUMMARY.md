---
phase: 06-invitation-par-lien-magique
plan: 03
subsystem: invitations-tracer
tags: [tracer, d1-batch, vault, read-only-landing, otp-proof, guarded-claim, release-batch, scanner-safe]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 reconciliation, migration 0013, flag and limits; 06-02 link and code derivation, address HMAC, message id, share builders, log seam, next allow-list
  - phase: 03-envoi-de-brief-entre-contacts
    provides: send seams, Vault seal, contact request and confirmation statements, notification outbox, web reader
  - phase: 04-lecture-dans-claude-sans-danger
    provides: readTaint (egress gate), registerRelayTool, model-facing text rules
provides:
  - src/core/invite/create.ts (createInvitation, openForPair, InvitationDeps)
  - src/core/invite/visitor.ts (findByToken, requestCode, claimInvitation)
  - src/core/invite/sender.ts (invitationForRequest, confirmInvitationRequest)
  - confirmRequestStatements exported from src/core/contacts.ts (confirmRequest now calls it)
  - src/read/invite-text.ts (invitationCreatedText, invitationsClosedText, INVITATION_WITHHELD_TEXT)
  - send_message address branch (flag, address rule, taint gate, then the sealed held invitation)
  - src/pages/invite.tsx (inviteGet, inviteCodePost, inviteAcceptPost) and routes GET|HEAD /i/:token, POST /i/:token/code, POST /i/:token/accepter
  - test/helpers/phase6.ts (inviteByTool, proveMailbox, acceptInvitation, invitationRow, scanAllTables, allTables, mailsTo)
affects: [06-04, 06-05, 06-06, 06-07, 06-08, 06-09, 06-10, 06-11, 06-12]

actuals:
  tokens: 20800
  tasks: 2
  commits: 3
plan_head_before: cd1de08432cac5d45185156c9ffd4d0b2b85adb6
plan_head_after: 7d2e3f7ab8ed82c3c2586000058ec47d828245aa

tech-stack:
  added: []
  patterns:
    - "Held brief: sealed under the pre-derived message id on the invitation row; the message row and its wrap are created only by the sender's confirmation batch"
    - "Guarded batch with dependents conditioned on the first statement (claim) and on the batch's own resolved_at (release); outcome from the first statement's changes"
    - "Read-only link page: one headers helper and one constant title for every /i/:token answer, redirects included"
    - "Better Auth instance built only when a code is really sent (factory), never constructed and left unused in a request"

key-files:
  created:
    - apps/server/src/core/invite/create.ts
    - apps/server/src/core/invite/visitor.ts
    - apps/server/src/core/invite/sender.ts
    - apps/server/src/read/invite-text.ts
    - apps/server/src/pages/invite.tsx
    - apps/server/test/helpers/phase6.ts
    - apps/server/test/invite-tracer.test.ts
    - apps/server/test/invite-scanner.test.ts
  modified:
    - apps/server/src/core/contacts.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/pages/contact-request.tsx
    - apps/server/src/app.ts
    - apps/server/test/message-send.test.ts
    - apps/server/test/phase5-interfaces.test.ts

key-decisions:
  - "The sealed payload of an invitation is JSON.stringify({ v: CANON_VERSION, ...brief }) like a message, so createInvitation takes the validated brief next to the canonical text and digest and the web reader opens the released message unchanged"
  - "The claim batch starts with PRAGMA defer_foreign_keys = true: brief_invitation.request_id points at a contact_invitation row that the same batch inserts from the updated invitation, so the foreign key is checked at the end of the transaction; the outcome is read from results[1]"
  - "The tracer's address branch covers only an address with no account; an existing account that is no contact keeps the phase-3 refusal until 06-07 treats it as a stranger (D76). The flag check comes first, so a closed flag answers the same text for every non-contact address (no account oracle in production)"
  - "The created and replay answer fits the phase-5 output schema as status pending, recipient { contactId: invitation id, email: masked hint } and the digest facts; 06-07 widens the schema (P16) and replaces this shape"
  - "requestCode receives a factory for the Better Auth instance, not the instance"

patterns-established:
  - "Compare large strings in tests as booleans (a === b): a vitest diff of two HTML pages can stall the run for minutes"
  - "D1 allows five compound SELECT terms: scan a table with one aggregate per column, not a UNION per column"

requirements-completed: [INV-01, INV-02, INV-03]

coverage:
  - id: D1
    description: "send_message to an address with no account seals the brief on one brief_invitation row, returns the seven-line answer with the link and the backup code, writes nothing to the address, takes one ledger line, and answers a repeat byte for byte with no second row"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#seals a held brief under the pre-derived id and returns the link and the code, writing nothing to the address"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#answers a repeated call byte for byte and adds no row and no ledger line"
        status: pass
    human_judgment: false
  - id: D2
    description: "No column of any table holds the invited address, the link token or the backup code, and the ciphertext does not contain the brief (scan with a positive control)"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#keeps the address, the token and the code out of every column of every table"
        status: pass
    human_judgment: false
  - id: D3
    description: "The landing is read-only with the sender's name only in the untrusted box; the sign-in code goes only to the address whose HMAC matches with one answer either way; proof, name and decision page show the sender's verified address and no brief"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#shows a read-only landing with the sender's chosen name only inside the untrusted box"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#sends the sign-in code only to the address whose HMAC matches, with the same answer either way"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#proves the mailbox, names the account and shows the decision page without the brief"
        status: pass
    human_judgment: true
    rationale: "The copy and the layout of the landing and decision pages are the UI-SPEC text but the trust-critical review (critique skill, real devices) is the phase's end-of-phase gate"
  - id: D4
    description: "A same-origin acceptance claims the invitation and writes the phase-3 contact request and its notice, with no contact and no message; the sender's confirmation writes both contact rows, the accepted message with its wrap, the contact_confirmed notice and no arrival notice, erases the brief from the invitation; the invitee reads it on the web with the SHA-256 of the canonical text"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#claims on a same-origin POST only: a contact request exists, no contact and no message yet"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#releases the brief in one batch when the sender confirms, with no arrival notice"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#lets the invited person read the brief on the web with the SHA-256 of the canonical text"
        status: pass
    human_judgment: false
  - id: D5
    description: "A tainted session never receives a link or a code and nothing is created; a closed flag answers the fixed text and creates nothing"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#never gives a link or a code to a tainted session and creates nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-tracer.test.ts#answers the flag-off text and creates nothing while invitations are closed"
        status: pass
    human_judgment: false
  - id: D6
    description: "Twenty GET and HEAD with scanner and preview agents leave every table identical; HEAD equals GET minus the body; every /i/:token answer carries one generic title, no description or card tags, and the link-page headers"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-scanner.test.ts"
        status: pass
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK, SMOKE PUBLIC OK)"
        status: pass
    human_judgment: true
    rationale: "A WhatsApp or iMessage preview card is judged on a real phone (UI-SPEC items to confirm by measurement); the server-side head is proven by the tests"

duration: 47min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 03: Tracer of an address-addressed brief, from the tool to the web read Summary

**One brief addressed to a stranger travels every layer: `send_message` seals it on a held invitation and returns the link and the backup code, a read-only `/i/:token` landing, the phase-2 code as the proof of the mailbox, a guarded claim batch, the sender's confirmation batch that releases it as an accepted message, and the invitee's web read with the same SHA-256; the link page is scanner-safe with one generic head.**

## Performance

- **Duration:** 47 min
- **Started:** 2026-12-01T19:20:08Z
- **Completed:** 2026-12-01T20:07:00Z
- **Tasks:** 2
- **Files modified:** 14 (8 created, 6 modified)

## Accomplishments

- `createInvitation`: the address is reduced to an HMAC and a hint, the brief is sealed by the Vault under `invitationMessageId`, and one batch aligns a time-expired row of the pair (D77), inserts the row only while no open row of the pair exists, and writes the single ledger line. A repeat re-derives token and code from the id and epoch and writes nothing; another brief answers `exists`; a claimed invitation answers `accepted_awaiting`.
- `send_message` address branch in the order of D75: closed flag, address rule, taint gate, creation. A tainted session gets only « ENVOI NON EFFECTUÉ… » (no link, no code, no row); the created text is the seven UI-SPEC lines verbatim.
- `claimInvitation`: verified session address whose HMAC equals the row's, re-checked inside the UPDATE; one batch claims, inserts the phase-3 request in state `claimed` with the invitation's expiry and writes the `contact_request` notice; a replay by the claimer answers the same redirect and writes nothing.
- `confirmInvitationRequest`: `confirmRequestStatements` first, then the message (accepted, web, the invitation's id and hash), its wrap next to the ciphertext it opens, and the invitation closed with ciphertext, wrap and HMAC erased; no arrival notice is written (D66).
- `/i/:token` pages: landing (name only in the inline untrusted box, no brief, no address except the visitor's own session address), decision page (sender's verified address, no brief), neutral ended page (404), own-invitation page, code page reuse, acceptance POST; every answer, redirects included, carries the generic title and the link-page headers.

## Task Commits

1. **Task 1: Tracer** - `b87036d` (test, RED), `2cdef38` (feat, GREEN)
2. **Task 2: Scanner-safe /i/:token** - `7d2e3f7` (test, with the redirect header set in `invite.tsx`)

**Plan metadata:** recorded by the `docs(06-03)` commit that adds this file.

## Files Created/Modified

- `apps/server/src/core/invite/create.ts` - `createInvitation`, `openForPair`
- `apps/server/src/core/invite/visitor.ts` - `findByToken`, `requestCode`, `claimInvitation`
- `apps/server/src/core/invite/sender.ts` - `invitationForRequest`, `confirmInvitationRequest`
- `apps/server/src/core/contacts.ts` - `confirmRequestStatements` extracted, `confirmRequest` calls it
- `apps/server/src/read/invite-text.ts` - created text, flag-off text, withheld text
- `apps/server/src/mcp/tools/send-message.ts` - address branch (`addressStep`)
- `apps/server/src/pages/invite.tsx` - landing, decision, neutral, own pages and the three handlers
- `apps/server/src/pages/contact-request.tsx` - confirm of an invitation-born request releases the brief
- `apps/server/src/app.ts` - three routes
- `apps/server/test/helpers/phase6.ts`, `test/invite-tracer.test.ts` (13 tests), `test/invite-scanner.test.ts` (6 tests)
- `apps/server/test/message-send.test.ts`, `test/phase5-interfaces.test.ts` - one stimulus each moved from an unknown address to an unknown name

## Decisions Made

See `key-decisions`. In short: the sealed payload is the message's JSON, the claim batch defers its foreign key, the address branch is scoped to accounts-less addresses until 06-07, the created answer fits the old output schema as a stop-gap, and `requestCode` takes a factory.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] Foreign key between the invitation and its request row**
- **Found during:** Task 1 (first claim)
- **Issue:** `brief_invitation.request_id` references `contact_invitation(id)` and the plan's order updates the invitation before the request row exists: `FOREIGN KEY constraint failed` (HTTP 500).
- **Fix:** `PRAGMA defer_foreign_keys = true` as the batch's first statement; the claim outcome is therefore read from `results[1]`, not `results[0]`.
- **Files modified:** `apps/server/src/core/invite/visitor.ts`
- **Verification:** tracer test (claim, replay, confirm) green
- **Committed in:** `2cdef38`

**2. [Rule 1 - Bug] A Better Auth instance built and left unused hangs the next request**
- **Found during:** Task 1 (code request test)
- **Issue:** the page built `createAuth(...)` before `requestCode` decided whether to send. On a mismatching address the instance was never used, and the next request (matching address) hung until the test timeout. Reproduced and isolated; building the instance only when `callAuth` runs removes it.
- **Fix:** `requestCode(env, makeAuth, ...)` takes a factory and calls it only on a real send (plan said `auth`).
- **Files modified:** `apps/server/src/core/invite/visitor.ts`, `apps/server/src/pages/invite.tsx`
- **Verification:** `invite-tracer.test.ts#sends the sign-in code only to the address whose HMAC matches`
- **Committed in:** `2cdef38`

**3. [Rule 3 - Blocker] Existing suites send to an address and expect the phase-3 refusal**
- **Found during:** Task 1 (full suite: five failures)
- **Issue:** the plan's verify requires the phase-3/5 suites green, while a literal « any `to` with @ that names no contact » branch turned the sends of block-oracle, contact-end, contacts-confirm and send-tracer (addresses of existing non-contacts) and two unknown-address stimuli into invitations.
- **Fix:** the address branch covers only an address with no account; an existing account that is no contact keeps the phase-3 refusal until 06-07 (D76). Two tests whose stimulus was a truly unknown address now use an unknown name (`message-send.test.ts`, `phase5-interfaces.test.ts`). Recorded in the ledger (see Known Stubs and gaps).
- **Files modified:** `apps/server/src/mcp/tools/send-message.ts`, `test/message-send.test.ts`, `test/phase5-interfaces.test.ts`
- **Verification:** full suite 2045 passed, 43 node tests
- **Committed in:** `2cdef38`

**4. [Rule 3 - Blocker] The output schema is golden-pinned and has no « invitation » status**
- **Found during:** Task 1 (tool result)
- **Issue:** the SDK rejects a non-error result with no structured content when an output schema is declared, and the plan keeps schema and description byte-identical.
- **Fix:** the result carries `status: "pending"`, `recipient { contactId: invitation id, email: masked hint }`, the digest facts and `expiresAt`; never the address, the link or the code. 06-07 replaces it with its widened schema.
- **Files modified:** `apps/server/src/mcp/tools/send-message.ts`
- **Verification:** `tool-surface.test.ts` unchanged and green; replay answers identical text and structure
- **Committed in:** `2cdef38`

### Differences of form, not behaviour

- `createInvitation` takes the validated `brief` in its input (the payload sealed is the message JSON); `claimInvitation` also returns the notification id so the page dispatches the `contact_request` e-mail like phase 3; `requestCode` has an optional `now`.
- `confirmRequestStatements` is a non-async function returning a promise (the notification id is derived asynchronously), so the plan's `export function` gate holds.
- Redirects under `/i/:token` carry the page CSP and `nosniff` too (`withInviteHeaders`), found by the scanner test.
- The web reading page shows the text inside the labelled untrusted box and the read-only copy field; the tracer asserts both and nothing else.

---

**Total deviations:** 4 auto-fixed (2 blocker rule 3 on the plan's own interfaces, 1 blocker on existing suites, 1 bug). **Impact on plan:** none on the contract of the path; 06-07 must fold in the existing-account case and the schema.

## Issues Encountered

- A vitest diff of two HTML pages stalled a run for minutes; the tests compare large strings as booleans.
- D1 refuses a UNION of many columns (five compound terms); the table scan uses one aggregate per column.

## Known Stubs

- `apps/server/src/pages/invite.tsx`: the acceptance redirect `/premiers-pas/<id>`, the own-invitation action `/partager/<id>` and the link `/securite#invitations` point to pages that later plans build (06-04, 06-08, 06-12); the landing and decision pages carry no refuse, report or Google path yet (06-05, 06-06). The code page is the phase-2 `CodePage`, whose « Changer d'adresse e-mail » link carries the typed address in its query until 06-04 replaces it. Recorded in `.planning/WINDOWS.md`.
- `apps/server/src/mcp/tools/send-message.ts`: existing accounts that are no contact and the structured shape (above); the exists and accepted-awaiting outcomes answer the withheld text until 06-07. Recorded in `.planning/WINDOWS.md`.

## Threat Flags

None beyond the plan's register. T-06-07 (tainted session: no row, no link, no code), T-06-08 (twenty GET and HEAD leave every table identical), T-06-09 and T-06-10 (claim bound to the verified HMAC, re-checked in the UPDATE, one guarded batch, replay writes nothing), T-06-11 (no message row and `/messages/<id>` 404 before the confirmation), T-06-12 (generic title, no card tags) and T-06-13 (same-origin check first on both POSTs) are covered by tests; nothing was installed (T-06-SC-03).

## User Setup Required

None. Nothing was deployed, no remote Cloudflare or Resend command was run, and `apps/server/wrangler.jsonc` is untouched (`INVITATIONS_ENABLED "false"`, empty legal values).

## Next Phase Readiness

- 06-04 adds the P41 closed page (503, `StatusCode` has no 503), the per-IP bucket, the P34 variant of the code page with its `/i/` notice and the `/premiers-pas/:id` guide; the headers helper (`withInviteHeaders`) and the constant title are in `invite.tsx`.
- 06-05 adds the silenced claim (the `contact_invitation` insert and notification are in `claimInvitation`); 06-07 unifies existing accounts and the output schema; 06-09 turns the withheld branch into the held send; 06-10 gives the e-mails and P44 their invitation variants (the plain phase-3 mails are sent today).
- Production stays closed: nothing in this plan opens the flag.

---
*Phase: 06-invitation-par-lien-magique*
*Completed: 2026-12-01*

## Self-Check: PASSED

- Files exist: `apps/server/src/core/invite/create.ts`, `visitor.ts`, `sender.ts`, `apps/server/src/read/invite-text.ts`, `apps/server/src/pages/invite.tsx`, `apps/server/test/helpers/phase6.ts`, `test/invite-tracer.test.ts`, `test/invite-scanner.test.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `b87036d`, `2cdef38`, `7d2e3f7`; `git rev-list --count cd1de08..HEAD` measured 3 before this file.
- Acceptance greps: `export async function createInvitation` 1, `export async function confirmInvitationRequest` 1, `export function confirmRequestStatements` 1, `confirmInvitationRequest(` in `contact-request.tsx` 1, `"/i/:token/accepter"` in `app.ts` 1, `message_received` in `sender.ts` 0, `X-Robots-Tag` in `invite.tsx` 1, `no-referrer` 3, `og:|twitter:` 0.
- Verification: `pnpm -r run test` green (2045 vitest, 43 node tests), `pnpm -r run typecheck` and `pnpm exec biome check .` clean, `smoke-local.sh` printed `SMOKE OK` and `SMOKE PUBLIC OK`.
