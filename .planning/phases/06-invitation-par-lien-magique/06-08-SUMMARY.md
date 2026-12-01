---
phase: 06-invitation-par-lien-magique
plan: 08
subsystem: invitations-sender-surfaces
tags: [share-page, retire, sender-facing-state, read-time-expiry, contacts-section, daily-counter, hono-jsx]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 brief_invitation and INVITE_LIMITS; 06-02 deriveLink, shareText, waLink, mailtoLink; 06-03 createInvitation and the claim; 06-06 refuse and report (declined, reported); 06-07 caps inside the INSERT, inert rows, service limit
  - phase: 05-suivi-rappel-et-blocage
    provides: confirmation page pattern (safe option first, solid danger), /contacts sections, silenced claims
provides:
  - P42 /partager/:id in every variant (pending, claimed, confirmed, refused, not confirmed, expired, retired) with the link, WhatsApp and e-mail share links, the share text and the backup code
  - P43 /partager/:id/retirer, the retire that erases the held brief in one batch
  - state.ts, the single home of the read-time expiry rule and of the sender-facing mapping (inert and silenced as pending, reported as refused)
  - /contacts section « Invitations avec un message », requests born from an invitation, helper with the applicable cap and one service-limit sentence, three flashes, how-to line
affects: [06-09, 06-10, 06-11, 06-12]

actuals:
  tokens: 27400
  tasks: 2
  commits: 4
plan_head_before: d2b26c09ec6301337ebf61da093157865097a0d0
plan_head_after: 609f9f5fbe2f8407dbb0ce992c7610e3cae541f4

tech-stack:
  added: []
  patterns:
    - "One state module owns the sender's words: effectiveInvitationState (read-time expiry) then senderFacingState (inert and silenced as pending, reported as declined); every sender page and list goes through it"
    - "The counter of /contacts reads the cap with the same helpers as the creation INSERT (windowCounts, dayCapOf, serviceLimited, nextSlotAt exported from create.ts), so what the sender reads is what the tool enforces"
    - "Share outputs (WhatsApp link, mailto, text area) are all built from one raw share text with no fr() so their decoded forms are byte-equal"

key-files:
  created:
    - apps/server/src/core/invite/state.ts
    - apps/server/src/pages/partager.tsx
    - apps/server/test/invite-share.test.ts
    - apps/server/test/invite-contacts.test.ts
  modified:
    - apps/server/src/core/invite/sender.ts
    - apps/server/src/core/invite/create.ts
    - apps/server/src/core/invite/config.ts
    - apps/server/src/core/contacts.ts
    - apps/server/src/pages/contacts.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/src/app.ts
    - apps/server/test/helpers/phase6.ts
    - apps/server/test/invitation-config.test.ts

key-decisions:
  - "A silenced claim reads as pending to the sender, so « Retirer l'invitation » must work on it exactly as on a pending one: the retire statement accepts a claimed row whose phase-3 request is silenced and the same batch closes that request (plan said it would only end at expiry; that would have made the button an oracle for the claim)"
  - "reported is mapped to declined in senderFacingState, so every sender surface renders the two byte for byte alike (the stored state stays reported)"
  - "The share text, the WhatsApp text, the mail body and the text area are all the same raw shareText (no fr() transformation), so the decoded links equal it exactly"
  - "The 24-hour window the counter names comes from INVITE_LIMITS.rollingWindowMs through fmtDuration; the page source holds no cap or duration literal"
  - "P43 without a session redirects with next=/partager/<id>: the retire sub-path is not on the next allow-list, and the share page leads to it"

patterns-established:
  - "RED tests committed first with the src reverted, then GREEN code, for both tasks"
  - "Row parsing in page tests: split on <li class=\"row card\"> and compare declined and reported after replacing dates, ids and the hint by markers"

requirements-completed: []  # INV-01 and INV-04 are also declared by 06-09 and 06-12, which have no SUMMARY yet (shared-ID gate)

coverage:
  - id: D1
    description: "P42 pending: the link the tool returned in a selectable block, WhatsApp (new tab, no opener) and e-mail (no recipient) links whose decoded text equals the share template, a 5-row copy field, the backup code with its page, the next steps naming the sender's own confirmation, retire as a secondary entry action, no accent or red fill, no full invited address"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#shows the link the tool returned, the two share links with the exact text, the code and the way to retire"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#uses the nameless variant of the share text when the sender's name is not a plain human name"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#never writes the brief's title or text into the share text"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#keeps the layout rules that stop a long link from scrolling a 320 px page"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every stored state renders its D74 word on P42; inert and silenced render byte-identical to pending, declined and reported byte-identical, « Vous avez retiré » and « Vous n'avez pas confirmé » only in their own variant, no report, suspension, opt-out or block wording; read-time expiry shows the expired variant before any maintenance run"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#gives each stored state its word, and the retire and link only to a pending one"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#renders an inert invitation and a silenced claim exactly like a pending one"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#shows a claimed invitation with the invitee's verified address and the way to examine the request"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#renders the expired variant at the second the invitation runs out, before any maintenance run"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#treats a pending or claimed row past its time as expired, whatever is stored"
        status: pass
    human_judgment: false
  - id: D3
    description: "Retire: confirmation page with the safe choice first and the only red fill, same-origin POST, state revoked and the brief erased in the same batch, link dead, second POST changes nothing, claimed and decided and expired invitations go back to the share page, a silenced claim retires like a pending one"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#asks first with the safe choice before the red one, and ten GETs change nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#refuses a POST without the same origin and changes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#retires a pending invitation, erases the brief in the same batch and kills the link"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#lets the sender retire a silenced claim exactly like a pending one, so the button never reveals the claim"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#goes back to the share page for a decided or expired invitation and writes nothing"
        status: pass
    human_judgment: false
  - id: D4
    description: "Share page and retire access: one uniform 404 for another account's, unknown and malformed ids (T-06-36), no session redirects 302 to the sign-in page with the allow-listed path"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#answers one 404 for another account's id, an unknown id and a malformed id"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#answers 404 to another account's retire POST and changes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-share.test.ts#sends a visitor without a session to the sign-in page with the allow-listed path"
        status: pass
    human_judgment: false
  - id: D5
    description: "/contacts section « Invitations avec un message »: one row per stored state newest first with the word, title and action of each, 50 at most with the phase-3 note, flag-off warning, no section without rows, how-to line while invitations are open"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#lists one row per stored state, newest first, with the word, the title and the action of each"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#lists at most 50 rows and says so"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#shows the flag-off warning under the heading while rows exist, and none while open"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#has no section, and a how-to line while invitations are open"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#shows neither the line nor a warning while invitations are closed and nothing exists"
        status: pass
    human_judgment: false
  - id: D6
    description: "INV-04: the helper states the 24-hour count against the cap that applies (10, or 3 for an account under a day), adds the next possible time at the cap, and shows one sentence for a suspension and for the global breaker alike (byte-identical sections); no cap or duration literal in the page"
    requirement: INV-04
    verification:
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#states the count and the cap that applies, with the next possible time when the cap is reached"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#shows one sentence, identical for a suspended account and for the global breaker"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#carries no cap or duration literal in the page source"
        status: pass
    human_judgment: false
  - id: D7
    description: "Requests born from an invitation: shown under « Demandes à confirmer » with the invitee's verified address and the held brief size, a plain phase-3 request unchanged, a silenced claim shown nowhere as a request (pending in the section), an expired claim leaves the requests and reads « Expirée »; three flashes with role status"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#lists a claimed invitation among the requests with the held brief, and a plain request without it"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#never lists a silenced claim as a request or by the invitee's address, and shows it as pending"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#drops an expired claim from the requests and shows it as expired, before any maintenance run"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-contacts.test.ts#shows the three invitation flashes as status messages"
        status: pass
    human_judgment: false

duration: 40min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 08: Sender share page, retire and the /contacts invitation section Summary

**The sender transmits an invitation from `/partager/<id>` by WhatsApp, e-mail or copy with one raw share text, retires a pending one (brief erased in the same batch), and sees every invitation on `/contacts` with its honest word and the daily counter against the cap that applies, without ever learning of a report, an opt-out or a block.**

## Performance

- **Duration:** about 40 min
- **Completed:** 2026-12-01T21:55Z
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 13 changed (4 created, 9 modified), 4 commits, 2539 insertions

## Accomplishments

- **P42 in every variant.** The pending page re-derives the token and the backup code from the invitation id and epoch (nothing secret is stored), so the link shown is the one the tool returned. The WhatsApp link, the `mailto:` (no recipient) and the 5-row copy field all carry the same raw share text, and a test decodes both links back to the template. The nameless variant is used when the sender's name does not pass `safeLabel`.
- **One home for the sender's words (`state.ts`).** `effectiveInvitationState` applies the read-time expiry (D77) and `senderFacingState` maps an inert row and a silenced claim to pending and a report to a refusal. A fake-clock test shows the expired variant at the second the invitation runs out, with the stored rows untouched.
- **P43 and the retire.** `GET` never writes (ten GETs leave every table byte-identical); the `POST` checks the same origin first and moves a pending invitation to revoked, erasing ciphertext, wrap and wrap reference in the same batch. The link then shows the neutral page; a second `POST` changes nothing. Foreign and unknown ids are the same 404 as a malformed id, with bodies equal apart from the signed-in address.
- **`/contacts`.** The section « Invitations avec un message » (after « Mes contacts », before the phase-3 pending links), rows newest first with the D74 Tag and the action of each state, at most 50 with the phase-3 note, the flag-off warning, the how-to line, and the three flashes. Invitation-born requests carry the held brief size. `listContactsPage` already excluded silenced and expired claims; only the flag and the size were added.
- **INV-04 counter.** `invitationCounter` reuses the creation INSERT's counting through `windowCounts`, `dayCapOf`, `serviceLimited` and `nextSlotAt`, now exported from `create.ts`. A suspended account and the global breaker give byte-identical sections and the single sentence « Les invitations ne sont pas disponibles pour votre compte pour le moment. ».

## Task Commits

1. **Task 1: share page, retire, sender-facing states** - `16d1541` (test, RED), `0e9a99a` (feat, GREEN)
2. **Task 2: /contacts section, requests, counter** - `73a9240` (test, RED), `609f9f5` (feat, GREEN)

**Plan metadata:** recorded by the `docs(06-08)` commit that adds this file.

## Decisions Made

See `key-decisions`. The one that departs from the plan text is the retire of a silenced claim (below).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Retiring a silenced claim**
- **Found during:** Task 1 (designing `retireInvitation`)
- **Issue:** the plan states a silenced claim cannot be retired (stored state claimed, it ends at expiry). A silenced claim is shown to the sender as pending, with « Retirer l'invitation » and a working confirmation page; a retire that silently did nothing would tell the sender that something is hidden behind the row (T-06-37).
- **Fix:** the retire statement also accepts a claimed row whose phase-3 request has `silenced_at` set, and the same batch closes that request (`revoked`). A claim the sender can see (claimed, not silenced) is still refused by retire and goes back to the share page.
- **Files modified:** `apps/server/src/core/invite/sender.ts`, test in `invite-share.test.ts`
- **Commit:** `0e9a99a`

**2. [Rule 3 - Blocker] Shared cap reads and a duration constant**
- **Found during:** Task 2
- **Issue:** the counter must "reuse the counting SQL of createInvitation", which kept it private; and « 24 heures » had no constant, so the page would have carried a duration literal.
- **Fix:** `create.ts` exports `isYoungAccount`, `windowCounts`, `dayCapOf`, `serviceLimited`, `nextSlotAt` (the old `capRefusal` now calls them, same order and same results); `INVITE_LIMITS.rollingWindowMs` added and used by `create.ts` and by the page through `fmtDuration`. `invitation-config.test.ts` lists the new key.
- **Files modified:** `src/core/invite/create.ts`, `src/core/invite/config.ts`, `test/invitation-config.test.ts`
- **Commit:** `609f9f5`

**3. [Rule 3 - Blocker] `CopyField` had no `rows` prop**
- **Found during:** Task 1
- **Issue:** the plan's interfaces list a `rows` prop, but the component hard-coded 12.
- **Fix:** optional `rows` (default 12, unchanged elsewhere); the share page passes 5.
- **Files modified:** `src/ui/components.tsx`
- **Commit:** `0e9a99a`

### Differences of form, not behaviour

- `contacts.tsx` has its own small `characters()` helper instead of importing `sizeText` from `invite.tsx`: `invite.tsx` already imports `Moment` from `contacts.tsx`, and a cycle was not worth one pluralisation.
- P43 and P42 without a session redirect to `/connexion?next=/partager/<id>` (the retire sub-path is not on the `next` allow-list; the share page leads to it).
- The retire does not refund the send's ledger line: the plan does not ask for it and phase-5 recall semantics were not extended.
- Retire of an inert invitation works like a pending one (its stored state is pending), for the same no-oracle reason.

---

**Total deviations:** 3 auto-fixed (1 Rule 2, 2 Rule 3). **Impact on plan:** none on the contract; the first one tightens T-06-37.

## Issues Encountered

- The vitest source maps put assertion line numbers a few lines off in this runner; the failing assertion was found by reading the test, not by the reported line.
- The `INVITE_LIMITS` deep-equality test failed after the new constant; fixed in the same commit.

## Known Stubs

None added. WINDOWS entry 23 stays open on purpose: `/partager/<id>` is built here and `/securite#invitations` exists since an earlier plan, but `/premiers-pas/<id>` (the acceptance redirect target) is still a later plan (06-10). It should be closed when that page lands.

## Threat Flags

None beyond the plan's register. T-06-36 (sender in every WHERE, malformed ids rejected before any query, uniform 404, tested), T-06-37 (inert and silenced as pending, reported as declined, one service-limit sentence, wording gate and byte-identity tests; the retire of a silenced claim closes the remaining gap), T-06-38 (same-origin check first, GET never writes), T-06-39 (ciphertext and wrap NULL in the retire statement, link dead afterwards), T-06-40 (only the hint is rendered, never the full address) and T-06-SC-08 (nothing installed, no asset vendored) are covered by tests.

## User Setup Required

None. Nothing was deployed, no remote Cloudflare or Resend command was run, and `apps/server/wrangler.jsonc` is untouched (`INVITATIONS_ENABLED "false"`, empty legal values).

## Next Phase Readiness

- 06-09 can send the sender to `/partager/<id>?msg=cree` and `?msg=deja-en-attente` (both flashes exist) and to `/contacts?msg=invitation-confirmee` and `invitation-non-confirmee` (both flashes exist); the claimed share variant and the request rows already point to `/contacts/demandes/<request id>`.
- 06-10 builds `/premiers-pas/<id>`; the confirmed variant of P42 links to `/envois/<message id>`.
- Requirements INV-01 and INV-04 are not marked complete: 06-09 and 06-12 declare them and have no SUMMARY yet.

---
*Phase: 06-invitation-par-lien-magique*
*Completed: 2026-12-01*

## Self-Check: PASSED

- Files exist: `apps/server/src/core/invite/state.ts`, `apps/server/src/pages/partager.tsx`, `apps/server/test/invite-share.test.ts`, `apps/server/test/invite-contacts.test.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `16d1541`, `0e9a99a`, `73a9240`, `609f9f5`; `git rev-list --count d2b26c0..HEAD` measured 4 before this file.
- Acceptance greps: `effectiveInvitationState` 1, `retireInvitation` 1, `retirerInvitationPost` 1, `"/partager/:id/retirer"` in `app.ts` 2, wording regex in `partager.tsx` 0, `invitationCounter` 1, « Invitations avec un message » in `contacts.tsx` 1, `invitation-retiree` 1, `fromInvitation` in `core/contacts.ts` 2.
- Verification: `pnpm -r run test` green (2184 vitest, 43 node tests), `pnpm -r run typecheck` and `pnpm exec biome check .` clean, `smoke-local.sh` printed `SMOKE OK` and `SMOKE PUBLIC OK`.
