---
phase: 04-lecture-dans-claude-sans-danger
plan: 09
subsystem: pending-list
tags: [pending-list, nav-context, async-local-storage, notification, send_pending, migration, e-mail, held-send, sec-02]
status: complete

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: holdSend, expirePendings, pending_send, the confirmation page and its POSTs (04-01, 04-06, 04-07), the caps and admitAndCommit (04-08), registerRelayTool and the egress path (04-05), the log seam with notifyKind send_pending and the /envois-en-attente route template (04-04), the next allow-list and the /connexion context sentence for the list (04-07), the phase-3 notification outbox (03-05)
provides:
  - "GET /envois-en-attente (P19): the open held sends of the signed-in person, newest first, verified e-mail and counts only, status messages from ?msg= (envoye, annule, deja-traite), empty state with a link-button and no primary button"
  - "src/ui/nav-context.ts: navContextMiddleware (HTML GET requests outside /mcp, /authorize, /token, /register, /.well-known, /api/auth, /assets) stores the pending count in an AsyncLocalStorage; currentPendingCount() is read by Page; any failure is null and shows nothing"
  - "Nav item « Envois en attente ({n}) » right after « Messages » on every signed-in page while n >= 1, aria-current on the list and on the app-shell variants of /confirmer/<id>; NavKey gains envois"
  - "src/core/policy/egress.ts: listOpenPendings (expires stale rows first, never selects payload columns), countOpenPendings (read-only, user in the WHERE); holdSend writes the request and its send_pending notification in one db.batch and returns notification { id, state } for a new request"
  - "Migration 0010_notification_send_pending.sql: notification table rebuilt with kind send_pending (rows, columns, constraints, foreign keys and notification_pair_idx kept)"
  - "send_pending notification kind: notificationStatement requires the open held request of the same user and a null actor, throttled to one per user per 10 minutes (suppressed otherwise); dispatchNotification loads only the user's address; buildSendPendingMail has the fixed UI-SPEC text and one link to /envois-en-attente"
  - "Confirmation POSTs land on the list: ?msg=envoye, ?msg=annule, ?msg=deja-traite"
affects: [04-10, 04-11, 04-12, 05-messages-envoyes, 04.1-notifications-sans-e-mail]

actuals:
  tokens: 17988
  tasks: 2
  commits: 4
plan_head_before: 2ba6607fae08806b624a73129f4ddcaca056f43b
plan_head_after: 3caaec8f3d487dfc51ecbfb4efeda7eae0995f04
commits: 4

tech-stack:
  added: []
  patterns:
    - "A request-scoped store (AsyncLocalStorage from node:async_hooks, under nodejs_compat) set by one middleware and read by the shared Page: no page passes the nav facts down, none can forget them, and a lookup that fails is null and renders nothing (phase 5 adds its conditional items to the same store)"
    - "A conditional nav item is inserted by position in visibleNavItems, NAV_ITEMS stays the static list the phase-2/3 interface tests pin"
    - "The parent write and its notification share one db.batch; the notification statement carries a WHERE EXISTS on the parent, so a refused or twin insert leaves no notification behind"
    - "SQLite CHECK extension by table rebuild: new table with the original definition plus the new value, INSERT SELECT of every column, DROP, RENAME, index recreated with its name, PRAGMA defer_foreign_keys"
    - "A held-send mail carries nothing about the request: the builder takes only the user's address, the product name and the base URL, and the single link is the list, not the item"

key-files:
  created:
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/src/ui/nav-context.ts
    - apps/server/migrations/0010_notification_send_pending.sql
    - apps/server/test/pending-list.test.ts
    - apps/server/test/send-pending-mail.test.ts
  modified:
    - apps/server/src/ui/page.tsx
    - apps/server/src/app.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/core/notify.ts
    - apps/server/src/email/notifications.ts
    - apps/server/src/mcp/register.ts
    - apps/server/test/confirm-page.test.ts
    - apps/server/test/read-tracer.test.ts
    - apps/server/test/phase3-interfaces.test.ts

key-decisions:
  - "The pending count reaches Page through an AsyncLocalStorage set by navContextMiddleware (decision R16), not through props: every signed-in page shows the item without touching its own code, and the store is the place for the phase-5 conditional items"
  - "The nav middleware runs only for GET requests that accept text/html and outside /mcp, /authorize, /token, /register, /.well-known/*, /api/auth/* and /assets/*; the count is read-only (validity filter in the WHERE) so a page view never writes, while the list page closes stale rows first"
  - "A request that expired while the person was deciding lands on its own expired page, not on the list's « déjà traité » sentence: the UI-SPEC P18 expired row says the POST lands there and it is the only page that says nothing left and why; confirmed or cancelled elsewhere lands on ?msg=deja-traite"
  - "A duplicate confirmation (the identical message had already left) redirects to ?msg=envoye like a sent one; the log line still says duplicate"
  - "send_pending is throttled to one per user per 10 minutes inside the notification INSERT (suppressed row, never dispatched); only pending, sending and sent rows count, so a failed mail does not silence the next one"
  - "The held-request notification is part of the request's batch: a database error on it fails the hold closed (nothing is sent), while a provider failure only ends the row failed after the answer"
  - "The e-mail and the migration were checked on data: migration 0010 replayed on a scratch SQLite with three notification rows of three kinds, foreign keys on: rows identical, both indexes present, foreign_key_check empty, unknown kind refused, ON DELETE SET NULL still works"

patterns-established:
  - "Nav facts are request-scoped (nav-context), never page props"
  - "Tests that need a failing dependency pass an env copy whose DB Proxy throws on one table name, through app.fetch"

requirements-completed: [SEC-02]

coverage:
  - id: D1
    description: "/envois-en-attente lists every open request with the recipient's verified e-mail, prepared and valid-until times in Paris, size, « À confirmer » and « Examiner l'envoi », newest first; nothing from the payload or a display name appears; decided, expired and another account's requests never appear"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#lists them newest first with the verified e-mail, the facts and the action"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#never shows a name or any text of the payload, on the list or in the nav"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#does not list decided, expired or another account's requests, and the count follows"
        status: pass
    human_judgment: false
  - id: D2
    description: "Nav item « Envois en attente ({n}) » right after « Messages » on every signed-in page while n >= 1, absent at 0, absent for focus shell, signed-out and other accounts, aria-current on the list and on the app-shell variants of /confirmer/<id>, omitted when the count query fails"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#shows « Envois en attente (n) » right after « Messages » on every signed-in page"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#marks the item current on the list and on the app-shell pages of a request"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#renders a signed-in page normally, without the nav item"
        status: pass
    human_judgment: false
  - id: D3
    description: "Empty state « Aucun envoi en attente. » with its body and « Aller aux messages », no primary button; permission: 302 to /connexion?next=%2Fenvois-en-attente with its context sentence, a bearer token ignored"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#shows the empty state, no primary button and no nav item"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#redirects a visitor to the sign-in page, and the page names the reason"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#ignores an MCP bearer token"
        status: pass
    human_judgment: false
  - id: D4
    description: "After a decision the person lands on the list with « Envoi confirmé… », « Envoi annulé. Rien n'est parti. » or « déjà traité… »; unknown msg values show nothing"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#lands on the list with the confirmation message"
        status: pass
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts#answers a second decision, or a request closed elsewhere, with the already-handled message"
        status: pass
      - kind: integration
        ref: "apps/server/test/confirm-page.test.ts#shows a cancelled request"
        status: pass
    human_judgment: false
  - id: D5
    description: "A held send produces one fixed e-mail with one link to /envois-en-attente and nothing about the request, at most one per 10 minutes per user, none for an identical request or a refused hold, and a failing provider never touches the held request"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/send-pending-mail.test.ts#sends one fixed e-mail to the user, with no recipient, size, title, text or name"
        status: pass
      - kind: integration
        ref: "apps/server/test/send-pending-mail.test.ts#sends one mail per 10 minutes at most, and none for an identical held send"
        status: pass
      - kind: integration
        ref: "apps/server/test/send-pending-mail.test.ts#ends the row failed and never touches the held request"
        status: pass
    human_judgment: false
  - id: D6
    description: "Migration 0010 adds send_pending and keeps every phase-3 notification row, column, constraint and index; the phase-3 arrival e-mail still works"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/send-pending-mail.test.ts#keeps the columns, the unique pair, the index and the foreign keys of phase 3"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-notify.test.ts (whole suite)"
        status: pass
      - kind: other
        ref: "pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local (0010 applied) and a scratch-SQLite replay with rows"
        status: pass
    human_judgment: false
  - id: D7
    description: "Appearance and usability of the list, the nav item and the e-mail on real devices and mail clients (320 px nav height, dark theme, rendering in Gmail and Apple Mail)"
    verification: []
    human_judgment: true
    rationale: "Layout at 320 px, theme rendering and mail-client rendering are visual judgments no test asserts; the UI-SPEC measures them at the phase gate"

duration: 20min
completed: 2026-12-01
---

# Phase 4 Plan 09: Pending list, nav item and send_pending e-mail Summary

**A held send can always be found without a link Claude wrote: /envois-en-attente (verified e-mail and counts only), a request-scoped AsyncLocalStorage count feeding a conditional « Envois en attente (n) » nav item on every signed-in page, decisions landing on the list with a status message, and a fixed content-free `send_pending` e-mail (one link, one per 10 minutes) added through a table-rebuild migration that keeps every phase-3 notification.**

## Performance

- **Duration:** about 20 min
- **Started:** about 2026-12-01T10:02Z (start time not recorded by the run; the first test run is at 10:11)
- **Completed:** 2026-12-01T10:23Z
- **Tasks:** 2 (each: RED test commit, then implementation commit)
- **Files modified:** 15 (5 created, 10 modified)

## Accomplishments

- The list page renders the open requests newest first with the recipient's verified e-mail, the Paris-time facts, the size and « Examiner l'envoi » (sr-only « vers {e-mail} »); no payload column is ever selected, so no text, title or display name can reach it. Decided, expired and other accounts' requests are absent, and the list closes stale rows when read.
- `navContextMiddleware` reads the session and the count once per HTML GET, stores them in an AsyncLocalStorage and `Page` inserts the item right after « Messages » while the count is at least 1. A throwing count (proved with a DB Proxy that throws on `pending_send`) leaves the page intact without the item. `NAV_ITEMS` is untouched, so the phase-2/3 interface tests keep passing.
- The confirmation POSTs redirect to `/envois-en-attente?msg=envoye|annule|deja-traite`; the app-shell variants of `/confirmer/<id>` mark the item current.
- `holdSend` writes the request and its `send_pending` notification in one batch; `register.ts` queues `dispatchNotification` after the hold and logs queued or suppressed. The mail body is the exact UI-SPEC text with one link (`{PUBLIC_BASE_URL}/envois-en-attente`) and no id, recipient, size, title, text or name; the idempotency key is the notification id.
- Migration 0010 rebuilds the notification table; verified three ways: the test schema comparison, `wrangler d1 migrations apply --local`, and a scratch SQLite replay with real rows of three kinds (identical rows, indexes, empty `foreign_key_check`, unknown kind refused).

## Task Commits

1. **Task 1: list, nav item, decisions land on the list** - `eb54b04` (test, RED), `7603181` (feat)
2. **Task 2: send_pending e-mail, notification kind, migration** - `8be3ca2` (test, RED), `3caaec8` (feat)

**Plan metadata:** the docs commit that follows this file (summary, STATE, ROADMAP, state.json).

## Files Created/Modified

- `apps/server/src/pages/envois-en-attente.tsx` - the list page (P19)
- `apps/server/src/ui/nav-context.ts` - AsyncLocalStorage store, middleware, `currentPendingCount`
- `apps/server/src/ui/page.tsx` - `NavKey` `envois`, conditional nav item after « Messages »
- `apps/server/src/app.ts` - middleware before the page routes, `GET /envois-en-attente`
- `apps/server/src/pages/confirmer.tsx` - redirects to the list, `activeNav` on the app-shell variants
- `apps/server/src/core/policy/egress.ts` - `listOpenPendings`, `countOpenPendings`, batch hold with notification
- `apps/server/src/core/notify.ts` - `send_pending` kind, throttle, mail loading
- `apps/server/src/email/notifications.ts` - `buildSendPendingMail`
- `apps/server/src/mcp/register.ts` - dispatch after a new hold, log queued or suppressed
- `apps/server/migrations/0010_notification_send_pending.sql` - table rebuild
- `apps/server/test/pending-list.test.ts`, `apps/server/test/send-pending-mail.test.ts` - 15 and 8 tests
- `apps/server/test/confirm-page.test.ts`, `read-tracer.test.ts`, `phase3-interfaces.test.ts` - assertions updated to the new redirect targets and the fourth kind

## Decisions Made

See `key-decisions` above. The two that need the owner's eye if the product wording is reviewed: the expired-at-POST landing (own page, not the list sentence) and the fail-closed behaviour when the notification row cannot be written with the request.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Plan-text conflict] An expired request keeps its own page after a POST**
- **Found during:** Task 1 (confirmer.tsx redirects)
- **Issue:** the plan's action sends « already decided, closed or expired at POST » to `?msg=deja-traite`, while the UI-SPEC P18 table says an expiry during the page's lifetime « lands here » (the expired page). The list sentence (« déjà traité depuis un autre onglet ») would let a person who just clicked « Confirmer l'envoi » on an expired request believe the message had left.
- **Fix:** a POST on an expired request redirects to `/confirmer/<id>` (log `expired`, unchanged); confirmed or cancelled elsewhere, and a closed request (`held_send_closed`), go to `?msg=deja-traite`. The existing test « lands on the expired page when the request expires while the page is open » still passes unchanged.
- **Files modified:** apps/server/src/pages/confirmer.tsx
- **Verification:** confirm-page.test.ts, read-tracer.test.ts, pending-list.test.ts
- **Committed in:** 7603181

**2. [Rule 3 - Blocking, expected consequence] Phase-3 interface test pinned exactly three notification kinds**
- **Found during:** Task 2 (full suite)
- **Issue:** `phase3-interfaces.test.ts` asserted the kind CHECK lists exactly the three phase-3 kinds; this plan adds the fourth by design.
- **Fix:** the assertion lists the three plus `send_pending` and the test title says so.
- **Files modified:** apps/server/test/phase3-interfaces.test.ts
- **Verification:** full suite 1030 passing
- **Committed in:** 3caaec8

**3. [Rule 2 - Missing critical] Queued and suppressed log lines for send_pending**
- **Found during:** Task 2 (register.ts)
- **Issue:** the phase-3 send tool logs `notification` queued or suppressed with the kind; a held send's mail would otherwise leave no trace in the closed log vocabulary.
- **Fix:** the same two log events, kind `send_pending`, enum values only (the kind was already in `notifyKind` from 04-04).
- **Files modified:** apps/server/src/mcp/register.ts
- **Committed in:** 3caaec8

---

**Total deviations:** 3 auto-fixed (1 plan-text conflict, 1 expected test update, 1 missing log trace)
**Impact on plan:** none on scope. Files touched beyond `files_modified`: three test files whose assertions the plan's behaviour changes (redirect targets, fourth kind).

## Issues Encountered

- My first drafts of two tests were wrong, not the code: a canary that was a prefix of another (`CANARY-04-LIST` / `CANARY-04-LISTNAME`) and a check that forbade a contact's display name on `/contacts`, where phase 3 legitimately shows it inside `.untrusted`. The name check is now scoped to the nav and the list.
- `PRAGMA table_info` reports `id` of a STRICT `TEXT PRIMARY KEY` as NOT NULL; the schema test expects that.
- `page.tsx` -> `nav-context.ts` -> `egress.ts` -> `notify.ts` -> `email/notifications.ts` -> `page.tsx` is an import cycle. It is benign (every cross-module use is inside a function, nothing is read at module load) and was exercised by the full suite and by `scripts/smoke-local.sh` (SMOKE OK, SMOKE PUBLIC OK) against the real wrangler bundle. If it ever becomes a problem, moving `fr()` out of `ui/page.tsx` breaks it.

## Known Stubs

None.

## Threat Flags

None. The new surface (`GET /envois-en-attente`, the per-request session and count read, the e-mail) is the one in the plan's threat model (T-04-44 to T-04-48). Mitigations in place: fixed text with canary tests (T-04-44), one mail per 10 minutes plus dedupe and the 04-06 caps (T-04-45), user in every WHERE and payload columns never selected (T-04-46), column-by-column and replay verification of the rebuild (T-04-47), a list and nav item that Claude did not write (T-04-48).

## User Setup Required

None. Migration 0010 must be applied to the production D1 before the code that writes `send_pending` is deployed (a hold would otherwise fail closed on the CHECK); production was not touched by this plan.

## Next Phase Readiness

- Ready for 04-10. The nav store is the place for the phase-5 items (« Messages envoyés », conditional « Installer »): add a field to `NavContext` and an entry in `visibleNavItems`.
- The 320 px nav height with the extra item (UI-SPEC D26 asks for at most 4 rows) and the mail rendering in real clients are for the phase gate.

## Self-Check: PASSED

- Created files found: pages/envois-en-attente.tsx, ui/nav-context.ts, migrations/0010_notification_send_pending.sql, test/pending-list.test.ts, test/send-pending-mail.test.ts.
- Commits found on the branch: eb54b04, 7603181, 8be3ca2, 3caaec8.
- Acceptance greps: AsyncLocalStorage 2, currentPendingCount 2, "/envois-en-attente" in app.ts 1, msg=envoye 1, 'send_pending' in the migration 2, buildSendPendingMail 1, send_pending in notify.ts 5, dispatchNotification in register.ts 2.
- `pnpm -r run test` 1030 passed, `pnpm -r run typecheck` and `pnpm exec biome check .` exit 0; `wrangler d1 migrations apply relay-db --local` applied 0010.

---
*Phase: 04-lecture-dans-claude-sans-danger*
*Completed: 2026-12-01*
