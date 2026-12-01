---
phase: 06-invitation-par-lien-magique
plan: 01
subsystem: invitations-foundation
tags: [d1, migration, feature-flag, legal-gate, interface-reconciliation, wave-0]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: send seams, Vault seal and wraps, contacts and phase-3 invitations, notification outbox, UI shell
  - phase: 04-lecture-dans-claude-sans-danger
    provides: registerRelayTool, read taint and held sends (pending_send), bucket helpers, tool-surface golden
  - phase: 04.1-notifications-sans-e-mail
    provides: migration 0011, reminder line, arrival push
  - phase: 05-suivi-rappel-et-blocage
    provides: migration 0012, sent pages and list_sent, recall, block rules and silenced claims, retention and claim expiry
provides:
  - Interface reconciliation table of phases 3, 4, 04.1 and 5 as built (below), read first by 06-02..06-12
  - Migration 0013_invitations (brief_invitation, invitation_suppression, invitation_report, six indexes)
  - src/core/invite/config.ts (INVITE_LIMITS, legalValues, invitationConfigProblems, invitationsOpen)
  - INVITATIONS_ENABLED "false" and empty LEGAL_RESPONSABLE / LEGAL_CONTACT_RGPD in production vars; open only in vitest bindings and .dev.vars.example
  - scripts/check-invitation-config.ts, run by smoke-local.sh
  - test/phase5-interfaces.test.ts (typed proof of every seam phase 6 calls)
affects: [06-02, 06-03, 06-04, 06-05, 06-06, 06-07, 06-08, 06-09, 06-10, 06-11, 06-12]

actuals:
  tokens: 11700
  tasks: 2
  commits: 2
plan_head_before: 28377ec475eae161a4bc52357a3b29137a1e9a0a
plan_head_after: f28ad2a78fd9c80462afcad61f7a813a277889eb

tech-stack:
  added: []
  patterns:
    - "Fail-closed switch: one module (invitationsOpen) is the only reader of the flag and the legal values"
    - "Production configuration check as a Node script run by the smoke, reading wrangler.jsonc without a JSON5 dependency"
    - "Interface reconciliation test importing every seam by its actual path (typecheck fails if one disappears)"

key-files:
  created:
    - apps/server/migrations/0013_invitations.sql
    - apps/server/src/core/invite/config.ts
    - apps/server/scripts/check-invitation-config.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/invitation-config.test.ts
  modified:
    - apps/server/wrangler.jsonc
    - apps/server/vitest.config.ts
    - apps/server/.dev.vars.example
    - apps/server/worker-configuration.d.ts
    - apps/server/scripts/smoke-local.sh
    - apps/server/test/phase4-interfaces.test.ts

key-decisions:
  - "Migration numbers shift by one: 0013_invitations (this plan) and 0014 for the pending_send rebuild of 06-09 (the plans said 0012 and 0013). 0011_notifications is phase 04.1, 0012_lifecycle is phase 5"
  - "phase4-interfaces.test.ts no longer pins 0012 as the highest file: it pins 0012 by position and a count of thirteen; phase5-interfaces.test.ts pins 0013 as the highest. 06-09 moves the pin to 0014 on purpose"
  - "invitationConfigProblems reports flag_off and legal_unresolved independently (in that order), so production today reads both; the plan text lists legal_unresolved as a function of the legal values alone"
  - "The check script reads wrangler.jsonc with a full-line // comment filter and JSON.parse, and locates the file with import.meta.dirname (a URL-based path failed the DOM/Node URL typing of tsc)"

patterns-established:
  - "Every invitation surface asks invitationsOpen(env) and nothing else; a false answer is flag-off behaviour everywhere"
  - "The legal values are empty in the repository and filled at deploy time together with the flag; the check script refuses the flag on without them"

requirements-completed: [INV-01, INV-02, INV-04]

coverage:
  - id: D1
    description: "Every phase-3, phase-4, phase-04.1 and phase-5 seam phase 6 calls is proven by a typed running test and named once in the reconciliation table; the facts later plans need are recorded"
    requirement: INV-01
    verification:
      - kind: unit
        ref: "apps/server/test/phase5-interfaces.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "Migration 0013 creates brief_invitation, invitation_suppression and invitation_report; no column can hold a clear invited address, a raw link token or a raw code (length and hex CHECKs, unique open pair, eight stored states)"
    requirement: INV-02
    verification:
      - kind: unit
        ref: "apps/server/test/invitation-config.test.ts#the phase-6 tables of migration 0013_invitations"
        status: pass
      - kind: other
        ref: "pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local (0013_invitations.sql applied)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Invitations are off in production and on in tests and local development; invitationsOpen is fail-closed and the configuration check refuses the flag on with an unresolved legal value"
    requirement: INV-04
    verification:
      - kind: unit
        ref: "apps/server/test/invitation-config.test.ts#invitationsOpen and invitationConfigProblems"
        status: pass
      - kind: other
        ref: "node apps/server/scripts/check-invitation-config.ts (invitation config OK (flag false)); negative cases on scratch copies exit 1"
        status: pass
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (invitation config OK, SMOKE OK, SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false

duration: 12min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 01: Wave 0, interface reconciliation, schema 0013 and the invitation flag Summary

**The phase-3, 04, 04.1 and 05 seams phase 6 calls are proven by a typed test and named once below; migration 0013 adds the three invitation tables (HMAC and hint only, hashes only, eight stored states); invitations are closed in production (`INVITATIONS_ENABLED "false"`, empty legal values) and a fail-closed `invitationsOpen` plus a configuration check refuse to open them with an unresolved legal value.**

## Interface reconciliation

Read in the as-built state at HEAD 28377ec (phases 1-5 and the inserted 04.1 complete: 03-01..03-10, 04-01..04-12, 04.1-01..04.1-07 and 05-01..05-09 SUMMARYs present; production Worker version abe2d345, remote migrations 0001-0012). Every row is proven by `apps/server/test/phase5-interfaces.test.ts` (and, for phases 3, 4 and 04.1, `phase4-interfaces.test.ts`, `phase41-interfaces.test.ts`, `phase3-interfaces.test.ts`), which import by actual path. Status: same = the planned name and path exist as declared. Paths are under `apps/server/`.

**Renumbering (read this first).** Phase 6 migrations are **0013** (`0013_invitations.sql`, this plan) and **0014** (the `pending_send` rebuild of 06-09). Every later phase-6 plan that says 0012 means 0013, and every mention of 0013 means 0014. `0011_notifications` is phase 04.1 and `0012_lifecycle` is phase 5. Production holds 8 tools in `tools/list` (`find_contacts, list_inbox, list_sent, open_message, ping, send_message, set_reminders, whoami`), pinned by `test/tool-surface.golden.json`.

### Phase 3 seams

| Planned name and path | Actual name and path | Status | Note |
|---|---|---|---|
| migration 0004 states, ids | `migrations/0004_contacts_messages.sql` | same | `contact_invitation.state` 7 values, `token_hash` length 64, id `inv_` + 22 (length 26); `contact` PK (owner_id, contact_user_id), `id` UNIQUE `ct_` + 22, `status IN ('active','blocked','removed')`; `message.state IN ('delivered','accepted','refused','read','recalled','expired')`, `ciphertext` nullable, `UNIQUE (sender_id, idem_key)`, `accepted_via CHECK ('web')`; `message_key (message_id FK ON DELETE CASCADE, kind, key_ref, wrapped, created_at)`; `notification.kind IN ('message_received','contact_request','contact_confirmed','send_pending')`, `UNIQUE (kind, ref_id)` |
| migrations 0005/0006 `credit_ledger` | same | same | kind `'send'`, `UNIQUE (kind, ref_id)`, append-only triggers, **no foreign key to `message`**: a ledger row keyed by a pre-derived message id can be written before the message row exists (06-07 creation batch) |
| `MESSAGE_TTL_MS`, `SendDeps`, `SendInput`, `Receipt`, `SendResult` (`src/core/send-message.ts`) | same + `PrepareRefusal`, `PreparedSend`, `CommitOptions`, `closedGeneration`, `prepareSend`, `commitSend`, `sendMessage` | same + added | `MESSAGE_TTL_MS = 30 * 24 * 3600 * 1000`; id `msg_` + first 22 base64url of SHA-256(`relay/msg/v1\|<sender>\|<autoKey>`); auto key `auto:` + hex SHA-256(`<recipient user id>\|<content sha>`) + `:` + UTC day (+ `:g<n>` after a recall or expiry, 05-03). The invitation path of decision P2 derives its own key `invite:<id>` and bypasses this key |
| `INVITATION_ID_PATTERN`, `TOKEN_PATTERN`, `hashToken`, `openInvitationsCount` (`src/core/contacts.ts`) | same + `CONTACT_ID_PATTERN`, `INVITATION_TTL_DAYS = 7`, `INVITATION_OPEN_MAX = 10`, `INVITATION_CREATE_PER_MINUTE = 5` | same + added | `TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/` is the **phase-3** token; the phase-6 link token is 40 lowercase hex and needs its own pattern (06-02). `hashToken` is SHA-256 hex (WebCrypto digest) |
| `getRequestForInviter`, `listContactsPage` | same | same | `getRequestForInviter` returns a claimed, **non-silenced**, unexpired request (`ci.silenced_at IS NULL AND ci.expires_at > now`) joined to the invitee's `user` row |
| `contactFromInvitation` (private) | exported (`src/core/contacts.ts`) | moved (05-06) | `INSERT ... SELECT ... FROM contact_invitation WHERE id, inviter_id, state = 'confirmed' AND resolved_at = ?4 AND invitee_id IS NOT NULL ON CONFLICT (owner_id, contact_user_id) DO UPDATE ... WHERE contact.status = 'removed'`; sets `status_at` on insert |
| `confirmRequest`, `rejectRequest` | same | same | statements recorded below (facts) |
| `notificationId`, `notificationStatement`, `readNotification`, `dispatchNotification` (`src/core/notify.ts`) | same + `retryStuckNotifications`, `NotificationKind`, `NotificationState`, `NotificationRef` | same + added | `notificationId` = `ntf_` + 22 of SHA-256(`relay/ntf/v1\|<kind>\|<ref>`) |
| `buildContactRequestMail`, `buildContactConfirmedMail` (`src/email/notifications.ts`) | same + `buildMessageReceivedMail`, `buildSendPendingMail` | same + added | the two phase-6 e-mail variants (06-10) extend these builders |
| `safeLabel`, `resolveContacts` (`src/core/resolve-contact.ts`) | same + `MAX_CANDIDATES = 5`, `normaliseName`, `ContactCandidate` | same | active contacts only |
| `countSends` (`src/core/credits.ts`) | same | same | `COALESCE(-SUM(delta), 0)` over `kind = 'send'`: an invitation ledger row counts as a send (decision P10) |
| `seal`, `open`, `rewrapKey`, `keyringFromEnv`, KMS kind constant (`src/vault/vault.ts`) | same except the constant | same, constant private | `KMS_KIND = "kms"` is **not exported**; use the `wrap.kind` seal returns or the literal. `seal(ring, messageId, plaintext) -> { ciphertext, wraps }`; `open(ring, messageId, ciphertext, wraps) -> string`; content AAD `relay/content/v1\|<messageId>`, wrap AAD `relay/wrap/v1\|<messageId>\|kms\|<keyRef>` |
| `rewrapPending`, `runVaultMaintenance` (`src/vault/rewrap.ts`) | same | same | `rewrapPending(db, ring, limit)` scans **`message_key` only**: a held invitation brief keeps its wrap in `brief_invitation.wrap_ref` / `wrap` and needs its own rewrap in 06-11 |
| `SessionUser`, `isSameOriginPost`, `callAuth`, `forwardSetCookies`, `readSession` (`src/auth/internal.ts`) | same | same | `SessionUser { id, name, email, emailVerified }`; `callAuth(env, auth, incoming, path, body)` |
| `safeNext`, `ALLOWED`, `DEFAULT_NEXT` (`src/auth/next-url.ts`) | `safeNext`, `DEFAULT_NEXT = "/installer"`; `ALLOWED` is a private const | same, `ALLOWED` private | the regex now also allows `/envois`, `/envois/msg_…`, `/envois/msg_…/rappeler`, `/contacts/ct_…` (+ `/supprimer`, `/bloquer`). **`/i/…`, `/premiers-pas/…` and `/partager/…` are not allowed yet** (06-02 adds them) |
| `StatusCode`, `renderStatus`, `StatusPage`, `Page`, `fr`, `fmtDay`, `fmtTime`, `fmtInt`, `plural`, `NavKey`, `NAV_ITEMS`, `pageHeaders` (`src/ui/page.tsx`) | same + `CSP_PAGE`, `CSP_AUTHORIZE`, `CSP_NOTIFICATIONS`, `renderPage`, `StatusCustomCopy` | same + added | `StatusCode = 400 \| 403 \| 404 \| 429 \| 500` (**no 503**: P41 needs it, 06-04); `NavKey` = messages, envoyes, envois, contacts, installer, appareils, securite, connexion; `NAV_ITEMS` keys in order: messages, envoyes (« Messages envoyés »), contacts, installer (always listed here, hidden at render when a Claude is connected, 05-08), appareils, securite, connexion, deconnexion |
| components (`src/ui/components.tsx`) | `Field` (`kind` text \| email \| code), `Button`, `Alert`, `Card`, `DefinitionList`, `Tag`, `UntrustedInline`, `UntrustedBlock`, `CopyField`, `JumpLinks`, `ListRow`, `Steps`, `CommandBlock`, `Figure`, `Details`, `Icon`, `countInvisible`, `markInvisible` | same + added | `FieldProps` carries `inputmode`, `maxlength`, `pattern`, `autocomplete`, `helper`, `error`; no `ChoiceField` yet (06-06 adds it); the CSS class set is exactly `PHASE3_CSS_CLASSES` (`test/helpers/css-classes.ts`), still asserted equal to `/assets/relay.css` |
| `requireUser`, `redirect`, `Moment` (`src/pages/contacts.tsx`) | same | same | `requireUser(c, next)` returns a `SessionUser` or a 302 to `/connexion?next=…` (`/bienvenue?next=…` when the name is empty) |
| `ROUTE_TEMPLATES`, `LogEventSchema` (`src/log.ts`) | same + `logEvent`, `routeTemplate`, `RouteTemplate`, `LogEvent` | same + added | templates for `/envois`, `/envois/:id`, `/envois/:id/:action`, `/contacts/:id`, `/contacts/:id/:action`, `/connexion/code`, `/bienvenue` exist; **no `/i/…`, `/invitation`, `/premiers-pas`, `/partager`** (06-02) |
| routes `/contacts/demandes/:id` (+ `/confirmer`, `/refuser`), `/invitations/:token` (+ `/accepter`, `/refuser`), `/connexion/code` (GET, POST), `/bienvenue`, `/deconnexion` | `contactRequestGet`, `contactRequestConfirmPost`, `contactRequestRefusePost`, `invitationGet`, `invitationAcceptPost`, `invitationRefusePost`, `connexionCodeGet`, `connexionCodePost`, `bienvenueGet`, `bienvenuePost`, `deconnexionPost` | same | |
| test helpers `accountWithClaude`, `insertContactPair`, `callTool`, `sampleBrief`, `sha256Hex`, `countRows` (`helpers/phase3.ts`); `signIn`, `freshEmail`, `freshIp`, `decode`, `page`, `post`, `h1Of`, `codeSentTo`, `cookieJar` (`helpers/signin.ts`); `captureConsole`, `connectAndGetToken` (`helpers/oauth-flow.ts`) | same | same | `ClaudeAccount { id, email, name, cookie, token }`; `callTool` returns `{ isError, text, blocks, structured, raw }` over the real `/mcp`. **Two helpers named `sendBrief` exist**: `helpers/phase3-journey.ts` (sender, recipient) and `helpers/phase5.ts` (from, toEmail, canary) |

### Phase 4 seams

| Planned name and path | Actual name and path | Status | Note |
|---|---|---|---|
| `prepareSend`, `commitSend { heldSend }` | same (`src/core/send-message.ts`) | same | `commitSend(deps, prepared, { heldSend: { pendingId } })` inserts the message `WHERE EXISTS (pending_send …) AND both directed contact rows active AND waiting cap`, then `UPDATE pending_send SET status = 'confirmed'` last |
| `readTaint`, `holdSend`, `getPendingView`, `listOpenPendings`, `countOpenPendings`, `expirePendings`, `runEgressMaintenance`, `fmtDuration`, `PENDING_TTL_MS` (`src/core/policy/egress.ts`) | same + `TAINT_TTL_MS`, `markTainted`, `getPendingForOwner`, `cancelPending`, `openPending`, `pendingSubject`, `isPendingId`, `markRecipientInvalid`, `HeldRequest`, `HoldRefused`, `HoldResult` | same + added | `holdSend(db, ring, prepared, sourceSenderId, now)` returns `HeldRequest` or `{ kind: "refused", code }`; `fmtDuration` renders hours, minutes and (from two days) days; held content is Vault-sealed under subject `pnd_<id>` |
| `LIMITS`, `admitBucket`, `releaseBucket`, `admitSend`, `admitAndCommit`, `admitCall`, `releaseSend` (`src/core/policy/limits.ts`) | same + `cleanupBuckets`, `windowStart`, `nextWindowStart`, `CAP_NUMBER`, `CapCode`, `SendLimitCode` | same + added | signatures in the facts below |
| `registerRelayTool`, `ToolEffect` (`src/mcp/register.ts`) | same + `RelayToolContext { props, env, meta, waitUntil, grantId }`, `relayToolEffects`, `EgressReady`, `ToolStep` | same + added | `ToolEffect` = `none \| read-third-party \| egress \| self-setting` (04.1); the wrapper appends the pending-count line (04.1) after every admitted call |
| `pendingResultText`, `capText`, `NOT_FOUND_TEXT` (`src/read/model-text.ts`) | same + `holdRefusalText`, `callRefusedText`, `pendingCountText`, `contactCandidateLine`, `TAINT_FAILED_TEXT`, `clockUtc`, `isoUtc`, `buildEnvelope` | same + added | `NOT_FOUND_TEXT = "Aucun message accessible avec cet identifiant."` |
| `confirmerGet`, `confirmerSendPost`, `confirmerCancelPost` (`src/pages/confirmer.tsx`) | same | same | |
| `envoisEnAttenteGet`, `navContextMiddleware` | `src/pages/envois-en-attente.tsx`, `src/ui/nav-context.ts` | same | the middleware applies to GET + `Accept: text/html` outside `/mcp`, `/authorize`, `/token`, `/register`, `/.well-known`, `/api/auth`, `/assets` |
| `test/tool-surface.golden.json` and how `tool-surface.test.ts` obtains `tools/list` | same | same | see facts |
| `assertServerAuthoredText` (`test/helpers/compromised-model.ts`) | same + `CONNECTOR_TOOL_NAMES`, `assertNamesAreFiltered`, `assertServerAuthoredAnswer`, `senderTextOutsideMarkers` | same + added | |
| `tableSnapshot`, `pendingRows`, `taintOf`, `openMessage`, `readerPair` (`test/helpers/phase4.ts`) | same + `acceptedMessage`, `seedAcceptedMessage`, `seededBrief`, `markersOf`, `setDisplayName` | same + added | |
| tables `read_taint`, `pending_send` (0007), `rate_bucket` (0008), `send_fanout` (0009), notification rebuilt (0010) | same | same | |

### Phase 04.1 and phase 5 seams

| Planned name and path | Actual name and path | Status | Note |
|---|---|---|---|
| migration 0011 (04.1) | `0011_notifications.sql` (`message.reminded_at`, `reminder_pref`, `push_subscription`) | same | |
| arrival e-mail and push | e-mail: `message_received` outbox row in the send batch, then `dispatchNotification`; push: `dispatchArrivalPush(env, messageId)` (`src/core/push.ts`) from the send tool and `/confirmer/:id/envoyer`; both re-read `state = 'delivered' AND expires_at > now AND ciphertext IS NOT NULL` before sending | same | phase-5 `endContact` and recall suppress them; an invitation-released brief (06-10) must **not** create a `message_received` notice or push (UI-SPEC D66) |
| `effectiveState`, `isRecallable`, `MESSAGE_ID_PATTERN` (`src/core/message-state.ts`) | same + `SentState` | same | `effectiveState` treats an unknown stored word as `expired` |
| `listSent`, `getSentView`, `recallMessage`, `SENT_PAGE_SIZE` (`src/core/sent.ts`) | same + `SentRow`, `SentList`, `RecallOutcome`, `RecallResult` | same + added | `SENT_PAGE_SIZE = 50`; `listSent` returns at most 50 rows and a boolean; `SentRow.hasContact` |
| `envoisGet`, `envoiGet` (`src/pages/envois.tsx`) | same + `rappelerGet`, `rappelerPost` | same + added | |
| `listSentText`, `sentStatePhrase`, `EMPTY_SENT_TEXT` (`src/read/model-text.ts`) | same + `LIST_SENT_FAILED_TEXT`, `SENT_NAME_LABEL` | same | |
| `listSentForModel`, `registerListSentTool` (`src/mcp/tools/list-sent.ts`) | same + `listSentStep`, `listSentCall`, `ListSentDeps` | same + added | read-only, no output schema, effect `none` |
| `endContact`, `getContactForOwner`, `unblockContact`, the reactivating pair statement, invitation kind `blocked_by_viewer`, silenced claims (`src/core/contacts.ts`) | `endContact(db, viewerId, contactId, 'removed' \| 'blocked', now)`, `getContactForOwner`, `unblockContact`, `contactFromInvitation` (exported), `acceptInvitation` writing `silenced_at` | same | pages `contactGet`, `contactDeleteGet/Post`, `contactBlockGet/Post`, `contactUnblockPost` in `src/pages/contact-manage.tsx` |
| `RETENTION_BATCH`, `purgeClosedMessages`, `expireUnconfirmedClaims` (`src/core/retention.ts`) | same + `PurgeResult`, `ClaimExpiryResult` | same + added | `RETENTION_BATCH = 500`; `runEgressMaintenance` runs four steps each in its own try/catch and logs one counts-only `purge` event |
| `retryStuckNotifications` | `src/core/notify.ts` (not retention.ts) | moved | wired as the fourth isolated job of `scheduled()` in `src/index.ts` (cron `17 * * * *`: `runVaultMaintenance`, `runEgressMaintenance`, `runPushMaintenance`, `retryStuckNotifications`) |
| `currentConnectedCount` (`src/ui/nav-context.ts`) | same | same | |
| `NavKey envoyes`, migration 0011 (planned numbering) | `NavKey "envoyes"`; migration **0012_lifecycle.sql** (`contact.status_at`, `contact_invitation.silenced_at`, three indexes) | renamed | `silenced_at` nullable INTEGER (proven by pragma) |
| helpers `sendBrief`, `otherPersonView`, `contactIdOf`, `endContactOnWeb` (`test/helpers/phase5.ts`) | same + `recallOnWeb`, `messageRow`, `keyCount`, `notificationState`, `forceNotificationPending`, `normaliseForCompare`, `sectionRows`, `invitationFor`, `claim`, `confirmOnWeb`, `becomeContacts`, `invitationRow`, `contactRowOf`, `notificationCount`, `fetchPage` | same + added | `becomeContacts(a, b)` runs the real create-link, claim, confirm flow |

### Facts recorded for later plans

- **`pending_send` as built (needed by 06-09).** The only definition is `migrations/0007_read_guards.sql` (no later migration alters it): `CREATE TABLE pending_send (id TEXT PRIMARY KEY CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'), user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE, recipient_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE, recipient_contact_id TEXT NOT NULL, content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64), size_chars INTEGER NOT NULL CHECK (size_chars > 0), idem_key TEXT, ciphertext BLOB, wrap_ref TEXT, wrap BLOB, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'refused', 'expired')), decided_at INTEGER, message_id TEXT, source_sender_id TEXT) STRICT`, plus `CREATE UNIQUE INDEX pending_send_dedupe ON pending_send(user_id, recipient_id, content_sha256) WHERE status = 'pending'` and `CREATE INDEX pending_send_user ON pending_send(user_id, status, created_at)`. **No table declares a foreign key to `pending_send`** (pragma `foreign_key_list` over every table, asserted), so the 0014 rebuild cannot orphan a row; `read_taint.source_sender_id` and `pending_send.source_sender_id` are plain text.
- **Canonical text and digest without a recipient (needed by 06-03).** `validateBrief(brief) -> { ok, brief } | { ok: false, refusal }`, `canonicalBriefMarkdown(brief) -> string` (LF only, starts with `# `), `briefDigest(canonical) -> { sha256, sizeChars (code points), sizeBytes }` and `CANON_VERSION = 1`, all from `@relay/shared` (`packages/shared/src/brief.ts`), pure and recipient-free. The sealed payload of a message is `JSON.stringify({ v: CANON_VERSION, ...brief })` (title, objective, context, decisions, constraints, openQuestions); `message.canon_v` stores `CANON_VERSION`.
- **How `seal` returns its wraps (needed by 06-03).** `seal(ring, messageId, plaintext)` returns `{ ciphertext: Uint8Array (12-byte IV + AES-GCM), wraps: [ { kind: "kms", keyRef: ring.current, wrapped: Uint8Array } ] }` with exactly one wrap. D1 binds an `ArrayBuffer` as a BLOB (`bytes.buffer.slice(byteOffset, byteOffset + byteLength)`, the private `blob()` helper that `send-message.ts` and `rewrap.ts` each carry). `message_key.kind` length 1-16, `key_ref` length 1-16. `open` throws `vault_open_failed` under another message id (proven).
- **Bucket helper (needed by 06-04 per-IP and 06-07 send units).** `admitBucket(db, key, windowStartMs, limit) -> Promise<number | null>` (new count, or `null` when the window is full; `limit <= 0` is always `null`), `releaseBucket(db, key, windowStartMs) -> Promise<void>` (best effort, never below zero), `windowStart(now, "minute" | "hour" | "day")`, `nextWindowStart`. `rate_bucket(key TEXT, window_start INTEGER, count INTEGER CHECK (count >= 0), PRIMARY KEY (key, window_start))`: the key is free text. Existing keys: `g:<grantId>:calls:min`, `u:<senderId>:send:hour`, `u:<senderId>:send:day`, `u:<senderId>:to:<recipientUserId>:day`; fan-out in `send_fanout(sender, day, recipient)`. `cleanupBuckets` deletes windows older than two days. An `inv_ip:<32 hex>` key works as is (proven).
- **How `tool-surface.test.ts` builds the production `tools/list` (needed by 06-07).** Over real HTTP: `mcpRpc(token, { method: "tools/list" }, { protocolVersion: "2025-06-18" })` through `SELF`, with the Worker's own bound env, so **no env override is possible on that path** (the golden is compared after dropping the two spike tools and replacing the product name by `{PRODUCT_NAME}`). An env override is possible in process: `buildMcpServer({ props, env: { ...env, X }, meta, waitUntil, grantId })` (`envWithSpikeTools` in the test, `relayToolEffects(server)` for effects) or the `createMcpHandler` wrapper of `test/helpers/in-process.ts` (`callInProcess(envCopy, userId, tool, args)`, `dbFailingOn(pattern)`), which 06-07 extends with a `tools/list` call to pin the flag-off golden while the vitest binding is `INVITATIONS_ENABLED "true"`.
- **`send_message` as built (needed by 06-07).** Input: `to` (2-80), `title`, `objective`, `context`, `decisions`, `constraints`, `open_questions` (required), `idempotency_key` (`^[A-Za-z0-9_-]{8,64}$`, optional). Output schema (z.object, golden-pinned): required `status` (enum `sent`, `duplicate`, `pending`), `recipient { contactId, email, name? }`, `sizeChars`, `sizeBytes`, `sha256`; optional `messageId`, `sentAt`, `sendsTotal`, `confirmationUrl`, `expiresAt`. Refusals are `isError` results with one text item and no structured content. Annotations: `readOnlyHint false, destructiveHint true, idempotentHint true, openWorldHint true`; effect `egress`.
- **Order of checks (needed by 06-07).** In `registerRelayTool.run`: (1) `admitCall` (per-grant bucket `g:<grant>:calls:min`, 60 per minute, answer `limite_appels`); then for an egress tool `runEgress`: (2) `prepare`: account resolution (`UNKNOWN`), `validateBrief` (fixed per-field refusal text), keyring, `prepareSend` (`validateBrief` again, `resolveContacts`: zero, ambiguous (candidates) or too many; canonical text, digest, deterministic id, idempotency check -> `conflict` or `existing`); (3) an `existing` send replays without any cap or taint; (4) `readTaint` (a failing read answers `taint_failed`); (5) tainted: `holdSend` (held send, with its own caps) and the pending text; (6) otherwise `commit` -> `admitAndCommit` (`admitSend` hour, day, per-recipient, distinct recipients; then `commitSend` whose INSERT carries the active-pair and waiting-cap conditions; slots released when nothing was created). After the handler, `claimReminder` may append the pending-count line.
- **`confirmRequest` and `rejectRequest` as built after phase 5 (needed by 06-03).** `confirmRequest(db, id, inviterId, now)`: reads the claimed row (`state = 'claimed' AND silenced_at IS NULL AND expires_at > now`, neither direction blocked), then one `db.batch`: (1) `UPDATE contact_invitation SET state = 'confirmed', resolved_at = ?3 WHERE id, inviter_id, state = 'claimed', silenced_at IS NULL, expires_at > ?3` and the two block guards, (2) and (3) `contactFromInvitation` for both directions (new `ct_` ids), (4) the `contact_confirmed` notification for the invitee; returns `{ changed, notificationId }` (id only on a change). `rejectRequest`: `UPDATE ... SET state = 'rejected', resolved_at = ?3 WHERE id, inviter_id, state = 'claimed', silenced_at IS NULL, expires_at > ?3`. Both reject a malformed id before any read. 06-03 moves the confirm statements into an exported builder with unchanged behaviour.
- **How phase 5 marks and expires a claim.** `acceptInvitation(db, tokenHash, viewerId, now)` sets `state = 'claimed', invitee_id, claimed_at` and `silenced_at = CASE WHEN <inviter blocked the claimer> THEN now ELSE NULL END` in one UPDATE guarded by `state = 'open' AND expires_at > now`, `inviter_id <> viewer`, no active contact, and no block by the viewer; the `contact_request` notification statement writes nothing for a silenced claim (the row is read back). `PENDING_LINK = "(state = 'open' OR (state = 'claimed' AND silenced_at IS NOT NULL))"` counts toward the cap and the pending list. A claimed request past `expires_at` is treated as expired at read time on every surface, and `expireUnconfirmedClaims(db, now)` (hourly) aligns `state = 'expired'` and suppresses the pending `contact_request` e-mail. Phase 6 inserts its claim row directly in state `claimed` with `silenced_at = now` when the sender blocked the claimer (decision P11).
- **Predicate of a connected Claude (needed by 06-10).** No SQL-only predicate: `listConnectedClaudes(env, env.OAUTH_PROVIDER, userId)` (`src/oauth/grants.ts`) counts a grant that exists in the library's KV with a `connector_grant` mirror row and `revoked_at IS NULL`. `currentConnectedCount()` (nav store) uses a D1 pre-check `SELECT 1 FROM connector_grant WHERE user_id = ?1 AND revoked_at IS NULL LIMIT 1` for a certain zero and otherwise the very list length; a lookup failure is `null` (the « Installer » nav item stays visible).
- **Install page (needed by 06-10).** `INSTALL_STEPS: readonly InstallStep[]` (`id` account, open, add, warning, authorize, verify; `title`, `body` with `{PRODUCT_NAME}` and `{EMAIL}` placeholders, `done?`, `alt?`), `installLink(env)` (`https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=…&connectorUrl=…` from `PRODUCT_NAME` and `PUBLIC_BASE_URL`), `claudeCodeCommand(env)`, `InstallerPage`, `installerGet` (`src/pages/installer.tsx`).
- **`StatusPage` copy override shape.** `StatusCustomCopy = { heading, body, action?, actionHref?, actionPost?: { path, next? } }`; `StatusPageProps { status: StatusCode, copy?, actionHref? }`; `renderStatus(c, init)`; status codes limited to 400, 403, 404, 429, 500.
- **Phase-2 code page (needed by 06-04).** `CodePage(props: { productName, next, email, error?: CodeError, resent? })`, `CodeError` = wrong-code, locked, expired, malformed-code, rate-limited, send-failed, generic. It does **not** pick a variant from `next`: the context sentence of `/connexion` comes from `contextOf(next)` (`Notice`: authorize, deconnecte, session-expiree, invitation, message, demande, continuer, confirmation, envois-en-attente, notifications, envoyes). `/invitations/*` maps to `invitation`; a phase-6 `/i/…` next needs a new notice (06-04).
- **Smoke (needed by 06-12).** `scripts/smoke.ts` declares `async function step<T>(name, run)` printing `ok <name> <ms> ms`; the full mode reads the sign-in code from the local D1 table `dev_mailbox` (`SELECT subject FROM dev_mailbox WHERE to_address = '…' ORDER BY id DESC LIMIT 1`, local bases only) and the arrival e-mail by polling it; public mode (`--public`) needs no mailbox. `smoke-local.sh` applies migrations, runs `check-invitation-config.ts`, starts `wrangler dev` when nothing answers on 8787, then runs the full and the public smoke.
- **Grep gates on `crypto.subtle`.** None: no test restricts its use. `send-message.ts`, `contacts.ts`, `notify.ts` and `vault.ts` already use `digest`, `importKey`, `encrypt`, `decrypt`; phase 6's HMAC (`sign`) needs no gate change.
- **Production surface state.** 8 tools in `tools/list`; `SPIKE_TOOLS "off"` in production, `"on"` in the vitest binding (the golden filters the two spike tools).

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-01T18:52:33Z
- **Completed:** 2026-12-01T19:04:23Z
- **Tasks:** 2
- **Files modified:** 11 (5 created, 6 modified; plus the worker-configuration.d.ts regeneration counted among them)

## Accomplishments

- A typed reconciliation test (`phase5-interfaces.test.ts`, 21 tests) imports every seam phase 6 calls by its actual path and pins the as-built facts later plans read: the `pending_send` DDL and its zero inbound keys, the canonical digest, the seal wrap shape, the bucket helper on a free-text key, the `send_message` input and output schemas and the eight-tool surface, the closed state lists, a recall and a silenced claim through the real flows, and the stylesheet class set.
- Migration `0013_invitations.sql`: `brief_invitation` (32-hex id, 26-character message id, HMAC 64 and hint at most 260, token and code hashes UNIQUE length 64, eight stored states, inert flag, nullable sealed brief and wrap, request link, one open pair per sender and address), `invitation_suppression`, `invitation_report` (no foreign key to the invitation, enum reason) and six indexes. No column can hold a clear address, a raw token or a raw code.
- `invitationsOpen(env)` is the single fail-closed reader of the flag: open only when `INVITATIONS_ENABLED` is exactly `"true"` and both legal values are filled and free of `{`. `INVITE_LIMITS` holds the caps and retention numbers of decisions P7 and P8.
- Production stays closed: `"INVITATIONS_ENABLED": "false"` with empty legal vars in `wrangler.jsonc` (production values otherwise untouched); the flag is `"true"` only in the vitest bindings and `.dev.vars.example`. `INVITATION_SECRET` is never a var (grep gate 0).
- `scripts/check-invitation-config.ts` exits 1 on `unreadable`, `flag missing` and `legal values unresolved` (empty or `{placeholder}`), prints only the flag on success, and runs from `smoke-local.sh` with no fallback.

## Task Commits

1. **Task 1: Wave 0, reconcile the phase-3/4/5 interfaces as built** - `6682313` (test)
2. **Task 2: Schema 0013, the invitation flag with its legal configuration check, and bindings** - `f28ad2a` (feat)

**Plan metadata:** recorded by the `docs(06-01)` commit that adds this file.

## Files Created/Modified

- `apps/server/test/phase5-interfaces.test.ts` - typed proof of the seams and as-built facts phase 6 uses
- `apps/server/migrations/0013_invitations.sql` - the three invitation tables and their indexes
- `apps/server/src/core/invite/config.ts` - `INVITE_LIMITS`, `legalValues`, `invitationConfigProblems`, `invitationsOpen`
- `apps/server/scripts/check-invitation-config.ts` - production configuration check
- `apps/server/test/invitation-config.test.ts` - flag, limits and schema constraints (12 tests)
- `apps/server/wrangler.jsonc` - `INVITATIONS_ENABLED "false"`, empty `LEGAL_RESPONSABLE` and `LEGAL_CONTACT_RGPD` (nothing else changed)
- `apps/server/vitest.config.ts` - test bindings `INVITATION_SECRET` (with `CANARY7F3A91`), `INVITATIONS_ENABLED "true"`, two legal values
- `apps/server/.dev.vars.example` - local development values (`INVITATION_SECRET`, flag `true`, two legal values)
- `apps/server/worker-configuration.d.ts` - regenerated by `pnpm --filter @relay/server run types` (four new `Env` fields only)
- `apps/server/scripts/smoke-local.sh` - runs the check right after the migrations step
- `apps/server/test/phase4-interfaces.test.ts` - migration pin moved deliberately (0012 by position, count thirteen)

## Decisions Made

- Migration numbers shift by one (0013 and 0014) because phases 04.1 and 5 each shipped a migration after the plans were written; recorded here once for 06-02..06-12.
- The migration pin moved from the phase-4 file (highest = 0012) to this plan's file (highest = 0013); 06-09 moves it to 0014.
- `invitationConfigProblems` reports `flag_off` and `legal_unresolved` independently, matching the plan's wording (legal value empty or containing `{`); a flag-off production therefore reads `["flag_off", "legal_unresolved"]` until the legal values are filled.
- The local `.dev.vars` (gitignored) received the four new keys the way `smoke-local.sh` appends them, so that `wrangler types` and the smoke see the same names.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] Migration numbered 0013, not 0012**
- **Found during:** Task 1 (reconciliation)
- **Issue:** the plans were written before phase 04.1 (0011) and phase 5 (0012_lifecycle) shipped, so `0012_invitations.sql` would collide.
- **Fix:** `0013_invitations.sql`; the plan's Task 2 allows renumbering and the acceptance greps ran against the 0013 path. The later `pending_send` rebuild is 0014.
- **Files modified:** `apps/server/migrations/0013_invitations.sql`, `test/phase4-interfaces.test.ts` (pin moved deliberately), `test/phase5-interfaces.test.ts`
- **Verification:** `wrangler d1 migrations apply relay-db --local` applied 0013; the 1940-test suite is green
- **Committed in:** `f28ad2a`

**2. [Rule 1 - Bug] Script path resolution failed typecheck**
- **Found during:** Task 2 (`tsc --noEmit`)
- **Issue:** `fileURLToPath(new URL("../wrangler.jsonc", import.meta.url))` mixed the DOM and Node `URL` types (TS2345).
- **Fix:** `join(import.meta.dirname, "..", "wrangler.jsonc")`, the same API `vitest.config.ts` already uses.
- **Files modified:** `apps/server/scripts/check-invitation-config.ts`
- **Verification:** `tsc --noEmit` clean; the script prints `invitation config OK (flag false)`
- **Committed in:** `f28ad2a`

---

**Total deviations:** 2 auto-fixed (1 blocker, 1 bug). **Impact on plan:** none on scope; the numbering shift is the one thing later plans must apply.

### Differences of form, not behaviour

- The plan asked for three phase-6 table assertions that Task 1 writes red; Task 1's file carries two (the migration-numbering pin and one loop over the three tables). Both were red at `6682313` and green at `f28ad2a`, as intended.
- `PHASE3_CSS_CLASSES` is imported from `test/helpers/css-classes.ts` (moved there by 04.1-01), not from `phase3-interfaces.test.ts`.

## Issues Encountered

None blocking. The task-1 commit leaves two assertions of `phase5-interfaces.test.ts` red on purpose (the plan's tracer-style order); the next commit turns them green and the whole suite is green at HEAD.

## Known Stubs

None. Nothing in this plan flows to a rendered page; the flag and the schema have no UI yet.

## Threat Flags

None. No new endpoint, no new trust boundary: the configuration edit, the schema and one Node script that imports only `node:` built-ins. T-06-SC-01 (no package installed, lockfile unchanged), T-06-01 (flag `"false"` in production vars, fail-closed `invitationsOpen`, check script, grep gate), T-06-02 (HMAC and hint columns with length CHECKs, no clear-address column) and T-06-03 (hash columns UNIQUE length 64, `INVITATION_SECRET` never a var, grep gate 0) are covered by tests and greps.

## User Setup Required

None at this plan. At the time invitations are opened (owner action, after the legal review): set `INVITATIONS_ENABLED` to `"true"`, fill `LEGAL_RESPONSABLE` and `LEGAL_CONTACT_RGPD` in `wrangler.jsonc` and run `wrangler secret put INVITATION_SECRET`; `node apps/server/scripts/check-invitation-config.ts` refuses the flag without the two legal values. Nothing was deployed and no remote Cloudflare command was run.

## Next Phase Readiness

- 06-02 (pure seams) reads this table: link and code derivation need `INVITATION_SECRET` (bound in tests), the `next` allow-list and the log seam must add the `/i/…`, `/premiers-pas/…`, `/partager/…` templates and events, and `StatusCode` has no 503 yet.
- 06-07 reads the tool-surface and send_message facts; 06-09 reads the `pending_send` DDL and numbers its migration 0014.

---
*Phase: 06-invitation-par-lien-magique*
*Completed: 2026-12-01*

## Self-Check: PASSED

- Files exist: `apps/server/migrations/0013_invitations.sql`, `src/core/invite/config.ts`, `scripts/check-invitation-config.ts`, `test/phase5-interfaces.test.ts`, `test/invitation-config.test.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `6682313`, `f28ad2a`; `git rev-list --count 28377ec..HEAD` measured 2.
- Acceptance greps: `CREATE TABLE brief_invitation` 1, `CREATE UNIQUE INDEX brief_invitation_open_pair` 1, `"INVITATIONS_ENABLED": "false"` 1, `"INVITATION_SECRET"` var 0, `^INVITATIONS_ENABLED=true` in `.dev.vars.example` 1, `INVITATIONS_ENABLED` in `vitest.config.ts` at least 1, `check-invitation-config` in `smoke-local.sh` at least 1, `export function invitationsOpen` 1, `PHASE3_CSS_CLASSES` and `pending_send` in `phase5-interfaces.test.ts` at least 1.
- Verification: `pnpm -r run test` green (1940 vitest, 43 node tests), `pnpm -r run typecheck` and `pnpm exec biome check .` clean, `smoke-local.sh` printed `invitation config OK`, `SMOKE OK`, `SMOKE PUBLIC OK`.
