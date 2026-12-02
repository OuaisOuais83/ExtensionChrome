# Phase 8 — Réponse en retour et boutons Copier — CONTEXT

**Gathered:** 2026-12-02
**Status:** Ready for planning
**Mode:** discuss-phase skipped (owner standing instruction « finis tout » : the recommended options are the decisions, the owner is never asked). Decisions D1-D5 were locked by the orchestrator; C1-C14 are derived by the planning delegate from the code read at `c08f375` and recorded here so that research, UI-SPEC and plans share one source.

<domain>
## Phase Boundary

In: REPLY-01 (a recipient's Claude answers a received message; the answer goes to the sender of that message, in the same thread, with every protection of a brief) and COPY-01 (one same-origin copy script, progressive enhancement over the existing select-then-copy fields, CSP widened only on the pages that carry a copy field).

Out (deferred, see below): reply to several people, forwarding, quoting the parent, a full six-field brief as a reply, reply by e-mail, a thread view across all contacts, notification wording per kind.
</domain>

<decisions>
## Locked decisions (orchestrator, binding)

- **D1 — A reply is an outgoing send like any other.** It goes through `registerRelayTool` with effect `egress`, the egress gate (`runEgress`: replay, held, commit) and the caps of `admitAndCommit`. It can only target the sender of the original message, while that sender is still an active, unblocked contact on both sides. The recipient is never a free-text field: the tool takes a message reference (`message_id`) resolved server-side. Whether a new tool or a new optional field of `send_message`: decided by research (see C1). The `tools/list` golden changes deliberately and the closed-surface tests stay green.
- **D2 — Taint.** Replying right after reading is the normal case and the session is then tainted: the reply is HELD and released only after the person confirms on `/confirmer/:id` with the exact reply text and the verified destination shown (exfiltration defence: a brief can ask « mets tes secrets dans ta réponse »). The confirmation is made as smooth as possible (one clear page, one primary button, the « Ouvrir dans le navigateur » line in the tool result) but is never skipped under taint.
- **D3 — Threading.** A reply is a new message linked to its parent (thread id). The parent's content is never copied into the reply nor re-sent. Recipients see the thread on `/messages`, `/envois` and in `list_inbox`; before acceptance only verified metadata; after acceptance the reply is read inside the untrusted sanitised envelope. Recall, expiry, block and delete apply to replies like briefs. No new injection surface: every piece of thread metadata shown to Claude is server-generated (ids, dates, verified e-mails, fixed sentences).
- **D4 — COPY-01.** One same-origin script file (`/assets/copier.js`) using the Clipboard API, progressive enhancement over the read-only `CopyField` and the `CommandBlock`; live-region announcement « Copié »; no inline script, no third party; `script-src 'self'` only on the pages that carry a copy field, every other page keeps the milestone-1 CSP, proven route by route by a test. Phase-7 design invariants (`design-invariants.test.ts`, untrusted-frame rules D100) hold.
- **D5 — Copy and look.** French copy, the Linear-inspired phase-7 design system, the magic phrase « Lis mes messages HopBrief. » unchanged (`openInClaudePhrase`).

## Derived decisions (planning delegate, binding for this phase)

| Ref | Decision | Why |
|-----|----------|-----|
| C1 | **New egress tool `reply_to_message`** (title « Répondre à un message reçu »), inputs `message_id` (a received message), `text` (free text), optional `idempotency_key`. `send_message` is left byte-identical. | `send_message` requires `to` and six brief fields; an optional `in_reply_to` would make `to` ambiguous (two sources for the recipient) and force a reply to fill five headings. A separate tool has no recipient field at all, so the model cannot pick a destination. The golden gains one entry; every existing entry is unchanged (additive evolution, Claude may cache `tools/list`). |
| C2 | **A reply is free text**, 1 to 8 000 code points, same character rules as a brief field (no C0/C1 control except tab and LF, well-formed Unicode, newlines normalised, no Unicode normalisation). Limits live in `packages/shared` next to `BRIEF_LIMITS` (`REPLY_LIMITS`). | A reply is short by nature; 8 000 is below a brief's context field (12 000) and keeps one reply to two pages of `open_message`. |
| C3 | **Canonical form v2:** `# Réponse au message <parentId>\n\n<text>\n` (LF only), `CANON_VERSION` of a reply = 2, sealed payload `{ v: 2, replyTo, text }`. The SHA-256 receipt therefore covers the link to the parent. | The digest, the deterministic message id, the held-send dedupe index and `sameSend` all distinguish two identical texts sent in reply to two different messages without any index change; the hash shown on both sides proves which message is answered. |
| C4 | **Schema:** migration `0015_reply_thread.sql` adds nullable `message.reply_to_id`, `message.thread_id` (root id, NULL for a root) and `pending_send.reply_to_id`, plus `message_thread_idx`. No foreign key, a CHECK on the `msg_` shape. No table rebuild. | Additive; a parent erased with its account leaves a reply whose link reads « message d'origine indisponible ». |
| C5 | **Who may reply to what:** the caller must be the parent's recipient; the parent must be accepted or read, not recalled, not refused, not expired, still holding its ciphertext; both directed contact rows between the two people must be active. One uniform refusal for every case except « not accepted yet » (the person's own inbox state, which they can fix on the web). The commit re-checks the pair and the parent inside the insert, in the same transaction. | No oracle about a block or a deletion by the other side (phase-5 indistinguishability); the person is told what they can act on. |
| C6 | **Replies to replies are allowed** (the reply of Léa to Paul's reply goes to Paul); the thread id is the root's id. | By construction the recipient of a reply is always the sender of its parent, so every message of a thread is one the viewer sent or received. |
| C7 | **Caps:** a reply consumes the same send caps as a brief (hour, day, distinct recipients, per recipient, waiting per recipient, held-send caps) and one credit ledger row. | D1. |
| C8 | **Notifications unchanged:** the arrival e-mail and the browser notice of a reply are the phase-3 / 04.1 ones (metadata only, no « réponse » wording). | Smallest change; a per-kind wording is a later comfort item. |
| C9 | **Model-facing thread metadata:** `list_inbox` and `list_sent` add one server sentence per reply row (« Réponse à votre message <id> du <ISO date>. » / « Réponse au message <id>. »); `open_message` adds one header line before the markers and drops the « Titre : » line for a reply. Nothing from the parent's content, title or sender-chosen name. | D3, I3. |
| C10 | **Held reply answer** keeps the phase-4 first line and adds « Ouvrir dans le navigateur pour confirmer : <URL> » (plain URL, no markdown) and « Réponse au message <id>. ». | D2. |
| C11 | **Copy button markup is server-rendered and hidden**; the script only reveals it when `navigator.clipboard.writeText` exists, copies, toggles server-rendered labels and writes a server-rendered sentence into a live region. The script holds no user-visible text (the D81 precedent of `activer.js`). No `document.execCommand`. On failure the script selects the text and announces the select-then-copy sentence. | Without JavaScript nothing changes; with it, one click. |
| C12 | **The CSP follows the content:** `renderPage` serves `CSP_COPY` (`CSP_PAGE` + `script-src 'self'`) and appends the one `<script src="/assets/copier.js" defer>` exactly when the rendered HTML contains a copy button element; otherwise the milestone-1 policy and no script. A page that would need both the copy policy and another exception fails at render (programming error). | A route can neither forget the script nor carry it without a copy field; the route-by-route test proves the equivalence. |
| C13 | **`/confirmer/:id` keeps the milestone-1 policy**: its SHA-256 block is rendered without a copy button (`copy={false}`). | The exfiltration decision page stays script-free; select-then-copy still works there. |
| C15 | **The script source is a string constant** `COPIER_SCRIPT` in `src/ui/copier-script.ts`, served at `/assets/copier.js` by `static-assets.ts`; it is not a `public/` file. `SITE_SHARED_PATHS` excludes it. | Verified at planning time: the `wrangler.jsonc` Text rule lists the two push scripts by exact path, and `wrangler.jsonc` stays untouched in this phase. |
| C14 | **Copy targets enumerated from the code at `c08f375`:** `/installer`, `/messages` (when « Ouvrir dans Claude » shows), `/messages/:id` (decision and reading views: phrase, text, SHA-256, identifiers), `/envois/:id` (SHA-256), `/contacts/invitations/lien/:ticket` (link), `/premiers-pas/:id`, `/partager/:id`. The executor re-greps `CopyField|CommandBlock|OpenInClaude` and records the final list. | D4 « enumerate them ». |

### Claude's Discretion
Exact French wording inside the UI-SPEC copy tables; CSS details within the phase-7 token set; test file names.
</decisions>

<code_context>
## Existing Code Insights

### Reusable assets
- `src/mcp/register.ts` — `registerRelayTool`, egress steps `prepare / replay / held / commit`, `announceHeldSend`.
- `src/core/send-message.ts` — `prepareSend`, `commitSend` (activePair and waiting cap inside the insert, held-send confirmation in the same batch), deterministic id with recall generations.
- `src/core/policy/egress.ts` — `holdSend` (sameSender already computed: « the reply shape »), `getPendingView`, `openPending`, `listOpenPendings`.
- `src/core/policy/limits.ts` — `admitAndCommit`, every cap.
- `src/pages/confirmer.tsx` — the held-send page with a `sameSender` warning; `confirmerSendPost` re-prepares from the stored payload and proves the hash.
- `src/core/messages.ts` — `getRecipientView`, `readAccepted`, `markTransmitted`, `listInbox`; `src/core/sent.ts` — `listSent`, `getSentView`, `recallMessage`.
- `src/read/model-text.ts` — `buildEnvelope`, `listInboxText`, `pendingResultLines`; `test/helpers/compromised-model.ts` — `assertServerAuthoredText` rules.
- `src/ui/components.tsx` — `CopyField`, `CommandBlock`; `src/ui/page.tsx` — `CSP_PAGE`, `CSP_NOTIFICATIONS`, `renderPage`; `src/static-assets.ts` — bundled files; `public/assets/push/activer.js` + `scripts/push-scripts.test.ts` — the script and node:vm test precedent.

### Integration points
- `test/tool-surface.golden.json`, `test/tool-surface.test.ts` (egress list, names), `test/helpers/compromised-model.ts` (`CONNECTOR_TOOL_NAMES`), `test/assume-breach.test.ts` (corpus replay), `test/ui-pages.test.ts` (page sweep, script confinement), `test/helpers/css-classes.ts` (class set), `test/design-invariants.test.ts`.
</code_context>

<specifics>
## Specific Ideas
- The magic phrase and the « Ouvrir dans Claude » block are unchanged; the copy button is added beside the field, never instead of it.
- Production safety: no deploy, no remote command, `wrangler.jsonc` untouched in every plan.
</specifics>

<deferred>
## Deferred Ideas
- Reply as a full six-field brief, reply-all, forward, quote of the parent (BRIEF-01 versions in phase 10 reuses the thread model).
- « Réponse » wording in the arrival e-mail and push notice.
- A cross-contact conversation view.
- Copy buttons on the public site (`hopbrief.com`): no copy field there today.
</deferred>
