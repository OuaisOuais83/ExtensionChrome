---
phase: 04-lecture-dans-claude-sans-danger
plan: 07
subsystem: confirmation-page
tags: [confirmation-page, human-gate, untrusted-block, pending_send, sec-02, hono-jsx, next-allow-list, log-seam]
status: complete

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: pending_send, held send, cancelPending, openPending, fmtDuration, TAINT_TTL_MS (04-01), pending_decision log enum and route templates (04-04), holdSend with source_sender_id (04-06)
provides:
  - "src/core/policy/egress.ts: getPendingView (one statement, owner in the WHERE, hash proven before the text is carried, expiry written for the visited row) and markRecipientInvalid"
  - "src/ui/components.tsx: UntrustedBlock author prop (sender default, byte-identical; self-claude with one fixed label run and no .untrusted-who)"
  - "src/pages/confirmer.tsx: every P18 variant (pending, same sender, invisible characters, confirmed, cancelled, expired, 409 recipient invalid, 500 unreadable or mismatch, uniform 404), one pending_decision line per POST"
  - "src/auth/next-url.ts: allow-list gains exactly /confirmer/<32 lowercase hex> and /envois-en-attente; /connexion has the two context sentences"
affects: [04-08, 04-09, 04-10, 04-11, 04-12]

actuals:
  tokens: 19400
  tasks: 2
  commits: 7
plan_head_before: 4cad239c7f14b0833e88483dcaca0f8177809acd
plan_head_after: c92cb7fe6f38631c6fca1bc846f3ecd5f7e7a021
commits: 7

tech-stack:
  added: []
  patterns:
    - "A page that decides what it may show reads one view (getPendingView) whose kind is the variant: the text is only inside the view when its hash was recomputed and matched"
    - "Third-party text is confined by construction: the test removes every element whose class list has the token untrusted with a small tag walker and searches the canaries in what is left"
    - "Pages that must carry no primary button use a local PlainPage (app shell, page width, link-styled action) instead of StatusPage, which is left untouched"
    - "One logged() wrapper emits the pending_decision line from the response it returns, so the line and the status can never disagree"

key-files:
  created:
    - apps/server/test/confirm-page.test.ts
  modified:
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/ui/components.tsx
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/auth/next-url.ts
    - apps/server/src/pages/connexion.tsx
    - apps/server/test/egress-gate.test.ts
    - apps/server/test/next-url.test.ts
    - apps/server/test/auth-signin.test.ts

key-decisions:
  - "The page that reports an expired request also closes it (status expired, text purged), for that request only; the hourly sweep and the next hold close the others. The 04-06 test that pinned « still stored until the maintenance run » now proves it on a request nobody visits"
  - "Decided, 404, 409 and 500 pages are a local PlainPage in confirmer.tsx (flow-page at --w-page, one link-styled action) rather than a StatusPage option: shared page code and every phase-3 status page stay byte-identical"
  - "A person can always cancel an open request, even when its text is unreadable; confirming an unreadable one answers the 500 page, logs content_mismatch and leaves it open"
  - "A POST whose request is expired or decided answers 303 to /confirmer/<id> and the page shows the state (logged expired or already_decided); the PRG target stays /confirmer/<id> until 04-09 builds the list"
  - "UntrustedBlock props are a union: who is required for the sender variant and absent for self-claude, so a third-party label cannot be passed to the self-written variant"

patterns-established:
  - "Test seeding of pending_send directly (sealed under pnd_<id> like holdSend) to reach every state and size; the end-to-end held send stays in read-tracer"
  - "Cross-tag assertions read strip(html) (tags to spaces); single-node assertions read the decoded html"

requirements-completed: [SEC-02]

coverage:
  - id: D1
    description: "The pending page shows, in the P18 order, the reason, the verified recipient first and heaviest, the facts, the exact text, the consequences, the decision line restating e-mail and size, then Annuler before Confirmer at equal size with one primary button"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#shows the twelve steps in the order of the specification"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#has exactly one primary button, cancel first, equal size classes, nothing destructive"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#states the facts of the request with the verified addresses"
        status: pass
    human_judgment: false
  - id: D2
    description: "The text that would leave sits in an Untrusted block labelled by one fixed run « Écrit par votre Claude, contenu non vérifié », no third-party label element, escaped, never truncated, with no link, image or form inside; third-party text appears only inside untrusted elements"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#labels the text with one fixed run and no third-party label element"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#lets third-party text appear only inside untrusted elements"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#holds no link, image, form or control inside an untrusted element"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#renders a text of 20 000 characters in full, with no way to shorten it"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts (sender variant unchanged)"
        status: pass
    human_judgment: false
  - id: D3
    description: "The page recomputes the SHA-256 of the stored payload before rendering anything; a mismatch or an unreadable payload shows only « Ce texte ne peut pas être affiché » (500) and nothing can be sent"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#refuses to display a text whose hash differs, and nothing can be sent"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#shows the same page when the sealed payload cannot be opened"
        status: pass
    human_judgment: false
  - id: D4
    description: "No control shortens or skips the confirmation (no remembered choice, no confirm-all, no lifting of the protection) and no extra friction exists"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#adds no shortcut around the confirmation and no extra friction"
        status: pass
      - kind: other
        ref: "grep -ciE 'toujours confirmer|tout confirmer|lever la protection|souvenir de mon choix' src/pages/confirmer.tsx equals 0; grep -c 'btn--danger' equals 0"
        status: pass
    human_judgment: false
  - id: D5
    description: "Every decided state has its own page and never shows the text again: confirmed with its departure date, cancelled, expired (also when it expires while the page is open), recipient no longer a contact (409)"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#shows a confirmed request with its departure date, never the text again"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#shows a cancelled request"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#shows an expired request, whether the sweep ran or not, and writes the expiry"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#lands on the expired page when the request expires while the page is open"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#answers 409 when the recipient is no longer a contact, closes the request and sends nothing"
        status: pass
    human_judgment: false
  - id: D6
    description: "Unknown, malformed and foreign ids give one uniform 404 naming the signed-in address and offering Changer de compte; a visitor without a session, with only a bearer token, or with a mixed bearer and cookie is sent to sign-in or gets the 404"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#is the same page for an unknown, a foreign and a malformed id, naming the signed-in address"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#sends a visitor without a session to the sign-in page, and ignores a bearer token"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#gives a 404 to the bearer of one account holding the cookie of another"
        status: pass
    human_judgment: false
  - id: D7
    description: "Warnings only when true: same sender, invisible characters with the exact count, markers only inside the box, stored and sent text unchanged; rows of a missing sender or name are omitted, never a placeholder"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#warns about the sender of the message read only when the recipient is that sender"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#counts the invisible characters, marks them in the box only and sends the text unchanged"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#omits the rows of a missing display name, and puts a long name and a long address in wrapping elements"
        status: pass
    human_judgment: false
  - id: D8
    description: "Capabilities of the gate: ten GETs write nothing, a foreign Origin is a 403, two simultaneous confirmations send one message, confirm then cancel stays confirmed, cancel then confirm sends nothing, another account decides nothing; each POST outcome logs one pending_decision line with only event, pendingDecision, method, route, status"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#sends one message for two simultaneous confirmations"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#logs confirmed, then already_decided, then cancelled, one line per POST"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#logs expired, origin_refused, not_found, recipient_invalid and content_mismatch"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#logs duplicate when the same text had already been sent"
        status: pass
    human_judgment: false
  - id: D9
    description: "After sign-in a person who opened /confirmer/<id> or /envois-en-attente comes back to it with the matching context sentence; no other path is accepted"
    requirement: SEC-02
    verification:
      - kind: unit
        ref: "apps/server/test/next-url.test.ts#safeNext accepts the phase-4 destinations"
        status: pass
      - kind: unit
        ref: "apps/server/test/next-url.test.ts#safeNext refuses what only looks like a phase-4 destination"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#sign-in returns to a phase-4 destination"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#GET /connexion context sentences of phase 3"
        status: pass
    human_judgment: false
  - id: D10
    description: "How the page reads on a real phone and with a screen reader at 320 px and 200 % zoom (long address wrapping, the two buttons stacking with cancel above confirm, focus order), and the throttled-network double click"
    requirement: SEC-02
    verification: []
    human_judgment: true
    rationale: "Visual and assistive-technology behaviour is measured by the 04-12 human check at the phase gate (the plan lists the loading consideration as a hand check); the local tests prove the DOM order, classes and rules, not the rendering"
---

# Phase 4 Plan 07: The human gate page, every state, and the sign-in return path Summary

**`/confirmer/:id` now shows what leaves and to whom in the P18 order (verified recipient first, exact text in a self-written Untrusted box proven by its recomputed SHA-256, consequences, cancel before confirm), every decided or invalid state has its own page without the text, each POST logs one `pending_decision` enum, and sign-in returns to the page through two exact allow-list entries.**

## Performance

- **Duration:** about 11 min (09:37 to 09:48 UTC)
- **Tasks:** 2, each as a RED test commit then an implementation commit
- **Files:** 9 (1 created, 8 modified)
- **Commits in the measured range:** 7, of which 4 are this plan's and 3 are research commits by concurrent agents interleaved on the same branch (`6a81d69`, `da150a2`, `e1830df`)

## Accomplishments

- **Task 1.** `getPendingView` reads the request, the recipient, the contact row, the source sender and the message in one statement with the owner in the WHERE, opens the sealed payload under its own subject, recomputes the canonical hash and only then carries the brief; any Vault error, missing payload, null keyring or hash difference is `unreadable`. `UntrustedBlock` takes `author`: the phase-3 output is unchanged, `self-claude` renders one text run and no `.untrusted-who`. The page follows the twelve steps: the recipient's verified e-mail in the identity card, the chosen name boxed as unverified and omitted when empty, the contact-since, read-message sender, prepared and valid-until dates and the size (singular and plural through `plural`), the same-sender and invisible-character warnings only when true (the latter with the exact count, markers only inside the box), the escaped untrusted text in full, the closed technical details with the hash, the three consequences, the decision line, Annuler then Confirmer at equal size with one primary button, the account line with Changer de compte coming back to this URL, the closed reason with the runtime window from `fmtDuration(TAINT_TTL_MS)` and the link to `/securite#limites`, and « Heures de Paris. ». Nothing can shorten or skip the confirmation and nothing is red.
- **Decided pages.** Confirmed (with the departure date taken from the message), cancelled, expired, 409 recipient no longer a contact, 500 unreadable or mismatch (sentence in an error alert directly under the title) and the uniform 404 naming the signed-in address share one local layout: app shell, page width, one link-styled action, no primary button, never the text.
- **POST outcomes.** Origin check first, then session, then owner; confirm goes prepare, hash check, held commit and one `pending_decision` line (`confirmed`, `duplicate`, `already_decided`, `expired`, `recipient_invalid`, `content_mismatch`, `origin_refused`, `not_found`, `cancelled`). Two simultaneous confirmations leave exactly one message and the lines `confirmed` and `already_decided`.
- **Task 2.** `next-url.ts` accepts exactly `^/confirmer/[0-9a-f]{32}$` and `^/envois-en-attente$`; `/connexion` shows the matching info sentence; 25 negative shapes (31 or 33 characters, uppercase, trailing slash, sub-path, query, fragment, encoded slash, protocol-relative, absolute URL) fall back.

## Task Commits

1. **Task 1 RED** - `25bbd8f` (test, 22 of 40 failing for the expected reasons)
2. **Task 1 GREEN** - `95647b2` (feat)
3. **Task 2 RED** - `7f798d8` (test, 7 failing)
4. **Task 2 GREEN** - `c92cb7f` (feat)

Plan metadata: the docs commit that follows this file.

## Deviations from Plan

### Auto-fixed and design choices

**1. [Rule 1 - Plan-text conflict] The expiry is written by the page, which changes a 04-06 test**
- **Found during:** Task 1 verification
- **Issue:** the plan asks `getPendingView` to report an open row past `expires_at` « and write » it as expired. The 04-06 test `expires a held request after 30 minutes and purges its payload at the maintenance run` asserted that the sealed payload was still stored after the expired page had been shown.
- **Fix:** the page closes and purges only the visited request (targeted UPDATE, status expired, payload NULL). The 04-06 test now asserts the payload is still stored before the visit, purged by the visit, and that a second request nobody visits is purged only by the maintenance run. Behaviour is stricter (the text disappears as soon as expiry is observed); no other assertion of 04-06 changed.
- **Files:** `apps/server/src/core/policy/egress.ts`, `apps/server/test/egress-gate.test.ts` - **Commit:** `95647b2`

**2. [Plan wording] The invisible-character sentence names `[U+202E]`**
- The tracer's stop-gap text said « des repères dans le texte ci-dessous »; the UI-SPEC copy table says « des repères comme [U+202E] dans le texte ci-dessous ». The page uses the UI-SPEC wording and the warning is the `Alert warn` (lead with the count plus the body). Markers are still asserted to exist only inside the box (the literal in the sentence is not a marker element).

**3. [Design] Wider view than the plan's sketch**
- `getPendingView` takes `Keyring | null` (a null keyring is `unreadable`, so a broken key never hides a decided page) and its variants carry a few extra fields the POST needs (`id`, `recipientContactId`, `idemKey`, `expiresAt` on decided). `getPendingForOwner` is now unused by the page and stays exported for the interface tests.

**4. [Design] Local PlainPage instead of a StatusPage option**
- The plan says the decided and 404 pages carry no primary button while `renderStatus` always renders one. Rather than adding a variant to the shared status layout (used by every phase-2 and phase-3 error page), the pages use a local layout at the page width with a link-styled action. `StatusPage` is untouched.

**Total deviations:** 1 plan-text conflict (a prior test updated), 1 wording, 2 design. **Impact:** none on scope; every phase-3 and earlier-phase-4 assertion other than the one named above passes unchanged.

## Authentication Gates

None.

## Issues Encountered

- A first test draft used the same brief for several seeded requests and hit the open-request dedupe index (`UNIQUE (user_id, recipient_id, content_sha256) WHERE status = 'pending'`); briefs are now unique per seed.
- Assertions that cross tag boundaries (`Taille` and its value) read a tag-stripped copy of the page; single-node assertions read the decoded HTML.

## Verification

- `vitest run test/confirm-page.test.ts test/read-tracer.test.ts test/egress-gate.test.ts test/phase3-interfaces.test.ts test/message-page.test.ts`: 123 passed.
- `vitest run test/next-url.test.ts test/auth-signin.test.ts test/confirm-page.test.ts`: 194 passed.
- `pnpm -r run test`: 988 passed (45 files; 910 before, +78: 40 in the new `confirm-page.test.ts`, 28 in `next-url.test.ts`, 10 in `auth-signin.test.ts`); `pnpm -r run typecheck` and `pnpm exec biome check .` clean.
- `bash apps/server/scripts/smoke-local.sh`: SMOKE PUBLIC OK.
- Acceptance greps: `self-claude` in `components.tsx` 3; `export async function getPendingView` 1; `btn--danger` in `confirmer.tsx` 0; shortcut words 0; `pending_decision` in `confirmer.tsx` 2; `confirmer` and `envois-en-attente` in `next-url.ts` 1 each; the pending-list sentence in `connexion.tsx` 1. The stylesheet class set is unchanged (the phase-3 class test in `phase3-interfaces.test.ts` is green).

## Known Stubs

None. The 04-01 stubs of the confirmation page (stop-gap author label, identity rows, same-sender warning, details, account line) are resolved and entry 6 of `.planning/WINDOWS.md` is marked fixed. Still open and owned later: the « Envois en attente » rubrique cited by the held answer (WINDOWS entry 7, 04-09).

## Threat Flags

None. No new route, endpoint or auth path: the three routes and the table are those of 04-01. The register is covered: T-04-33 (verified e-mail first, boxed name, restated decision line, same-sender warning), T-04-34 (escaped text, markers and count, no link or image in the box, hash recomputed before rendering), T-04-35 (no shortcut control: grep gates and test, safe option first, no danger styling), T-04-37 (exact patterns and 25 negative cases), T-04-38 (no-store, no-referrer, DENY; decided pages never show the text). T-04-36 (a browser-driving agent clicking confirm) stays accepted, stated on `/securite#limites` by 04-10.

## User Setup Required

None.

## Next Phase Readiness

- **04-08:** the 409 cap variant of « Limit at confirmation » goes where `commitSend`'s result is handled in `confirmerSendPost` (today any non-closed refusal is the recipient-invalid page); `admitBucket` and `LIMITS` are ready from 04-06.
- **04-09:** the pending nav item needs a `NavKey`; the confirmation page sets no `activeNav` until it exists. UI-SPEC P18b says the PRG after a decision goes to `/envois-en-attente?msg=…` while this plan keeps `/confirmer/<id>` (plan text); 04-09 decides the final target when the list exists. `/envois-en-attente` is already in the sign-in allow-list and has its context sentence.
- **04-10:** `/securite#limites` is linked from the page; the anchor must exist when 04-10 lands.

## Self-Check: PASSED

- Files found: `apps/server/test/confirm-page.test.ts`, `apps/server/src/pages/confirmer.tsx`, `apps/server/src/core/policy/egress.ts`, `apps/server/src/ui/components.tsx`, `apps/server/src/auth/next-url.ts`, `apps/server/src/pages/connexion.tsx`.
- Commits `25bbd8f`, `95647b2`, `7f798d8`, `c92cb7f` are ancestors of HEAD.

---
*Phase: 04-lecture-dans-claude-sans-danger*
*Completed: 2026-12-01*
