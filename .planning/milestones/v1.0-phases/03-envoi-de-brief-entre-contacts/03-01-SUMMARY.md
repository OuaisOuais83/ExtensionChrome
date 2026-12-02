---
phase: 03-envoi-de-brief-entre-contacts
plan: 01
subsystem: messaging
tags: [mcp, send_message, vault, aes-gcm, envelope-encryption, d1, hono-jsx, webcrypto, sha-256]

requires:
  - phase: 02-compte-et-connecteur
    provides: readSession, isSameOriginPost, resolveAccount, page shell and components, sign-in and connector test helpers, migrations 0002 and 0003
provides:
  - "Interface reconciliation table of the phase-2 seams (below, read first by every later phase-3 plan)"
  - "send_message MCP tool and sendMessage use case: active-contact resolution, deterministic message id, one atomic D1 batch, receipt"
  - "Vault (WebCrypto only): per-message AES-256-GCM key wrapped under a versioned keyring, bound to the message id by AAD"
  - "Migration 0004: contact_invitation, contact, message, message_key, notification"
  - "Shared canonical brief serialisation (canon_v 1) and digest"
  - "GET /messages/:id (metadata-only decision, hash-verified reading page), POST /messages/:id/accepter and /refuser"
affects: [03-02, 03-03, 03-04, 03-05, 03-06, 03-07, 03-08, 03-09, 03-10, phase-4-reading, phase-5-sender-page]

actuals:
  tokens: 16000
  tasks: 2
  commits: 3
plan_head_before: a8d9152631e6a702b2c5fd6b44741a57847096cb
plan_head_after: dc7ce149ce1e6d9489774c53c526b14b34c8970e
commits: 3

tech-stack:
  added: []
  patterns:
    - "MCP tool as thin adapter over a core use case (src/core/send-message.ts)"
    - "Vault is the only module calling subtle.encrypt/decrypt on content (grep gate)"
    - "Wrap row written only next to the ciphertext it opens (ciphertext equality in the INSERT ... SELECT), never mixed across calls"
    - "Refusals of a write tool are isError without structuredContent; no internal error text is echoed"
    - "Recipient id inside the SQL WHERE: sender, stranger and unknown id share one 404"

key-files:
  created:
    - apps/server/migrations/0004_contacts_messages.sql
    - packages/shared/src/brief.ts
    - apps/server/src/vault/vault.ts
    - apps/server/src/core/send-message.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/pages/message.tsx
    - apps/server/test/phase2-interfaces.test.ts
    - apps/server/test/send-tracer.test.ts
  modified:
    - packages/shared/src/index.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/app.ts
    - apps/server/vitest.config.ts
    - apps/server/.dev.vars.example
    - apps/server/worker-configuration.d.ts

key-decisions:
  - "The wrap INSERT is conditioned on the stored ciphertext equalling this call's ciphertext (stronger than the plan's EXISTS on the message row): after a key rotation a duplicate send can never attach a foreign data-key wrap to the first call's ciphertext"
  - "sendMessage also returns reason idempotency_conflict when a model-supplied key collides with another message (the row by id is missing or its hash differs); 03-03 owns the full rule"
  - "Every unexpected failure of the tool handler is answered with a fixed isError text, never the error"
  - "Tracer pages reuse existing CSS classes only (form-page, input, account-email); no stylesheet change, 03-08 designs the final components"

requirements-completed: [SEND-01, RECV-02, RECV-06, SEC-01]

coverage:
  - id: D1
    description: "Wave-0 reconciliation: every phase-2 interface phase 3 calls is proven to exist by a typed running test, drift recorded once"
    verification:
      - kind: unit
        ref: "apps/server/test/phase2-interfaces.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "send_message stores a brief only as ciphertext under a per-message key wrapped by the keyring and answers a receipt (id, size, SHA-256)"
    requirement: SEND-01
    verification:
      - kind: integration
        ref: "apps/server/test/send-tracer.test.ts#stores only ciphertext: the canary is in no column"
        status: pass
      - kind: integration
        ref: "apps/server/test/send-tracer.test.ts#answers a receipt carrying the id, the size and the SHA-256"
        status: pass
    human_judgment: false
  - id: D3
    description: "The recipient sees metadata only before the decision; accept is a same-origin POST; the accepted page shows the canonical text whose SHA-256 equals the receipt"
    requirement: RECV-02
    verification:
      - kind: integration
        ref: "apps/server/test/send-tracer.test.ts#shows the recipient metadata only before the decision"
        status: pass
      - kind: integration
        ref: "apps/server/test/send-tracer.test.ts#shows the canonical text whose SHA-256 equals the receipt's"
        status: pass
    human_judgment: false
  - id: D4
    description: "A broken or missing keyring makes sending fail closed with nothing written"
    requirement: SEC-01
    verification:
      - kind: integration
        ref: "apps/server/test/send-tracer.test.ts#fails closed: an error answer and no row"
        status: pass
    human_judgment: false
  - id: D5
    description: "Look and wording of the tracer decision and reading pages (final components arrive in 03-08)"
    verification: []
    human_judgment: true
    rationale: "Visual quality of an intentionally minimal page cannot be asserted by a test; the post-build design review of 03-10 covers it"

duration: 8min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 01: Wave-0 reconciliation and send_message tracer Summary

**A connected Claude's `send_message` seals the brief with a fresh AES-256-GCM key wrapped under a versioned keyring, stores only ciphertext in one atomic D1 batch, and the recipient accepts on a metadata-only web page, then reads the canonical Markdown whose SHA-256 equals the sender's receipt.**

## Interface reconciliation

Read this table first: the later phase-3 plans use the **actual** names and paths. All interfaces exist; no phase-2 behaviour had to be re-implemented, and the only drift is the home of the named sign-in helper.

| Planned name | Actual path | Status | Note |
|---|---|---|---|
| `readSession(env, request)` | `apps/server/src/auth/internal.ts` | same | `Promise<SessionUser \| null>`; may throw (D1 or Better Auth failure), pages that must survive wrap it in try/catch |
| `SessionUser` | `src/auth/internal.ts` | same | `{ id, name, email, emailVerified }`; `name` is `""` when unset |
| `isSameOriginPost(request, env)` | `src/auth/internal.ts` | same | `Sec-Fetch-Site` decides when present, else `Origin` must equal the `PUBLIC_BASE_URL` origin; neither header means refused |
| `callAuth`, `forwardSetCookies` | `src/auth/internal.ts` | same | not used by phase 3 |
| `safeNext(value, fallback)`, `DEFAULT_NEXT` | `src/auth/next-url.ts` | same | allow-list `^/(?:authorize\?\|appareils$\|installer$\|bienvenue$)`; `/messages/...` is **not** allowed yet (03-05 extends it); `DEFAULT_NEXT = "/installer"` |
| `selectSender(env)`, `EmailSender`, `MailMessage` | `src/email/sender.ts` | same | `MailMessage { to, subject, text, html }`; `EmailSender { transport: "resend" \| "dev-mailbox" \| "test"; send(message) }`; also `buildSignInMail`, `mailerFor`, `trackedMailer` |
| `testOutbox()` | `src/email/sender.ts` | same | `MailMessage[]` stored on `globalThis[Symbol.for("relay.test-outbox")]`, shared by Worker and test |
| `resolveAccount(db, userId)` | `src/auth/account.ts` | same | `Promise<{ userId, name, email } \| null>` (type `ResolvedAccount`) |
| `AccountPropsSchema`, `AccountProps` | `src/auth/account.ts` | same | strict `{ userId, authorizedAt }`; also `GrantMetadataSchema` |
| `renderPage(node, init)` | `src/ui/page.tsx` | same | `init { status?, headers?, csp?: "page" \| "authorize", retryAfter? }` |
| `renderStatus(status, productName, init)` | `src/ui/page.tsx` | same | status `400 \| 403 \| 404 \| 429 \| 500`; `init { shell?, nav?, actionHref?, copy?, retryAfter?, csp? }` |
| `Page`, `StatusPage`, `fr`, `NAV_ITEMS` | `src/ui/page.tsx` | same | `Page { title, productName, shell: "app" \| "focus", nav?: { signedIn }, activeNav?, children }`; `NAV_ITEMS` keys: installer, appareils, securite, connexion, deconnexion (no messages/contacts entry: 03-08 adds it); `NavKey` is a closed union |
| `Card`, `Button`, `Alert`, `DefinitionList`, `Tag` | `src/ui/components.tsx` | same | `Button { variant, href?, type?, external?, name?, value?, formnovalidate? }`; `DefinitionList { items: { term, detail: Child }[], figures? }` |
| `ListRow` | `src/ui/components.tsx` | same (02-07) | props `{ title: string, tag?: Child, meta?: Child, action?: Child }`, renders `<li class="row card">` (must sit in `ul.rows`), title is an `h2.row-title` (the UI-SPEC of phase 3 says h3: 03-08 decides) |
| `CommandBlock` | `src/ui/components.tsx` | same (02-05) | props `{ label: string, text: string }`, `code.cmd` with `tabindex 0` and the fixed selection hint |
| `Details`, `Steps`, `Figure` | `src/ui/components.tsx` | same | `Details { summary, children }` |
| `checkGrantActive(db, userId, grantId)` | `src/oauth/grants.ts` | same | `Promise<"active" \| "revoked" \| "unknown">` |
| `signInTestUser(email?, name?)` | `apps/server/test/helpers/oauth-flow.ts` | **moved** | plan assumed `signin.ts` was possible; it lives in `oauth-flow.ts` with `TEST_EMAIL`, `TEST_NAME`, `testIp()`. Signature `(email = TEST_EMAIL, name = TEST_NAME): Promise<string>` (session cookie string); creates a **named** account, skips `/bienvenue` when already named |
| `signIn(email?, next?)` | `test/helpers/signin.ts` | same | `{ email, cookie, response }`, account **without** a display name |
| `connectAndGetToken({ redirectUri?, email? })` | `test/helpers/oauth-flow.ts` | same | returns `ConnectedSession { clientId, redirectUri, code, verifier, accessToken, refreshToken }`; internally `signInTestUser(email)` so a new account is named « Canary Test » unless it was signed in with a name first |
| `post`, `page`, `decode`, `freshIp`, `freshEmail`, `h1Of`, `codeSentTo`, `cookieJar` | `test/helpers/signin.ts` | same | `post(path, fields, { ip?, headers?, withOrigin? (default true: Origin BASE), cookie? })` with `redirect: "manual"`; `page(path, cookie?)` returns `{ response, html, text }` |
| `mcpRpc(token, body, { protocolVersion?, headers? })`, `captureConsole()`, `BASE` | `test/helpers/oauth-flow.ts` | same | `mcpRpc` decodes the event stream, returns `{ status, headers, body }`; `BASE = "http://localhost:8787"` |
| `McpExtra` | `src/mcp/handler.ts` (not exported) | same | `{ props: AccountProps; env: Env; meta: RequestMeta }`, carried as `authInfo.extra.relay`; `buildMcpServer({ props, env, meta })` in `src/mcp/server.ts` passes `props` and the whole `env` to each `registerXTool` |
| `"user"` table, `connector_grant` | `migrations/0002_auth.sql`, `0003_connector_grant.sql` | same | `"user"` columns `id, name, email, emailVerified` (camelCase, no STRICT); `connector_grant(grant_id, user_id, created_at, last_seen_at, revoked_at)` STRICT |

Observed facts for later plans:

- `tools/list` before this plan: `ping`, `whoami`, `markdown_image_probe`, `measure_text`. After this plan: the same four plus `send_message` (03-04 adds `find_contacts` and the surface allow-list; the allow-list test must start from these five).
- `smoke-local.sh` **does** append keys missing from `.dev.vars` by copying them from `.dev.vars.example` (so an old `.dev.vars` gains `VAULT_KEYRING` on the next run). The script now runs two modes, printing `SMOKE OK` then `SMOKE PUBLIC OK`: the plan's « last line is SMOKE OK » reads « SMOKE OK is printed, run ends with SMOKE PUBLIC OK ».
- The log seam (`src/log.ts` `ROUTE_TEMPLATES`) has no `/messages` entries yet: the new routes currently log as route `other`, no path, no id (03-02 adds the templates).
- A test can mutate `env.VAULT_KEYRING` from `cloudflare:workers` and the Worker under `SELF.fetch` sees it (used by the fail-closed test); `keyringFromEnv` is memoised by the raw string so this is safe.

## Performance

- **Duration:** ~8 min
- **Started:** 2026-11-30T15:46:00Z
- **Completed:** 2026-11-30T15:54:00Z
- **Tasks:** 2 (Task 2 in RED then GREEN commits)
- **Files modified:** 14

## Accomplishments

- Wave 0: 8 typed tests prove each phase-2 seam by its real import path and runtime behaviour; the keyring is declared as a test binding, a dev-only example line and a generated `Env` type, never in `wrangler.jsonc`.
- Vault with a versioned keyring: fail-closed parsing that never echoes the secret, AAD binding of ciphertext and wrap to the message id (wrap swap and cross-id open both fail), 60-byte kms wrap, data key zeroed after use, 1 MB ciphertext backstop.
- `send_message`: write annotations (`destructiveHint: true`), receipt with id, size, SHA-256 of the canonical Markdown, deterministic message id (sender + recipient + content + UTC day) so a regenerated key cannot create a second send; the canary appears in no column and no BLOB (positive control included).
- `/messages/:id`: session-gated (redirect to `/connexion?next=...`), uniform 404 for sender, stranger, unknown and malformed ids, metadata-only decision page, same-origin conditional UPDATE, reading page showing the canonical text in a read-only textarea after a SHA-256 check made before any rendering; ten GETs leave the row unchanged.
- Suite 352 passed (332 before + 8 + 12), typecheck and Biome clean, migration 0004 applies locally, smoke OK in both modes.

## Task Commits

1. **Task 1: Wave 0 reconciliation and keyring declaration** - `afbae90` (test)
2. **Task 2 RED: tracer contract** - `d3858af` (test)
3. **Task 2 GREEN: tracer implementation** - `dc7ce14` (feat)

**Plan metadata:** committed after this summary (docs: complete plan).

## Files Created/Modified

- `apps/server/migrations/0004_contacts_messages.sql` - five STRICT tables, epoch ms, prefixed ids, no content column
- `packages/shared/src/brief.ts` - `Brief`, `CANON_VERSION`, `normaliseNewlines`, `canonicalBriefMarkdown`, `briefDigest` (erasable TS)
- `apps/server/src/vault/vault.ts` - `KeyringSchema`, `parseKeyring`, `keyringFromEnv`, `seal`, `open`
- `apps/server/src/core/send-message.ts` - `sendMessage`, `MESSAGE_TTL_MS`, `Receipt`, `SendResult`
- `apps/server/src/mcp/tools/send-message.ts` - `registerSendMessageTool`
- `apps/server/src/pages/message.tsx` - `messageGet`, `messageAcceptPost`, `messageRefusePost`
- `apps/server/test/phase2-interfaces.test.ts`, `apps/server/test/send-tracer.test.ts` - Wave-0 proof and tracer contract
- `apps/server/vitest.config.ts`, `.dev.vars.example`, `worker-configuration.d.ts` - keyring declaration (local gitignored `.dev.vars` also gained the dev line, not committed)

## Decisions Made

- Wrap rows are inserted only when the stored ciphertext equals the ciphertext of this call (ciphertext BLOB equality inside the `INSERT ... SELECT`). The plan's `EXISTS (message row)` would, after a keyring rotation, let a duplicate send add a second wrap (new data key) next to the first call's ciphertext; equality makes a foreign wrap impossible.
- An extra result `idempotency_conflict` (model-supplied key already taken by another message) is answered with a fixed isError text instead of crashing on the missing row; 03-03 owns the real conflict rule and its tests.
- Handler failures are never echoed: fixed French isError texts for keyring problems, internal errors, unknown account and unknown recipient.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Wrap insert bound to this call's ciphertext**
- **Found during:** Task 2 (use case design, threat T-03-07)
- **Issue:** Conditioning the wrap on « message row exists » lets a duplicate send under a rotated keyring attach a wrap of a different data key to the first call's ciphertext (unreadable or mismatched).
- **Fix:** `WHERE EXISTS (SELECT 1 FROM message WHERE id = ?1 AND ciphertext = ?6)`.
- **Files modified:** apps/server/src/core/send-message.ts
- **Verification:** tracer tests green; duplicate path covered further by 03-03.
- **Committed in:** dc7ce14

**2. [Rule 1 - Bug] Idempotency-key collision would have crashed the duplicate path**
- **Found during:** Task 2
- **Issue:** with a model key already used by another message, `INSERT OR IGNORE` inserts nothing and the row by id does not exist.
- **Fix:** `SendResult` gains `reason: "idempotency_conflict"`, mapped to a fixed refusal text.
- **Files modified:** apps/server/src/core/send-message.ts, apps/server/src/mcp/tools/send-message.ts
- **Committed in:** dc7ce14

**3. [Rule 3 - Blocking] TextDecoder option required by the installed types**
- **Found during:** Task 2 typecheck
- **Issue:** `new TextDecoder("utf-8", { fatal: true })` fails TS2741 (`ignoreBOM` required).
- **Fix:** `{ fatal: true, ignoreBOM: false }`.
- **Files modified:** apps/server/src/vault/vault.ts
- **Committed in:** dc7ce14

---

**Total deviations:** 3 auto-fixed (1 missing critical, 1 bug, 1 blocking)
**Impact on plan:** all within the plan's files and intent; no scope creep. The plan's smoke criterion wording (« last line SMOKE OK ») predates the phase-2 public mode and was read as « SMOKE OK printed, run ends SMOKE PUBLIC OK ».

## Issues Encountered

None. The commit guard flagged the session branch as protected (known false positive recorded in STATE.md); commits were made on it as instructed, no config or ref changed.

## Known Stubs

None that block the goal. The tracer pages are deliberately minimal and 03-08 completes them (no `Untrusted` box, no download, no fingerprint comparison, no « Retour aux messages » link, no `?msg=` flashes, no invisible-character markers). The textarea reuses the generic `.input` class. No placeholder data flows to the UI.

## Threat Flags

None: the new surface (`/messages/:id` routes, `send_message`, Vault, migration 0004) is exactly the one in the plan's threat model (T-03-01 to T-03-08, all mitigated and tested: canary-free columns with positive control, uniform 404, same-origin 403, ten-GET snapshot, keyring never a var and never echoed, active-contact-only resolution, AAD swap tests, fail-closed keyring).

## User Setup Required

None - no external service configuration required. (Production `VAULT_KEYRING` is generated at deploy time by plan 03-09.)

## Next Phase Readiness

- 03-02 (log seam) can add `/messages/:id`, `/messages/:id/accepter`, `/messages/:id/refuser` to `ROUTE_TEMPLATES` and wrap the new code under the console guard.
- 03-03 builds on `sendMessage` (validation, full receipt, idempotency conflict on hash, ledger statement in the same batch).
- Open point for 03-05: `safeNext` must allow `/messages/msg_...` before the sign-in return path works end to end.

## Self-Check: PASSED

- Files: migration 0004, brief.ts, vault.ts, send-message (core and tool), message.tsx, both test files verified present.
- Commits `afbae90`, `d3858af`, `dc7ce14` verified ancestors of HEAD.
- Acceptance criteria re-run: all grep gates pass (STRICT 5, relay/content/v1 1, relay/wrap/v1 1, decrypt calls only in vault.ts, no PREVIEW_CHARS, keyring absent from wrangler.jsonc, `.dev.vars` untracked).

---
*Phase: 03-envoi-de-brief-entre-contacts*
*Completed: 2026-11-30*
