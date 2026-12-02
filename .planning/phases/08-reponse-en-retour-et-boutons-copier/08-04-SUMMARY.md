---
phase: 08-reponse-en-retour-et-boutons-copier
plan: 04
subsystem: api
tags: [thread, reply, list-inbox, list-sent, open-message, thread-list, model-text]

requires:
  - phase: 08-reponse-en-retour-et-boutons-copier
    provides: reply_to_message, the MessageContent union, reply_to_id and thread_id columns, the reply variant of /confirmer (08-01 to 08-03)
provides:
  - "core/thread.ts threadFor(db, messageId, viewerId, now): the viewer-scoped thread of a message, metadata only, oldest first, at most 50"
  - "thread sentences for Claude: list_inbox « Réponse à votre message <id> du <ISO>. », list_sent « Réponse au message <id>. », open_message header « Ce message est une réponse à votre message <id>, envoyé le <ISO>. » and no « Titre : » line for a reply"
  - "Réponse tag and original line on /messages and /envois rows, decision-page fact « En réponse à », ThreadList on the reading view and on /envois/:id"
  - "three CSS classes (thread, thread-item, thread-current) declared in PHASE8_CSS_CLASSES"
affects: [08-05, 08-06, 08-07, 08-08]

actuals:
  tokens: 16600
  tasks: 2
  commits: 4

plan_head_before: 72ef7b00510605700004612f44207bee3a58f6df
plan_head_after: ab592f78e24b39796b27eb1c7d4fee0d7bfd7bf2

tech-stack:
  added: []
  patterns:
    - "Thread metadata is read with both people in the WHERE and no payload column; the parent of a reply is joined only when the viewer sent it to the replier (or received it from the recipient), so a forged or foreign reply_to_id reads as « n'est plus disponible »"
    - "The envelope title is string | null: a reply prints no « Titre : » line and carries one optional server-authored header line before the opening marker"

key-files:
  created:
    - apps/server/src/core/thread.ts
    - apps/server/src/ui/thread-list.tsx
    - apps/server/test/reply-thread.test.ts
  modified:
    - apps/server/src/core/messages.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/mcp/tools/list-inbox.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/pages/messages.tsx
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/public/assets/relay.css
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/phase6-interfaces.test.ts

key-decisions:
  - "ThreadList lives in src/ui/thread-list.tsx, not components.tsx: it needs fmtDay and fmtTime from ui/page.tsx, which already imports components.tsx (a cycle); open-in-claude.tsx is the precedent. The pages pass the heading, so « Fil de cette réponse » and « Réponses à ce message » live in message.tsx and envois.tsx"
  - "The heading follows the page, not the shape of the list: a message with reply_to_id set sees « Fil de cette réponse », any other « Réponses à ce message » (a reply whose original was erased is still the first item of its list)"
  - "An original that is no longer a message of the viewer's reads « un message qui n'est plus disponible » everywhere (rows, decision page, list_inbox, open_message), one wording"
  - "State words in a thread line: the sender's words for a message the viewer sent, the recipient's words for one received (a delivered one is « À décider »)"
  - "The phase-8 stylesheet stamp line begins « 08-04 (phase 8) », not « phase 8 »: ui-contract.test.ts requires the phase-7 line to be the last line starting « /* phase »"

patterns-established:
  - "Two tags on a row: when a row has a second plain tag, both sit in one div separated by a space; rows without it keep their exact v1 markup"

requirements-completed: []

coverage:
  - id: D1
    description: "list_inbox, list_sent and open_message name the message a reply answers from ids and ISO dates only; forged, foreign and missing parents read « n'est plus disponible »; a hostile display name never reaches the sentences; every answer passes the server-authored rules"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-thread.test.ts#model sentences"
        status: pass
    human_judgment: false
  - id: D2
    description: "open_message on an accepted reply has the reply header on line 2, no « Titre : » line, no separator, the reply text alone between the markers, the nonce twice"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-thread.test.ts#model sentences (open_message cases) and open-message.test.ts, envelope.test.ts unchanged and green"
        status: pass
    human_judgment: false
  - id: D3
    description: "threadFor returns the same items from the root and from the reply, oldest first, scoped to the viewer; a stranger and a malformed id get an empty list; the SQL selects no payload column, no key and no digest; the state goes through the read-time rule"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-thread.test.ts#core/thread"
        status: pass
    human_judgment: false
  - id: D4
    description: "Web: Réponse tag and original line on /messages and /envois rows, metadata-only decision fact with a link to /envois/<parent>, reply in one part Réponse with the reply copy label, thread section on the reading view and on /envois/:id, no thread for a stranger, a lone message or a refused view"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-thread.test.ts#web, before the reply is accepted; #web, after the reply is accepted"
        status: pass
      - kind: integration
        ref: "apps/server/test/design-invariants.test.ts, ui-contract.test.ts, theme-app.test.ts, phase6-interfaces.test.ts (class set)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Look of the thread list and of the two-tag row at 320 and 768 px in both themes in a real browser"
    verification: []
    human_judgment: true
    rationale: "A visual check on real devices cannot be asserted; recorded as owner-pending in .planning/WINDOWS.md"

duration: 30min
completed: 2026-12-02
status: complete
---

# Phase 8 Plan 04: Le fil de la réponse Summary

**A reply is now visible as part of a thread everywhere the owner asked: Claude reads one server sentence per reply (ids and ISO dates only, no title), and the web shows the Réponse tag, the original line and a viewer-scoped thread list built from verified metadata, with no payload column ever selected**

## Performance

- **Duration:** about 30 min
- **Started:** 2026-12-02T14:45Z
- **Completed:** 2026-12-02T15:15Z
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 16 (3 created, 13 modified)

## Accomplishments

- `core/thread.ts` `threadFor`: the root is read first with the viewer in the WHERE, then the thread (`id = root OR thread_id = root`, viewer sender or recipient, oldest first, `LIMIT 50`); items carry id, direction, the other person's verified address, creation time, effective state and the current marker; nothing else.
- Claude's surfaces: `list_inbox` appends « Réponse à votre message <id> du <ISO>. » after the state (before the « Déjà signalé » mark), `list_sent` appends « Réponse au message <id>. »; the parent is joined only when the viewer really sent it to the replier, otherwise « Réponse à un message qui n'est plus disponible. ». `open_message` gives a reply `title: null` (no « Titre : » and no `---`) and a header line 2; the parent date is read before the read mark so a failed lookup marks nothing.
- Web: `/messages` and `/envois` reply rows carry the plain Réponse tag after the status tag and the D121 line; the decision page gains « En réponse à » with « Voir votre envoi » (or the « n'est plus disponible » wording, no link); the reading view shows one part « Réponse », the label « Texte complet de la réponse, au format Markdown » and the thread before « Le lire dans Claude »; `/envois/:id` shows the thread after the identity card.
- Three CSS classes with tokens only (hairline `--color-rule`, no control border, no sunken fill), declared in `PHASE8_CSS_CLASSES`.
- Suite: 2711 vitest (2690 at the start, 21 new) and 46 node tests; typecheck and Biome clean; `wrangler.jsonc` unchanged, nothing deployed, no remote command run.

## Task Commits

1. **Task 1 RED:** `829e38d` (test) failing tests of the thread sentences and `core/thread`
2. **Task 1 GREEN:** `d2c831f` (feat) thread metadata for Claude in list_inbox, list_sent and open_message
3. **Task 2 RED:** `6fce2d2` (test) failing tests of the thread on the web pages
4. **Task 2 GREEN:** `ab592f7` (feat) the thread on /messages and /envois, metadata only

**Plan metadata:** committed after this file (docs: complete plan).

## Additive edits to v1 tests (listed as the orchestrator required)

Only additions; no assertion removed or weakened. `envelope.test.ts` and `list-inbox.test.ts` are byte-identical to `c08f375` (plan acceptance).

- `test/helpers/css-classes.ts`: `PHASE8_CSS_CLASSES` (thread, thread-item, thread-current) added to `CURRENT_CSS_CLASSES`, on purpose as the plan says.
- `test/phase6-interfaces.test.ts`: the one test that compares `CURRENT_CSS_CLASSES` with the phase 6 and 7 lists now also spreads `PHASE8_CSS_CLASSES` (import plus the expected set); 08-06 appends `copy-control` to `PHASE8_CSS_CLASSES` and needs no further edit there.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] ThreadList placed in `src/ui/thread-list.tsx`, not `components.tsx`**
- **Found during:** Task 2
- **Issue:** the component formats dates with `fmtDay` and `fmtTime` from `ui/page.tsx`, and `page.tsx` imports `components.tsx`: a cycle.
- **Fix:** a new module, as `open-in-claude.tsx` already does; the plan's `linkOf` parameter is not needed because the link rule is fixed (sent → `/envois/<id>`, received → `/messages/<id>`).
- **Files modified:** `apps/server/src/ui/thread-list.tsx` (created); `components.tsx` untouched.
- **Committed in:** `ab592f7`

**2. [Rule 3 - Blocking] Phase-8 stylesheet stamp does not start with « /* phase 8 »**
- **Found during:** Task 2 full run
- **Issue:** `ui-contract.test.ts` requires the phase-7 line to be the last line starting « /* phase ». The plan asked for a phase-8 comment under it.
- **Fix:** the line reads « /* 08-04 (phase 8): no new token · classes added: thread, thread-item, thread-current */ »; 08-06 appends `copy-control` to it.
- **Committed in:** `ab592f7`

**3. [Rule 1 - Bug] Two tags stacked on one row (08-03 follow-up)**
- **Found during:** Task 2
- **Issue:** `row-main` is a grid, so the Réponse tag put after the status tag as a sibling would sit on its own line (this was already so on `/envois-en-attente` from 08-03).
- **Fix:** for a reply row only, both tags in one `div` separated by a space; every non-reply row keeps its exact markup. Applied to `/messages`, `/envois` and `/envois-en-attente`.
- **Files modified:** `messages.tsx`, `envois.tsx`, `envois-en-attente.tsx`
- **Committed in:** `ab592f7`

**4. [Rule 2 - Missing critical] Original that is gone on rows and in the model sentences**
- UI-SPEC D121 gives no wording when the parent is no longer the viewer's. Rows use « En réponse à un message qui n'est plus disponible » (D123's words); `list_inbox` and `open_message` use the fixed « n'est plus disponible » sentences of UI-SPEC. A forged `reply_to_id` (pointing at nothing, or at a message the reader received) is tested on `list_inbox`.

---

**Total deviations:** 4 auto-fixed. **Impact on plan:** none on behaviour; one new file instead of an edit of `components.tsx`, one extra v1 test edit (additive).

## Issues Encountered

- One full-suite run (started 15:00:56 UTC, minutes after an hour boundary) failed `assume-breach.test.ts` c-032 to c-081 with « server-authored text breaks rule: payment » on a list_inbox or open_message answer. The file passes alone (101 tests) and the next two full runs passed (2711 tests). Not reproduced, so the answer text was not captured; no change of this plan touches those answers for a brief. Logged here rather than guessed at; if it recurs, the first suspect is a rate or credit text (« crédits ») reaching an answer when a window rolls over. 08-05 extends that file and will see it again if it is real.
- The decided variants of `/confirmer/:id` (already confirmed, cancelled, expired) keep the brief wording for a reply: UI-SPEC D125 gives no reply wording for them. Recorded in `.planning/WINDOWS.md` (todo), not changed.
- The verify commands are `pnpm` invocations run for real: `[VALIDATED: bash -n]` does not apply to a plan whose verify lines are single pnpm commands, each was run and passed (targeted files, then `pnpm -r run test`, `pnpm -r run typecheck`, `pnpm exec biome check .`).
- `REPLY_PART_LABEL` already equals « Réponse » (the UI-SPEC word); only the open_message reply title was still a placeholder and is replaced.

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat model.

| Threat | Mitigation in this plan |
|--------|-------------------------|
| T-08-13 (thread sentences to Claude) | ids, ISO dates and fixed French only; `assertServerAuthoredAnswer` on every answer; a hostile display name on both people is tested out of the sentences; the parent is joined only for the right pair |
| T-08-14 (thread disclosure) | viewer in the WHERE of both reads; stranger, unknown and malformed id give `[]` and a 404 page; the source of `thread.ts` has no `ciphertext`, `message_key` or `content_sha256` (tested) |
| T-08-15 (decision page) | metadata and a link to the viewer's own `/envois/<parent>` only; no text of either message (tested with canaries) |
| T-08-16 (visual spoofing) | the thread is a plain list with a hairline, never a card or an Untrusted look-alike; `design-invariants.test.ts` green |

## User Setup Required

None. Nothing deployed, no remote command run.

## Next Phase Readiness

Ready for 08-05 (guards, caps, corpus replay on the reply path). Notes for it:
- `list_inbox` and `list_sent` reply rows now carry one more sentence; the allow-list of the corpus replay (`assume-breach.test.ts`, `corpus.test.ts`) must accept « Réponse à votre message … » and « Réponse au message … » where a reply is listed.
- Owner-pending (WINDOWS.md): look of the thread list and of the two-tag row at 320 and 768 px in both themes.

---
*Phase: 08-reponse-en-retour-et-boutons-copier*
*Completed: 2026-12-02*

## Self-Check: PASSED

- Created files present: `apps/server/src/core/thread.ts`, `apps/server/src/ui/thread-list.tsx`, `apps/server/test/reply-thread.test.ts`
- Commits present on HEAD: `829e38d`, `d2c831f`, `6fce2d2`, `ab592f7`
- Acceptance criteria re-run: `ciphertext` in thread.ts 0; « Ce message est une réponse à votre message » in model-text.ts 1; `git diff --quiet c08f375 -- envelope.test.ts list-inbox.test.ts` exit 0; `.thread-item` in relay.css 2; « Fil de cette réponse » in message.tsx 1; `threadFor(` in message.tsx 1 and envois.tsx 1; `wrangler.jsonc` unchanged vs `c08f375`
- Plan verification: targeted files green (184 and 281 tests), full suite 119 files and 2711 tests, 46 node tests, `pnpm -r run typecheck` 0 errors, `biome check .` clean
