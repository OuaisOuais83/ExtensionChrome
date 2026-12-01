---
phase: 04-lecture-dans-claude-sans-danger
plan: 01
subsystem: read-guards
tags: [mcp, open_message, taint, held-send, pending_send, confirmation-page, vault, d1, hono-jsx]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: message model and states, web-only acceptance, sendMessage, Vault seal/open, resolveContacts and safeLabel, readAccepted, notify outbox, page components, phase-3 test helpers
provides:
  - "Interface reconciliation table of the phase-3 seams (below, read first by every later phase-4 plan)"
  - "prepareSend / commitSend split of the send use case with a held-send guard (message insert and pending confirmation in one D1 batch)"
  - "Migration 0007: read_taint and pending_send (sealed payload, dedupe index)"
  - "Egress policy module: sliding per-user taint, held sends sealed under pnd_<id>, owner-only lookup, cancel"
  - "open_message: taint written before the Vault is opened, one text block envelope with a random DONNEES_NON_FIABLES nonce"
  - "send_message holds the send while tainted (non-error ENVOI NON EFFECTUE text, status pending)"
  - "GET /confirmer/:id, POST /confirmer/:id/envoyer, POST /confirmer/:id/annuler"
affects: [04-02, 04-03, 04-04, 04-05, 04-06, 04-07, 04-08, 04-09, 04-10, 04-11, 04-12]

actuals:
  tokens: 23600
  tasks: 2
  commits: 3
plan_head_before: 42f48a4336d949cd292701e9ef3f93f1a4cddacb
plan_head_after: 85a5859b356788b1c2835aecee5218b80dc888ac
commits: 3

tech-stack:
  added: []
  patterns:
    - "Send use case = prepareSend (resolve, validate, derive, existing receipt; writes nothing) then commitSend (one atomic batch); a held send adds a guard to the message insert and a last UPDATE confirming the pending request"
    - "Read tool answers one text block only (no output schema, no machine copy of the text); taint is awaited before the Vault is opened and a failed write answers a fixed text with no content"
    - "Every model-facing string lives in src/read/model-text.ts (UI-SPEC D29)"
    - "Owner lookup for a pending request has the user in the WHERE; unknown, foreign and malformed ids are one 404"

key-files:
  created:
    - apps/server/migrations/0007_read_guards.sql
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/test/phase3-interfaces.test.ts
    - apps/server/test/read-tracer.test.ts
  modified:
    - apps/server/src/core/send-message.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/app.ts
    - apps/server/test/tool-surface.test.ts

key-decisions:
  - "The held message insert also requires the pending row's recipient and content hash to match (stricter than user, status and expiry): the confirmed text can only be the text that was held (T-04-06)"
  - "cancelPending also requires the request to be unexpired: a cancel that lands after expiry changes nothing and the page shows the expired state"
  - "A key chosen by the caller is stored with the pending request; a key derived from the content (auto:...) is not, it is derived again at confirmation"
  - "MessageMeta carries no sender id, so open_message reads it with its own recipient-scoped query instead of widening the phase-3 type"
  - "The tracer logs nothing for a held send: the log seam (sendOutcome, route templates) is plan 04-04's"

requirements-completed: [RECV-04, RECV-05, SEC-02]

coverage:
  - id: D1
    description: "Wave-0 reconciliation: every phase-3 interface phase 4 calls is proven by a typed running test and every name that differs is recorded once"
    verification:
      - kind: unit
        ref: "apps/server/test/phase3-interfaces.test.ts#exports each function under its actual name"
        status: pass
    human_judgment: false
  - id: D2
    description: "The send use case is split into prepareSend and commitSend with a held-send guard in one transaction; sendMessage behaves exactly as in phase 3"
    requirement: SEC-02
    verification:
      - kind: unit
        ref: "apps/server/test/phase3-interfaces.test.ts#commits a held send and confirms its pending request in one transaction"
        status: pass
      - kind: unit
        ref: "apps/server/test/phase3-interfaces.test.ts#writes nothing for a held send whose request is refused"
        status: pass
      - kind: integration
        ref: "apps/server/test/message-send.test.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "open_message returns one text block with a random-delimited untrusted-data envelope, after the read is recorded; fails closed when the taint cannot be written"
    requirement: RECV-05
    verification:
      - kind: integration
        ref: "apps/server/test/read-tracer.test.ts#returns one text block: header facts, then the text between two random markers"
        status: pass
      - kind: integration
        ref: "apps/server/test/read-tracer.test.ts#fails closed: when the taint cannot be written no byte of the message leaves"
        status: pass
    human_judgment: false
  - id: D4
    description: "After a read, send_message writes no message: it answers a non-error pending text and the sealed request waits for the web confirmation, which sends exactly the stored text once"
    requirement: SEC-02
    verification:
      - kind: integration
        ref: "apps/server/test/read-tracer.test.ts#answers a pending result, not an error, and writes no message"
        status: pass
      - kind: integration
        ref: "apps/server/test/read-tracer.test.ts#confirms once: one message whose hash is the pending's, then nothing more"
        status: pass
    human_judgment: false
  - id: D5
    description: "How each real Claude surface displays the pending result and relays the confirmation link"
    requirement: SEC-02
    verification: []
    human_judgment: true
    rationale: "Live-surface behaviour (UI-SPEC open question 4) is measured by the 04-11 protocol and the 04-12 human check, not by a local test"
---

# Phase 4 Plan 01: Wave-0 reconciliation and the read-and-hold tracer Summary

**After B accepts A's message on the web, B's Claude reads it through `open_message` (read recorded first, text inside a random `DONNEES_NON_FIABLES` envelope), and any send it then asks for is held server-side as Vault ciphertext until B confirms it, byte-identical, on `/confirmer/:id`.**

## Interface reconciliation

Read this table first: the later phase-4 plans use the **actual** names and paths. Every interface exists; no phase-3 behaviour had to be re-implemented. Drift is limited to the rows marked renamed, moved or note.

| Planned name (04 plans, 03 plans) | Actual name and path | Status | Note |
|---|---|---|---|
| `Brief`, `CANON_VERSION`, `normaliseNewlines`, `canonicalBriefMarkdown`, `briefDigest` (packages/shared) | same, `packages/shared/src/brief.ts`, re-exported by `@relay/shared` | same | `canonicalBriefMarkdown(brief)` starts with `# {title}` then a blank line; `briefDigest(text)` returns `{ sha256, sizeChars, sizeBytes }`. `BriefDigest` is exported as a type |
| `KeyringSchema`, `Keyring`, `parseKeyring`, `keyringFromEnv`, `KeyWrap` | same, `src/vault/vault.ts` | same | `keyringFromEnv(env)` is memoised by the secret string; `Keyring { current, keks, hkdf }` |
| `seal(ring, subject, plaintext)`, `open(ring, subject, ciphertext, wraps)` | same | same | no format check on the subject: `pnd_` + 32 hex round-trips and another subject throws (proven). Wraps are `{ kind: "kms", keyRef, wrapped }`; the ciphertext is IV + AES-GCM |
| `MESSAGE_TTL_MS`, `SendDeps { db, ring, senderId, now? }`, `SendInput { to, brief, idempotencyKey? }`, `Receipt`, `SendResult`, `sendMessage` | same, `src/core/send-message.ts` | same | **`ring` is a resolved `Keyring`, not a factory.** `Receipt { messageId, recipient { contactId, email, name? }, sizeChars, sizeBytes, sha256, sentAt, sendsTotal }`. The reason for a reused key is **`conflict`** (03-01's working name was `idempotency_conflict`). `SendResult.ok` carries `notification: NotificationRef \| null` |
| (04-01) `prepareSend`, `commitSend`, `PreparedSend`, `CommitOptions`, `PrepareRefusal`, reason `held_send_closed` | `src/core/send-message.ts` | added | `PreparedSend { senderId, recipient: ContactCandidate, brief, canonical, digest, messageId, idemKey, existing: Receipt \| null }`. `prepareSend` returns `{ ok: true, prepared }` or a `PrepareRefusal`. `sendMessage` reads the notification of `existing` itself |
| `registerSendMessageTool(server, { props, env, waitUntil })` | same, `src/mcp/tools/send-message.ts` | same | output schema now has status `sent \| duplicate \| pending`; `messageId`, `sentAt`, `sendsTotal` optional; `confirmationUrl`, `expiresAt` added; handler is prepareSend, then existing, readTaint, holdSend or commitSend |
| `messageGet`, `messageAcceptPost`, `messageRefusePost` | same, `src/pages/message.tsx` (plus `messageOriginalGet`) | same | acceptance sets `state = 'accepted'`, `accepted_at`, `accepted_via = 'web'` in one conditional UPDATE |
| `installConsoleGuard`, `emitAllowed`, `setConsoleSink` | same, `src/console-guard.ts` | same | the guard installs itself at import; tests use `captureConsole()` |
| `ROUTE_TEMPLATES`, `LogEventSchema`, `logEvent` | same, `src/log.ts` | same | **no `/confirmer/*` or `/envois-en-attente` template; `sendOutcome` has no `pending`; `notifyKind` has three kinds**: 04-04 and 04-09 add them. The new routes currently log as `other` |
| `BRIEF_LIMITS`, `BRIEF_FIELD_LABELS`, `BriefRefusal`, `validateBrief` | same, `@relay/shared` | same | |
| `countSends(db, userId)` | same, `src/core/credits.ts` | same | |
| `credit_ledger` (0005) and its triggers (0006) | same, `migrations/0005`, `0006` | same | UNIQUE (kind, ref_id); no FK to user |
| `accountWithClaude(prefix, name?)`, `insertContactPair(aId, bId)`, `callTool(token, name, args)`, `sampleBrief(canary?)`, `sha256Hex`, `countRows(table, where?, binds?)` | same, `test/helpers/phase3.ts` | same | `callTool` returns `{ isError, text, structured, raw }`; `text` joins every content item with a newline. `sampleBrief` has the canary in all six fields and the title `Lancement du site {canary}`. Also `test/helpers/phase3-journey.ts` (`person`, `sendBrief`, `buildJourney`), `signin.ts` (`post`, `page`, `h1Of`, `decode`, `freshEmail`), `oauth-flow.ts` (`signInTestUser`, `connectAndGetToken`, `mcpRpc`, `captureConsole`, `BASE`) |
| `normaliseName`, `safeLabel`, `ContactCandidate`, `resolveContacts(db, ownerId, query)` | same, `src/core/resolve-contact.ts` | same | `ContactCandidate { contactId, userId, email, name? }` (name already through `safeLabel`); tiers contact id, e-mail, exact name, word prefix; `MAX_CANDIDATES = 5`; also `candidateLine` |
| `registerFindContactsTool` | same, `src/mcp/tools/find-contacts.ts` | same | |
| `src/mcp/tools/*` tool-surface test | `test/tool-surface.test.ts` | updated | 03-04's wording « send_message is the only tool with readOnlyHint false » was already « only send_message and the spike probe write ». It now lists `markdown_image_probe`, `open_message`, `send_message` as the writers and asserts `open_message.destructiveHint === false` |
| `NotificationKind`, `notificationId`, `notificationStatement`, `dispatchNotification` | same, `src/core/notify.ts` | same | `NotificationKind = message_received \| contact_request \| contact_confirmed`; the statement is conditioned on the message existing; also `readNotification(db, kind, refId)` and `NotificationRef { id, state }` |
| `buildMessageReceivedMail`, `MailMessage.idempotencyKey` | `src/email/notifications.ts`, `src/email/sender.ts` | same | |
| `McpExtra.waitUntil` | `src/mcp/handler.ts` (interface not exported) | same | `McpExtra { props, env, meta, waitUntil }`; `buildMcpServer({ props, env, meta, waitUntil })` passes `waitUntil` to `send_message` only. **No grant id in `McpExtra` yet**: 04-08 adds it |
| next allow-list | `src/auth/next-url.ts` | note | `^/(?:authorize\?\|appareils$\|installer$\|bienvenue$\|contacts$\|messages$\|messages/msg_{22}$\|invitations/{43}$\|contacts/demandes/inv_{22}$)`. **No `/confirmer/<id>` and no `/envois-en-attente`**: 04-07 and 04-09 extend it. A sign-in started from `/confirmer/<id>` currently falls back to `/installer` after sign-in |
| `getRecipientView(db, id, recipientId, now)` | same, `src/core/messages.ts` | note | returns `not_found \| unavailable \| delivered \| accepted \| refused`; **state `read` is reported as `accepted`**; `MessageMeta { id, state, senderEmail, senderName, contactSince, createdAt, acceptedAt, refusedAt, expiresAt, sizeChars, sizeBytes, contentSha256 }` has **no `readAt` and no sender id** (04-10 adds `readAt`; 04-01 reads the sender id with its own recipient-scoped query) |
| `decideMessage`, `readAccepted(db, ring, id)`, `listInbox(db, recipientId, now)` | same | same | `readAccepted` takes a resolved `Keyring` and returns `{ ok, brief, canonical, recomputedSha256, sizeBytes }`; `listInbox` tags are `decide \| accepted \| refused \| unavailable` (read counted as accepted), at most 50 rows per section |
| `UntrustedBlock`, `UntrustedInline`, `markInvisible`, `countInvisible`, `CopyField`, `JumpLinks` | same, `src/ui/components.tsx` | note | `UntrustedBlock({ who: string, parts: { label, text }[] })`: **`who` is required** and sits in `.untrusted-who` (04-07 adds the `author` prop). `UntrustedInline({ text })` |
| `ListRow`, `Tag`, `CommandBlock`, `Details`, `Card`, `Button`, `Alert`, `DefinitionList` | same | same | `ListRow({ title: string, tag?, meta?, action?, headingLevel?: 2 \| 3 })`; `Tag({ variant?: neutral \| attention \| ok, icon?, children })`; `CommandBlock({ label, text, hint? })`; `Button({ variant, href?, type?, external?, download?, name?, value?, disabled?, describedby?, icon? })` |
| `StatusPage` copy override, `renderStatus`, `renderPage`, `Page`, `fmtDay`, `fmtTime`, `fmtInt`, `plural`, `fr` | same, `src/ui/page.tsx` | same | `StatusCustomCopy { heading, body, action?, actionHref?, actionPost?: { path, next? } }`; `renderStatus(status, productName, { shell?, nav?, activeNav?, actionHref?, copy?, httpStatus?, ... })`; **a status page always renders a primary button**, so the decided and 404 pages of the tracer carry one (04-07 gives them none, UI-SPEC); `Page({ title, productName, shell: "app" \| "focus", nav?, activeNav?, children })` titles as `{title} — {productName}`; `fmtDay`/`fmtTime` are Paris time with U+00A0 |
| nav key `messages`, `contacts` | `NavKey = messages \| contacts \| installer \| appareils \| securite \| connexion` | note | closed union: 04-09 adds the pending item |
| `requireUser(c, next)`, `redirect`, `Moment` | `src/pages/contacts.tsx` | same | `requireUser` redirects to `/connexion?next=<encoded>` or `/bienvenue?next=` and may throw (session lookup) |
| `isSameOriginPost`, `readSession` | `src/auth/internal.ts` | same | `readSession` may throw |
| `rewrapKey`, `rewrapPending`, `runVaultMaintenance` | `src/vault/vault.ts`, `src/vault/rewrap.ts` | same | |
| scheduled handler | `src/index.ts` `export default { fetch, scheduled }` | same | `scheduled(_controller, env, ctx)` is the single entry (cron `17 * * * *`, `wrangler.jsonc` `triggers.crons`) and does `ctx.waitUntil(runVaultMaintenance(env))`; 04-06 adds `runEgressMaintenance` to **this** handler |
| migration number | `0007_read_guards.sql` | same | highest existing was 0006 |

Observed facts for later plans:

- `tools/list` for a connected account before this plan: `find_contacts`, `markdown_image_probe`, `measure_text`, `ping`, `send_message`, `whoami`. After this plan: the same six plus `open_message` (seven).
- `message.state` CHECK: `delivered, accepted, refused, read, recalled, expired`. `message.accepted_via` CHECK: `IN ('web')`. `notification.kind` CHECK: `message_received, contact_request, contact_confirmed`. The columns `accepted_at`, `refused_at`, `read_at`, `recalled_at`, `purged_at` exist.
- Refusal texts of `send_message` (unchanged): « Compte inconnu : reconnectez ce Claude. », « Aucun contact confirmé ne correspond à ce destinataire : rien n'a été envoyé. », « Plusieurs contacts correspondent à ce destinataire : rien n'a été envoyé. Candidats : » + lines, « Plus de 5 contacts correspondent … », « Cette clé d'idempotence a déjà servi pour un autre brief : rien n'a été envoyé. », « L'envoi a échoué de notre côté : rien n'a été envoyé. ».
- `open_message` has no output schema and returns exactly one text item: a test asserts it, and two greps gate `structuredContent` and `outputSchema` at 0 in the file.
- The held-send commit batch is `[message (guarded), message_key, credit_ledger, notification, pending UPDATE]`; the notification statement is itself conditioned on the message row, so a closed pending writes no notification.
- A test with `vi.useFakeTimers({ toFake: ["Date"] })` moves the Worker's clock: `read_taint.tainted_until` equals the call time plus `TAINT_TTL_MS`.
- Suite: 707 tests before this plan, 743 after (17 interface tests, 19 tracer tests); `smoke-local.sh` prints SMOKE OK then SMOKE PUBLIC OK.

## Performance

- **Duration:** 11 min
- **Started:** 2026-12-01T08:11:17Z
- **Completed:** 2026-12-01T08:22:50Z
- **Tasks:** 2 (Task 2 as RED then GREEN commits)
- **Files:** 12 (7 created, 5 modified)

## Accomplishments

- Wave 0: 17 typed tests prove each phase-3 seam by its real import path, the two new tables and the indexes, the pinned stylesheet class set (88 classes, `PHASE3_CSS_CLASSES`: phase 4 adds none), and the send seams: prepare writes nothing, a second prepare knows the stored send, a held commit creates the message and confirms the request in one transaction, and a refused, expired, past-validity or foreign request answers `held_send_closed` with no message, key, ledger or notification row.
- `open_message`: not-accepted, uniform not-found (unknown, foreign, own-sent, malformed), then taint, then Vault, then one text block. A D1 proxy that fails the `read_taint` statement makes the tool answer the fixed text with no marker and no canary and leaves the message state untouched.
- Held send: `send_message` of a tainted user writes no message; the payload exists only as ciphertext under `pnd_<id>` (canary `instr` check with a positive control), the same text asked twice is the same request, an untainted user sends exactly as before.
- `/confirmer/:id`: owner-only (another account, a stranger, an unknown and a malformed id share one 404), GET writes nothing (ten GETs leave the rows identical), « Annuler l'envoi » precedes « Confirmer l'envoi » and only the latter is primary, a POST without a same-origin header is a 403, one confirmation creates exactly one message whose hash equals the pending's, a second confirm or a cancel afterwards changes nothing, and a cancel then a confirm sends nothing.

## Task Commits

1. **Task 1: Wave 0 interfaces, prepare/commit split, migration 0007** - `55c5754` (feat)
2. **Task 2: Tracer** - `eac66b4` (test, RED: the whole behaviour list, failing) then `85a5859` (feat, GREEN)

## Deviations from Plan

None of Rules 1 to 3 was needed: nothing was broken, missing for correctness or blocking. Choices inside the plan's freedom, recorded for the next plans:

- The held message insert is conditioned on the pending row's `recipient_id` and `content_sha256` as well as its user, status and expiry. Stricter than the plan text, same result for every legitimate call.
- `cancelPending` also requires `expires_at > now`, so a cancel landing after expiry changes nothing and the page shows « Cette demande a expiré ».
- `egress.ts` also exports `Held`, `PendingRow`, `isPendingId` and `openPending` (open the sealed payload and recompute its canonical hash), and `model-text.ts` also exports `isoUtc`, `clockUtc`, `PENDING_FIRST_LINE` and `UNKNOWN_ACCOUNT_TEXT`: shared by the tool and the page, so no string or check is written twice.
- `prepareSend` does one more read than phase 3 (the stored row under the deterministic id) so that `existing` is known before any write; the receipt of a repeat is unchanged.
- The tracer's decided and 404 pages use the phase-3 status layout, which renders a primary button; 04-07 gives them none (UI-SPEC). The invisible-character notice on the page is a plain paragraph, 04-07 makes it the `Alert warn`.

**Total deviations:** 0 auto-fixed. **Impact:** none on scope.

## Known Stubs

| Where | What | Resolved by |
|-------|------|-------------|
| `src/pages/confirmer.tsx` | `UntrustedBlock` label uses the phase-3 `who` slot with the fixed words « votre Claude » (reads « Écrit par votre Claude, contenu non vérifié ») | 04-07 (`author="self-claude"`, no `.untrusted-who`) |
| `src/read/model-text.ts` | the pending text cites the « Envois en attente » rubrique, which does not exist until 04-09 | 04-09 |
| `src/pages/confirmer.tsx` | no identity-card rows (name, contact since, source sender), no same-sender warning, no `Details`, no account line, redirect target `/confirmer/<id>` instead of the list | 04-07, 04-09 |

Both stubs are in `.planning/WINDOWS.md`. The tracer does not log held sends or the new routes (04-04 owns the log seam), applies none of the caps of decision O2 (04-06, 04-08), sends no `send_pending` e-mail (04-09), reads a single page with no sanitiser (04-02, 04-03) and has no neutralisation counters in the envelope (04-02).

## Authentication Gates

None.

## Threat Flags

None beyond the plan's threat model: the three new routes, the two tables and the held payload are T-04-04, T-04-05, T-04-06, T-04-07 and T-04-08 as registered. T-04-01 (ordering) and T-04-02 (uniform not-found) are proven by the fail-closed and uniform-error tests.

## Next Phase Readiness

Ready for 04-02 (sanitiser wired into `open_message`). Open point for 04-10: `getRecipientView` needs `readAt`. Open point for 04-07: `next-url.ts` allow-list for `/confirmer/<id>`.

## Self-Check: PASSED
