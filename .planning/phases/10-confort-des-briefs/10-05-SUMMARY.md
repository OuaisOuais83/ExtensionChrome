---
phase: 10-confort-des-briefs
plan: 05
subsystem: read-once
tags: [read-once, open_message, consumeReadOnce, web, pages, golden, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-03 read_once column and MessageMeta.readOnce, 10-04 option facts, golden helper and the read-once notices before the read"
provides:
  - "core/read-once.ts: consumeReadOnce (open and prove in memory, optional render hook, one batch that erases text, key wraps and marks the read, only the winning call returns the text) and readOnceFitsOnePage (send-time size rule)"
  - "markTransmitted never hands a read-once text (read_once = 0); getRecipientView kind consumed"
  - "open_message reads a read-once brief through consumeReadOnce: answer built and capped first, consumed only when not truncated, otherwise refused with a fixed sentence and the text kept; READ_ONCE_HEADER_LINE"
  - "send_message / prepareSend refuse read_once when the sanitised brief cannot fit one answer (rule read_once_size)"
  - "Web: gate page with no text, POST /messages/:id/lire (same origin, no-store, reading page once), consumed page, original.md 404 for both people"
  - "list_inbox, list_sent, /messages and /envois say read once; the sender never sees the text"
  - "A reply to a consumed read-once brief is allowed (W3)"
affects: [10-06, 10-09, 10-11, 10-12]

actuals:
  tokens: 27000
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Open and prove in memory, build the answer, then erase in one batch conditioned on the row the UPDATE changed"
    - "A surface with a cap renders BEFORE consuming and refuses what it would cut"

key-files:
  created:
    - apps/server/src/core/read-once.ts
    - apps/server/test/read-once.test.ts
  modified:
    - apps/server/src/core/messages.ts
    - apps/server/src/core/reply.ts
    - apps/server/src/core/send-message.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/mcp/tools/list-inbox.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/messages.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/app.ts
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/tool-surface.golden.json
    - apps/server/test/tool-surface.invitations.golden.json
    - .planning/phases/10-confort-des-briefs/10-UI-SPEC.md

key-decisions:
  - "consumeReadOnce takes an options object { surface, render? } and returns { ok, opened, rendered } instead of the meta of the plan: callers already hold the view; the render hook is what lets open_message cap the answer before anything is erased (B6)"
  - "B6 is enforced twice: at send time readOnceFitsOnePage sanitises the brief as open_message does and checks the character and byte caps with a 3 000 frame allowance (rule read_once_size), and at read time consumeReadOnce refuses a render that truncates (text kept, fixed sentence naming the web page)"
  - "A read-once read is no longer worded « transmis au Claude » (the web can have read it): list_sent says « lu par le destinataire le … » plus « Lecture unique, lu : texte effacé. », the sender pages say « Lu »"
  - "open_message idempotentHint is false (a second call answers not-found), golden changed deliberately and checked to that single field"
  - "W3: the parent checks of a reply (prepareReply, commitSend parentOpen, parentStillOpen) accept a read-once parent whose text was consumed (read_once = 1, read_at set, open state, valid)"
  - "B5: the no-store acceptance gate is tied to messageReadOncePost (explicit header on the handler) and the behaviour test asserts the response header"

patterns-established:
  - "Read-once views: RecipientView kind consumed; SentRow.readOnce and textErased; InboxRow.readOnce only present when true so a plain row keeps its shape"

requirements-completed: []

coverage:
  - id: D1
    description: "Claude reads a read-once brief once; afterwards state read, read_at, purged_at set, ciphertext NULL, no message_key row, reader tainted; a second call or the web gets nothing; two concurrent reads give the text to exactly one"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/read-once.test.ts#read once: Claude"
        status: pass
    human_judgment: false
  - id: D2
    description: "A read-once text is never lost half read: refused at send time when it cannot fit one answer, and never consumed by open_message when the built answer would be truncated (maximal 4-byte-heavy brief tested both ways; maximal ASCII brief has one page and is read in full)"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/read-once.test.ts#read once: recall, replies and sizes"
        status: pass
    human_judgment: false
  - id: D3
    description: "Web: GET never consumes or shows text; same-origin POST reads once with no-store and no download; second POST redirects; consumed page; original.md 404 for both people; recall refused after the read"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/read-once.test.ts#read once: web; apps/server/test/copy-csp.test.ts#holds the triple equivalence on every state of every covered route"
        status: pass
    human_judgment: false
  - id: D4
    description: "Recall allowed while unread, refused after the read; unread past 30 days expires and is purged; list_sent and list_inbox sentences; reply to a consumed read-once brief allowed"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/read-once.test.ts#read once: lifecycle"
        status: pass
    human_judgment: false
  - id: D5
    description: "Visual and wording approval of the gate, reading, consumed pages and the tags at 320 px and on desktop"
    requirement: BRIEF-04
    verification: []
    human_judgment: true
    rationale: "Owner-only visual approval (recorded as OWNER CHECK PENDING in .planning/WINDOWS.md)"

duration: 22min
completed: 2026-12-03
plan_head_before: ad7ec8396fa477efc1fe4aed60341ead1d50e356
plan_head_after: ca0800808168879ca11a0ec16a1fbbd7633d1128
commits: 4
status: complete
---

# Phase 10 Plan 05: Read once Summary

**A read-once brief is announced before the read, read once by Claude or on the web through one batch that erases its text and key wraps, and is then gone everywhere, the sender included; a text that one answer could not carry whole is refused at send time and never consumed.**

## Performance

- **Duration:** about 22 min (first commit 01:14Z, last 01:28Z)
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 17 (2 created, 15 modified)

## Accomplishments

- `consumeReadOnce(db, ring, id, recipientId, now, { surface, render? })`: a pre-read finds the row (recipient, `read_once = 1`, `read_at IS NULL`, accepted, valid, ciphertext present), opens and proves the text against the receipt hash, lets the caller build its answer (a null refuses without touching anything), then one `db.batch` runs the UPDATE (`state read`, `read_at`, `ciphertext NULL`, `purged_at`, same WHERE) and the `message_key` DELETE conditioned on that very erasure. Only a call whose UPDATE changed one row returns the text; the loser of a race gets `already_read`. Logged as `read_once` consumed or already_read with the surface, never an id or a text.
- `markTransmitted` carries `read_once = 0`, so the old gate can never hand a read-once text (T-10-23). `getRecipientView` returns `consumed` for a read-once brief that was read.
- `open_message`: after the taint, a read-once brief goes to `readOnceStep`; the answer (envelope with `READ_ONCE_HEADER_LINE`) is built and capped in memory first and consumed only when not truncated, otherwise the fixed `readOnceTooLargeText` is returned and the text, read mark and keys stay. The answer builder was extracted as `buildAnswer` (behaviour of every other brief, reply and skill unchanged). `idempotentHint` is now false (goldens: that one field).
- Send time: `readOnceFitsOnePage` sanitises exactly as `open_message` does and checks the 40 000-character and 48 000-byte caps with a 3 000 frame allowance; `prepareSend` refuses with `read_once_size` (worded by `optionRefusalText`) before anything is written.
- Web: `GET /messages/<id>` of an accepted unread read-once brief is the gate (no text, no file link, warn Alert before the one primary form); `POST /messages/<id>/lire` (same-origin, session) returns the reading page once with `Cache-Control: no-store`, the info Alert of D159, the copy button and no download, no file-check section and no « lire dans Claude » section; a second POST redirects to the consumed page « Brief à lecture unique, déjà lu » with the date. `original.md` is the 404 page for a read-once message for both people.
- Lists and sender: tags « Lecture unique » on `/messages` and `/envois` (« Lu, texte effacé » / « Lu » after the read), `/envois/<id>` shows the D165 notice and no text section, no hash section and no download, and « Lu le … , texte effacé » after the read; `list_inbox` and `list_sent` carry the sentences; a consumed row is no longer « Indisponible » on `/messages`.
- A reply to a consumed read-once brief is allowed (W3): `prepareReply`, the `commitSend` parent check and `parentStillOpen` accept a read-once parent whose text was consumed.

## Task Commits

1. **Task 1 RED:** `2fb3a55` (test)
2. **Task 1 GREEN:** `86003ae` (feat)
3. **Task 2 RED:** `efc8a03` (test)
4. **Task 2 GREEN:** `ca08008` (feat)

**Plan metadata:** the `docs(10-05)` commit that follows this file.

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `copy-csp.test.ts` | rows `/messages/:id` read once unread and consumed (page policy, no copy button, 200); no row removed |
| `model-text.test.ts` | additive describe for the read-once sentences, the size refusal and the row sentences |
| `tool-surface.golden.json`, `tool-surface.invitations.golden.json` | regenerated through the UPDATE_GOLDEN path: the only difference is `open_message` `idempotentHint` true to false (I4) |

Byte-identical to `528e646` and green: `open-message.test.ts`, `recall-semantics.test.ts`, `message-page.test.ts`, `envois-pages.test.ts`; `apps/server/wrangler.jsonc` untouched. The new route is a POST, so `copy-csp` needed no route row (`app.routes` lists GET only).

## Decisions Made

See `key-decisions`. The 10-UI-SPEC copy tables gain two rows (the `read_once_size` refusal and the open_message too-large sentence).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Size guard at send time and at read time (B6)**
- **Found during:** Task 1 (orchestrator correction B6, mandatory)
- **Issue:** the plan assumed a read-once brief always fits one page; a 4-byte-heavy brief of legal size is 80 000 bytes, above the 48 000-byte cap of an answer, and the sanitiser can expand text.
- **Fix:** `readOnceFitsOnePage` and the `read_once_size` refusal at send time; the render hook of `consumeReadOnce` at read time; fixed sentence `readOnceTooLargeText`. Tested with a maximal 4-byte-heavy brief (refused at send, seeded row refused at read with text, read mark and keys intact, read in full on the web) and a maximal ASCII brief (one page, read in full).
- **Files modified:** `core/read-once.ts`, `core/send-message.ts`, `mcp/tools/open-message.ts`, `read/model-text.ts`
- **Commit:** `86003ae`

**2. [Rule 1 - Bug] A web read of a read-once brief was worded as a Claude transmission**
- **Found during:** Task 1
- **Issue:** the state phrase « transmis au Claude du destinataire » (and the tag « Transmis à Claude ») would be false for a read-once brief read on the web.
- **Fix:** `list_sent` says « lu par le destinataire le … » for a read read-once brief, the sender pages say « Lu », `/messages` says « Lu, texte effacé »; the plain-brief wording is unchanged. Recorded in `.planning/WINDOWS.md` for the owner to confirm.
- **Commit:** `86003ae`, `ca08008`

**3. [Rule 3 - Blocking] Signature of `consumeReadOnce`**
- **Found during:** Task 1
- **Issue:** the plan's `(db, ring, id, recipientId, now)` returning the meta cannot let a capped surface build its answer before the erasure.
- **Fix:** an options object `{ surface, render? }` and a result `{ ok, opened, rendered }`; the pages and the tool already hold the view.
- **Commit:** `86003ae`

**Total deviations:** 3 auto-fixed (1 Rule 2, 1 Rule 1, 1 Rule 3).
**Impact on plan:** no scope change; the orchestrator's B5, B6 and W3 items are satisfied as written (B5: the `no-store` acceptance check is tied to `messageReadOncePost`).

## Issues Encountered

None. Targeted lists and the full suite were green after each GREEN. The test hourly send cap (10 per sender) made the first draft of the new test file split its sends over three account pairs.

## Verification

- Task 1 list (10 files, 343 tests) and Task 2 list (`read-once`, `copy-csp`) green; full run (`pnpm -r --filter @relay/server run test`): 145 files, 3727 vitest (3704 + 23) and 92 node; `pnpm -r run typecheck` no `error TS`; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance: `read_once = 0` in `messages.ts` 2, `consumeReadOnce` in `open-message.ts` 4, `read_at IS NULL` in `read-once.ts` 3; `"/messages/:id/lire"` in `app.ts` 1; `no-store` inside `messageReadOncePost` 1 (B5); `git diff --quiet 528e646` on the four unchanged suites exits 0.
- Production safety: nothing deployed, no remote command, `wrangler.jsonc` untouched. No script was added (no `bash -n` record needed, W8).

## Known Stubs

None.

## Threat Flags

None. The new route `POST /messages/:id/lire` is the plan's own surface (T-10-19 to T-10-24 mitigated: erasure in the same batch, `read_at IS NULL` in the UPDATE with the concurrency test, GET carries no text, `showsText` false and `original.md` refused, `read_once = 0` in `markTransmitted`, notices before the read).

## User Setup Required

None.

## Owner-pending

- Visual and wording approval of the read-once pages and tags: recorded as OWNER CHECK PENDING in `.planning/WINDOWS.md` (phase 10, `apps/server/src/pages/message.tsx`), with the deviation entry for the « lu » wording.

## Self-Check: PASSED

- Files: `apps/server/src/core/read-once.ts`, `apps/server/test/read-once.test.ts` found.
- Commits: `2fb3a55`, `86003ae`, `efc8a03`, `ca08008` are ancestors of HEAD.
