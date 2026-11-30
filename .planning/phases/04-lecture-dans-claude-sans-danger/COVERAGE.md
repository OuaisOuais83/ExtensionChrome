# API Coverage — Phase 4 (SDK MCP serveur, Resend, D1, WebCrypto, Cron Triggers, AsyncLocalStorage, oracle CommonMark)

> Full coverage by default. Opt-outs are explicit, reasoned decisions.
> Surfaces touched by plans 04-01 to 04-12: `@modelcontextprotocol/server` 2.4.0 (three tools added or changed, one registration wrapper), the Resend e-mail API through the phase-2 `EmailSender` (one new notification kind, re-decided from the phase-3 matrix), Cloudflare D1 (statements and batches), WebCrypto in workerd, Cloudflare Cron Triggers (the phase-3 hourly handler gains a maintenance call), `node:async_hooks` AsyncLocalStorage under `nodejs_compat`, and `mdast-util-from-markdown` 2.1.0 as a test-only oracle. The GitHub REST API and the npm registry are used once at execution time for provenance checks, not by the product.

## `@modelcontextprotocol/server` 2.4.0 (tool server)

| capability | decision | reason |
|---|---|---|
| registerTool with inputSchema (zod) | INTEGRATE | |
| outputSchema and structuredContent on write tools | INTEGRATE | |
| text-only results on read tools (no outputSchema) | INTEGRATE | |
| isError results without structuredContent | INTEGRATE | |
| tool annotations (title, read-only, destructive, idempotent, open-world hints) | INTEGRATE | |
| both protocol eras through createMcpHandler (stateless legacy kept) | INTEGRATE | |
| server/discover and initialize without instructions | INTEGRATE | |
| server instructions field | OPT-OUT | explicitly out of scope — directory policy forbids behavioural instructions in server metadata |
| resources and resource subscriptions | OPT-OUT | not needed — unsupported by Claude; message content travels in tool results only |
| prompts | OPT-OUT | not needed — no prompt templates are offered to Claude |
| sampling | OPT-OUT | explicitly out of scope — unsupported by Claude and a model-mediated path is not a control |
| elicitation (asking the user through the client) | OPT-OUT | explicitly out of scope — acceptance and confirmation must stay on the web, outside the model (RECV-03, SEC-02) |
| list-changed notifications / per-connection tool lists | OPT-OUT | explicitly out of scope — the 2026-07-28 spec forbids tools/list varying per connection; the list is pinned by a golden file |
| file transfers extension | OPT-OUT | not needed yet — directory connectors only; milestone 2 |
| MCP Apps (interactive cards) | OPT-OUT | not needed yet — deferred by the research; milestone 2 |
| content annotations (audience, priority) | OPT-OUT | not needed — provenance is stated in the envelope text; annotations are untrusted hints |

## Resend e-mail API (`POST /emails`, through `EmailSender`)

| capability | decision | reason |
|---|---|---|
| send one transactional e-mail (from, to, subject, text, html) | INTEGRATE | |
| Idempotency-Key header | INTEGRATE | |
| error status handling (non-2xx → failed state with an error class) | INTEGRATE | |
| batch send endpoint | OPT-OUT | not needed — one e-mail per outbox row |
| scheduled send | OPT-OUT | not needed — the notification leaves right after the held send; throttling lives in the outbox |
| attachments | OPT-OUT | explicitly out of scope — the send_pending e-mail carries no content (UI-SPEC P20) |
| open and click tracking, tags | OPT-OUT | explicitly out of scope — no tracking in transactional e-mails |
| reply_to, cc, bcc | OPT-OUT | not needed — one recipient, not a conversation |
| contacts, audiences, broadcasts | OPT-OUT | explicitly out of scope — no marketing e-mail |
| domains and API keys management | OPT-OUT | not needed — configured once by the owner (phases 2-3) |
| inbound e-mail and webhooks | OPT-OUT | not needed yet — the list page is the source of truth for held sends |

## Cloudflare D1 (binding `DB`)

| capability | decision | reason |
|---|---|---|
| prepared statements with bound parameters | INTEGRATE | |
| batch() as one transaction (held-send guard, pending plus notification) | INTEGRATE | |
| conditional UPSERT … RETURNING for atomic admission | INTEGRATE | |
| conditional INSERT … SELECT for caps inside a statement | INTEGRATE | |
| migrations applied by wrangler (0007 to 0010, one table rebuild) | INTEGRATE | |
| interactive transactions | OPT-OUT | not needed — unsupported by D1; batch() and single-statement admission cover every case |
| Sessions API / read replication | OPT-OUT | not needed yet — caps and gate need the primary's strong consistency |
| time travel / export | OPT-OUT | not needed — operational tooling, not product behaviour |

## WebCrypto (workerd)

| capability | decision | reason |
|---|---|---|
| getRandomValues (envelope nonce, held-request id) | INTEGRATE | |
| AES-GCM through the phase-3 Vault (held payload) | INTEGRATE | |
| SHA-256 digest (payload hash comparison) | INTEGRATE | |
| HMAC signing (paging cursor) | OPT-OUT | not needed — paging uses `part` only (decision R6) |
| key generation and import outside the Vault | OPT-OUT | explicitly out of scope — the Vault is the only module that encrypts or decrypts content |

## Cloudflare Cron Triggers (`scheduled`)

| capability | decision | reason |
|---|---|---|
| hourly scheduled handler (expire and purge held requests, delete old rate buckets) | INTEGRATE | |
| additional cron schedules | OPT-OUT | not needed — the phase-3 hourly trigger is enough |

## `node:async_hooks` AsyncLocalStorage (`nodejs_compat`)

| capability | decision | reason |
|---|---|---|
| run / getStore for a request-scoped nav count | INTEGRATE | |
| other Node built-ins | OPT-OUT | not needed — no other Node API is used by phase 4 |

## `mdast-util-from-markdown` 2.1.0 (devDependency, test oracle)

| capability | decision | reason |
|---|---|---|
| fromMarkdown (CommonMark parse to mdast) in tests | INTEGRATE | |
| use at runtime in the Worker | OPT-OUT | explicitly out of scope — CPU denial of service (research Pitfall 1, decision R2) |
| extensions (GFM, MDX, frontmatter) | OPT-OUT | not needed — the oracle checks CommonMark constructs; bare URLs stay plain text by design |

## Execution-time provenance checks (not product integrations)

| capability | decision | reason |
|---|---|---|
| npm registry metadata read (`npm view`) before the oracle install | INTEGRATE | |
| GitHub REST: repository licence and latest commit of InjecAgent, raw file download at that commit | INTEGRATE | |
| any other GitHub or npm API | OPT-OUT | not needed — read-only provenance checks only |
