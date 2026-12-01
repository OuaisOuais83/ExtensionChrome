---
phase: 06-invitation-par-lien-magique
plan: 04
subsystem: invitations-landing-and-proof
tags: [landing, allow-list, neutral-page, closed-gate, per-ip-bucket, address-oracle, code-page-variant, sign-in-deltas]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 flag and limits; 06-02 address HMAC, link and code derivation, next allow-list; 06-03 tracer (inviteGet, inviteCodePost, inviteAcceptPost, findByToken, requestCode, claimInvitation, test helpers)
  - phase: 04-lecture-dans-claude-sans-danger
    provides: admitBucket and window helpers (core/policy/limits.ts), fmtDuration
  - phase: 02-compte-et-connecteur
    provides: CodePage, contextOf, /bienvenue lead, StatusPage and renderStatus
provides:
  - Full P33 landing (five allow-listed facts, own-account notice with sign-out, Google row only when configured, notice with the retention window from INVITE_LIMITS, way-out links)
  - P41 closed page (503, no Retry-After) and the gate in app.ts in front of /i/*, /invitation and /invitation-fermee
  - Per-IP bucket inv_ip: on POST /i/:token/code, checked before any lookup, with a lookup-free 429 landing
  - P34 invitation variant of the code page (every error keeps it when next is /i/<token>)
  - /connexion context sentence and /bienvenue lead sentence for an /i/ next
  - StatusCode 503, ipBucketDigest, seedInvitation (test helper)
affects: [06-05, 06-06, 06-07, 06-08, 06-09, 06-10, 06-11, 06-12]

actuals:
  tokens: 36000
  tasks: 2
  commits: 3
plan_head_before: 3dba85bb22fb82fc74fec4488dc98dc7e398841b
plan_head_after: 68fcbfb1e10c178c0a489167b7855ebe8c64e24f

tech-stack:
  added: []
  patterns:
    - "Family gate: one middleware in app.ts answers the closed page before any handler, before the navigation read and before any D1 read, logging only the class of the problem"
    - "Lookup-free refusal: the per-IP 429 page is built from the token string alone, so a refusal tells nothing about the invitation"
    - "One code page component with a variant selected from the validated next, so the verify route of phase 2 keeps the invitation wording on every error"
    - "Match and mismatch branches of the proof request compute the same HMAC and read the same row before the send"

key-files:
  created:
    - apps/server/test/invite-landing.test.ts
    - apps/server/test/invite-proof.test.ts
  modified:
    - apps/server/src/pages/invite.tsx
    - apps/server/src/pages/connexion.tsx
    - apps/server/src/pages/bienvenue.tsx
    - apps/server/src/app.ts
    - apps/server/src/ui/page.tsx
    - apps/server/src/core/invite/crypto.ts
    - apps/server/src/core/invite/visitor.ts
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/phase6.ts

key-decisions:
  - "The per-IP key is inv_ip: plus 32 hex of HMAC(piiKey, 'ip:' + CF-Connecting-IP) (ipBucketDigest), so rate_bucket never holds an address"
  - "The P41 gate lives in app.ts (invitationsOpen there), the closed page in invite.tsx (invitationsClosedResponse); every handler of invite.tsx also answers P41 if it were reached while closed"
  - "The invitation variant of the code page lives in connexion.tsx next to CodePage because the phase-2 verify route renders it for every error; invite.tsx only passes next=/i/<token>"
  - "The sender sees a pending invitation as their own page whatever it is inert for; any other state is a dead link for the sender too (D62)"

patterns-established:
  - "A shared error-alert fragment (CodeErrorAlerts) so the phase-2 page and the invitation variant show the same sentences; phase-2 output is byte-identical (existing auth tests)"

requirements-completed: [INV-02]

coverage:
  - id: D1
    description: "Before proof the landing holds exactly the five allow-listed facts, the sender's name only in the untrusted inline box, no brief, no title and no address (the visitor's own session address only inside the own-account notice); a sender without name has four facts"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#shows the five allow-listed facts in order, the sender's name only in the untrusted box and no address"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#omits the name row when the sender has no display name and keeps the four other facts"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#shows a visitor signed in with another address a notice with that address only, and a way to sign out"
        status: pass
    human_judgment: true
    rationale: "Copy and layout are the UI-SPEC text; the trust-critical visual review on real devices is the phase's end-of-phase gate"
  - id: D2
    description: "Every dead link (unknown, malformed, expired, revoked, declined, reported, sender_declined, claimed by another, inert) answers one neutral 404 body; the sender gets their own page; the Google row and long-text wrapping rules"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#answers one neutral 404 page for every cause"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#gives the sender their own page on a pending link, and nothing after it is dead"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#offers Google only when it is configured"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#wraps an 80-character name and long values: the rules are in the stylesheet"
        status: pass
    human_judgment: false
  - id: D3
    description: "While invitations are closed every /i/*, /invitation and /invitation-fermee request answers P41 (503, no Retry-After, generic title) with no read of the database"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#answers the closed page, 503, with no Retry-After and no read of the database"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-landing.test.ts#answers HEAD like GET without a body, and opens again when the flag is on"
        status: pass
    human_judgment: false
  - id: D4
    description: "The proof request answers one page for the invited, another and a malformed address and mails only the first; the eleventh request of an IP is refused with 429 and Retry-After before any lookup; five codes per invitation at most and the sixth page looks like the fifth"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-proof.test.ts#answers the same page for the invited address, another address and a malformed one, and mails only the first"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-proof.test.ts#refuses the eleventh request of one address within a minute before looking at the invitation"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-proof.test.ts#sends five codes per invitation at most, and the sixth page looks like the fifth"
        status: pass
    human_judgment: false
  - id: D5
    description: "The code page keeps its invitation wording on wrong, locked, expired and rate-limited codes, with no address in any URL; the phase-2 page for another next is unchanged; the account exists only at code verification; /connexion and /bienvenue carry their /i/ sentences only for /i/ destinations"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-proof.test.ts#keeps the variant on a wrong code and the phase-2 page on any other destination"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-proof.test.ts#creates the account at the code and nothing else: no contact request and the invitation still pending"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-proof.test.ts#explains an invitation on the sign-in page, and only for a link under /i/"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-proof.test.ts#adds one sentence to the name step for a person who comes from a link, and none otherwise"
        status: pass
    human_judgment: true
    rationale: "Copy and focus order of the code page are UI-SPEC text; screen-reader and device review is the phase's end-of-phase gate"

duration: 33min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 04: The landing before proof, the neutral outcomes and a proof request that reveals nothing Summary

**A stranger holding the link sees only five allow-listed facts, every dead or closed link looks the same, and asking for a code never tells whether an address matches: one P34 body for match, mismatch and malformed address, a per-IP bucket taken before any lookup, five codes per invitation, and an invitation variant of the code page that survives every error.**

## Performance

- **Duration:** 33 min (resume after a container restart; the earlier uncommitted work was reviewed, kept and completed)
- **Completed:** 2026-12-01T20:29:00Z
- **Tasks:** 2
- **Files modified:** 11 (2 created, 9 modified)

## Accomplishments

- P33 landing in the UI-SPEC order: h1, lead, own-account notice with a « Se déconnecter » POST to `/deconnexion` (next `/i/<token>`), the facts card, « Ouvrir le message » with the e-mail field, Google only when configured, the retention notice built from `INVITE_LIMITS` through `fmtDuration`, and the two way-out links.
- P41 closed page and one gate in `app.ts` for `/i/*`, `/invitation` and `/invitation-fermee`, placed before the navigation read; it logs `invitation_config` with the problem class only.
- `inviteCodePost`: same-origin check, then the `inv_ip:` bucket (keyed digest, never an address), then the invitation; a refusal renders a landing built from the token alone (429 with `Retry-After`).
- `requestCode`: the mismatch branch hashes and reads the same way as the match; the library's own 429 and a send failure are log events only.
- `CodePage` selects the invitation variant whenever `next` is `/i/<40 hex>`; « Changer d'adresse e-mail » goes to `/i/<token>`, « Renvoyer un code » posts to `/i/<token>/code` with a hidden address; the phase-2 page for every other `next` is unchanged.
- `/connexion` context sentence and `/bienvenue` lead sentence for an `/i/` next.

## Task Commits

1. **RED tests (both tasks)** - `a76162b` (test): landing and proof suites, `seedInvitation` helper
2. **Task 2 code: variant, comparable work, deltas** - `3a7ddb0` (feat): `connexion.tsx`, `bienvenue.tsx`, `visitor.ts`, `crypto.ts`
3. **Task 1 code: landing, gate, 503, per-IP request** - `68fcbfb` (feat): `invite.tsx`, `app.ts`, `page.tsx`, `relay.css`

The partial work left by the killed run mixed tests and code across both tasks; it was split into one test commit and two code commits (not one per task) because `invite.tsx` and `connexion.tsx` carry hunks of both tasks.

## Decisions Made

See `key-decisions`. The 06-03 stubs assigned to this plan are resolved: « Changer d'adresse e-mail » no longer carries the typed address in its URL (for an `/i/` next), `StatusCode` has 503, and the gate and the constant title are in place.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] Test helper to put an invitation in any state**
- **Found during:** Task 1 tests (neutral page for nine causes, sender caps of the real tool)
- **Issue:** the real tool caps a young sender at three invitations a day and cannot produce expired, declined, reported or claimed rows.
- **Fix:** `seedInvitation` in `test/helpers/phase6.ts` inserts a row with a link token of the test's own (no ciphertext; no page under test reads it).
- **Files modified:** `apps/server/test/helpers/phase6.ts`
- **Commit:** `a76162b`

**2. [Rule 1 - Bug] The sender saw their own page on an inert or ended invitation**
- **Found during:** Task 1 (neutral uniformity)
- **Issue:** the own-invitation page was shown to the sender for any state, so a declined or reported link answered 200 for the sender and 404 for others, and an inert (suppressed) link would have told the sender about suppression (D62).
- **Fix:** own page only when the row is `pending`; any other state is the neutral page for the sender too.
- **Files modified:** `apps/server/src/pages/invite.tsx`
- **Commit:** `68fcbfb`

### Differences of form, not behaviour

- Acceptance grep `Rien reçu` in `invite.tsx`: 0. The invitation variant lives in `connexion.tsx` (grep 2 there) because the phase-2 verify route renders the code page for every error; `invite.tsx` passes `next=/i/<token>`. Behaviour is the plan's and is tested.
- `invitationsOpen(` is called in `app.ts` (the gate), not from a gate exported by `invite.tsx` as first written.
- The two stylesheet rules added (`min-width: 0` on `.facts dd` and `.account-email`) use existing classes only; the class set is unchanged.

---

**Total deviations:** 2 auto-fixed (1 blocker on test tooling, 1 bug), 3 differences of form. **Impact on plan:** none on the contract.

## Issues Encountered

None blocking. `smoke-local.sh` was run twice in the session, below the Better Auth 429 threshold.

## Known Stubs

- `apps/server/src/pages/invite.tsx`: the way-out links `/i/<token>/refuser` and `/i/<token>/signaler`, `/premiers-pas/<id>`, `/partager/<id>` and `/securite#invitations` point to pages later plans build (06-05, 06-06, 06-08, 06-12). Already recorded as WINDOWS entry 23; it stays open.

## Threat Flags

None beyond the plan's register. T-06-15 (allow-list regex test), T-06-16 (one P34 body, comparable work, per-IP limit before lookup), T-06-17 (mail only on match, five per invitation, per-IP bucket), T-06-18 (one neutral body and status, malformed tokens never reach D1), T-06-19 (gate before any handler, test) and T-06-20 (address only in POST bodies, change-address link without it) are covered by tests; nothing was installed (T-06-SC-04).

## User Setup Required

None. Nothing was deployed, no remote Cloudflare or Resend command was run, and `apps/server/wrangler.jsonc` is untouched (`INVITATIONS_ENABLED "false"`, empty legal values).

## Next Phase Readiness

- 06-05 builds `/i/<token>/refuser` and `/i/<token>/signaler` (the links exist on the landing) and the silenced claim; the decision page is still the 06-03 one for a verified matching session.
- Production stays closed: the gate makes every `/i/*` request answer P41 while the flag is off.

---
*Phase: 06-invitation-par-lien-magique*
*Completed: 2026-12-01*

## Self-Check: PASSED

- Files exist: `apps/server/test/invite-landing.test.ts`, `apps/server/test/invite-proof.test.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `a76162b`, `3a7ddb0`, `68fcbfb`; `git rev-list --count 3dba85b..HEAD` measured 3 before this file.
- Acceptance greps: `data-own-account` in `invite.tsx` 1, `503` in `page.tsx` 3, `invitationsOpen(` in `app.ts` 1, « Ce que nous pouvons vous montrer pour l » 1, `inv_ip:` 1, `/i/` in `connexion.tsx` 5 and `bienvenue.tsx` 2; `Rien reçu` in `invite.tsx` 0 (see Differences of form).
- Verification: vitest 83 files, 2068 tests passed (2045 + 23 new) and 43 node tests; typecheck 0 errors; Biome clean; `smoke-local.sh` printed `SMOKE OK` and `SMOKE PUBLIC OK`.
