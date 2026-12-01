---
phase: 05-suivi-rappel-et-blocage
plan: 01
subsystem: sender-follow-up
tags: [d1, migration, log-seam, recall, sender-pages, read-time-state, tracer, tdd]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: send seams, message states and wraps, contacts and invitations core, notification outbox, UI shell and components
  - phase: 04-lecture-dans-claude-sans-danger
    provides: open_message and list_inbox, registerRelayTool, read taint and held sends, runEgressMaintenance, nav context
  - phase: 04.1-notifications-sans-e-mail
    provides: migration 0011, AWAITING_DECISION, reminder line, arrival push
provides:
  - Interface reconciliation table of phases 3, 4 and 04.1 (below), read first by 05-02..05-09
  - Migration 0012_lifecycle (contact.status_at backfilled, contact_invitation.silenced_at, message_purge_idx, message_generation_idx, contact_invitation_state_idx)
  - Whole log seam of phase 5 (5 routes, events message_recall, contact_change, purge, enum and integer fields)
  - src/core/message-state.ts (SentState, effectiveState, isRecallable, MESSAGE_ID_PATTERN)
  - src/core/sent.ts (SentRow, listSent, getSentView, recallMessage, SENT_PAGE_SIZE)
  - src/pages/envois.tsx (envoisGet, envoiGet, rappelerGet, rappelerPost) and the four routes in src/app.ts
  - test/helpers/phase5.ts (sendBrief, recallOnWeb, messageRow, keyCount, notificationState, forceNotificationPending)
affects: [05-02, 05-03, 05-04, 05-05, 05-06, 05-07, 05-08, 05-09]

actuals:
  tokens: 37674
  tasks: 2
  commits: 3
plan_head_before: cc3ab883eab1e6d3733a18c10dbe61e7697da7f5
plan_head_after: cb53f2c3552cac6a3f17a995e085014624eaa59f

tech-stack:
  added: []
  patterns:
    - "One db.batch is the recall: decision UPDATE with sender, state, read_at and validity in its WHERE; wrap DELETE and notification suppression conditioned on that very row at that very instant"
    - "Read-time state through one function (effectiveState); the hourly run only aligns stored state"
    - "Interface reconciliation test importing every seam by its actual path"

key-files:
  created:
    - apps/server/migrations/0012_lifecycle.sql
    - apps/server/src/core/message-state.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/pages/envois.tsx
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/recall-tracer.test.ts
    - apps/server/test/sent.test.ts
    - apps/server/test/helpers/phase5.ts
  modified:
    - apps/server/src/log.ts
    - apps/server/src/app.ts
    - apps/server/test/log.test.ts
    - apps/server/test/phase41-interfaces.test.ts

key-decisions:
  - "Migration is 0012_lifecycle: 0011 was taken by 04.1 (0011_notifications). Every later phase-5 mention of 0011 means 0012"
  - "phase41-interfaces.test.ts no longer pins 0011 as the highest migration: it pins its position (eleventh) and phase4-interfaces.test.ts pins 0012 as the highest and the count of twelve"
  - "A recall that changes nothing answers 303 to /envois/<id>?msg=rappel-impossible (decision P15); a malformed id gets the 404 page directly; the outcome enum (recalled, too_late, already_closed, not_found, origin_refused) is the only thing logged"
  - "The recalled tag borrows the clock icon until 05-02 vendors undo-2 (the plan allows it)"
  - "MESSAGE_ID_PATTERN is exported once from src/core/message-state.ts (the older pages keep their private copies)"

patterns-established:
  - "A sender-side read goes through getSentView/listSent with the sender in the WHERE; the recipient, a stranger and an unknown id are the same null"
  - "Recall code never names the read-window or held-send tables: guarded by a multi-line static search and by a before/after row comparison in the tracer"

requirements-completed: [SEND-04]

coverage:
  - id: D1
    description: "Every phase-3, phase-4 and phase-04.1 seam phase 5 builds on is proven by a typed running test and named once in the reconciliation table"
    requirement: SEND-04
    verification:
      - kind: unit
        ref: "apps/server/test/phase4-interfaces.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Migration 0012 adds contact.status_at (backfilled from created_at), contact_invitation.silenced_at and the three indexes"
    verification:
      - kind: unit
        ref: "apps/server/test/phase4-interfaces.test.ts#migration 0012_lifecycle"
        status: pass
      - kind: other
        ref: "pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local (0012_lifecycle.sql applied)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Log seam: the five routes as templates (earlier families keep their names), three events, enum and integer fields only"
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#phase 5 log seam"
        status: pass
    human_judgment: false
  - id: D4
    description: "A lists what they sent, opens one message, confirms its recall and the recall batch erases content and wraps; B can no longer open it on the web or in Claude; a read message cannot be recalled; read taint and held sends are identical before and after (SEND-04 tracer)"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/recall-tracer.test.ts"
        status: pass
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK, SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Read-time rule and core: effectiveState, isRecallable, listSent (50 + more), getSentView (no oracle), recallMessage outcomes"
    verification:
      - kind: unit
        ref: "apps/server/test/sent.test.ts"
        status: pass
    human_judgment: false
  - id: D6
    description: "Minimal sender pages are readable and honest at 320 px and for a screen reader (full pages and the post-build review are 05-02 and 05-09)"
    verification: []
    human_judgment: true
    rationale: "Layout and wording quality are the review gate of 05-09; this plan only proves the behaviour"

duration: 55min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 01: Wave 0 and the recall tracer Summary

**Migration 0012 and the phase-5 log seam, then one end-to-end path: a sender lists what they sent, confirms a recall on its own page, and one D1 batch erases the content and its key wraps so the recipient can no longer open it on the web or in Claude, while a message already handed to a Claude cannot be recalled and the read taint and held sends are never touched.**

## Interface reconciliation

Read in the as-built state at HEAD cc3ab88 (phases 3, 4 and the inserted 04.1 complete: 03-01..03-10, 04-01..04-12 and 04.1-01..04.1-07 SUMMARYs present; production Worker version 8c1c97ae with remote migrations 0001-0011). Every row is proven by `apps/server/test/phase4-interfaces.test.ts` (imports by actual path; typecheck fails if one disappears). Status: same = the planned name and path exist as declared. Paths are under `apps/server/`.

### Phase 3 and 4 seams named in the plan's `<interfaces>` block

| Planned name and path | Actual name and path | Status | Note |
|---|---|---|---|
| `prepareSend`, `commitSend`, `sendMessage` (`src/core/send-message.ts`) | same | same | `MESSAGE_TTL_MS = 30 * 24 * 3600 * 1000`; auto key `auto:` + hex SHA-256(recipient user id `\|` content hash) + `:` + UTC day; id `msg_` + first 22 base64url of SHA-256(`relay/msg/v1\|sender\|autoKey`); `UNIQUE (sender_id, idem_key)`; commit batch inserts message, wrap, ledger row, `message_received` notification (05-03 changes the key derivation) |
| `PreparedSend` (`existing` for a stored same send), `SendResult` reasons `held_send_closed`, `waiting_cap` | same | same | refusals: `unknown_recipient`, `conflict`, `too_many`, `ambiguous`, `invalid`; waiting cap `LIMITS.waitingPerRecipient = 5` is inside the insert |
| `TAINT_TTL_MS`, `PENDING_TTL_MS`, `fmtDuration`, `markTainted`, `readTaint`, `holdSend`, `getPendingForOwner`, `cancelPending` (`src/core/policy/egress.ts`) | same | same | `fmtDuration` renders hours and minutes only: **days are not supported yet** (« 30 jours » needs the extension of UI-SPEC D43, owned by 05-02/05-08) |
| `buildEnvelope`, `NOT_FOUND_TEXT`, `TAINT_FAILED_TEXT` (`src/read/model-text.ts`) | same | same | `NOT_FOUND_TEXT = "Aucun message accessible avec cet identifiant."` |
| `openMessageForModel`, `registerOpenMessageTool` (`src/mcp/tools/open-message.ts`) | same + `openMessageStep` | same + added | order in `openMessageStep`: id format, `getRecipientView` (not_found/unavailable/refused → NOT_FOUND_TEXT, delivered → not_accepted text), page range, `markTainted`, `readAccepted`, hash check, envelope, **last statement** `UPDATE message SET state='read', read_at=?1 WHERE id AND recipient_id AND state='accepted'`, result not checked. **05-03 must move this UPDATE before the content and gate the answer on `changes`** (D52, P7) |
| tables `read_taint`, `pending_send` (0007) | same | same | |
| `PHASE3_CSS_CLASSES` (`test/phase3-interfaces.test.ts`) | `test/helpers/css-classes.ts` (`classSetOf`, `PHASE3_CSS_CLASSES`) | moved | moved by 04.1-01; imported from there |
| `safeDisplayName` (`src/read/display-name.ts`) | same | same | 1-40 code points, at most 3 words |
| `listInboxForModel`, `registerListInboxTool`, `LIST_INBOX_TAINTS` (`src/mcp/tools/list-inbox.ts`) | same + `listInboxStep` | same + added | `LIST_INBOX_TAINTS = false`; SQL `m.state IN ('delivered','accepted','read') AND m.expires_at > ?2 AND m.ciphertext IS NOT NULL`, at most 50 |
| test helpers `readerPair, acceptedMessage, seedAcceptedMessage, setDisplayName, openMessage, markersOf, taintOf, pendingRows, tableSnapshot` (`test/helpers/phase4.ts`) | same | same | `seedAcceptedMessage` options: `state` delivered/accepted/read/refused, `createdAt`, `expiresAt` (no `recalled`/`expired` state: seed then UPDATE) |
| log templates `/confirmer/:id`, `/confirmer/:id/:action`, `/envois-en-attente`; events `tool_outcome`, `rate_limit`, `pending_decision` (`src/log.ts`) | same | same | `/envois-en-attente` is a STATIC template: the phase-5 `/envois/...` patterns do not catch it |
| `ToolEffect`, `RelayToolContext`, `registerRelayTool`, `relayToolEffects` (`src/mcp/register.ts`) | same | same + added | `ToolEffect` is now `none \| read-third-party \| egress \| self-setting` (04.1-02 `set_reminders`); `RelayToolContext = { props, env, meta, waitUntil, grantId }`; the wrapper appends the pending-count line and stamps `message.reminded_at` (04.1-01); `ToolStep.signalled` |
| `test/tool-surface.golden.json` | same | same | **7 production tools: find_contacts, list_inbox, open_message, ping, send_message, set_reminders, whoami** (plus 2 spike tools while `SPIKE_TOOLS` is on). 05-04 adds `list_sent` (8) and must update the golden and `PRODUCTION_TOOLS` in `phase4-interfaces.test.ts` together |
| `LIMITS`, `admitBucket`, `releaseBucket`, `cleanupBuckets` (`src/core/policy/limits.ts`) | same + `admitCall`, `admitSend`, `admitAndCommit`, `windowStart` | same | table `rate_bucket` (0008) |
| `expirePendings`, `runEgressMaintenance(db, now)` (`src/core/policy/egress.ts`) | same | same | `runEgressMaintenance` = `expirePendings` then `cleanupBuckets`; 05-07 adds its steps there, each in its own try/catch |
| `contactCandidateLine` (`src/read/model-text.ts`) | same | same | |
| `UntrustedBlock` prop `author` (`src/ui/components.tsx`) | `UntrustedBlock({ parts } & ({ author?: "sender"; who: string } \| { author: "self-claude"; who?: undefined }))` | same | self-claude renders « Écrit par votre Claude, contenu non vérifié » and no `.untrusted-who` |
| `next` allow-list (`src/auth/next-url.ts`) | `safeNext`, regex `ALLOWED` | same | allows `contacts`, `messages`, `messages/msg_…`, `invitations/…`, `contacts/demandes/inv_…`, `confirmer/<32 hex>`, `envois-en-attente`, `notifications`. **`/envois…` and `/contacts/ct_…` are NOT yet allowed**: after sign-in a `next` of `/envois` falls back to `/installer` until 05-02 extends the list |
| `admitSend`, `admitAndCommit`, `admitCall` (per-grant bucket at the start of every call), `McpExtra.grantId`, table `send_fanout` (0009) | same; `grantId` is in the extra of `src/mcp/handler.ts` and in `RelayToolContext` | same | |
| `listOpenPendings`, `countOpenPendings` (`src/core/policy/egress.ts`) | same | same | |
| `navContextMiddleware`, `currentPendingCount` (`src/ui/nav-context.ts`), `NavKey "envois"`, `envoisEnAttenteGet` | same | same | store (AsyncLocalStorage) shape `{ pendingCount: number \| null }`; the middleware applies to GET + `Accept: text/html` outside `/mcp`, `/authorize`, `/token`, `/register`, `/.well-known`, `/api/auth`, `/assets`; `currentPendingCount()` is `null` outside a request. `NavKey` = messages, envois, contacts, installer, appareils, securite, connexion (05-02 adds `envoyes`) |
| notification kind `send_pending` (0010) | same | same | kinds now `message_received, contact_request, contact_confirmed, send_pending` |
| `listInbox` row tag `read`, `getRecipientView` meta `readAt` (`src/core/messages.ts`) | same | same | `getRecipientView` kinds: `not_found`, `unavailable` (expired validity, no ciphertext, recalled, expired), `delivered`, `accepted` (a read message is accepted with `readAt` set), `refused`. `listInbox` tags: `decide`, `accepted`, `read`, `refused`, `unavailable` (a recalled message is « Indisponible » until 05-03 splits the tag) |
| `securite.tsx` `Section` id | local `interface Section`, `<h2 id={section.id}>` | same | `CONFIDENTIALITY_STATEMENT_FR` is imported from `@relay/shared` |
| `assertServerAuthoredText` (`test/helpers/compromised-model.ts`) | same + `CONNECTOR_TOOL_NAMES`, `assertNamesAreFiltered`, `assertServerAuthoredAnswer`, `senderTextOutsideMarkers` | same | |
| smoke steps connect-b, inbox, open, hold, confirm, delivered | same, plus `reminder-line`, `reminder-switch`, `reminder-web`, `notifications-page`, `revoke`, `budgets` | same + added | step helper `async function step<T>(name, run)` in `scripts/smoke.ts`, prints `ok <name> <ms> ms` |
| phase-4 pages in `test/ui-pages.test.ts`, `test/trust-confinement.test.ts` | same files | same | 05-09 extends them |

### Phase 3 as built (read from code and the 03-08..03-10 summaries)

| Planned name and path | Actual name and path | Status | Note |
|---|---|---|---|
| migration 0004 | `migrations/0004_contacts_messages.sql` | same | `contact`: `PRIMARY KEY (owner_id, contact_user_id)`, `id UNIQUE ct_ + 22`, `status IN ('active','blocked','removed')`; `contact_invitation.state IN ('open','claimed','confirmed','declined','rejected','revoked','expired')`; `message.state IN ('delivered','accepted','refused','read','recalled','expired')`; `notification.state IN ('pending','sending','sent','failed','suppressed')`; `message_key (message_id, kind, key_ref, wrapped)` |
| `resolveContacts` (status `active` only) | `src/core/resolve-contact.ts` | same | `MAX_CANDIDATES = 5`, `safeLabel`, `normaliseName` |
| `getInvitationForViewer`, `acceptInvitation`, `declineInvitation`, `listContactsPage`, `getRequestForInviter`, `confirmRequest`, `rejectRequest` (`src/core/contacts.ts`) | same + `createInvitation`, `consumeDisplay`, `hashToken` | same | `confirmRequest` writes the two directed rows through `contactFromInvitation` (`INSERT OR IGNORE … SELECT`, **no `status_at`**) and the `contact_confirmed` notification |
| `notificationStatement`, `notificationId`, `readNotification`, `dispatchNotification` (`src/core/notify.ts`) | same | same | `deliver()` claims `pending → sending`; a row left `sending` has no recovery yet (05-07) |
| `getRecipientView`, `decideMessage`, `readAccepted(db, ring, id)`, `listInbox` | same (`src/core/messages.ts`) | same | `readAccepted` reads `ciphertext IS NOT NULL` and `message_key kind = 'kms'`: after a recall it answers `{ ok: false }` |
| `requireUser`, `redirect`, `Moment` (`src/pages/contacts.tsx`) | same | same | `requireUser(c, next)` returns `SessionUser` or a 302 to `/connexion?next=…` (`/bienvenue?next=…` when the name is empty) |
| `NavKey`, `NAV_ITEMS`, `StatusPage` copy override with `actionPost`, `renderStatus`, `fmtDay`, `fmtTime`, `fr` (`src/ui/page.tsx`); `fmtInt`, `plural` | same | same | `NAV_ITEMS` keys in order: messages, contacts, installer, appareils, securite, connexion, deconnexion (the phase-4 « Envois en attente » item is spliced after « Messages » at render time). `StatusCustomCopy = { heading, body, action?, actionHref?, actionPost?: { path, next? } }` |
| components `Button` (primary, secondary, danger, danger-outline, link), `Tag` (neutral, attention, ok), `ListRow({ title, tag?, meta?, action?, headingLevel?: 2 \| 3 })`, `Card`, `DefinitionList`, `Alert({ kind, lead?, id?, tabindex?, autofocus? })`, `Details({ summary })`, `CommandBlock({ label, text, hint? })`, `JumpLinks({ links })`, `UntrustedInline({ text })`, `CopyField`, `markInvisible`, `countInvisible` | same | same | `Icon` names: info, alert-circle, check-circle, check, external-link, chevron-down, mail, clock, x, download, user (**no `undo-2`, `ban` yet**) |
| `runVaultMaintenance` in the scheduled handler | `src/vault/rewrap.ts`; `src/index.ts` `scheduled()` runs `runVaultMaintenance`, `runEgressMaintenance`, `runPushMaintenance` (04.1) through `ctx.waitUntil(isolated(...))` | same + added | cron `17 * * * *`; a job that throws is swallowed |
| `CONFIDENTIALITY_STATEMENT_FR` | `@relay/shared`, used by `src/pages/securite.tsx` | same | |

### Phase 04.1 seams phase 5 reads

| Planned name and path | Actual name and path | Status | Note |
|---|---|---|---|
| migration 0011 | `migrations/0011_notifications.sql` (`message.reminded_at`, `reminder_pref`, `push_subscription`) | same | **phase 5 is therefore 0012** |
| `AWAITING_DECISION` | `src/core/messages.ts` | same | `m.state = 'delivered' AND m.expires_at > ?2 AND m.ciphertext IS NOT NULL` (placeholders `?1` recipient, `?2` now, alias `m`): an expired or recalled message is not pending, consistent with read-time expiry; 05-07 must keep it |
| `claimReminder`, `getReminderPref`, `setReminderPref` | `src/core/reminders.ts` | same | |
| `dispatchArrivalPush` | `src/core/push.ts` | same | already re-reads `state = 'delivered' AND expires_at > now AND ciphertext IS NOT NULL` before sending, so a recalled or expired message is **not announced**; the only residual is a recall committed while the provider request is in flight (cannot be cancelled) |
| `/notifications` page, linked from `/appareils` | `src/pages/notifications.tsx` | same | phase-5 nav changes must keep it reachable |

### Facts recorded for later plans

- **Migration number:** 0012 (`0012_lifecycle.sql`); `test/phase41-interfaces.test.ts` now pins 0011's position, `test/phase4-interfaces.test.ts` pins 0012 as the highest and a count of twelve.
- **CHECK lists** (read from `sqlite_master`, asserted by the test): message.state, notification.kind (4), notification.state (5), contact_invitation.state (7), contact.status (3) as in the rows above.
- **/appareils predicate for a connected Claude (needed by 05-08):** there is no SQL-only predicate. `listConnectedClaudes(env, env.OAUTH_PROVIDER, userId)` (`src/oauth/grants.ts`) counts a grant when it exists in the OAuth library's KV (`listUserGrants`), has a `connector_grant` mirror row and that row has `revoked_at IS NULL` (D1 wins over a lagging KV). A D1-only approximation (`connector_grant WHERE user_id = ? AND revoked_at IS NULL`) can over-count a grant that KV already dropped.
- **Unknown-recipient refusal text of send_message:** « Aucun contact confirmé ne correspond à ce destinataire : rien n'a été envoyé. » (log `refused_unknown`, `isError` true).
- **open_message read mark:** last statement, unchecked (see the row above).
- **Arrival e-mail and push are both fired from the send tool and `/confirmer/:id/envoyer`:** the e-mail through the `message_received` outbox row (`pending` → claimed `sending`), the push through `dispatchArrivalPush(env, messageId)`; both conditioned on a still-open message at dispatch time except the e-mail's claim (05-03 decision P13 adds the re-check).
- **State pins that later plans change on purpose:** `NAV_ITEMS` keys (`phase41-interfaces.test.ts`), the tools golden (`phase4-interfaces.test.ts` and `phase41`), `PHASE3_CSS_CLASSES` (phase 5 adds no class).

## What was built

- **Task 1 (a6fe971):** migration `0012_lifecycle.sql`; the phase-5 log seam in `src/log.ts` (routes `/envois`, `/envois/:id`, `/envois/:id/:action`, `/contacts/:id` and `/contacts/:id/:action` anchored on `ct_` after the earlier `/contacts/...` families, events `message_recall`, `contact_change`, `purge`, fields `recallOutcome`, `contactChange`, `changeOutcome`, `purgeOutcome`, `purgedMessages`, `expiredMessages`, `expiredRequests`, `retriedNotifications`); `test/phase4-interfaces.test.ts` (18 tests) and the new log tests (+14).
- **Task 2 (5e70f5c RED, cb53f2c GREEN):** `effectiveState`/`isRecallable`; `listSent`/`getSentView`/`recallMessage`; the four sender routes; the tracer test (14), the core test (14) and the helpers.

The recall is one `db.batch`: (1) `UPDATE message SET state='recalled', recalled_at, ciphertext=NULL, purged_at` with sender, `state IN ('delivered','accepted')`, `read_at IS NULL` and `expires_at > now` in the WHERE; (2) `DELETE FROM message_key` and (3) `UPDATE notification SET state='suppressed'` (kind `message_received`, still `pending`) both conditioned on the recalled row of this call. A message already handed to a Claude, refused, expired, or someone else's is untouched and answers `rappel-impossible`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] Migration numbered 0012, not 0011**
- **Found during:** Task 1 (precondition)
- **Issue:** inserted phase 04.1 shipped `0011_notifications.sql`, so the plan's `0011_lifecycle.sql` would collide.
- **Fix:** `0012_lifecycle.sql`; the plan's own precondition allows renumbering. Acceptance greps run against the 0012 path.
- **Files modified:** `apps/server/migrations/0012_lifecycle.sql`, `test/phase41-interfaces.test.ts` (position pin), `test/phase4-interfaces.test.ts`
- **Commit:** a6fe971

**2. [Rule 1 - Test assumption] Recalled message stays on the recipient's web inbox as « Indisponible »**
- **Found during:** Task 2 (GREEN run)
- **Issue:** the tracer asserted the recalled row vanished from `/messages`; phase 3's inbox keeps every non-pending row with the tag « Indisponible » (UI-SPEC D49 splits it into « Rappelé »/« Expiré » in 05-03). `list_inbox` (the Claude tool) does omit it.
- **Fix:** the test asserts the row is « Indisponible », not « À décider », and carries nothing of the brief; 05-03 changes that word deliberately.
- **Files modified:** `apps/server/test/recall-tracer.test.ts`
- **Commit:** cb53f2c

**Total deviations:** 2 auto-fixed (1 blocker, 1 test assumption). **Impact:** none on scope.

### Additions beyond the file list

- `apps/server/test/sent.test.ts` (14 tests): unit coverage of `effectiveState`, `isRecallable`, `listSent` (50 + more), `getSentView` (no oracle, name dropped once the contact is not active) and the `recallMessage` outcomes (too_late, already_closed, not_found, expiry boundary), which the tracer cannot reach without the clock. No production file added.

## Decisions Made

- The recalled Tag borrows `clock` until 05-02 vendors `undo-2`; `/envois` and `/envois/:id` show the minimal copy (no legend, no text section, no hash, no JumpLinks, no TTL sentence, no held-sends line, no nav item): all of that is 05-02.
- `contact.status_at` is nullable and **not set by `confirmRequest`/`contactFromInvitation`**: wave 0 changes no behaviour. 05-05/05-06 either set it on insert or read `COALESCE(status_at, created_at)`; every phase-5 status write sets it.
- `effectiveState` treats an unknown stored word as `expired` (never open); the table's CHECK makes it unreachable.

## Known Stubs

None that flow to a user wrongly. The sender pages are intentionally minimal (05-02 completes them: legend, `/envois/:id` text section and hash, nav « Messages envoyés », `undo-2`/`ban` icons, sign-in return, held-sends line, TTL sentences).

## Threat Flags

None: no new endpoint beyond the planned `/envois` family, no new trust boundary. T-05-01 (same-origin POST, sender in the WHERE), T-05-02 (uniform 404, byte-compared in the tracer apart from the signed-in e-mail and the carried path), T-05-03 (ciphertext and wraps erased in the batch, `readAccepted` fails afterwards), T-05-04 (conditional UPDATE), T-05-05 (before/after row comparison of `read_taint` and `pending_send` plus a multi-line static guard on `sent.ts`) and T-05-06 (enum-only log lines, no id or e-mail in the event) are covered by tests.

## Hand-off notes

- **05-02:** extend `safeNext` (`/envois`, `/envois/<msg id>`, `/envois/<msg id>/rappeler`, `/contacts/<ct id>...`); add `NavKey "envoyes"` and the nav item; vendor `undo-2` and `ban`; `fmtDuration` days; the pages of this plan are the base to complete.
- **05-03:** `openMessageStep` marks the read last and ignores the result (see table); the arrival e-mail row can be `sending` when a recall lands (P13); the recipient tag « Indisponible » and `tracer` assertion at « leaves B nothing to open » change deliberately. Push: nothing to add for a not-yet-sent push, `dispatchArrivalPush` already refuses a recalled or expired message.
- **05-07:** keep `AWAITING_DECISION` consistent (expired is not pending); the hourly run only aligns state and erases bytes.
- Tests: 1572 → 1633 vitest (+61) and 43 node tests, all green; `tsc` and Biome clean; `smoke-local.sh` prints SMOKE OK and SMOKE PUBLIC OK.

## Self-Check: PASSED

- Files exist: migration 0012, `message-state.ts`, `sent.ts`, `envois.tsx`, `phase4-interfaces.test.ts`, `recall-tracer.test.ts`, `sent.test.ts`, `helpers/phase5.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: a6fe971, 5e70f5c, cb53f2c.
- Acceptance greps: `ADD COLUMN status_at` 1, `ADD COLUMN silenced_at` 1 (0012 path), `"/envois/:id/:action"` and `"/contacts/:id/:action"` at least 2 in `log.ts`, `message_recall`, `contact_change`, `purgedMessages` present, `PHASE3_CSS_CLASSES` in the interfaces test, `export function effectiveState` 1, `export async function recallMessage` 1, `/envois/:id/rappeler` 2 in `app.ts`, `isSameOriginPost` 2 in `envois.tsx`; both static guards on `sent.ts` count 0.
