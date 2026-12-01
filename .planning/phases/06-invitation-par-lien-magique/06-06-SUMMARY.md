---
phase: 06-invitation-par-lien-magique
plan: 06
subsystem: invitations-way-out-and-invitee-notice
tags: [refuse, report, opt-out, proof-scoped-suppression, choicefield, outcome-page, securite-notice, erasure-in-batch]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 invitation_report and invitation_suppression tables, legalValues, invitationsOpen, INVITE_LIMITS; 06-03 findByToken, the /i/* headers helper; 06-04 the P41 gate on /i/*, /invitation-fermee; 06-05 P35 links to the two pages built here, PHASE6_CSS_CLASSES, seedInvitation
  - phase: 02-compte-et-connecteur
    provides: Field, Alert, Button, error summary pattern
provides:
  - P37 GET and POST /i/:token/refuser, P38 GET and POST /i/:token/signaler, P40 GET /invitation-fermee (src/pages/invite-decline.tsx)
  - declineInvitation, reportInvitation, hasSuppression, parseReportReason, REPORT_REASONS (src/core/invite/visitor.ts)
  - ChoiceField component (radio group and single checkbox) with .choices, .choice, .choice-text
  - DecisionFacts, Facts, endedResponse, sessionOf, sizeText, Ctx exported from src/pages/invite.tsx
  - /securite#invitations notice « Si quelqu'un vous a invité(e) », rendered only while invitations are open
  - renderSecuritePage(env, nav) now reads the configuration
affects: [06-07, 06-08, 06-09, 06-10, 06-11, 06-12]

actuals:
  tokens: 20682
  tasks: 2
  commits: 4
plan_head_before: ec7dc6dd09860b3af2bb4b1114ebf358b0a56e9f
plan_head_after: 83bdf8927e73838e1eedff9d42cf0ea4f8e73370

tech-stack:
  added: []
  patterns:
    - "One batch that moves the state, writes the report row and erases the sealed bytes, with the global suppression as a last conditional statement selected from the row itself (state and resolved_at equal to this batch), never from typed input"
    - "Proven visitor = verified session whose address HMAC equals the invitation's; the opt-out field counts only then, a forged field is ignored"
    - "A repeat of the same action answers the same redirect and writes nothing (outcome « already »); any other state is the neutral ended page"
    - "ChoiceField: native inputs, helper nested in the clickable row, error state through :has(input[aria-invalid]) so no class is added"

key-files:
  created:
    - apps/server/src/pages/invite-decline.tsx
    - apps/server/test/invite-decline.test.ts
  modified:
    - apps/server/src/core/invite/visitor.ts
    - apps/server/src/pages/invite.tsx
    - apps/server/src/pages/securite.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/public/assets/relay.css
    - apps/server/src/app.ts
    - apps/server/test/securite.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/helpers/css-classes.ts

key-decisions:
  - "P37 and P38 carry the one generic title « Un message vous attend » (plan 06-06 action, D70 rationale) instead of the per-page titles of the UI-SPEC copy table: the neutral ended page answers the same two URLs with the generic title, so a title of its own would let a link-preview card tell a live link from a dead one. P40 has no token and keeps its own titles"
  - "The sender never closes their own invitation through the link: a session equal to the sender gets the neutral ended page on both pages and both POSTs"
  - "The « sans suite » motif is chosen only when the visitor is proven AND a suppression row exists for the HMAC, so an unproven repeat of the POST reads nothing about an address"
  - "An inert pending row is closed to refuse and report (neutral page), matching the P33 dispatcher; the core statements also require inert = 0"
  - "The invitee's decision on the proven pages shows the P35 facts card (DecisionFacts extracted from DecisionPage, markup unchanged); before proof the P33 facts list is shown"
  - "The account sentence of P40 « Refuser ne ferme pas votre compte {PRODUCT_NAME}. » is added for every motif with a session, verbatim from the UI-SPEC single row, including the two report outcomes"
  - "The notice is addressed through a SecuriteEnv (PRODUCT_NAME, flag, two legal values) so a direct render with the flag off proves the absence; the [À VALIDER PAR UN JURISTE] marker lives in a code comment only"

patterns-established:
  - "A way-out POST that the link holder may send needs no account, so its only authority is the link plus same origin; everything that reaches beyond the invitation (global suppression) needs a proven mailbox"
  - "Phase-4 forbidden-wording regexes keep their phase-4 scope; a later section gets its own test"

requirements-completed: [INV-02, INV-04]

coverage:
  - id: D1
    description: "Anyone holding the link refuses a pending invitation without an account: the page names the consequences and « Aucun compte n'est créé. », puts « Revenir à l'invitation » before the primary « Refuser l'invitation » (never red), and the POST moves the invitation to declined, erases ciphertext, wrap and wrap_ref in the same batch and redirects to /invitation-fermee?motif=refusee; a repeat answers the same 303 and writes nothing"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-decline.test.ts#refuse before proof (P37)"
        status: pass
    human_judgment: false
  - id: D2
    description: "The global opt-out exists only after proof: the checkbox row naming the visitor's address appears only to a proven visitor and is unchecked; before proof the paragraph names the two routes with the contact from configuration; a forged ne_plus_recevoir field, or a ticked box from another person's session, writes no suppression row; proven and ticked writes exactly one, once"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-decline.test.ts#refuse after proof (P37, D61)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Report: four reasons, none preselected; no or unknown reason answers 400 with the focused summary, the group error, aria-invalid on the four radios and the ticked checkbox kept; a valid report writes one invitation_report row (sender, enum), moves the invitation to reported (not revoked), erases the brief and answers the same 303 on repeat with one report row"
    requirement: INV-04
    verification:
      - kind: integration
        ref: "apps/server/test/invite-decline.test.ts#report (P38)"
        status: pass
    human_judgment: false
  - id: D4
    description: "A claimed, revoked, sender-declined, confirmed, inert, expired (fake clock), unknown or malformed link, and the sender's own session, give the neutral ended page on both pages and both POSTs with every table identical; a POST without a same-origin header answers 403 and writes nothing"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-decline.test.ts#invitations that cannot be closed from here"
        status: pass
    human_judgment: false
  - id: D5
    description: "P40 renders one of the four outcomes from the allow-listed motif (anything else is refusee), adds the « sans suite » sentence with the contact from configuration only for the two sans-suite motifs and the account sentence only with a session, reads no state, and ten rounds of GETs of the three pages leave every table identical"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-decline.test.ts#outcome page (P40)"
        status: pass
    human_judgment: false
  - id: D6
    description: "ChoiceField: .choices, .choice and .choice-text declared; the row aligns on its first baseline with the space-2 gap, no margin on the native control, accent-color ink, focus ring on the row through :has, error border; no pixel literal other than the 1 px border and no calc(); the stylesheet class set equals PHASE6_CSS_CLASSES"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/invite-decline.test.ts#the ChoiceField rules in the stylesheet"
        status: pass
      - kind: integration
        ref: "apps/server/test/phase5-interfaces.test.ts#the stylesheet"
        status: pass
    human_judgment: true
    rationale: "The baseline alignment of the native control on a wrapped line, the hover and focus ring, and forced-colors rendering are checked on real devices at the phase gate (UI-SPEC gates 16 to 18)"
  - id: D7
    description: "/securite#invitations renders the seven paragraphs with the controller, the contact and the 14 and 21 day durations taken from configuration, after the phase-5 sections and before « Où sont vos données », and is absent when the flag is off or a legal value is empty or unresolved; every other sentence of the page is unchanged"
    requirement: INV-02
    verification:
      - kind: integration
        ref: "apps/server/test/securite.test.ts#the invitees' notice on /securite"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#the invitees' notice when invitations are closed"
        status: pass
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK, SMOKE PUBLIC OK)"
        status: pass
    human_judgment: true
    rationale: "The notice is a legal text held for review (marker [À VALIDER PAR UN JURISTE]); the flag stays off in production until a lawyer has read it"

duration: 16min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 06: Refuse, report and the invitee's notice Summary

**An invitee can refuse or report a link without an account, the held brief is erased in the same batch, the global opt-out needs a proven mailbox (a forged field writes nothing), the outcome page reads no state, and the information notice on /securite appears only while invitations are open.**

## Performance

- **Duration:** 16 min
- **Started:** 2026-12-01T20:49:00Z
- **Completed:** 2026-12-01T21:05:00Z
- **Tasks:** 2
- **Files modified:** 11 (2 created, 9 modified)

## Accomplishments

- `declineInvitation` and `reportInvitation` each run one D1 batch: the state change, the report row (INSERT OR IGNORE on the invitation id, selected from the pending row so the sender is the real sender) and the erasure of ciphertext, wrap, wrap_ref with `erased_at`, only while the row is pending, non-inert and unexpired. The global suppression is a last statement selected from the same row (`state` and `resolved_at` equal to this batch), written only when the handler passed `suppress` = proven AND ticked.
- P37 and P38 are focus-shell pages with the P33 facts before proof and the P35 facts card once proven. The way back (« Revenir à l'invitation ») is always before the primary submit, which is accent and never red. The consequences carry « Aucun compte n'est créé. » without a session and « Refuser ne ferme pas votre compte … » with one.
- The opt-out is a `ChoiceField` checkbox naming the visitor's own address for a proven visitor, and the paragraph naming the two routes (prove the address, or write to the contact from configuration) otherwise. A forged `ne_plus_recevoir` field from an unproven visitor, or a ticked box sent with another person's session, writes nothing and gets the plain « refusee » outcome.
- P38 requires one of four reasons (no default). A missing or out-of-enum reason re-renders with 400, the autofocused summary « Choisissez une raison. » linking to the first radio, the group error, `aria-invalid` and `aria-describedby` on the four radios, and the ticked checkbox kept. One report row per invitation; the state is `reported` (never `revoked`).
- A repeated POST of the same action returns the same 303 (outcome « already ») and the snapshot of every table is unchanged; any other state (claimed, revoked, sender-declined, confirmed, inert, expired by the clock, unknown, malformed) and the sender's own session get the neutral ended page.
- P40 `/invitation-fermee` shows one of four outcomes from an allow-listed `motif` (anything else reads as `refusee`), the « sans suite » sentence with the contact from configuration for the two sans-suite motifs, and the account sentence with a session. It reads no invitation.
- `ChoiceField` and the three classes: first-baseline row, `var(--space-2)` gap, no margin on the native control, `accent-color` ink, focus ring on the row through `:has(input:focus-visible)`, danger border through `:has(input[aria-invalid="true"])`, hover fill under hover and fine pointer, forced-colors border.
- `/securite#invitations`: the seven paragraphs of the UI-SPEC with the controller, the contact, `fmtDuration(linkTtlMs)` and `fmtDuration(linkTtlMs + purgeGraceMs)` from configuration, placed after « Suivi des envois et contacts » and before « Où sont vos données », rendered only while `invitationsOpen(env)`. Closed, the page is byte-for-byte the phase-5 text.
- WINDOWS.md stub 25 (the two links answering 404) is closed.

## Task Commits

1. **Task 1: refuse, report, outcome, ChoiceField**
   - `2da58ef` (test, RED: 25 of 25 failing, routes and rules absent)
   - `18b0409` (feat, GREEN: 25 of 25 passing; full suite 2114)
2. **Task 2: the notice on /securite**
   - `f517870` (test, RED: 13 failing)
   - `83bdf89` (feat, GREEN; full suite 2124, 43 node tests, typecheck, Biome, smoke OK and PUBLIC OK)

**Plan metadata:** the `docs(06-06)` commit that adds this file.

## Files Created/Modified

- `apps/server/src/pages/invite-decline.tsx` - `refuseGet`, `refusePost`, `reportGet`, `reportPost`, `closedOutcomeGet` and the three pages
- `apps/server/src/core/invite/visitor.ts` - `declineInvitation`, `reportInvitation`, `hasSuppression`, `parseReportReason`, `REPORT_REASONS`
- `apps/server/src/pages/invite.tsx` - `DecisionFacts` extracted from the P35 page (markup unchanged); `Facts`, `endedResponse`, `sessionOf`, `sizeText`, `Ctx` exported
- `apps/server/src/ui/components.tsx` - `ChoiceField`
- `apps/server/public/assets/relay.css` - the ChoiceField rules, hover transition, forced-colors border, phase-6 header stamp
- `apps/server/src/app.ts` - the five routes; `/securite` and `/security` pass the environment
- `apps/server/src/pages/securite.tsx` - the invitations section and `SecuriteEnv`
- `apps/server/test/invite-decline.test.ts` (25 tests), `test/securite.test.ts` (10 tests added), `test/helpers/css-classes.ts`, `test/phase5-interfaces.test.ts` (test title)

## Decisions Made

See `key-decisions`. For 06-07: `invitation_report` rows are written exactly as the threat model asks (one per invitation, sender from the invitation row, enum reason); the suspension count reads them by `(sender_id, created_at)`. For 06-08: a `reported` invitation must render exactly like `declined` on every sender surface (« Refusée »).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] The class set is declared in the shared helper, not in `phase5-interfaces.test.ts`**
- **Found during:** Task 1 (RED)
- **Issue:** the plan names `phase5-interfaces.test.ts` for `PHASE6_CSS_CLASSES`; since 06-05 the list lives in `test/helpers/css-classes.ts` and five suites import it.
- **Fix:** `.choices`, `.choice`, `.choice-text` added there (as the 06-05 hand-off said); only the test title in `phase5-interfaces.test.ts` changed.
- **Files modified:** `test/helpers/css-classes.ts`, `test/phase5-interfaces.test.ts`
- **Committed in:** `2da58ef`, `18b0409`

**2. [Rule 2 - Missing critical] The sender could close their own invitation through the link**
- **Found during:** Task 1 (threat T-06-27, report flooding)
- **Issue:** nothing in the plan stopped a session equal to the sender from refusing or reporting their own pending invitation, which would write a report row against themselves.
- **Fix:** a sender session gets the neutral ended page on both pages and both POSTs; covered by a test that leaves the invitation pending.
- **Files modified:** `src/pages/invite-decline.tsx`, `test/invite-decline.test.ts`
- **Committed in:** `18b0409`

**3. [Rule 1 - Bug] Existing `/securite` tests assumed no section between the phase-5 sections and « Où sont vos données »**
- **Found during:** Task 2
- **Issue:** the h2 sequence, the follow-up paragraph slice and the phase-4 forbidden-wording slice all end at « Où sont vos données ». The notice sits in that range, and its legal purpose « empêcher les abus » matches the phase-4 regex `empêche` (a prefix of « empêcher »).
- **Fix:** the sequence and the slices now end at the notice; the phase-4 regexes keep their phase-4 scope and the notice has its own forbidden-wording test (no end-to-end wording, no promise, no « nous vous écrirons »). No sentence of the UI-SPEC copy was changed to fit a regex.
- **Files modified:** `test/securite.test.ts`
- **Committed in:** `f517870`, `83bdf89`

**4. [Plan vs UI-SPEC copy table] Generic title on P37 and P38**
- **Issue:** the copy table lists `<title>` « Refuser une invitation » and « Signaler une invitation »; the plan action says « generic title for the two /i/ pages ».
- **Fix:** the plan wins, for the D70 reason stated in key-decisions. P40 keeps its own titles. Flag for the next UI-SPEC revision if the per-page titles are wanted.
- **Committed in:** `18b0409`

**Total deviations:** 4 (1 blocker, 1 missing-critical, 1 bug in existing tests, 1 plan/spec conflict resolved for the plan). **Impact:** none on scope; no copy of the UI-SPEC altered.

## Issues Encountered

- `scanAllTables` with a canary shared by several seeded rows found the other tests' pending invitations; each sealed row now carries its own bytes.
- The report outcome with a session says « Refuser ne ferme pas votre compte … » (the UI-SPEC single row). A « Signaler » sibling sentence for the two report motifs would read better; left verbatim for the copy review.

## Authentication Gates

None.

## Known Stubs

None. WINDOWS.md stub 25 is marked fixed.

## Threat Flags

None beyond the plan's threat model: the five new routes are the ones T-06-26 to T-06-29 cover, and the notice adds text only (T-06-30).

## Verification

- `pnpm --filter @relay/server exec vitest run test/invite-decline.test.ts test/phase5-interfaces.test.ts test/ui-contract.test.ts test/invite-landing.test.ts test/invite-claim.test.ts`: 5 files, 140 tests passed.
- `pnpm -r run test`: 86 files, 2124 vitest tests and 43 node tests passed (2089 and 43 at the start of the plan).
- `pnpm -r run typecheck`: clean. `pnpm exec biome check .`: clean (201 files).
- `bash apps/server/scripts/smoke-local.sh`: `SMOKE OK`, then `SMOKE PUBLIC OK`.
- Acceptance greps: `reportInvitation` 1, `ChoiceField` 1, `first baseline` 1, `'reported'` 1, `"/i/:token/signaler"` 2, `legalValues(` 1, `invitationsOpen(` 1.
- No deploy, no remote Cloudflare or Resend command; `wrangler.jsonc` untouched (INVITATIONS_ENABLED "false", LEGAL_* empty).

## Next Phase Readiness

Ready for 06-07 (report-driven suspension at creation, D76 unification of the address branch of `send_message`). The two links from P35 and P35-X now resolve.

## Self-Check: PASSED
