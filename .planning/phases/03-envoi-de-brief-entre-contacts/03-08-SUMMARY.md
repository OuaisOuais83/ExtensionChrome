---
phase: 03-envoi-de-brief-entre-contacts
plan: 08
subsystem: messages
tags: [message-page, inbox, untrusted-text, copy-field, sha256, hono-jsx, d1]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: sealed messages and the tracer page (03-01), send counter ledger (03-03), notification outbox (03-05), UntrustedInline, Tag variants, ListRow, CommandBlock, Details, fmtDay/fmtTime, requireUser/redirect/Moment (03-06, 03-07)
provides:
  - "Recipient message page in four variants: metadata-only decision (focus shell), reading page, refused page, unavailable page, plus the uniform 404 and the 500 for a hash mismatch"
  - "Conditional single decision (accept / refuse) with ?msg=accepte and ?msg=deja-traite flashes"
  - "Reading page: « Écrit par {nom}, contenu non vérifié » box, invisible-character markers, read-only copy field, download as brief-<id>.md, both SHA-256 values and the self-check commands"
  - "GET /messages/:id/original.md as a nosniff attachment under default-src 'none'; sandbox"
  - "/messages inbox (50 rows per section, full counts) and the « Envois effectués » counter"
affects: [03-09, 03-10, phase-4-claude-reading, phase-5-recall-and-purge]

actuals:
  tokens: 28400
  tasks: 3
  commits: 6

plan_head_before: a2bc8d18c76684ef11ec0637bd86f59914aad104
plan_head_after: 58a6730e492e68138c9d3d8593087156ea2a10c1
commits: 6

tech-stack:
  added: []
  patterns:
    - "Recipient-scoped queries: the recipient id is part of every WHERE, so the sender, a stranger and an unknown id share one 404"
    - "Unavailable is decided in one place (getRecipientView and the inbox CASE): past expires_at, recalled, expired or ciphertext NULL, whatever the stored state"
    - "Sealed text opened only by readAccepted; the page and the download compare the recomputed SHA-256 with the receipt hash before rendering or sending any byte"
    - "Third-party text is split on /\\p{Cf}/u into text nodes and span.marker; the copy field and the file keep the original characters"

key-files:
  created:
    - apps/server/src/core/messages.ts
    - apps/server/src/pages/messages.tsx
    - apps/server/test/message-page.test.ts
    - apps/server/test/inbox.test.ts
  modified:
    - apps/server/src/pages/message.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/src/ui/page.tsx
    - apps/server/src/app.ts
    - apps/server/public/assets/relay.css
    - apps/server/test/ui-contract.test.ts
    - apps/server/test/send-tracer.test.ts

key-decisions:
  - "decideMessage also requires ciphertext IS NOT NULL: a purged message can no longer be accepted (found by the unavailable-state test, the plan only named recipient, state and expires_at)"
  - "Unavailable takes precedence over every stored state, refused included, in the page, the download and the inbox tag (« Indisponible »); the action of such a row is « Voir le message »"
  - "A decision that changed a message redirects to ?msg=accepte for an accept and to the bare page for a refuse; a decision that changed nothing on an already decided message redirects to ?msg=deja-traite; a stranger, the sender or a closed message get the bare page (no oracle)"
  - "The download is refused with the 404 page for a visitor without session (no sign-in redirect: original.md is not in the next allow-list), and with the 500 corrupted page on a hash mismatch"
  - "The pages use requireUser, so an account without a display name is sent to /bienvenue first, like the other phase-3 pages"
  - "The Messages nav item is added in task 1, not task 3: the 404 and unavailable pages of task 1 need the active item"

patterns-established:
  - "Phase-3 status pages carry activeNav through StatusPage and renderStatus"
  - "A hand-built label around third-party text keeps our words at 14px 700 and puts the sender's text in .untrusted-who at 16px 400 ink"

requirements-completed: [RECV-02, RECV-06, CRED-01]

coverage:
  - id: D1
    description: "Decision page shows only metadata (verified e-mail first, chosen name in the inline box, contact since, time, size, validity) with both consequences and two equal buttons; no title, no text, no Claude sentence"
    requirement: RECV-02
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#shows who sent it and nothing of the text, in the focus shell"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#leaves out the chosen-name row for a sender without a name"
        status: pass
    human_judgment: false
  - id: D2
    description: "Accept and refuse are same-origin POSTs that change a delivered, unexpired message once; a refused message stays closed; parallel decisions change it once; strangers and the sender change nothing"
    requirement: RECV-02
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#accepts once: a second accept or a refuse afterwards changes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#changes the message once under two parallel decisions"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#refuses a decision without the same-origin proof"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#ignores a decision by a stranger or by the sender"
        status: pass
    human_judgment: false
  - id: D3
    description: "Honest pages for every closed state: refused, unavailable (expired, recalled, expired state, purged), uniform 404 naming the signed-in address with a POST « Changer de compte », 500 on a hash mismatch with nothing from the message; ten GETs write nothing"
    requirement: RECV-02
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#answers the same 404 to the sender, a stranger and an unknown id, naming the signed-in address"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#answers « n'est plus disponible » past the validity, recalled, expired or purged"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#shows nothing from a message whose hash no longer matches"
        status: pass
    human_judgment: false
  - id: D4
    description: "Reading page: labelled untrusted box with our six headings, escaped literal text (no link, image or tag), « Aucune » as received, everything the sender wrote confined to the box, the inline names and the copy field"
    requirement: RECV-06
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#puts the text in a labelled, unverified box with our headings only"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#renders markup and links as literal text: no link, image or tag inside the box"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#keeps everything the sender wrote inside the box, the inline names and the copy field"
        status: pass
    human_judgment: false
  - id: D5
    description: "Copy field, download and fingerprints agree with the sender's receipt: textarea equals the canonical text, the file is byte-identical with the safe headers, both SHA-256 blocks equal the receipt hash; the file is refused before acceptance, after refusal, to the sender, to a stranger, past the validity and on a hash mismatch"
    requirement: RECV-06
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#gives the copy field the exact canonical text, its label and its helper"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#shows both fingerprints, equal to the receipt, with the file size and the two commands"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#serves the file to the recipient with the exact canonical text and the safe headers"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#refuses the file before the acceptance, after a refusal, to the sender and to a stranger"
        status: pass
    human_judgment: false
  - id: D6
    description: "Invisible and bidi characters become [U+XXXX] markers in the box only, with a counted warning (singular at 1); the copy field and the hash keep the original characters"
    requirement: RECV-06
    verification:
      - kind: integration
        ref: "apps/server/test/message-page.test.ts#marks invisible and bidi characters in the box only, and leaves the copy and the hash intact"
        status: pass
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#markInvisible turns each format character into a marker and escapes the rest"
        status: pass
    human_judgment: false
  - id: D7
    description: "Stylesheet contract: .untrusted-who, .untrusted-text and .copyfield at 16px, weight 400, ink; no weight 700 on third-party text; marker, jump links at 48px, figure variant, phase-3 Hallmark stamp on line 2; no colour literal, no new token"
    verification:
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#relay.css phase-3 rules"
        status: pass
    human_judgment: false
  - id: D8
    description: "/messages: rows by verified e-mail, state tag, date and size only (no canary), newest first, 50 per section with full counts, empty state with the contact-dependent sentence and one primary link, counter that rises by one per new brief and not for a repeat"
    requirement: CRED-01
    verification:
      - kind: integration
        ref: "apps/server/test/inbox.test.ts#the inbox page"
        status: pass
      - kind: integration
        ref: "apps/server/test/inbox.test.ts#the empty inbox"
        status: pass
      - kind: integration
        ref: "apps/server/test/inbox.test.ts#the send counter"
        status: pass
      - kind: integration
        ref: "apps/server/test/inbox.test.ts#limits and figures"
        status: pass
    human_judgment: false
  - id: D9
    description: "Look and feel of the decision, reading and inbox pages at 320 to 768 px, dark mode and forced colours; an 80-character hostile name wrapping inside .untrusted-who at 320 px; long message scrolling with the jump links; copy-and-compare of the hash on a phone"
    verification: []
    human_judgment: true
    rationale: "Layout, wrapping and mobile copy behaviour cannot be asserted by a test; UI-SPEC assigns them to the post-build review gate of 03-10"

duration: 13min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 08: Recipient message page, reading box and inbox Summary

**The recipient decides on a metadata-only page, then reads the brief in a labelled « Écrit par {nom}, contenu non vérifié » box (escaped text, invisible characters made visible), copies or downloads the byte-identical canonical text and compares two SHA-256 values with the sender's receipt, while /messages lists what arrived by verified sender only and shows the number of distinct briefs sent.**

## Performance

- **Duration:** 13 min
- **Started:** 2026-11-30T16:52:00Z
- **Completed:** 2026-11-30T17:05:00Z
- **Tasks:** 3 (each a RED then a GREEN commit)
- **Files modified:** 11 (4 created, 7 modified)

## Accomplishments

- Decision page (focus shell): verified e-mail in the heaviest text, the sender's chosen name only in the inline untrusted box, contact-since, reception time, size with U+00A0 thousands, validity, both consequences, two equal buttons. Nothing of the text or title appears before acceptance.
- Closed states each have their own honest page: refused, unavailable (404, past validity, recalled, expired or purged), the uniform 404 that names the signed-in address and offers « Changer de compte » as a POST, and the 500 on a hash mismatch with no content.
- Reading page in P15-B order: facts, jump links, counted invisible-character warning, the untrusted box, a read-only copy field with the canonical text, a download button, two fingerprint blocks with the « identiques » line, the file size, the sender note and the shell commands. It renders only after the recomputed hash equals the receipt hash.
- `GET /messages/:id/original.md` serves the canonical text as `text/markdown`, attachment `brief-<id>.md`, `nosniff`, `default-src 'none'; sandbox`, `no-store`; every refusal is a page and carries nothing of the message.
- `/messages`: sections « À décider (n) » and « Déjà traités (n) », 50 rows each with full counts, empty state, and the « Envois effectués » counter (figure variant of `DefinitionList`).
- Expiry scope (decision A1) respected: read-side refusal only, nothing is purged or described as deleted.

## Task Commits

1. **Task 1 RED** `d5c00f3` test: decision page, single decisions, closed-state pages
2. **Task 1 GREEN** `21ad142` feat: core/messages, decision and honest pages, fmtInt, plural, Messages nav item
3. **Task 2 RED** `366ecff` test: reading page, box, markers, download, stylesheet rules
4. **Task 2 GREEN** `d0e0f5e` feat: UntrustedBlock, CopyField, JumpLinks, markInvisible, original.md, CSS and Hallmark stamp
5. **Task 3 RED** `f11a56f` test: inbox rows, empty states, counter, limits
6. **Task 3 GREEN** `58a6730` feat: /messages and the figure counter

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A purged message could still be accepted**
- **Found during:** Task 1 (unavailable-state test, « purged » case)
- **Issue:** the conditional UPDATE named the recipient, the state and the validity but not the ciphertext, so a message whose ciphertext was NULL moved to accepted.
- **Fix:** `AND ciphertext IS NOT NULL` in both UPDATE statements of `decideMessage`.
- **Files modified:** apps/server/src/core/messages.ts
- **Commit:** 21ad142

**2. [Rule 3 - Blocking] The tracer test could not stay unchanged**
- **Found during:** Task 1
- **Issue:** the plan says `send-tracer.test.ts` must stay green unchanged, but it asserts that the accept answer redirects to the bare `/messages/<id>`, while the same plan requires `?msg=accepte` and `?msg=deja-traite`.
- **Fix:** the two `Location` assertions of « refuses an accept without a same-origin proof, then accepts with it » now expect `?msg=accepte` and `?msg=deja-traite`; every other tracer assertion (h1, buttons, textarea id `copie`, canonical text, hash, 404s) is untouched and green.
- **Files modified:** apps/server/test/send-tracer.test.ts
- **Commit:** 21ad142

**3. [Rule 3 - Blocking] The Messages nav item moved to task 1**
- **Found during:** Task 1
- **Issue:** the 404 and unavailable pages of task 1 must show Messages as the current item, so the item and `activeNav` through `StatusPage` could not wait for task 3.
- **Fix:** `NAV_ITEMS`/`NavKey` gained `messages` in task 1; `StatusPageProps`, `StatusInit` and `renderStatus` carry `activeNav`.
- **Files modified:** apps/server/src/ui/page.tsx
- **Commit:** 21ad142

**4. [Rule 2 - Missing critical] Small additions the contract implies**
- `Button` gained a `download` prop (the UI-SPEC download link needs the attribute); classes `.untrusted-parts`, `.untrusted-part` (padding and gap of the box, no wrapper existed) and `.match` (the « identiques » line) were added to the stylesheet; `countActiveContacts` was added to core/messages for the empty state. No token, no new component beyond the spec.
- **Commit:** d0e0f5e, 58a6730

**5. [Plan wording] Expiry in tests uses an UPDATE, not a faked Date**
- The plan says « Date faked »; the tests set `expires_at` in the past with an UPDATE (a faked Date would also expire the test session). Same code path, no session side effect.

**Total deviations:** 5 (1 bug, 2 blocking, 1 missing-critical bundle, 1 test-method note). **Impact:** none on scope; every behaviour of the plan is covered.

### Plan-spec ambiguities resolved

- The heading of the copy block takes id `copier` and the text area keeps `copie` (the UI-SPEC deviation recorded in the plan header), jump link `#copier`.
- A refuse that changed the message redirects to the bare page (the plan defines flashes only for accept and for « already decided »); the refused page also shows the « déjà traité » info flash.
- The sender-name row is also omitted when the contact row for the sender no longer exists (« Dans vos contacts depuis le »), so the page never shows a placeholder.

## Known Stubs

None.

## Threat Flags

None. `GET /messages/:id/original.md` is the file route named in the plan's threat model (T-03-48); no other surface was added.

## Issues Encountered

None open. The suite is at 673 passing (623 before, 50 new); typecheck and Biome clean; `smoke-local.sh` ends on `SMOKE PUBLIC OK` after `SMOKE OK`.

## Next Phase Readiness

Ready for 03-09 (Vault rewrap and key runbook). 03-10 owns the human review of layout at 320 to 768 px, dark mode, forced colours, the copy-and-compare on a phone, and the `critique` thresholds on the decision and reading pages.

## Self-Check: PASSED

- Files: core/messages.ts, pages/messages.tsx, test/message-page.test.ts, test/inbox.test.ts present; pages/message.tsx, ui/components.tsx, ui/page.tsx, app.ts, relay.css, ui-contract.test.ts, send-tracer.test.ts modified.
- Commits d5c00f3, 21ad142, 366ecff, d0e0f5e, f11a56f, 58a6730 are ancestors of HEAD.
- Acceptance greps: decideMessage 1, « Ce message est introuvable » 1, fmtInt 1, « claude » in message.tsx 0, untrusted-who 1, .copyfield 6, UntrustedBlock 1, original.md route 1, dangerouslySetInnerHTML 0, Hallmark stamp 1, Envois effectués 1, countSends 2, facts--figure 2, "/messages" route 1, ciphertext in messages.tsx 0.
