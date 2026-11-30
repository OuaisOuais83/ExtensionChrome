---
phase: 03-envoi-de-brief-entre-contacts
plan: 06
subsystem: contacts
tags: [invitation, contacts, hono-jsx, d1, hkdf, aes-gcm, lucide, untrusted-text]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: vault keyring (03-01), log seam and console guard (03-02), notify outbox and next-url allow-list (03-05), contact table and test helpers
provides:
  - "Invitation link created on /contacts, displayed exactly once (sealed display ticket), shared by copy, WhatsApp or e-mail"
  - "Invitee landing /invitations/:token (no write on GET) and single-use accept and refuse by POST; acceptance creates no contact (O1)"
  - "/contacts lists confirmed contacts, unused links and accepted invitations (50 newest per section)"
  - "Phase-3 UI building blocks: UntrustedInline, Tag status variants, ListRow heading level, CommandBlock hint, Button disabled and icon, five Lucide icons, fmtDay and fmtTime, StatusPage copy with POST action and status override"
affects: [03-07, 03-08, 03-09, 03-10, phase-5-contacts-management]

actuals:
  tokens: 27000
  tasks: 2
  commits: 7
plan_head_before: 0cb82355de2c10022ce5dbe323fe93c2fcc192d2
plan_head_after: 4fb000753b3fe53d70866e28b5bd5d454ce9618e
commits: 7

tech-stack:
  added: []
  patterns:
    - "Limits and row written by ONE INSERT ... SELECT ... WHERE (counts inside the statement): atomic under parallel requests on D1"
    - "One-time display ticket: AES-GCM key derived with HKDF-SHA256 per purpose from the keyring, AAD bound to the viewer, expiry inside the payload, consumed by a conditional UPDATE ... RETURNING"
    - "Single-use decision by conditional UPDATE (state open to claimed or declined); changes = 0 redirects to /contacts with no flash"
    - "Third-party text only as UntrustedInline (escaped, body size, weight 400, ink) beside a label saying it is unverified"
    - "Phase-3 status pages reuse StatusPage with copy override and httpStatus 200"

key-files:
  created:
    - apps/server/src/core/contacts.ts
    - apps/server/src/pages/contacts.tsx
    - apps/server/src/pages/invitation.tsx
    - apps/server/test/contacts-flow.test.ts
  modified:
    - apps/server/src/vault/vault.ts
    - apps/server/src/app.ts
    - apps/server/src/ui/components.tsx
    - apps/server/src/ui/page.tsx
    - apps/server/public/assets/relay.css
    - apps/server/test/ui-contract.test.ts

key-decisions:
  - "The display ticket is also checked against the row by token_hash inside the consuming UPDATE (the plan named id, inviter and displayed_at): a ticket whose token does not match the stored hash can never mark a link as shown"
  - "A signed-in account without a display name is sent to /bienvenue on /contacts, the link page and the invitation routes (the plan only named the invitee landing): the name is what the other person sees, and phase 2 promises a name before any phase-3 page"
  - "Tag without a variant stays the plain phase-2 tag (class tag only); the three status variants are explicit, so no phase-2 markup or test changed"
  - "The « Heures de Paris. » caption appears only when a row shows a time of day (accepted invitations); contact and link rows show dates only"
  - "No Hallmark stamp line is appended to relay.css yet: its final wording lists CopyField and JumpLinks, which 03-08 adds"
  - "listContactsPage returns { rows, more } per section; the cap on open links is read from the open-link list (at most 50 rows, far above the cap of 10)"

patterns-established:
  - "Phase-3 pages import requireUser, redirect and Moment from pages/contacts.tsx"
  - "A re-render of /contacts after a refused POST (409, 429) goes through renderContacts with a notice, never a redirect"

requirements-completed: [CONT-01]

coverage:
  - id: D1
    description: "Inviter creates a link and sees it exactly once with copy, WhatsApp and e-mail sharing; refresh, second tab, other account, tampered or expired ticket show « Ce lien a déjà été affiché » without a second invitation; only the SHA-256 of the token is stored"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-flow.test.ts#the one-time link page"
        status: pass
      - kind: integration
        ref: "apps/server/test/contacts-flow.test.ts#POST /contacts/invitations"
        status: pass
    human_judgment: false
  - id: D2
    description: "Invitations are bounded (7 days, 10 open, 5 per minute) by one atomic statement, with 409 and 429 answers, under parallel requests"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-flow.test.ts#caps and rate limits"
        status: pass
    human_judgment: false
  - id: D3
    description: "Invitee landing shows the inviter's verified e-mail first and the chosen name only in an untrusted inline box; ten GETs change nothing; dead links share one 404; own, already-in-contact and already-accepted pages"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-flow.test.ts#GET /invitations/:token"
        status: pass
    human_judgment: false
  - id: D4
    description: "Accept and refuse are same-origin POSTs, single-use under concurrency; acceptance creates no contact (O1); a second POST ends on /contacts with no flash"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-flow.test.ts#POST /invitations/:token/accepter and /refuser"
        status: pass
    human_judgment: false
  - id: D5
    description: "/contacts lists contacts, unused links and accepted invitations with tags, flashes, a 50-row limit and a hostile 80-character name confined to inline boxes"
    requirement: CONT-01
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-flow.test.ts#the lists of /contacts"
        status: pass
    human_judgment: false
  - id: D6
    description: "Vault display tickets open only for their purpose and person; no log line carries the raw token, the ticket or an invitation id"
    verification:
      - kind: integration
        ref: "apps/server/test/contacts-flow.test.ts#display tickets of the vault"
        status: pass
      - kind: integration
        ref: "apps/server/test/contacts-flow.test.ts#logs"
        status: pass
    human_judgment: false
  - id: D7
    description: "Five Lucide icons vendored with exact path data, CSS rules of the untrusted box and status tags, extra contrast pairs in both themes"
    verification:
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#Icon: the five Lucide icons of phase 3"
        status: pass
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#relay.css phase-3 rules"
        status: pass
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#contrast of the token pairs"
        status: pass
    human_judgment: false
  - id: D8
    description: "Look and feel of /contacts, the link page and the invitee landing at 320 to 768 px, in dark mode and with forced colours; WhatsApp and mail share links opened on a real phone"
    verification: []
    human_judgment: true
    rationale: "Layout, wrapping at 320 px and the behaviour of wa.me and mailto on real devices cannot be asserted by a test; UI-SPEC assigns them to the post-build review gate of 03-10"

duration: 16min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 06: Invitation link and the invitee's decision Summary

**An inviter creates a 7-day invitation link whose raw token is shown exactly once (HKDF-sealed display ticket, SHA-256 only at rest, caps enforced inside one INSERT ... SELECT), the invitee sees the inviter's verified e-mail first and accepts or refuses by single-use POST without any contact being created, and /contacts lists contacts, unused links and accepted invitations.**

## Performance

- **Duration:** 16 min
- **Started:** 2026-11-30T16:29:10Z
- **Completed:** 2026-11-30T16:45:00Z
- **Tasks:** 2 (each in a RED then a GREEN commit)
- **Files modified:** 10 (4 created, 6 modified)

## Package check (Task 1 precondition, automated, owner blanket approval)

Run before any vendoring, in an empty directory of the session scratch directory, `npm pack --ignore-scripts`; nothing from the tarball entered the repository.

`npm view lucide-static@1.84.0 license repository.url dist.integrity scripts --json`:

- license `ISC`
- repository.url `https://github.com/lucide-icons/lucide.git`
- dist.integrity `sha512-nr7xSL04HGusrhcIsFeUrPN0uGQ0ZJFx3oTBZStMBSjszS0xOtI/sl1YrRH3iQ1MDPo+yrJZlAmk2u+4P3WvIQ==` (equal to the recorded value)
- scripts: `build`, `clean`, `build:lib`, `typecheck`, `build:tags`, `build:icons`, `copy:license`, `build:bundles`; no `install`, `preinstall`, `postinstall` or `prepare`

SHA-256 of the packed files (`sha256sum`), each equal to the 03-UI-SPEC.md « Registry Safety » table:

| File | SHA-256 | Match |
|------|---------|-------|
| `icons/mail.svg` | `1623b39596c1a6854fc8296f9a84bbb6d653ef9e4de2a7247d2cee4e676ebfa3` | yes |
| `icons/clock.svg` | `9772aa602b5f7898f3494766426094495f30d3a8ffcecc5ed540a0ffb56ea214` | yes |
| `icons/x.svg` | `b07b337614b1b454f04d6028b2d87b6520b0a02a313fcb39fc1ee5e2396d2dae` | yes |
| `icons/download.svg` | `d8918f88589bffa2d74d5ed0120fbf95dde9f946b499ed14c69793bcf58a351a` | yes |
| `icons/user.svg` | `8a7268215f8141fcc2a83d96813b8f28e1411f76b611e562aaeb27ec7bd62229` | yes |
| `LICENSE` | `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57` | yes |

The child elements of each SVG were copied by hand into `IconShapes` (24 grid, stroke width 2); the tests compare the exact path data.

## Accomplishments

- `createInvitation`: the open-link cap (10) and the per-minute limit (5) are two sub-selects inside the same `INSERT ... SELECT ... WHERE` that writes the row; `meta.changes` 0 means nothing was written and one read only picks the sentence (cap 409, rate 429 with Retry-After 60). Parallel tests: 8 posts give exactly 5 redirects and 3 answers 429; 4 posts at 9 open give exactly one redirect and three 409.
- `sealTicket` / `openTicket` in the vault: `Keyring.hkdf` holds each raw key as a non-extractable HKDF base key; the ticket key is derived per purpose, the AAD binds purpose and viewer, output `kid.base64url(IV || ciphertext)`; every failure is `null`, never a throw or a log. `consumeDisplay` opens it, checks the 10-minute expiry in the payload, then consumes with `UPDATE ... WHERE displayed_at IS NULL ... RETURNING expires_at` (three concurrent opens: exactly one shows the link).
- `/contacts`, `POST /contacts/invitations`, `/contacts/invitations/lien/:ticket`: UI-SPEC copy to the sentence, constants injected (7, 10), share text fixed by us (wa.me and mailto, no free text), no-store and no-referrer on every answer, `contact_step` logged at each outcome and never the token, ticket or `inv_` id (positive controls in the test).
- `/invitations/:token` landing: gate order session, name, page; identity card with the verified e-mail as the heaviest text and the chosen name in `span.untrusted--inline`; three consequences, refuse note, verification sentence, two equal buttons in two POST forms, account line with a sign-out form that returns to the same link. Ten GETs leave `contact_invitation`, `contact`, `notification` and `message` byte-identical.
- Accept and refuse: `acceptInvitation` / `declineInvitation` are one conditional UPDATE (open, not expired, not the inviter, no active contact yet). Two parallel posts from one account and two rival accounts each produce exactly one winner. No `contact` row exists after acceptance (O1).
- `/contacts` lists: contacts (verified e-mail as `h3.row-title`, tag « Contact » ok, name only in the inline box and omitted when empty), links not used yet, invitations accepted by me; 50 newest per section with the note; flashes for the two invitation outcomes, unknown `msg` shows nothing.
- UI blocks for the next plans: `UntrustedInline`, `Tag` variants with icon, `ListRow` heading level, `CommandBlock` hint, `Button` disabled / describedby / icon, `fmtDay`, `fmtTime`, nav item « Contacts », `StatusPage` copy with `actionPost` and `renderStatus({ httpStatus })`.
- Suite 592 passing (529 before, 63 new), typecheck and Biome clean, smoke prints `SMOKE OK` then `SMOKE PUBLIC OK`.

## Interface notes for the next plans

- `pages/contacts.tsx` exports `requireUser(c, next)` (302 to sign-in, 302 to `/bienvenue`, or the `SessionUser`), `redirect(location, 302 | 303)` (always no-store) and `Moment({ at, withTime })`. 03-07 and 03-08 reuse them.
- `ContactsPage` takes `data: ContactsPageData` and `flash`. 03-07 adds the « Demandes à confirmer » section above « Inviter un contact », adds `contact-confirme` and `demande-refusee` to `COPY.flash` (a plain object keyed by the `?msg=` value), and extends `listContactsPage` with the requests to confirm.
- `getInvitationForViewer`, `acceptInvitation`, `declineInvitation` leave the invitation in state `claimed` with `invitee_id` and `claimed_at`: that is the row 03-07 reads. `notificationStatement` is not wired here (03-07 does it in the confirmation batches).
- `.untrusted` has the box rules (sunken fill, 1 px border token) and `.untrusted--inline`; 03-08 adds `.untrusted-label`, `.untrusted-who`, `.untrusted-heading`, `.untrusted-text` and the final stamp line of the stylesheet header.
- No phase-2 test asserted the exact signed-in nav list, so none was updated; the nav is now `Contacts · Installer · Claudes connectés · Sécurité · Se déconnecter` (03-08 puts « Messages » in front).

## Task Commits

1. **Task 1 RED: link shown once, caps, icons** - `0aa8fc1` (test)
2. **Task 1 GREEN: invitation link created and shown once** - `e644b20` (feat)
3. **Task 2 RED: invitee landing, accept and refuse, lists** - `1951b29` (test)
4. **Task 2 GREEN: landing, single-use decision, contact lists** - `25a71f9` (feat)

The measured `commits: 7` of the frontmatter (`git rev-list --count` from the ledger base) also counts three documentation commits of the phase 4 to 6 planning agents that landed on this branch meanwhile (`541aa04`, `7fa6d26`, `4fb0007`); four commits are this plan's.

**Plan metadata:** committed after this summary (docs: complete plan).

## Files Created/Modified

- `apps/server/src/core/contacts.ts` - constants, `createInvitation`, `consumeDisplay`, `openInvitationsCount`, `getInvitationForViewer`, `acceptInvitation`, `declineInvitation`, `listContactsPage`
- `apps/server/src/vault/vault.ts` - `Keyring.hkdf`, `sealTicket`, `openTicket`
- `apps/server/src/pages/contacts.tsx` - P11, creation POST, P12a link page, P12a-bis page
- `apps/server/src/pages/invitation.tsx` - P12b landing, accept and refuse POST
- `apps/server/src/app.ts` - six routes mounted before the catch-all
- `apps/server/src/ui/components.tsx`, `apps/server/src/ui/page.tsx`, `apps/server/public/assets/relay.css` - building blocks and styles
- `apps/server/test/contacts-flow.test.ts`, `apps/server/test/ui-contract.test.ts` - 63 new cases

## Decisions Made

See `key-decisions` above; each one is a small hardening or a reading of an ambiguous line of the plan, none changes a contract.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Display-name gate on /contacts and the link routes**
- **Found during:** Task 1 (page gate design)
- **Issue:** The plan gates only the invitee landing on a missing name; a nameless inviter could create a link that shows no name to the invitee, and UI-SPEC says phase 2 requires a name before any phase-3 page.
- **Fix:** `requireUser` sends a session without a name to `/bienvenue?next=%2Fcontacts` on GET /contacts, POST /contacts/invitations and the link page; the invitation routes send it to `/bienvenue?next=/invitations/<token>`.
- **Files modified:** `apps/server/src/pages/contacts.tsx`, `apps/server/src/pages/invitation.tsx`
- **Verification:** `contacts-flow.test.ts` « sends a session without a display name to the welcome step » (two routes)
- **Committed in:** `e644b20`, `25a71f9`

**2. [Rule 2 - Missing critical] Token hash checked inside the display-consuming UPDATE**
- **Found during:** Task 1 (`consumeDisplay`)
- **Issue:** The plan's UPDATE matched id, inviter and `displayed_at IS NULL`; a sealed payload whose token no longer matches the stored hash would still flag the row as shown.
- **Fix:** `AND token_hash = ?` with the hash of the token carried by the ticket.
- **Files modified:** `apps/server/src/core/contacts.ts`
- **Verification:** the single-display and concurrency tests
- **Committed in:** `e644b20`

---

**Total deviations:** 2 auto-fixed (2 missing critical)
**Impact on plan:** both strengthen existing mitigations (T-03-37, T-03-31); no scope change.

## Issues Encountered

- A first draft of the icon and component tests for Task 1 also covered `Tag`, `UntrustedInline` and `ListRow`, which the plan builds in Task 2; those cases were moved into the Task 2 RED commit so each RED stays one task.
- The 409 re-render of /contacts shows the cap sentence twice (error Alert at the top and the visible reason under the disabled button). The plan asks for both; the case only occurs after a race since the GET already disables the button.

## Known Stubs

None. The « Mes contacts » section does not yet list requests to confirm: that is 03-07's scope, not a placeholder (no empty box is rendered).

## Authentication Gates

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 03-07 can read `contact_invitation` rows in state `claimed` and write the two `contact` rows plus the `contact_request` and `contact_confirmed` notifications in its batches; the e-mail builders are still stubbed (03-05).
- 03-08 needs the `.untrusted` block parts and the Hallmark stamp line; the Tag, ListRow and Moment helpers are ready.
- Manual checks left to the 03-10 gate (D8): 320 px wrapping of the link block and the two share buttons, nav height with the new item, wa.me and mailto on a phone, forced colours.

## Self-Check: PASSED

- Files present: `src/core/contacts.ts`, `src/pages/contacts.tsx`, `src/pages/invitation.tsx`, `src/vault/vault.ts`, `test/contacts-flow.test.ts`.
- Commits `0aa8fc1`, `e644b20`, `1951b29`, `25a71f9` are ancestors of HEAD.
- Acceptance greps re-run: `relay/ticket/v1` 1, `INVITATION_OPEN_MAX` in core 3, `INSERT INTO contact_invitation` 1, `Promise.all` in the test 3, `"/contacts/invitations/lien/:ticket"` in app.ts 1, icon names in components 10, `wa.me` in contacts.tsx 1, `export async function acceptInvitation` 1, `"/invitations/:token"` in app.ts 1, `untrusted--inline` in relay.css 1, `tag--attention` 1, `Invitation à devenir contact` in invitation.tsx 1, `INSERT` in invitation.tsx 0.
- Verification re-run: full suite 592 passed, `pnpm -r run typecheck` no error, `pnpm exec biome check .` clean, `smoke-local.sh` prints `SMOKE OK` and `SMOKE PUBLIC OK`. No `console.*` outside the log seam.

---
*Phase: 03-envoi-de-brief-entre-contacts*
*Completed: 2026-11-30*
