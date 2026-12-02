---
phase: 08-reponse-en-retour-et-boutons-copier
plan: 07
subsystem: ui
tags: [copy, clipboard, csp, progressive-enhancement, hono-jsx, route-enumeration]

requires:
  - phase: 08-reponse-en-retour-et-boutons-copier
    provides: CopyButton, CSP_COPY, content-driven renderPage and /assets/copier.js (08-06); reply pages and thread list (08-02 to 08-05)
provides:
  - "Copy buttons on /installer, /messages, /messages/:id, /envois/:id, the invitation link page, /premiers-pas/:id and /partager/:id, each with a fixed slug id and a hidden target name (D129)"
  - "/confirmer/:id (every state) passes copy={false}: CSP_PAGE, no script, no button, markup unchanged"
  - "test/copy-csp.test.ts: the GET routes of app.routes are each covered by a fixture state or excluded with a reason; copy button, CSP_COPY and exactly one copier script hold together or not at all"
  - "Installer guidance and the invitee's first steps also refuse « Toujours autoriser » and the Claude Code allow rule for reply_to_message (correction W3)"
affects: [08-08]

actuals:
  tokens: 28000
  tasks: 2
  commits: 3

plan_head_before: 6c5aea95c125f8ebef4c714b8321e3a43290eee4
plan_head_after: 23ae9b7c6fcb91bf1cb6696d3a42cb35d1923db6

tech-stack:
  added: []
  patterns:
    - "Opt-in per call site: a block carries a copy button only where the page writes copy plus a fixed slug id, so a future block cannot silently pull a script onto a page"
    - "Route enumeration test: app.routes (GET) must be a subset of covered rows plus a reasoned exclusion table, and every row must name a registered route"

key-files:
  created:
    - apps/server/test/copy-csp.test.ts
  modified:
    - apps/server/src/pages/installer.tsx
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/pages/contacts.tsx
    - apps/server/src/pages/premiers-pas.tsx
    - apps/server/src/pages/partager.tsx
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/ui/open-in-claude.tsx
    - apps/server/test/ui-pages.test.ts

key-decisions:
  - "CopyField and CommandBlock keep copy off by default and every page opts in explicitly (plan said flip the defaults): flipping would have thrown on every CommandBlock without an id and rewritten the 08-06 byte-identical tests and ui-contract; the observable result (buttons exactly where D130 puts them) is the same, and a new block cannot add a script by accident"
  - "The reply tool gets its own sentence next to the send tool's, instead of rewording it, so every v1 assertion on the send sentence stays valid"
  - "No identifiant-du-message block exists on the message pages, so none was invented; the identifiers copied are the two SHA-256 values, the text, the phrase and the commands"

patterns-established:
  - "Switching a sweep row deliberately: PageCase.csp 'copy' (and copy on the phase 5, 6 and 8 rows) demands CSP_COPY, exactly copier.js, a copy button, and hidden only inside .copy-control"
  - "Duplicate id attribute rule added to the page contract sweep"

requirements-completed: []

coverage:
  - id: D1
    description: "Every CopyField and CommandBlock of the seven copy pages carries a hidden Copier button whose accessible name names its target; the page is served with CSP_COPY and the one deferred copier script"
    requirement: COPY-01
    verification:
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#page contract sweep, phase 5 pages, phase 6 pages, phase 8 pages"
        status: pass
      - kind: integration
        ref: "apps/server/test/copy-csp.test.ts#holds the triple equivalence on every state of every covered route"
        status: pass
    human_judgment: false
  - id: D2
    description: "/confirmer/:id keeps CSP_PAGE, no script and no copy button in every state (held send, held reply, confirmed, cancelled, expired, mismatch, unknown)"
    requirement: COPY-01
    verification:
      - kind: integration
        ref: "apps/server/test/copy-csp.test.ts#keeps /confirmer/:id on the page policy with no script and no copy button in every state"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts (unchanged versus c08f375)"
        status: pass
    human_judgment: false
  - id: D3
    description: "A new GET route cannot reach the app without being placed in the covered table or the excluded table; apex pages keep the page policy with no copier script and answer 404 for /assets/copier.js"
    requirement: COPY-01
    verification:
      - kind: integration
        ref: "apps/server/test/copy-csp.test.ts#covers every GET route of the app or excludes it with a reason"
        status: pass
      - kind: integration
        ref: "apps/server/test/copy-csp.test.ts#keeps the apex pages on their site policy with no copier script"
        status: pass
    human_judgment: false
  - id: D4
    description: "Without JavaScript every copy page is unchanged for the user: field, hint and selection work, the magic phrase field still reads « Lis mes messages HopBrief. »; the buttons stay hidden"
    requirement: COPY-01
    verification:
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts (hidden attribute only inside .copy-control)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The installer guidance also refuses « Toujours autoriser » and the Claude Code allow rule for « Répondre à un message reçu » (reply_to_message)"
    requirement: COPY-01
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#refuses « Toujours autoriser » for the reply tool as for the send tool"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-guide.test.ts (first steps share ApprovalDetails)"
        status: pass
    human_judgment: false
  - id: D6
    description: "The buttons work and read well on real browsers, phones and a screen reader with several Copier buttons per page, at 320 and 768 px in both themes"
    requirement: COPY-01
    verification: []
    human_judgment: true
    rationale: "Real devices and assistive technology; recorded owner-pending in WINDOWS.md (new entry, complements 60)"

duration: 14min
completed: 2026-12-02
status: complete
---

# Phase 8 Plan 07: Boutons Copier sur les pages Summary

**The hidden « Copier » button is now on every copy field and block of the seven pages that D130 lists, none on /confirmer, and a route-by-route test over `app.routes` proves that button, CSP_COPY and the single copier script come together or not at all.**

## Performance

- **Duration:** about 14 min
- **Tasks:** 2 (task 1 RED then GREEN, task 2 one test commit)
- **Files:** 1 created, 20 modified; `apps/server/wrangler.jsonc` unchanged versus `c08f375`; nothing deployed, no remote command run

## Accomplishments

- **Call sites switched on** with fixed slug ids and hidden target names (D129). Final enumeration of every render site is below.
- **/confirmer/:id** passes `copy={false}` on its SHA-256 block: byte-identical markup, `confirm-page.test.ts` untouched, and the new route test fetches nine states (held send, same sender, invisible characters, confirmed, cancelled, expired, mismatch 500, unknown 404, held reply) under CSP_PAGE with no script and no `data-copier`.
- **Sweep rewritten deliberately**: `PageCase.csp` gains `"copy"` (and `copy` on the phase 5, 6 and 8 rows); a copy row demands CSP_COPY, exactly `<script src="/assets/copier.js" defer="">`, a button, and `hidden` only inside `.copy-control`; every other row now also fails on a stray copy button; a duplicate-id rule was added; the old « confines the script to /notifications » test became « one script per exception » (/notifications: its own, /installer: the copier, six other pages: none).
- **Route enumeration** (`copy-csp.test.ts`): fixture rows over every registered GET route that is a page, nine excluded routes with a reason each. A mutation check (removing one exclusion) made the first test fail naming `/spike/sonde/:id`, then the file was restored.
- **Correction W3**: `ApprovalDetails` (installer and invitee first steps) gains « Même consigne pour l'outil « Répondre à un message reçu » : ne choisissez jamais « Toujours autoriser » … », and the Claude Code disclosure gains « N'ajoutez pas non plus l'outil de réponse « mcp__<slug>__reply_to_message » … »; the allow-rule block still lists only list_inbox and open_message, and a test asserts neither egress tool appears in a copyable block.
- **Suite:** 2774 vitest (2767 at the start) and 85 node tests; typecheck 0 errors; Biome 0 errors (two pre-existing infos).

## Render sites of CopyField, CommandBlock and OpenInClaude (route, copy setting)

| Component | File | Route | id | copy |
|-----------|------|-------|----|------|
| CommandBlock | installer.tsx | /installer (step, fallback) | nom-connecteur | on |
| CommandBlock | installer.tsx | /installer (step, fallback) | adresse-connecteur | on |
| CommandBlock | installer.tsx | /installer (step « verify ») | question-claude | on |
| CommandBlock | installer.tsx | /installer (Claude Code) | commande-claude-code | on |
| CommandBlock | installer.tsx | /installer (notify phrase) | phrase-preference | on |
| CommandBlock | installer.tsx | /installer (allow rule) | regle-claude-code | on |
| CopyField | open-in-claude.tsx (id ouvrir-claude) | /messages (when shown), /messages/:id decision | ouvrir-claude | on |
| CopyField | message.tsx | /messages/:id reading | copie | on |
| CommandBlock | message.tsx | /messages/:id reading | empreinte-recu | on |
| CommandBlock | message.tsx | /messages/:id reading | empreinte-recalculee | on |
| CommandBlock | message.tsx | /messages/:id reading | commande-mac-linux | on |
| CommandBlock | message.tsx | /messages/:id reading | commande-windows | on |
| CommandBlock | envois.tsx | /envois/:id | empreinte-envoi | on |
| CommandBlock | contacts.tsx | /contacts/invitations/lien/:ticket | lien-invitation | on |
| CommandBlock | premiers-pas.tsx | /premiers-pas/:id (install path, waiting and released, Claude connected) | texte-pour-claude | on |
| CommandBlock | partager.tsx | /partager/:id (pending) | lien-invitation | on |
| CopyField | partager.tsx | /partager/:id (pending) | texte-partage | on |
| CommandBlock | partager.tsx | /partager/:id (pending) | code-secours | on |
| CommandBlock | confirmer.tsx | /confirmer/:id (technical details) | none | `copy={false}` |

`/premiers-pas/:id` also renders the installer step blocks through `installStepItems` (nom-connecteur, adresse-connecteur, question-claude), unique on that page. There is no « identifiant du message » block on the message pages (the UI-SPEC lists the name, the page has none), so none was added.

## Task Commits

1. **Task 1 RED:** `ead9232` (test) sweep rows of the copy pages expect the copy policy and the one copier script
2. **Task 1 GREEN:** `4fe8af7` (feat) copy buttons on the copy pages, none on /confirmer, reply tool refused for always-allow
3. **Task 2:** `23ae9b7` (test) route-by-route proof of the content-driven copy policy (the proof is new and passes at once on the GREEN pages; the mutation check above shows it bites)

**Plan metadata:** committed after this file (docs: complete plan).

## Edits to earlier tests (all forced by the deliberate switch, none weakened)

- Markup now carries the id on the code element: `installer.test.ts` (six exact-markup assertions get `id="…"`), `invite-share.test.ts`, `invite-guide.test.ts` (three), `envois-pages.test.ts` (one). Helpers that read the link out of the one-time page tolerate the id: `helpers/phase3-journey.ts`, `contacts-flow.test.ts`, `contacts-confirm.test.ts`, `no-plaintext.test.ts`, `trust-confinement.test.ts` (regexp gains an optional `id`).
- Policy switched to the copy policy on pages that gained buttons: `installer.test.ts` (two CSP checks and two no-script checks now expect CSP_COPY and exactly the copier script; the « no `<button>` in the section » check ignores the hidden copy controls), `message-page.test.ts` (reading page: exactly the copier script instead of none), `notifications-page.test.ts` (`/installer` moved out of the « every other page keeps CSP_PAGE » list into its own copy-policy test).
- Additive: two W3 assertions (`installer.test.ts`, `invite-guide.test.ts`). `confirm-page.test.ts` and `wrangler.jsonc` are unchanged versus `c08f375`.

## Decisions Made

See `key-decisions`: opt-in per call site (instead of flipping the component defaults), a separate reply-tool sentence, no invented identifier block.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Component defaults not flipped**
- **Found during:** Task 1 (read of `copy-render.test.ts` and `ui-contract.test.ts`)
- **Issue:** the plan says the default of `copy` becomes true; `CommandBlock` with copy on and no id throws (08-06), the ui-contract and copy-render tests render blocks without ids and pin their markup.
- **Fix:** defaults stay off; every call site of the plan's list passes `copy` and a slug id (`copy={false}` written out on /confirmer). Same page output, same acceptance criteria (`grep -c 'copy={false}'` is 1).
- **Files modified:** none beyond the call sites
- **Commit:** 4fe8af7

**2. [Rule 1 - Bug in v1 assertions] Markup and policy assertions of earlier plans**
- **Found during:** Task 1 verification and the full suite
- **Issue:** exact `<code class="cmd" tabindex="0">` strings, `CSP_PAGE`/no-script checks and the link-reading regexps no longer matched the pages that now carry an id and a copy button (listed above).
- **Fix:** each follows the deliberate change; none removes or weakens a check.
- **Commit:** 4fe8af7

**3. [Rule 2 - W3] Reply tool in the always-allow guidance**
- **Found during:** orchestrator correction W3
- **Fix:** see Accomplishments; new sentences next to the existing ones.
- **Commit:** 4fe8af7

**Total deviations:** 3 auto-fixed. **Impact:** none on scope; pages are as UI-SPEC D130 specifies.

## Known Stubs

None.

## Threat Flags

None: no new endpoint, auth path or storage; the only new script surface is the existing same-origin copier on pages the route test enumerates.

## Owner-pending

WINDOWS.md gained one `unrun-verify` entry (08-07): real browsers, phones and a screen reader with several Copier buttons per page at 320 and 768 px in both themes (complements entry 60). Older entries asking for copy buttons as a milestone-2 candidate (lines about « copy buttons through one minimal same-origin script ») are satisfied by phase 8; closing them is left to 08-08 or the verifier.

## Next Phase Readiness

Ready for 08-08 (smoke and verification). Note for it: `/installer` and the other seven pages now answer CSP_COPY, so any smoke assertion of CSP_PAGE on them must expect the copy policy; the apex and /confirmer are unchanged.

## Self-Check: PASSED

- `apps/server/test/copy-csp.test.ts` found; commits `ead9232`, `4fe8af7`, `23ae9b7` are ancestors of HEAD.
- `grep -c 'copy={false}' apps/server/src/pages/confirmer.tsx` = 1; `git diff --quiet c08f375 -- apps/server/test/confirm-page.test.ts apps/server/wrangler.jsonc` exits 0; `grep -c CSP_COPY` and `grep -c app.routes` on the new test are 5 and 2.
- Plan verification: targeted files 239 passed; `pnpm -r run test` 2774 vitest + 85 node passed; `pnpm -r run typecheck` 0 errors; `pnpm exec biome check .` 0 errors. [VALIDATED: the commands above were run as written in this session]
