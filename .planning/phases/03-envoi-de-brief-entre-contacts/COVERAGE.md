# API Coverage — Phase 3 (Resend, SDK MCP serveur, D1, WebCrypto, Cron Triggers, liens de partage)

> Full coverage by default. Opt-outs are explicit, reasoned decisions.
> Surfaces touched by plans 03-01 to 03-10: the Resend e-mail API through the phase-2 `EmailSender` (re-decided from the phase-2 matrix), `@modelcontextprotocol/server` 2.4.0 as the tool server, Cloudflare D1 (statement and batch API), WebCrypto in workerd, Cloudflare Cron Triggers (`scheduled`), and two URL schemes used as share links (WhatsApp `wa.me`, `mailto:`). No new package is installed; the five Lucide icon paths are copied by hand (not an API).

## Resend e-mail API (`POST /emails`, through `EmailSender`)

| capability | decision | reason |
|---|---|---|
| send one transactional e-mail (from, to, subject, text, html) | INTEGRATE | |
| Idempotency-Key header | INTEGRATE | |
| error status handling (non-2xx → failed state with an error class) | INTEGRATE | |
| batch send endpoint | OPT-OUT | not needed — one e-mail per outbox row; the outbox already serialises |
| scheduled send (scheduled_at) | OPT-OUT | not needed — e-mails leave right after the event; throttling lives in the outbox |
| attachments | OPT-OUT | explicitly out of scope — e-mails never carry message content (UI-SPEC P17) |
| open and click tracking, tags | OPT-OUT | explicitly out of scope — no tracking in transactional e-mails (UI-SPEC P17, research Pattern 6) |
| reply_to, cc, bcc headers | OPT-OUT | not needed — notifications are not conversations; one recipient per e-mail |
| contacts, audiences, broadcasts | OPT-OUT | explicitly out of scope — no marketing e-mail |
| domains and API keys management API | OPT-OUT | not needed — configured once by the owner in the dashboard (user_setup of 03-05) |
| inbound e-mail and webhooks (delivered, bounced) | OPT-OUT | not needed yet — delivery status is a courtesy; the message page is the source of truth; revisit with the paid tier |

## `@modelcontextprotocol/server` 2.4.0 (tool server)

| capability | decision | reason |
|---|---|---|
| registerTool with inputSchema (zod) | INTEGRATE | |
| outputSchema and structuredContent | INTEGRATE | |
| isError results without structuredContent | INTEGRATE | |
| tool annotations (title, read-only, destructive, idempotent, open-world hints) | INTEGRATE | |
| both protocol eras through createMcpHandler (stateless legacy kept) | INTEGRATE | |
| resources and resource subscriptions | OPT-OUT | not needed — Claude does not use subscriptions (CLAUDE.md platform facts); reading tools are phase 4 |
| prompts | OPT-OUT | explicitly out of scope — no behavioural instructions served to Claude (directory policy) |
| server `instructions` field | OPT-OUT | explicitly out of scope — directory policy; asserted absent by tool-surface.test.ts |
| sampling, elicitation | OPT-OUT | not needed — Claude does not support sampling; the acceptance gate must stay outside the model |
| file transfers extension | OPT-OUT | explicitly out of scope — directory connectors only, milestone 2 (FILE-01) |
| MCP Apps (`@modelcontextprotocol/ext-apps`) | OPT-OUT | not needed yet — later phase per STACK; acceptance stays on the web page |

## Cloudflare D1 (Worker binding)

| capability | decision | reason |
|---|---|---|
| prepare / bind / first / all / run | INTEGRATE | |
| batch (one transaction) | INTEGRATE | |
| meta.changes for conditional updates | INTEGRATE | |
| foreign keys, CHECK, STRICT, triggers (local and remote) | INTEGRATE | remote trigger support verified at deploy (research A8, user_setup of 03-09) |
| RETURNING | OPT-OUT | not needed — conditional UPDATE + meta.changes and a re-read cover every case |
| exec (multi-statement strings) | OPT-OUT | not needed — migrations are applied by wrangler; runtime code uses prepared statements only |
| sessions API (read replication) | OPT-OUT | not needed yet — single-region EU database, consistency over latency |
| time travel / export | OPT-OUT | not needed — operator tooling, not product code |

## WebCrypto (workerd)

| capability | decision | reason |
|---|---|---|
| getRandomValues | INTEGRATE | |
| digest SHA-256 | INTEGRATE | |
| importKey raw (AES-GCM, HKDF), non-extractable | INTEGRATE | |
| encrypt / decrypt AES-256-GCM with additionalData | INTEGRATE | |
| deriveKey HKDF-SHA256 (display tickets) | INTEGRATE | |
| timingSafeEqual | INTEGRATE | already used by phase 2 for proofs; reused where secrets are compared |
| AES-KW | OPT-OUT | not needed — no associated data; AES-GCM wraps bind the wrap to the message (research) |
| Ed25519 / X25519 signatures and key agreement | OPT-OUT | explicitly out of scope — sealed inbox and sender signatures are milestone 2 (SEAL-01) |
| RSA, ECDSA | OPT-OUT | not needed |

## Cloudflare Cron Triggers

| capability | decision | reason |
|---|---|---|
| scheduled handler with one hourly cron (Vault rewrap) | INTEGRATE | |
| several cron expressions dispatched by controller.cron | OPT-OUT | not needed yet — phase 5 adds message expiry to the same handler |

## Share links (URL schemes)

| capability | decision | reason |
|---|---|---|
| WhatsApp `https://wa.me/?text=` with fixed text | INTEGRATE | |
| `mailto:` with fixed subject and body | INTEGRATE | |
| WhatsApp Business API | OPT-OUT | explicitly out of scope — the user sends the link himself (REQUIREMENTS out-of-scope, STACK) |
| Web Share API | OPT-OUT | not needed — requires client JavaScript, excluded on milestone-1 pages (02-UI-SPEC rule 7) |
