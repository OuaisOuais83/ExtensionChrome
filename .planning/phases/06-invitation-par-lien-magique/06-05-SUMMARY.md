---
phase: 06-invitation-par-lien-magique
plan: 05
subsystem: invitations-decision-claim-and-backup-code
tags: [decision-page, claim-binding, silenced-claim, block-page, open-link-exclusion, backup-code, per-ip-bucket, uniform-error, invite-code-field]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 silenced_at and the flag; 06-02 normalizeCode, deriveLink, sha256Hex, INVITE_LIMITS; 06-03 claimInvitation, inviteGet, inviteAcceptPost; 06-04 headers helper, P41 gate, per-IP bucket inv_ip:, seedInvitation
  - phase: 05-suivi-rappel-et-blocage
    provides: contact status blocked and removed, the phase-5 blocked-by-viewer copy, contact_request condition silenced_at IS NULL
  - phase: 02-compte-et-connecteur
    provides: Field component, error summary pattern, input styles
provides:
  - P35 complete (refusal link before the accept form, refuse note, report link) and P35-X (invitee blocked the sender)
  - claimInvitation block-aware (UPDATE refuses a blocker, INSERT stores silenced_at for a blocked claimer)
  - hasBlocked (core/invite/visitor.ts)
  - open-link exclusion of invitation-born requests in listContactsPage, openInvitationsCount and the creation cap
  - GET and POST /invitation (invitationCodeGet, invitationCodePost) and Field kind invite-code with .input--invite-code
  - PHASE6_CSS_CLASSES (test/helpers/css-classes.ts), used by the five interface suites
affects: [06-06, 06-07, 06-08, 06-09, 06-10, 06-11, 06-12]

actuals:
  tokens: 12956
  tasks: 2
  commits: 4
plan_head_before: 4dbdbe4617b9999816b2fb58ff41392a46366111
plan_head_after: 93e9b62fc451e8db8948ec4567a2caf916cba94d

tech-stack:
  added: []
  patterns:
    - "A block check inside the claim's own statements (UPDATE guard and CASE in the INSERT ... SELECT), with a page-level pre-check only to choose the page"
    - "Uniform error with no echo of the typed value, so that bodies of different causes are byte-identical"
    - "One shared class list per phase for every interface suite (PHASE6_CSS_CLASSES), not a copy per test"

key-files:
  created:
    - apps/server/src/pages/invite-code.tsx
    - apps/server/test/invite-claim.test.ts
    - apps/server/test/invite-code.test.ts
  modified:
    - apps/server/src/pages/invite.tsx
    - apps/server/src/core/invite/visitor.ts
    - apps/server/src/core/contacts.ts
    - apps/server/src/ui/components.tsx
    - apps/server/public/assets/relay.css
    - apps/server/src/app.ts
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/phase3-interfaces.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase41-interfaces.test.ts
    - apps/server/test/phase5-guards.test.ts
    - apps/server/test/phase5-interfaces.test.ts

key-decisions:
  - "P35-X and the forged-accept page are shown only to a session that is the proven invitee (verified, HMAC equal, pending, not inert), so the sender's address is never shown to another session that happens to have blocked the sender"
  - "The claim UPDATE itself refuses an invitee who blocked the sender, in addition to the page check: a block placed between the page and the POST changes nothing and the person meets the neutral page"
  - "PENDING_LINK excludes rows referenced by brief_invitation.request_id, so the creation statement of phase 3 also ignores them in its open-link count"
  - "The P39 title is the UI-SPEC copy « Code d'invitation » (static, no stranger-written text), the typed value is echoed only on the malformed error, never on the uniform one"
  - "PHASE6_CSS_CLASSES lives in the shared helper, not in phase5-interfaces.test.ts, so 06-06 changes one list"

patterns-established:
  - "A brief-born request is a request, never a link of its creator"
  - "The backup code and the link page share one per-IP bucket (inv_ip:), taken before any lookup"

requirements-completed: [INV-02, INV-03]

coverage:
  - id: D1
    description: "After proof the invitee sees the sender's verified e-mail at heading size, the name only in the untrusted inline box, date, size, validity, the no-preview line and the four consequences, with the refusal link before the accept form, the account line, the report link and no brief text; the canary name is in no title, heading, button or label"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-claim.test.ts#shows the sender's verified address at heading size, the date, the size and the four consequences"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-claim.test.ts#puts the refusal before the acceptance, both the same size, and links the way out and the report"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-claim.test.ts#shows the sender's chosen name only inside the untrusted box and never the brief"
        status: pass
    human_judgment: true
    rationale: "Trust-critical page: the critique skill and a real-device pass are the end-of-phase gate (UI-SPEC gate 17 and 18)"
  - id: D2
    description: "The claim is bound to the invited mailbox: another verified address and an unverified session write nothing and see the neutral page, two claims at once leave one request row and one notice, the claimer replaying gets the same 303, a claim after expires_at or without a same-origin header changes nothing"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-claim.test.ts#a claim bound to the invited mailbox"
        status: pass
    human_judgment: false
  - id: D3
    description: "Invitee blocked the sender: P35-X replaces P35 and a forged accept re-renders it with every table identical and the invitation pending; sender blocked the invitee: the claim is stored with silenced_at, no notice, no request or open link for the sender, the invitee follows the normal flow; a removed ex-contact claims normally with a notice"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-claim.test.ts#blocked relationships (D76)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Invitation-born requests, silenced or not, never appear among the phase-3 open links and never count toward the cap"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-claim.test.ts#never lists an invitation-born request among the open links nor counts it toward the cap"
        status: pass
    human_judgment: false
  - id: D5
    description: "/invitation takes a 12-character code with or without dashes, in any case, with I L O read as 1 1 0; a valid code answers 303 to the derived link; a malformed code answers 400 with the field error and a focused summary; an unknown, expired, declined, reported, claimed or inert code answers one byte-identical 400; the eleventh attempt of one address in a minute answers 429 with Retry-After before any lookup; a cross-origin POST answers 403"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-code.test.ts#the backup code page (P39)"
        status: pass
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK, SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false
  - id: D6
    description: "The invite-code field is regular Geist 400 at the Heading size with tabular-nums, 0.1em spacing and upper case display, through the one new class, with no mono font, no pixel literal and no calc(); the stylesheet class set equals PHASE6_CSS_CLASSES"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-code.test.ts#the invite-code field in the stylesheet"
        status: pass
      - kind: integration
        ref: "apps/server/test/phase5-interfaces.test.ts#the stylesheet"
        status: pass
    human_judgment: true
    rationale: "Fit of a 14-character field in the 288 px column at 320 px and the look of the focused state are measured on devices at the phase gate"

duration: 22min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 05: Decision after proof, a block-aware claim and the backup code Summary

**The invitee decides on metadata only with the refusal placed first, the claim is bound to the proven mailbox and silenced when the sender blocked the claimer, a brief-born request never counts as an open link, and `/invitation` recovers a mangled link from the 12-character code with one uniform error and a per-IP limit.**

## Performance

- **Duration:** 22 min
- **Started:** 2026-12-01T20:26:00Z
- **Completed:** 2026-12-01T20:48:00Z
- **Tasks:** 2
- **Files modified:** 15 (3 created, 12 modified)

## Accomplishments

- P35 now follows the UI-SPEC order: sender's verified address, name in the untrusted inline box, the four consequences, the verification sentence, then « Refuser l'invitation » (secondary link to `/i/<token>/refuser`) before the « Accepter l'invitation » form, the refuse note, the account line with « Changer de compte » and the report link. The canary name appears in no title, heading, button or label.
- P35-X (`Icon ban` in the h1, « Voir mes contacts », no primary, the expiry date) replaces P35 for an invitee who blocked the sender, and a forged accept POST renders it again with every table byte-identical and the invitation still pending. Only the proven invitee sees it.
- `claimInvitation`: the UPDATE refuses an invitee who blocked the sender; the `contact_invitation` INSERT computes `silenced_at` with a CASE on the sender's blocked row of the claimer, which the phase-5 notification condition (`silenced_at IS NULL`) turns into no notice. The sender lists no request and no open link, `/contacts/demandes/<id>` is 404 for them, and the invitee follows the normal redirect.
- Invitation-born requests leave `listContactsPage`'s open links, `openInvitationsCount` and the phase-3 creation cap (`PENDING_LINK` carries a `NOT EXISTS` on `brief_invitation.request_id`).
- `/invitation` (P39): same-origin first, per-IP `inv_ip:` bucket before the code is read, `normalizeCode`, one lookup by `sha256Hex(code)` among pending, non-inert, unexpired rows, the link re-derived with `deriveLink` and answered as `303 /i/<token>`. Every code that opens nothing answers the same 400 with nothing echoed.
- `Field` kind `invite-code` and the one new rule `.input--invite-code` (Geist 400 at 20 px, tabular-nums, 0.1em, uppercase display, accent focus border, no pixel literal).

## Task Commits

1. **Task 1: decision page, claim bound to the mailbox, block directions**
   - `b89bcc3` (test, RED: 5 of 13 failing on the missing P35 items, P35-X, silenced claim, open-link exclusion)
   - `7262cef` (feat, GREEN)
2. **Task 2: backup code page and invite-code field**
   - `87d30b6` (test, RED: 7 of 8 failing, route absent)
   - `93e9b62` (feat, GREEN)

**Plan metadata:** the `docs(06-05)` commit that adds this file.

## Files Created/Modified

- `apps/server/src/pages/invite-code.tsx` - `invitationCodeGet`, `invitationCodePost`, the P39 page
- `apps/server/src/pages/invite.tsx` - P35 completed, `BlockedPage` (P35-X), the pre-claim block check, `withInviteHeaders`, `inviteRender`, `inviteRedirect`, `admitInviteIp` exported
- `apps/server/src/core/invite/visitor.ts` - `hasBlocked`, block guard in the claim UPDATE, silenced CASE in the INSERT
- `apps/server/src/core/contacts.ts` - `PENDING_LINK` excludes brief-born requests
- `apps/server/src/ui/components.tsx` - `Field` kind `invite-code`
- `apps/server/public/assets/relay.css` - `.input--invite-code` and its focus rule, phase-6 header stamp
- `apps/server/src/app.ts` - `GET|POST /invitation`
- `apps/server/test/invite-claim.test.ts` (13 tests), `test/invite-code.test.ts` (8 tests)
- `apps/server/test/helpers/css-classes.ts` and the five interface suites - `PHASE6_CSS_CLASSES`

## Decisions Made

See `key-decisions`. Worth restating for the next plans: a silenced claim leaves the `brief_invitation` row in state `claimed` with the request row `silenced_at` set; 06-08 (sender views) must read `contact_invitation.silenced_at` through `request_id` to keep showing « En attente » then « Expirée » for it, and 06-06's refuse and report pages must keep treating a claimed invitation as not pending.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] Four other suites compare the stylesheet class set with the phase-3 list**
- **Found during:** Task 2 (adding `.input--invite-code`)
- **Issue:** `phase3-interfaces`, `phase4-interfaces`, `phase41-interfaces` and `phase5-guards` assert `classSetOf(css)` equals `PHASE3_CSS_CLASSES`; the plan names only `phase5-interfaces`.
- **Fix:** `PHASE6_CSS_CLASSES` is defined once in `test/helpers/css-classes.ts` (the plan said to declare it in `phase5-interfaces.test.ts`; the acceptance grep there still finds it) and the five suites compare with it. 06-06 adds its three classes in one place.
- **Files modified:** `test/helpers/css-classes.ts`, the five suites above
- **Verification:** all five suites green in the full run
- **Committed in:** `93e9b62`

**2. [Rule 2 - Missing critical] The claim UPDATE did not refuse an invitee who blocked the sender**
- **Found during:** Task 1 (threat T-06-23, forged accept by the blocker)
- **Issue:** the plan only asks the POST handler to re-check the block; a block placed between that check and the batch would still claim.
- **Fix:** `NOT EXISTS` on the claimer's blocked row inside the claim UPDATE as well. The race outcome is the neutral page, never a claim.
- **Files modified:** `apps/server/src/core/invite/visitor.ts`
- **Verification:** `invite-claim.test.ts` block cases
- **Committed in:** `7262cef`

### Differences of form, not behaviour

- The P39 page reuses `Alert` with a lead word and a link to `#code` as the error summary, as the sign-in page does; the typed value is echoed back on the malformed error only.
- The stylesheet header gained a phase-6 stamp line; the phase-5 stamp the guard test looks for is untouched.

---

**Total deviations:** 2 auto-fixed (1 blocker rule 3, 1 critical rule 2). **Impact on plan:** none on the contract.

## Issues Encountered

- `brief_invitation` has a unique index on (sender, invitee address) while open, so the claim suites use one invitee per seeded invitation.
- `scanAllTables` finds the invitee's address in `user.email` once the account exists (legitimate); the scan in the contract test looks for the brief canary, the link token and the code only.

## Known Stubs

- `apps/server/src/pages/invite.tsx`: P35 and P35-X link to `/i/<token>/refuser` and `/i/<token>/signaler`, which plan 06-06 builds (P37, P38, P40); until then they answer the router's 404. Recorded in `.planning/WINDOWS.md` (entry 25), next to entry 23.

## Threat Flags

None beyond the plan's register. T-06-21 (claim bound to a verified HMAC, re-checked in the UPDATE; tests for another address and an unverified session), T-06-22 and T-06-23 (silenced claim with no notice, P35-X only for the proven invitee, forged accept snapshot-identical), T-06-24 (60-bit code, per-IP bucket of 10 a minute, one uniform 400, only a hash stored) and T-06-25 (name only inside the untrusted box, canary test) are covered by tests. Nothing was installed (T-06-SC-05).

## User Setup Required

None. Nothing was deployed, no remote Cloudflare or Resend command was run, and `apps/server/wrangler.jsonc` is untouched (`INVITATIONS_ENABLED "false"`, empty legal values).

## Next Phase Readiness

- 06-06 builds the pages the decision page links to and adds `.choices`, `.choice`, `.choice-text` to `PHASE6_CSS_CLASSES`.
- 06-07 unifies the existing-account case; the claim and the block handling here already work for an existing account (tests seed the invitation directly).
- 06-08 must render the sender-side state of a silenced claim as unanswered (see Decisions Made).
- Production stays closed: the flag is off.

---
*Phase: 06-invitation-par-lien-magique*
*Completed: 2026-12-01*

## Self-Check: PASSED

- Files exist: `apps/server/src/pages/invite-code.tsx`, `apps/server/test/invite-claim.test.ts`, `apps/server/test/invite-code.test.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `b89bcc3`, `7262cef`, `87d30b6`, `93e9b62`; `git rev-list --count 4dbdbe4..HEAD` measured 4 before this file.
- Acceptance greps: `Vous avez bloqué cette personne` in `invite.tsx` 1, `silenced_at` in `visitor.ts` 3, `brief_invitation` in `contacts.ts` 2, `export async function invitationCodePost` 1, `.input--invite-code` in `relay.css` 2, `invite-code` in `components.tsx` 5, `PHASE6_CSS_CLASSES` in `phase5-interfaces.test.ts` 2.
- Verification: `pnpm -r run test` green (2089 vitest, 43 node tests), `pnpm -r run typecheck` and `pnpm exec biome check .` clean, `smoke-local.sh` printed `SMOKE OK` and `SMOKE PUBLIC OK`.
