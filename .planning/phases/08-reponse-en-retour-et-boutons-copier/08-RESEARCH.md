# Phase 8: Réponse en retour et boutons Copier — Research

**Researched:** 2026-12-02 (light research per the roadmap flag: thread model without a new injection surface, Clipboard API, no-JavaScript fallback)
**Domain:** MCP egress tool on the existing send pipeline; D1 schema extension; progressive-enhancement browser script under a per-response CSP
**Confidence:** HIGH for the codebase seams (read at `c08f375`), MEDIUM for browser Clipboard behaviour (training knowledge, MDN-level facts, no live check in this session)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
D1-D5 of `08-CONTEXT.md` (reply = egress send through `registerRelayTool`, gate and caps, recipient resolved server-side from a message reference; held under taint and released only on `/confirmer/:id`; thread link without copying the parent, metadata only before acceptance, envelope after; one same-origin copy script with live region, `script-src 'self'` only where a copy field exists, route-by-route proof; French, phase-7 design system, magic phrase unchanged). Derived C1-C14 are binding for the plans.

### Claude's Discretion
Wording inside the UI-SPEC tables, CSS within phase-7 tokens, test file names.

### Deferred Ideas (OUT OF SCOPE)
Six-field reply, reply-all, forward, quote, per-kind notification wording, cross-contact conversation view, copy buttons on `hopbrief.com`.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| REPLY-01 | Reply from Claude to the sender of a brief, same thread, same protections (metadata before acceptance, envelope at reading, taint and web confirmation, caps) | « Architecture Patterns » 1-6, « Common Pitfalls » 1-8, « Validation Architecture » |
| COPY-01 | Copy buttons via a minimal same-origin script, `script-src 'self'` only on copy pages, no-JS field still usable | « Architecture Patterns » 7-8, « Clipboard API facts », Pitfalls 9-12 |
</phase_requirements>

## Summary

Nothing new is needed from npm: the phase is built entirely on seams that already exist. The send pipeline is split (`prepareSend` writes nothing, `commitSend` writes one D1 batch whose message insert is conditioned on both contact rows being active, on the waiting cap and, for a held send, on the open `pending_send` row). The egress gate is centralised in `registerRelayTool` (`runEgress`): a tool declared `egress` must provide `prepare / replay / held / commit`, so a reply tool that reuses these steps inherits the taint hold, the held-send caps and `admitAndCommit` without new policy code. `holdSend` already computes `sameSender` (« the reply shape ») and `/confirmer/:id` already shows a warning for it: phase 4 anticipated replies as ordinary sends to the person whose message was read.

The only structural change is the **content model**: today every sealed payload is the six brief fields (`{ v: 1, title, ... }`) and every reader (`readAccepted`, `openPending`, `getPendingView`, the three text sections of `/messages/:id`, `/envois/:id`, `/confirmer/:id`, `open_message`) assumes a `Brief`. A reply adds a second content kind with its own canonical form (v2) that embeds the parent id, so that the digest, the deterministic id, the dedupe index and `sameSend` keep working unchanged. Readers switch on a small discriminated union `MessageContent` exported by `packages/shared`.

The thread is two nullable columns on `message` (`reply_to_id`, `thread_id` = root) and one on `pending_send` (`reply_to_id`). Every surface that shows thread information shows ids, dates and verified e-mails only; the parent's content is never read to build a reply (C3: the parent id is the only parent datum in the reply).

COPY-01 follows the `/notifications` precedent (D81): a single file served from `/assets/`, deferred, no inline code, no text in the script, tested in Node with `node:vm`. The new idea is that the policy follows the content: `renderPage` already receives the full HTML string; it switches to `CSP_COPY` and appends the script tag exactly when the HTML contains a copy button element, which makes « script-src only where a copy field exists » true by construction and trivially testable route by route.

**Primary recommendation:** one new egress tool `reply_to_message` on a generalised send core (`MessageContent` union, canonical v2), a `prepareReply` use case that resolves the recipient from the parent row, a reply variant of `/confirmer/:id`, thread lines on the six surfaces, then the copy script with content-driven CSP.

## Standard Stack

No new dependency. Existing pinned versions (apps/server/package.json): `@modelcontextprotocol/server` 2.4.0, `hono` 4.13.23, `zod` 4.6.7, `vitest` 5.1.2 with `@cloudflare/vitest-plugin` 1.9.2, `wrangler` 4.168.0. The browser script is plain ES2019 in an IIFE like `activer.js`, with no build step; because the `wrangler.jsonc` module rules list the two push scripts by exact path and `wrangler.jsonc` is not edited in this phase, its source is a string constant in `src/ui/copier-script.ts` (Pitfall 12).

**Package-legitimacy gate:** not applicable (no install).

## Architecture Patterns

### 1. Content model (packages/shared)

```ts
// packages/shared/src/reply.ts (new)
export const REPLY_LIMITS = { text: { min: 1, max: 8000 } } as const;
export const REPLY_CANON_VERSION = 2;
export interface ReplyContent { replyTo: string; text: string }        // replyTo = msg_ id
export function validateReply(text: string):
  { ok: true; text: string } | { ok: false; reason: BriefRefusal["reason"] };
export function canonicalReplyMarkdown(c: ReplyContent): string;       // "# Réponse au message <id>\n\n<text>\n"
export type MessageContent =
  | { kind: "brief"; brief: Brief }
  | { kind: "reply"; reply: ReplyContent };
export function canonicalContent(c: MessageContent): string;
export function canonVersionOf(c: MessageContent): 1 | 2;
export function sealedPayloadOf(c: MessageContent): string;            // JSON {v:1,...brief} | {v:2,replyTo,text}
```
`validateReply` reuses the private helpers of `brief.ts` (`normaliseNewlines`, control-character rule, well-formedness, code-point length): export them from `brief.ts` (`hasControlCharacter`, `codePointLength`) rather than copying them. `canonicalBriefMarkdown` and `CANON_VERSION = 1` stay byte-identical (every stored hash stays valid).

### 2. Send core generalisation (src/core/send-message.ts)

- `PreparedSend` gains `content: MessageContent` and `replyTo: { parentId: string; threadId: string } | null`; `brief` is kept as an optional convenience only if the reconciliation shows too many call sites, otherwise replaced (planner: replace, and fix call sites; the type checker lists them).
- Factor the part of `prepareSend` after recipient resolution into `prepareResolved(deps, recipient, content, idempotencyKey, replyTo)`; `prepareSend` (briefs) and `prepareReply` (replies) both call it. Generation-0 ids of briefs are unchanged byte for byte (the auto key formula is untouched; the digest of a reply differs by construction).
- `commitSend` seals `sealedPayloadOf(content)` under the message id, writes `canon_v = canonVersionOf(content)`, and for a reply also writes `reply_to_id`, `thread_id` and adds to the INSERT's WHERE: `EXISTS (SELECT 1 FROM message WHERE id = ?parent AND recipient_id = ?2 AND sender_id = ?3 AND state IN ('accepted','read') AND expires_at > ?10 AND ciphertext IS NOT NULL)` (the parent is still a message the replier received from the recipient, still open). A refusal by that condition maps to the uniform reply refusal (C5), never to a cap.
- `StoredMessage` / `sameSend` need no change (C3: the digest already covers the parent).

### 3. prepareReply (src/core/reply.ts, new)

```
prepareReply(deps, { parentId, text, idempotencyKey? })
  1. validateReply(text)                         → invalid (field « réponse », reason)
  2. MESSAGE_ID_PATTERN.test(parentId)           → unavailable
  3. SELECT parent WHERE id=?1 AND recipient_id=?caller          (recipient in WHERE: no oracle)
       state delivered (open, valid)             → not_accepted  (own inbox state, actionable)
       not accepted/read, recalled, refused, expired, purged, absent → unavailable
  4. SELECT contact WHERE owner_id=?caller AND contact_user_id=parent.sender_id AND status='active'
     AND EXISTS reverse row active               → else unavailable (block/delete indistinguishable)
  5. recipient: ContactCandidate { contactId, userId, email, name: safeLabel(user.name) }
  6. prepareResolved(..., { kind:"reply", reply:{ replyTo: parentId, text } },
                     replyTo { parentId, threadId: parent.thread_id ?? parent.id })
```
Refusal enum: `invalid | not_accepted | unavailable | conflict`.

### 4. Hold and confirm

- `holdSend` seals `sealedPayloadOf(prepared.content)` and stores `reply_to_id`; `findOpenIdentical` is unchanged (digest covers the parent). `listOpenPendings` gains `kind: "reply"` (row has `reply_to_id`), no payload column selected for it (like a contact request).
- `openPending` parses `{v:1}` or `{v:2}` (`z.discriminatedUnion("v", ...)` over strict objects); for v2 it also checks `replyTo === row.reply_to_id` (fail closed).
- `getPendingView` returns `kind: "pending"` with `content: MessageContent` and, for a reply, `reply: { parentId, parentReceivedAt, parentSenderEmail }` read by a LEFT JOIN on the parent with `recipient_id = p.user_id` (metadata only).
- `confirmerSendPost` for a reply calls `prepareReply(deps, { parentId: view.reply.parentId, text, idempotencyKey })`, compares the digest with `view.sha256`, then `admitAndCommit(..., { heldSend })` exactly like a contact request. A refusal `unavailable` → `markRecipientInvalid` + the « ne peut plus partir » page variant for a reply.

### 5. Readers

- `readAccepted` selects `canon_v, reply_to_id` with the ciphertext, parses the union, checks `replyTo === reply_to_id` for v2, returns `{ ok, content, canonical, recomputedSha256, sizeBytes }`. Callers: `/messages/:id` (decision page has no content), reading page parts, `original.md`, `/envois/:id` TextSection, `open_message`.
- `contentParts(content, labels)` (server helper in `src/read/` or `src/ui/`): brief → six labelled parts (unchanged), reply → one part « Réponse ».
- `open_message`: for a reply, `buildEnvelope` gets `title: null` (no « Titre : » line), and one extra header line authored by the server before the opening marker: « Ce message est une réponse à votre message <parentId>, envoyé le <ISO>. » (parent date read with `sender_id = caller` in the WHERE; « message d'origine indisponible » when absent). `bodyOf(canonical)` already drops the `# ...` line.
- `list_inbox` / `list_sent` row sentence (C9); `listInbox` (web) and `listSent` rows gain `replyTo` and `parentCreatedAt` (LEFT JOIN with the viewer in the join condition).

### 6. Thread listing (src/core/thread.ts, new)

```sql
SELECT m.id, m.sender_id = ?2 AS mine, m.created_at, m.state, m.expires_at, m.reply_to_id,
       CASE WHEN m.sender_id = ?2 THEN r.email ELSE s.email END AS other_email
  FROM message m JOIN "user" s ON s.id = m.sender_id JOIN "user" r ON r.id = m.recipient_id
 WHERE (m.id = ?1 OR m.thread_id = ?1) AND (m.sender_id = ?2 OR m.recipient_id = ?2)
 ORDER BY m.created_at, m.id LIMIT 50
```
State through `effectiveState`; links: a message I received → `/messages/<id>`, one I sent → `/envois/<id>`. No payload column, no name.

### 7. Copy script (public/assets/copier.js)

```
IIFE; if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") return;
for each button[data-copier]: target = document.getElementById(button.dataset.copier)
  reveal: button.hidden = false
  click: text = target.tagName === "TEXTAREA" ? target.value : target.textContent
         writeText(text).then(ok, fail)
  ok:   swap [data-etat=repos]/[data-etat=fait] spans (hidden), status.textContent = button.dataset.copierOk,
        restore after 2000 ms
  fail: select the target (textarea.select() or Range over the code element),
        status.textContent = button.dataset.copierEchec
status = document.getElementById(button.dataset.copierStatut)   // role=status aria-live=polite, server-rendered, empty
```
Rules (tested on the source like `activer.js`): no string literal shown to the user, no `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`/`eval`/`Function`, no `execCommand`, no network call, no storage, finds elements by id and data attributes only.

### 8. Content-driven CSP (src/ui/page.tsx)

```ts
export const CSP_COPY = `${CSP_PAGE}; script-src 'self'`;
export const COPY_SCRIPT_TAG = '<script src="/assets/copier.js" defer=""></script>';
const COPY_BUTTON = /<button\b[^>]*\sdata-copier="/;
renderPage(node, init): html = ...; copy = COPY_BUTTON.test(html)
  if (copy && init.csp && init.csp !== "page") throw new Error("copy_with_other_csp");
  if (copy) html = html.replace("</body>", `${COPY_SCRIPT_TAG}</body>`)   // exactly once
  headers CSP = copy ? CSP_COPY : policyOf(init.csp)
```
Third-party text cannot forge the marker: hono/jsx escapes `<` and `"` in text and attribute values, so `<button ... data-copier="` only appears when a component rendered it.

### Anti-Patterns to Avoid
- Adding `in_reply_to` to `send_message` (two recipient sources, golden change on an existing tool).
- Reading or quoting the parent's text to build a reply or a thread line.
- A thread sentence for Claude that contains a title, a display name or anything sender-chosen.
- Rendering the copy button visible without JavaScript, or generating it from the script (the script would then hold text).
- A per-route `csp: "copy"` flag (a route can forget it; C12 removes the choice).
- `document.execCommand("copy")` (deprecated) or a hidden off-screen textarea trick.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Egress gate for the reply | A second taint check in the reply tool | `registerRelayTool` effect `egress` | One gate (T-04-24); a tool without the four steps does not compile |
| Caps | Reply-specific counters | `admitAndCommit`, `holdSend` caps | C7 |
| Recipient resolution | A name/e-mail search | Parent row + contact rows by user id | D1 |
| Idempotency | Reply dedupe table | Deterministic id over the v2 digest | C3 |
| Clipboard fallback | `execCommand`, hidden textarea | Select the visible field + sentence | Deprecated API, a11y |

## Common Pitfalls

1. **Taint source and `sameSender`.** `holdSend` computes `sameSender` from `read_taint.source_sender_id`; after reading a message of Léa then one of Marc, a reply to Léa is held with `sameSender` false. The reply page variant must not depend on `sameSender`: it states the reply facts from `reply_to_id`, and keeps the generic « Après la lecture d'un message de » fact.
2. **Waiting cap blocks a reply.** `waitingPerRecipient` counts the replier's messages to the recipient still `delivered`: a reply is refused with the cap text when the original sender has not accepted earlier replies. Expected; the text names the cap (`limite_en_attente_destinataire`).
3. **Pending dedupe across parents.** Handled by C3 (digest includes the parent); a test proves two identical texts to two parents give two held requests.
4. **Recall race with the parent.** A parent accepted but unread can be recalled while a reply is prepared; the commit condition on the parent (pattern 2) makes the reply fail as `unavailable`; a parent already `read` cannot be recalled (phase-5 P7).
5. **Reply to one's own message.** `recipient_id = caller` in the parent query excludes it; `CHECK (sender_id <> recipient_id)` stays.
6. **Envelope title.** `buildEnvelope` prints « Titre : » on page 1; a reply must not print « Titre : Réponse au message … » (it would put server text inside the third-party frame). `title: string | null`.
7. **Golden and closed-surface tests.** `tool-surface.test.ts` pins names, the egress list (`[["send_message","egress"]]`), `FORBIDDEN_NAME` (no accept/approve/confirm... in names: `reply_to_message` passes), and the invitations golden: BOTH golden files gain the same new entry.
8. **Server-authored text rules** (`assertServerAuthoredText`): no `#*\``, no imperative (« veuillez », « vous devez »), no tool name, no « permission/consentement », plain URLs from the allow-list (`/confirmer/<32 hex>` already allowed). « Ouvrir dans le navigateur pour confirmer : <URL> » complies.
9. **`hidden` attribute rule of the page sweep.** `ui-pages.test.ts` forbids `hidden` outside `/notifications`; copy pages must be declared `copy: true` in the sweep so the rule allows the hidden button and the status element.
10. **Clipboard needs a secure context and a user gesture.** `writeText` exists only on HTTPS (and `localhost`); call it directly in the click handler; on Safari a promise rejected for focus reasons falls back to selection.
11. **Status element must exist before it changes.** Live regions created at the time of the announcement are often not read; the server renders the empty `role="status"` element at load.
12. **Bundling a new JS file without touching `wrangler.jsonc`.** VERIFIED at planning time: the `Text` module rule of `wrangler.jsonc` lists `**/public/assets/push/sw.js` and `**/public/assets/push/activer.js` by exact path, so `import x from "../public/assets/copier.js"` would need a rule change, which this phase forbids (production safety). Resolution (decision C15 of the UI-SPEC/plans): the script source lives in `src/ui/copier-script.ts` as one exported `String.raw` template constant `COPIER_SCRIPT` (plain ES2019, no `${`), served by `static-assets.ts` at `/assets/copier.js` with the `SCRIPT` headers; `test/static-assets.test.ts` compares the served bytes with the constant instead of a `public/` file; `scripts/copier-script.test.ts` (node --test, type stripping) imports the constant and runs it in `node:vm`. `SITE_SHARED_PATHS` must exclude `/assets/copier.js` (the apex has no copy field).

## Clipboard API facts (MEDIUM confidence)

- `navigator.clipboard.writeText(text)`: Chrome 66+, Edge 79+, Firefox 63+, Safari 13.1+, iOS Safari 13.4+; secure contexts only; requires the document focused and (Firefox, Safari) a transient user activation. Returns a promise; rejection reasons are not standardised.
- No Permissions-Policy header is set by the service (verified: none in `src`), so `clipboard-write` is allowed for the top-level document.
- `script-src 'self'` is sufficient for a same-origin deferred file; no `connect-src` needed (no network).
- A `textarea[readonly]` keeps its value selectable; `HTMLTextAreaElement.select()` and `Selection.selectAllChildren(code)` work without the clipboard permission.

## Runtime State Inventory

| Category | Items Found | Action Required |
|----------|-------------|-----------------|
| Stored data | Existing `message` rows (canon_v 1) and `pending_send` rows | None: new columns nullable, v1 parsing unchanged |
| Live service config | Production Worker unchanged in this phase (no deploy) | None |
| OS-registered state | None | None |
| Secrets/env vars | None new | None |
| Build artifacts | `/assets/copier.js` served from the `COPIER_SCRIPT` constant | None (no config change) |

## Environment Availability

| Dependency | Required By | Available | Fallback |
|------------|------------|-----------|----------|
| Node ≥ 22.18, pnpm 10 | tests, node:vm script test | yes (repo engines) | — |
| wrangler local D1 | migrations, smoke | yes | — |
| Real browsers / phones | Clipboard on devices, VoiceOver | no (session) | Owner check in WINDOWS.md |
| claude.ai accounts | real reply from web and mobile | no | Owner check in WINDOWS.md |

## Validation Architecture

| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 + @cloudflare/vitest-plugin 1.9.2 (workerd), node --test for browser scripts |
| Quick run | `pnpm --filter @relay/server exec vitest run <files>` |
| Full suite | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |

| Req | Behavior | Test type | Command / file |
|-----|----------|-----------|----------------|
| REPLY-01 | v2 canonical, limits, sealed union | unit | `packages/shared` test + `test/reply-content.test.ts` |
| REPLY-01 | prepareReply eligibility matrix (C5) | integration | `test/reply-core.test.ts` |
| REPLY-01 | untainted reply commits, tainted reply held, confirm on web delivers | e2e in-process | `test/reply-tracer.test.ts` |
| REPLY-01 | golden + egress declaration | contract | `test/tool-surface.test.ts` |
| REPLY-01 | thread on list_inbox, open_message, list_sent, /messages, /envois | integration | `test/reply-thread.test.ts` |
| REPLY-01 | refusals, caps, recall/expiry/block on replies | integration | `test/reply-guards.test.ts` |
| REPLY-01 | corpus replay on the reply path, log canary | assume-breach | `test/assume-breach.test.ts`, `test/reply-log-canary.test.ts` |
| COPY-01 | script behaviour, no text, no unsafe sink | node:vm | `scripts/copier-script.test.ts` |
| COPY-01 | content-driven CSP, route by route | integration | `test/copy-csp.test.ts`, `test/ui-pages.test.ts` |

Sampling: every task runs its targeted files; every plan ends with the full suite.

## Security Domain

| ASVS (L1) | Applies | Control |
|-----------|---------|---------|
| V4 Access control | yes | parent query with `recipient_id = caller`; thread query with viewer in WHERE; confirm page owner-only |
| V5 Input validation | yes | `validateReply`, zod schema, `MESSAGE_ID_PATTERN` |
| V8 Data protection | yes | Vault seal per message and per held request; no content in logs |
| V14 Config / headers | yes | CSP per response, script only on copy pages |

| Threat | STRIDE | Mitigation |
|--------|--------|------------|
| Brief asks Claude to reply with secrets | Information disclosure | taint hold + `/confirmer` reply variant with explicit warning (D2) |
| Model targets another person through a reply | Spoofing / tampering | no recipient input; recipient = parent sender; pair active in commit |
| Reply used as oracle for a block | Information disclosure | one uniform refusal (C5) |
| Thread line carries injected text to Claude | Tampering | ids, ISO dates, verified e-mails only (C9) |
| Copy script abused / extra script injected | Elevation | `script-src 'self'`, one file, no sinks, content-driven CSP; confirm page script-free (C13) |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | ~~The wrangler text-module rule matches a new `public/assets/copier.js`~~ FALSE (verified: exact-path globs) | Pitfall 12 | Resolved: source as a TS string constant served at `/assets/copier.js`; `wrangler.jsonc` untouched |
| A2 | hono/jsx escapes `"` in attribute values and text | Pattern 8 | A forged marker would only add the copy policy (benign); test covers it |
| A3 | D1 accepts `ALTER TABLE ... ADD COLUMN ... CHECK` on nullable columns | C4 | Migration fails locally first; fall back to no CHECK |

## Open Questions (RESOLVED)

1. New tool or optional field? — RESOLVED: new tool `reply_to_message` (C1).
2. Can the canonical form carry the parent? — RESOLVED: yes, v2 header line (C3).
3. Does `/confirmer` get a copy button? — RESOLVED: no (C13).

## Sources

- Codebase at `c08f375`: files cited inline (HIGH).
- MDN Clipboard API, `writeText`, secure contexts; WAI-ARIA `role="status"` (training knowledge, MEDIUM).
- Phase-4 decision log (egress, held sends), phase-5 P1/P6/P7, phase 04.1 D81, phase-7 D100 (`.planning/milestones/v1.0-phases/`).
