# Phase 6: Invitation par lien magique - Research

**Researched:** 2026-11-30
**Domain:** held-message invitation for a recipient with no account (sender-shared link, scanner-safe landing, e-mail proof bound to the invited address, atomic claim, abuse caps, GDPR posture)
**Confidence:** MEDIUM overall. HIGH on the token / claim / cap mechanics (the SQL patterns were executed, see "Verification method"); MEDIUM on how Phases 2-5 will end up shaped (none is built: every seam is a dependency to re-read at plan time); LOW-MEDIUM on GDPR (sources are regulator pages and secondary summaries; the legal analysis is explicitly "needs a lawyer").

## Verification method (read this first)

Phases 2-5 are not built (repo holds Phase 1 code only: `apps/server/src/{app,authorize,index,log,oauth}`, migration `0001_image_probe.sql`). This research therefore targets the **planned** foundation (`02-RESEARCH.md`, `02-UI-SPEC.md`, `02-PATTERNS.md`, `research/ARCHITECTURE.md`) and lists, in "Phase dependencies to re-verify", every point the planner must re-read in the finished code.

Executed this session (scratch dir only, nothing changed in the repo):
- `node:sqlite` (Node v22.23.5) run of the capped-insert and conditional-claim SQL: output quoted verbatim in Code Examples 3-4. D1 is SQLite, so statement semantics carry over; the batch/rollback behaviour is taken from the D1 docs (cited), not from this run.
- Node `crypto` run of the HMAC-derived link token (replay returns the same token; a new epoch changes it).
- `npm pack better-auth@1.7.28`, grep of the e-mail OTP routes (e-mail normalisation, see Pitfall 8).
- Web: CNIL parrainage page, WhatsApp click-to-chat FAQ, D1 `batch()` docs, OWASP Forgot Password cheat sheet, Descope scanner page, Belgian DPA decision summary, GDPR Art. 14 text.

## Project Constraints (from CLAUDE.md)

- **Platform:** official channel only (remote MCP connector + non-intrusive extension); nothing in this phase touches claude.ai internals.
- **Security:** validated contacts only, preview before reading, content labelled untrusted, zero automatic action; protection against prompt injection. For this phase: the invitation is the one sanctioned path to a recipient who is not yet a validated contact, so it must go through the same egress and acceptance gates (Pitfall 1).
- **Confidentiality:** do not claim "end-to-end"; content stays encrypted at rest under the Phase 3 Vault; no content/address/token in logs.
- **UX:** usable by a non-technical person, no terminal; install "in a few clicks" (honest step count from Phase 2 `installer`).
- **Naming:** no "Claude" in the commercial name; every e-mail/landing string reads `PRODUCT_NAME` from configuration, never a literal.
- **Workflow:** no direct repo edits outside a GSD workflow.
- Language: user-facing copy in French, vouvoiement (UI-SPEC "Copywriting Contract").

<user_constraints>
## User Constraints (from CONTEXT.md)

No CONTEXT.md exists for this phase (owner skipped `/gsd-discuss-phase`). The constraints below come from `REQUIREMENTS.md`, `ROADMAP.md` Phase 6, the orchestrator brief and the locked Phase 2 conventions; treat them as locked.

### Locked Decisions
- Requirements, verbatim from `REQUIREMENTS.md`: `INV-01` "Envoyer à une adresse sans compte crée une invitation avec message retenu ; l'expéditeur transmet lui-même le lien (WhatsApp, e-mail)"; `INV-02` "L'invité ne voit que des métadonnées vérifiées tant qu'il n'a pas prouvé le contrôle de l'adresse invitée"; `INV-03` "L'acceptation par l'invité crée son compte et le contact mutuel, puis le guide jusqu'à l'installation du connecteur (avec lecture web si l'installation est impossible)"; `INV-04` "Les invitations sont soumises à un plafond quotidien par compte" [VERIFIED: .planning/REQUIREMENTS.md:56-59].
- The platform sends nothing to the invitee about the invitation (ROADMAP SC1 "la plateforme n'écrit pas à l'invité"). The only e-mail the invitee receives is the sign-in code they request themselves in Phase 2's flow.
- Opening the link by a mail scanner must not consume the invitation (ROADMAP SC2).
- Everything must be buildable and testable locally: no Cloudflare account, no real Resend key, no real Claude (same rule as Phase 2).
- `OAUTH_KV` holds no personal datum; logs are metadata-only through `apps/server/src/log.ts` (`ROUTE_TEMPLATES` enum, strict event schema); `PUBLIC_BASE_URL` from configuration, no hardcoded host.
- UI: follow `02-UI-SPEC.md` "Extension rules for phases 3-6" (add components, never redefine tokens; trust-critical pattern is named for "magic-link landing in phase 6"; no client JavaScript in milestone 1 pages; third-party text is data in a `.untrusted` box).

### Claude's Discretion
Token format, derivation vs random, data model, cap values, retention periods, expiry, route names, sender-side share surface, report mechanism, test seams. Recommendations are made below.

### Deferred Ideas (OUT OF SCOPE)
Platform-sent invitation e-mail (v1.x per FEATURES.md), referral rewards / credits for invitations (PAY-04), address-book import, lawyer-reviewed documents and full abuse tooling (PUB-02), Chrome extension surfaces, file attachments in invitations, WhatsApp Business API, a public invitation inbox.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| INV-01 | Send to an address with no account creates an invitation with a held message; sender shares the link themselves | Derived 160-bit link token + backup code, hashed at rest (Pattern 1); invitee address stored as keyed HMAC only (Pattern 2); `wa.me` / `mailto:` / copy builders (Code Example 6); no outbound mail; replay returns the identical link; egress gate applies (Pitfall 1) |
| INV-02 | Invitee sees verified metadata only until proving control of the invited address | Read-only GET landing with a fixed metadata allow-list (no sender-written text); proof = Phase 2 e-mail OTP requested for the typed address only if its HMAC matches; claim requires `HMAC(session.user.email) == invitee_hmac` (Pattern 3); scanner-safe by construction |
| INV-03 | Acceptance creates account + mutual contact, then guides to install, web-reading fallback | Single guarded D1 `batch()` claim (Pattern 4, executed pattern); post-claim page reuses Phase 2 `installLink()` and the Phase 3 web reader; two equal paths ("Lire ici" / "Installer") |
| INV-04 | Daily invitation cap per account | Rolling-24h cap enforced inside the INSERT itself (Code Example 3, executed); plus new-account cap, per-invitee cap, global kill switch, refusal + suppression + report (Pattern 5) |
</phase_requirements>

## Summary

The design that satisfies all four requirements with the least new machinery: an `invitation` row ties a **held Phase 3 message** to an **HMAC of the invited address** (the clear address is never stored), and the sender gets a link `…/i/<160-bit token>` plus a backup code. Both are **derived** (`HMAC(secret, invitation_id || link_epoch)`) and only their SHA-256 is stored: a database leak yields nothing usable, a replayed send returns the byte-identical link (SEND-03 idempotence holds), and the sender can rotate by bumping the epoch. `GET /i/:token` is strictly read-only and shows a fixed allow-list of server-verified facts (sender display name, masked verified sender address, type, size, dates), no title and no sender text. A mail scanner, a WhatsApp/iMessage link-preview fetcher or a nosy forwardee can open it any number of times without changing state or learning content.

"Consumption" is not a property of the token at all. The token is only a lookup key; the real gate is **proof of mailbox control bound to the invited address**: the invitee types their address, the server compares `HMAC(normalised input)` with the stored value, and only on a match asks Phase 2's `emailOTP` flow to send a code to that typed address (identical response on mismatch). After sign-in the claim POST re-checks `HMAC(session.user.email) == invitee_hmac`, then runs one guarded `db.batch()` (invitation `pending -> claimed`, mutual contact, held message accepted) whose dependent statements are conditional on the first having changed a row. Replays, races and expired links change nothing (executed: `claim 1: [1,1]`, replay `[0,0]`). Because a scanner can neither pass the e-mail proof nor hold a session, no scanner behaviour (GET, HEAD, auto-click, auto-POST) can burn or hijack an invitation.

Abuse control follows the same logic: the platform never delivers anything to the invitee, so the classic invite-cannon / reputation risk is moved onto the sender's own channel; what remains is (a) an attacker using our domain as a phishing carrier and (b) exfiltration by a prompt-injected Claude inviting an attacker-controlled address. (a) is closed by the "no sender text before proof, untrusted box after proof" rule; (b) is closed by routing invitation creation through the Phase 4 egress confirmation. Caps (per sender, per new account, per invitee, global kill switch) live in one config module; the cap is atomic in SQL. The GDPR posture is deliberately minimal-data: HMAC only, 14-day expiry, purge, suppression list by HMAC, notice on the landing page, feature flag defaulting to **off in production until a lawyer has signed off** on the notice and the legal-basis note (section "GDPR and privacy").

**Primary recommendation:** Build one `invitations` domain module with two seams into Phase 3 (`holdMessage`, `releaseToRecipient`), derive-and-hash the link token and backup code, store only `HMAC(invited address)`, keep every GET read-only, bind the claim to the verified session e-mail, make the claim one guarded batch, enforce caps inside the INSERT, and gate production use behind `INVITATIONS_ENABLED` plus a legal review.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Create invitation + held message (tool call) | API / Backend (MCP tool via Phase 3 `send_message`) | Database (D1 `invitation`, Phase 3 `message`) | Invitation creation is an outbound send: same Policy/Egress gate as any send |
| Link token, backup code, address HMAC | API / Backend (WebCrypto HMAC) | — | Secrets never reach the browser; derived, only hashes stored |
| Landing page (metadata, notice, forms) | Frontend Server (SSR `hono/jsx`) | — | No client JS (UI-SPEC rule 7); strict CSP |
| Proof of address control | API / Backend (Phase 2 Better Auth `emailOTP` through `auth.handler`) | External (mailer seam) | Reuse the Phase 2 sign-in; never a second OTP implementation |
| Claim (account bind, contact, message release) | Database (single guarded `batch()`) | API / Backend | Atomicity and replay/race safety must live in SQL |
| Caps, suppression, reports | Database (counts inside the INSERT, small tables) | API / Backend | Atomic under concurrency; no in-memory state on Workers |
| Share links for the sender (`wa.me`, `mailto:`, copy) | API / Backend (string builders in tool result / sender page) | Browser (user taps) | The sender transmits; the platform sends nothing |
| Install guidance, web-reading fallback | Frontend Server (reuses Phase 2 `/installer`, Phase 3 reader) | — | Fallback must not require the connector |
| Retention purge | API / Backend (scheduled handler, reuse Phase 5 job) | Database | Lazy expiry on every read + scheduled hard delete |

## Standard Stack

### Core
No new runtime dependency. Everything is the Phase 1/2 stack already chosen.

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| WebCrypto (`crypto.subtle` HMAC-SHA-256, `getRandomValues`) | platform (workerd) | link token + code derivation, address HMAC, SHA-256 hashes, constant-time compare | Already the Phase 1/2 convention (`spike/identity.ts` sha256 + `timingSafeEqual`, Phase 2 account-proof HMAC) [CITED: 02-RESEARCH.md Pattern 4, Don't Hand-Roll table] |
| `better-auth` 1.7.28 `emailOTP` | planned in Phase 2 | e-mail proof + account creation on first verified sign-in | Reuse; do not add a parallel OTP [CITED: 02-RESEARCH.md Standard Stack] |
| `hono` 4.13.23 + `hono/jsx`, `zod` 4.6.7 | installed | routes, pages, input schemas | Phase 1 stack |
| Cloudflare D1 (`db.batch`, `prepare().bind()`) | platform | claim atomicity, caps, retention | Phase 1/2 convention (raw SQL migrations, no Drizzle) |
| Phase 2 `EmailSender` seam, `callAuth` internal helper, `installLink()` | planned | OTP mail, auth calls with rate limit + Origin check, prefill link | Reuse as-is [CITED: 02-RESEARCH.md Code Examples 2, 6] |
| Phase 4 rate-limit / cap mechanism (SEND-05) | planned | per-account counters | Reuse if it exists; otherwise add the one small table in "Data model" |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Derived token (HMAC of id + epoch) | Random token, hash stored, rotate on replay | Random is simpler to reason about but the raw link is unrecoverable, so a replayed send (SEND-03) must issue a *different* link. Derived keeps replay byte-identical. The token alone unlocks only metadata + an OTP request, so HMAC-key compromise has low impact |
| HMAC-only invitee address | Clear address stored until expiry | Clear address lets the landing page say "pour p***@x.com" and lets the planner show the address in the sender's list, but it is stored personal data of a non-user; Belgian DPA rejected legitimate interest where data was kept beyond strictly necessary (see GDPR). HMAC-only is the minimal option; cost: invitee must retype the address, typo by the sender makes the invite unclaimable |
| Platform-sent invitation e-mail | — | Out of scope (FEATURES anti-feature, PITFALLS P10/P11) |

**Installation:** none. **Version verification:** no package added, so no `npm view` needed beyond Phase 2's `better-auth` pin.

## Package Legitimacy Audit

No external package is installed by this phase (all recommendations use WebCrypto and packages already pinned in Phases 1-2). `gsd-tools query package-legitimacy check` was therefore not run.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| (none) | — | — | — | — | — | — |

**Packages removed due to [SLOP] verdict:** none.
**Packages flagged as suspicious [SUS]:** none (the Phase 2 `better-auth` SUS flag and its `checkpoint:human-verify` are inherited, not new).
Crockford base32 for the backup code is ~15 lines of project code, unit-tested; no `base32` package.

## Architecture Patterns

### System Architecture Diagram

```
 SENDER side (Claude, any surface)                              INVITEE side (no account yet)
 ---------------------------------                              -----------------------------
 "envoie ce brief à paul@x.com"
   │  MCP send_message (Phase 3) ── to = address not in contacts
   ▼
 Policy / Egress gate (Phase 4) ── tainted session? ──► web confirmation page ("envoi à paul@x.com")
   │ allowed
   ▼
 invitations.create()
   ├─ suppression list hit? ────────► same success shape, nothing created (no oracle)
   ├─ INSERT ... WHERE cap ok ──────► cap reached? factual refusal + next-available time
   ├─ holdMessage()  (Phase 3: encrypted, recipient NULL, state en_attente_invitation)
   └─ derive link token + backup code; store SHA-256 only
   ▼
 tool result: link + backup code + wa.me / mailto / copy text   (trusted server text)
   │
   │  sender transmits the link himself (WhatsApp / mail)  ─────────────►  scanners, link previews
   │                                                                          GET /i/<token> (read-only,
   ▼                                                                          never writes, generic head)
                                                                    GET /i/:token ──► landing: sender name,
                                                                    masked sender e-mail, type, size, dates,
                                                                    Art.14 notice, [Report] [Refuse & stop]
                                                                          │ types address
                                                                          ▼
                                                              POST /i/:token/code  (Origin check, rate limit)
                                                              HMAC(typed) == invitee_hmac ?
                                                                 yes ─► Phase 2 emailOTP send to typed address
                                                                 no  ─► identical response, nothing sent
                                                                          │ invitee enters code (Phase 2 /connexion/code, next=/i/<token>)
                                                                          ▼  session (account auto-created, verified e-mail)
                                                              GET /i/:token with session
                                                                 HMAC(session.email) == invitee_hmac ?
                                                                 yes ─► preview in .untrusted box + paired [Accepter][Refuser]
                                                                 no  ─► generic "lien invalide" (no content)
                                                                          │ POST /i/:token/accepter
                                                                          ▼
                                                              guarded db.batch():
                                                                UPDATE invitation pending→claimed (changes==1?)
                                                                INSERT contact rows (conditional on claim)
                                                                accept held message (conditional on claim)
                                                                NULL invitee_hmac/hint
                                                                          ▼
                                                              post-claim page: [Lire ici] (Phase 3 web reader)
                                                              + install steps (Phase 2 installLink) + copyable prompt
                                                              "Lis mes messages {PRODUCT_NAME}" (no third-party text)
 scheduled job (Phase 5): purge expired invitations, crypto-shred held message, keep suppression HMACs
```

### Recommended Project Structure
```
apps/server/
├── migrations/NNNN_invitation.sql          # number = next free after Phase 5
├── src/
│   ├── invitations/
│   │   ├── core.ts            # pure: state machine, caps config, normalizeEmail, maskEmail, expiry (no HTTP/D1)
│   │   ├── crypto.ts          # deriveLink(), hashToken(), addressHmac(), code encode/normalise
│   │   ├── repo.ts            # D1 statements: createCapped, findByTokenHash, claimBatch, purge, report, suppress
│   │   ├── service.ts         # create(), previewForVisitor(), requestCode(), claim(), decline(), report()
│   │   └── share.ts           # waLink(), mailtoLink(), shareText() (pure string builders)
│   ├── pages/invitation.tsx   # landing / proof / preview / post-claim (reuses ui/* components)
│   └── routes/invitation.ts   # GET/POST /i/:token..., /invitation (backup code form)
└── test/ invitation-*.test.ts, helpers/invitation.ts
```

### Pattern 1: Derived token, hashed at rest
**What:** `material = HMAC-SHA256(INVITATION_SECRET-derived "link" key, "invite-link:v1:" + invitation_id + ":" + link_epoch)`. Link token = first 20 bytes as lowercase hex (40 chars, 160 bits). Backup code = first 12 chars of Crockford base32 over a *different* label (`invite-code:v1:`), 5 bits per char with no modulo bias (60 bits), displayed `ABCD-EFGH-JKMN`. Store `token_hash = SHA-256(token)`, `code_hash = SHA-256(normalised code)`.
**Why hex:** link auto-detectors in WhatsApp/mail clients mishandle trailing `-`/`_` of base64url; lowercase hex is alphanumeric only and case-safe [ASSUMED: auto-linker behaviour, not tested].
**Why SHA-256 (not a slow hash):** both values are high-entropy random-equivalent secrets; the only attack on the stored hash is brute force over 160/60 bits. OWASP says tokens must be "randomly generated using a cryptographically safe algorithm", "single use and expire", "stored securely", and rate-limited against guessing [CITED: cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html] (it does not prescribe hashing or a bit length; the choice here is project policy).
**Rotation:** `link_epoch + 1` (sender "régénérer le lien", or a suspected leak) changes both values; old link becomes "lien invalide".

### Pattern 2: Invitee address = keyed HMAC, never clear
`invitee_hmac = hex(HMAC-SHA256(pii key, normalizeEmail(addr)))` with `normalizeEmail = trim + toLowerCase` (nothing else: no plus-tag or dot stripping, no Unicode folding). Better Auth lowercases the address it stores: `const email = ctx.body.email.toLowerCase();` [VERIFIED: better-auth@1.7.28 package/dist/plugins/email-otp/routes.mjs:80]; it does not trim, so the app trims before calling it. A separate `invitee_hint` (`p***@gmail.com`: first character + domain) may be stored for the sender's own list; it is purged with the row. The same HMAC powers per-invitee caps and the suppression list without any clear address. The key must be its own secret (`INVITATION_SECRET`): rotating `BETTER_AUTH_SECRET` must not silently break pending invitations. Rotating `INVITATION_SECRET` invalidates all pending links and the suppression list: document it as "do not rotate without draining".

### Pattern 3: Read-only landing, bound proof, generic failure
- `GET /i/:token` and `HEAD`: never write (no `last_viewed`, no counters on the row). Scanner/preview traffic is therefore free of side effects. Response headers: `Cache-Control: no-store`, `Referrer-Policy: no-referrer` (OWASP: add a no-referrer policy to the token page), `X-Robots-Tag: noindex`, the UI-SPEC page CSP. `<title>` and any Open Graph tags are **generic** ("Un message vous attend sur {PRODUCT_NAME}"): a preview card rendered inside WhatsApp must never carry the sender-chosen name [ASSUMED: previews copy `<title>`/OG].
- Unknown, expired, revoked, declined or claimed-by-someone-else tokens return the **same** generic page and status (no state oracle). A visitor whose session user *is* the claimer is redirected to the message page.
- Pre-proof allow-list of fields (a test asserts the rendered HTML contains nothing else): sender display name labelled "nom choisi par l'expéditeur", masked sender address, "brief texte", size in bytes, created and expiry dates. **No title, no snippet, no sender-written string** (PITFALLS P10: "Unauthenticated preview shows only verified sender identity, type and size"; FEATURES lists a title, which is dropped here because it is attacker-written text on our domain) [CITED: .planning/research/PITFALLS.md Pitfall 10].
- Proof request `POST /i/:token/code {email}`: zod `z.email()`; Origin must equal `PUBLIC_BASE_URL`; per-IP and per-invitation limits; if `HMAC(normalised) == invitee_hmac` and `otp_sends < MAX_OTP_SENDS` then call Phase 2 `callAuth(.., "/email-otp/send-verification-otp", {email, type:"sign-in"})`; always answer "Si cette adresse est celle de l'invitation, un code vient d'être envoyé." Same body, same status, and (best effort) the same timing on match and mismatch (OWASP: consistent message and response time).
- Binding: the content step and the claim both recompute `HMAC(session.user.email)` and require equality **and** `session.user.emailVerified === true`. An attacker signed in with another address sees the generic page. This is the line that makes a link useless to anyone but the invited mailbox owner, and it also defeats the "account binding" attack (a link never signs anyone in) [CITED: PITFALLS.md Pitfall 8 "A magic-link token is never an OAuth credential"].

### Pattern 4: Guarded atomic claim (one `db.batch()`)
D1 batches are transactions: "Batched statements are SQL transactions" and "If a statement in the sequence fails, then an error is returned for that specific statement, and it aborts or rolls back the entire sequence" [CITED: developers.cloudflare.com/d1/worker-api/d1-database/]. A batch does **not** roll back when an `UPDATE` matches zero rows, so every dependent statement must be conditional on the first one having claimed this exact row (Code Example 4, executed). Decide the outcome from `results[0].meta.changes` (1 = claimed now, 0 = lost the race, expired or replay). Dependents (inside the same batch): mutual contact rows (skipped if a block exists, Phase 5), held message `en_attente_invitation -> accepté` with `recipient_user_id`, `invitee_hmac = NULL`, `invitee_hint = NULL`. The first verified sign-in has already created the account (Phase 2 OTP creates users on first verify); see Open Question 2 for the "account only at acceptance" reading.

### Pattern 5: Caps inside the INSERT, small side tables for the rest
- Per sender: rolling 24 h, enforced as `INSERT ... SELECT ... WHERE (SELECT COUNT(*) ...) < cap` so concurrent calls cannot overshoot (executed: `cap changes: [1,1,1,0,0]` for cap 3).
- Stricter cap while the sender account is young; cap on simultaneously pending; cap per invitee HMAC (distinct senders, 24 h); global hourly breaker; `INVITATIONS_ENABLED` kill switch (all default values `[ASSUMED]`, one config module, overridable by env var so tests and the owner can tune).
- One pending invitation per `(sender, invitee_hmac)`: a second send to the same unclaimed address returns a factual message ("Une invitation est déjà en attente pour cette adresse") with the existing link (derived, so recoverable); it does not create a second message.
- Refusal message is factual and carries the next-available time computed from the oldest counted row (ROADMAP SC5: "message factuel"); no promotional text (STACK.md directory-policy note).
- `Refuser et ne plus recevoir d'invitations` inserts `HMAC` into `invitation_suppression`; later sends to that address succeed *in shape* but create nothing (no oracle to the sender; Phase 5 status shows "en attente" until expiry). `Signaler` inserts `invitation_report` and revokes the invitation; the sender is suspended from inviting when N reports fall in 30 days (computed from rows, no extra state). A sender sees "refusée" for both, never "signalée".

### Anti-Patterns to Avoid
- **Consuming on GET** or on any request without a verified-session e-mail match.
- **Storing the clear invited address** (or the raw token) in D1, KV or logs.
- **Showing sender-written text before proof** (title, snippet, filename) or in `<title>`/OG tags.
- **Different responses for existing vs new accounts** or match vs mismatch (enumeration oracle, OWASP consistency rule).
- **A second OTP implementation** or reading identity from the token.
- **Returning the invitation link from a tool call that skipped the Phase 4 egress confirmation.**
- **Putting the invited address in a URL** between pages (history, Referer, proxies): carry it in a POST body / hidden field, never a query parameter.
- **`auth.api.*` for the OTP send** (bypasses Better Auth rate limit) [CITED: 02-RESEARCH.md Pitfall 2 / Pattern 2].

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| OTP issue/verify, attempts, expiry, sessions | An invitation-specific code table or cookie | Phase 2 `emailOTP` through `callAuth` | Hashed OTP, 3 attempts, D1 rate limit, atomic verify already built and tested [CITED: 02-RESEARCH.md] |
| E-mail sending | A new mailer | Phase 2 `EmailSender` seam | Test/dev doubles already exist |
| HMAC / SHA-256 / constant-time compare | Custom crypto | WebCrypto + existing `timingSafeEqual` helper | Phase 1/2 convention |
| Consent / acceptance UI for the preview | A new "message preview" renderer | Phase 3 untrusted-content box + paired accept/refuse components | Same escaping rules and same wording; one place to harden |
| Rate-limit counters | A new generic limiter if Phase 4 has one | Phase 4 SEND-05 mechanism | Avoid two caps systems |
| Outbound confirmation | An invitation-only confirmation | Phase 4 egress gate (SEC-02) | The invitation is an outbound send |
| Hard-delete scheduling | A new cron | Phase 5 scheduled expiry job (add one function) | One `scheduled()` entry point |
| Mutual contact creation, message acceptance | Duplicate SQL | Phase 3/5 domain functions expressed as conditional statements | Keeps Phase 3 invariants; see dependencies |

**Key insight:** the new security-relevant code is small (derive/hash, HMAC match, guarded batch, capped insert). Everything else is Phase 2-5 reuse, so the main risk is mis-wiring, not algorithms; each wiring risk below has a test.

## Common Pitfalls

### Pitfall 1: Invitation as an exfiltration channel
**What goes wrong:** a prompt-injected Claude "invites" `attacker@evil` with the user's confidential brief; the attacker proves their own address and reads it. **Why:** the address is *new*, so no contact gate applies. **Avoid:** `create()` must call the Phase 4 egress gate (SEC-02) exactly like any `send_message`; when the session is tainted the invitation is created only after the web confirmation page (which shows the exact address, not the hint) and the link is revealed on that page, not in the tool result. **Warning sign:** an invitation created in a test session that read third-party content, with no confirmation row. [Phase 4 is not built: re-read its gate API at plan time.]

### Pitfall 2: Scanners and previewers
**What goes wrong:** corporate scanners follow links and burn one-time tokens ("may click links to check for malicious content, potentially invalidating the one-time authentication" [CITED: docs.descope.com/flows/use-cases/email-scanner]; Safe Links reports of the same on Auth0/Microsoft community threads [CITED: community.auth0.com/t/safelink-process-with-microsoft-outlook/142113]). Here the link may travel by e-mail (sender's own), so the risk is real even though the platform sends nothing. **Avoid:** Pattern 3 (GET/HEAD never write; the secret is the mailbox, not the link). Tests simulate N GET/HEAD requests with scanner-like User-Agents, then complete the human flow. A scanner that auto-POSTs still has no session and no matching address.

### Pitfall 3: Link previews leaking the sender name or content
WhatsApp, iMessage, Slack render a card from `<title>`/OG. **Avoid:** generic `<title>`, no OG image, `noindex`. Also keep `Referrer-Policy: no-referrer`; the page loads only same-origin assets (UI-SPEC self-hosted fonts and CSS) so the token never leaves in `Referer` to a third party.

### Pitfall 4: The invited address is mistyped, or the invitee uses another address
With HMAC-only storage the invitee can only prove the exact address the sender typed. A friend who answers from `paul@pro.com` when the sender typed `paul@gmail.com` is stuck. **Avoid:** neutral copy ("Cette adresse ne correspond pas à l'invitation. Utilisez l'adresse à laquelle l'expéditeur a écrit, ou demandez-lui un nouveau lien.") and let the sender re-send to a corrected address (`revoke` + new invitation, counted once per new row). Do not offer "send me the code anyway".

### Pitfall 5: Race and replay on claim
Two tabs, a double-click, or a retried POST. **Avoid:** Pattern 4; the claim endpoint is idempotent for the *same* session user (re-POST after success redirects to the message page) and a no-op for anyone else. Test with `Promise.all` of two claims from two sessions.

### Pitfall 6: Cap check-then-insert race
A separate `SELECT COUNT` then `INSERT` lets parallel tool calls exceed the cap. **Avoid:** cap inside the INSERT (Code Example 3, executed).

### Pitfall 7: In-app browsers and split sessions
The link opens in WhatsApp's in-app browser, the code arrives in the mail app, the Claude install happens elsewhere. The session cookie lives in the in-app browser only [ASSUMED, not tested on devices]. **Avoid:** the post-claim page works in the same browser (web reading needs no install) and says plainly "Pour utiliser Claude, ouvrez claude.ai dans votre navigateur habituel" with a copy button for the prompt; add this to the human end-of-phase check on a phone.

### Pitfall 8: E-mail normalisation drift
Invited `Paul@Gmail.com`, session `paul@gmail.com`. Better Auth lowercases but does not trim [VERIFIED: routes.mjs:80 above]. One `normalizeEmail` function (trim + lowercase) is used for the HMAC on creation, on the typed input and on `session.user.email`; a unit test pins mixed case, surrounding spaces, and that Gmail dots/plus-tags are *not* folded (documented limitation).

### Pitfall 9: Held content outlives the invitation
Expiry of the invitation must end the held message (state `expiré`, wrapped key deleted, ciphertext purged) and a recall (Phase 5) must kill the link. **Avoid:** a single `releaseOrExpire(invitation)` path used by purge, revoke and decline; test that after purge no D1 row still contains the canary address, the HMAC, or a decryptable message.

### Pitfall 10: Blocked or existing-account invitees
A user who blocked the sender (Phase 5) must not receive a contact or message via an invitation, and the sender must not learn it. **Avoid:** the claim batch skips contact/message release when a block row exists and the invitee sees the generic "lien invalide" page; the sender sees "en attente" until expiry. Treat existing-account and new-account invitees identically at creation (same response), because OTP sign-in serves both.

### Pitfall 11: Legal flag forgotten
First external invitation ships before the Art. 14 notice and the lawyer's read. **Avoid:** `INVITATIONS_ENABLED` defaults to `false` outside local/test; a test asserts the flag is read on create and on landing; the owner flips it after sign-off (Open Question 1).

### Pitfall 12: Token or address in logs
`/i/<token>` must log as a route template. **Avoid:** add `"/i/:token"`, `"/i/:token/code"`, `"/i/:token/accepter"`, `"/i/:token/refuser"`, `"/i/:token/signaler"`, `"/invitation"` to `ROUTE_TEMPLATES` and `routeTemplate()` in `apps/server/src/log.ts` (currently `"/p/:file"`, `"/spike/sonde/:id"` etc. are matched there [VERIFIED: apps/server/src/log.ts:8-23]) and extend the canary log test with the token, code and invited address.

## Code Examples

### 1. Derive and hash the link (shape executed with Node `createHmac`; WebCrypto equivalent below)
Node run output (verbatim): `token len 43 hash 6f887f2e40c3`, `same on replay: true rotates with epoch: true`, `code CDS9H9DHF8F9 bits ≈ 58.9` (the throwaway script used base64url and a modulo alphabet; the recommended code uses hex for the token and unbiased 5-bit Crockford groups). Replay-stability and epoch rotation are the verified properties.
```ts
// apps/server/src/invitations/crypto.ts  (shape; adapt names)
const enc = new TextEncoder();
async function hmacBytes(secret: Uint8Array, label: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(label)));
}
export async function deriveLink(secret: Uint8Array, invitationId: string, epoch: number) {
  const t = await hmacBytes(secret, `invite-link:v1:${invitationId}:${epoch}`);
  const c = await hmacBytes(secret, `invite-code:v1:${invitationId}:${epoch}`);
  return {
    token: [...t.subarray(0, 20)].map((b) => b.toString(16).padStart(2, "0")).join(""), // 40 hex = 160 bit
    code: crockford(c.subarray(0, 8)).slice(0, 12), // 60 bit, 5-bit groups, no modulo bias
  };
}
export const sha256Hex = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const addressHmac = async (piiKey: Uint8Array, email: string) =>
  [...(await hmacBytes(piiKey, `invitee:v1:${normalizeEmail(email)}`))].map((b) => b.toString(16).padStart(2, "0")).join("");
```
Sub-keys: `HMAC(INVITATION_SECRET, "pii-key")` and `HMAC(INVITATION_SECRET, "link-key")` so one secret feeds both (same trick as Phase 2's account-proof sub-key).

### 2. Mask the hint
`maskEmail("Paul@Gmail.com") === "p***@gmail.com"`; shown only to the sender, purged with the row.

### 3. Capped insert (executed on `node:sqlite`; D1 is SQLite)
```sql
-- ?1 id, ?2 sender, ?3 invitee_hmac, ?4 token_hash, ?5 now, ?6 expires_at, ?7 now-86400000, ?8 cap
INSERT INTO invitation (id, sender_user_id, invitee_hmac, token_hash, state, created_at, expires_at)
SELECT ?1, ?2, ?3, ?4, 'pending', ?5, ?6
WHERE (SELECT COUNT(*) FROM invitation WHERE sender_user_id = ?2 AND created_at > ?7) < ?8;
```
Run with cap 3 and five attempts: `cap changes: [1,1,1,0,0]` [VERIFIED: node:sqlite run this session]. `meta.changes === 0` means "cap reached": return the factual refusal. Note: purge deletes old rows, so a rolling cap needs a `created_at` index and rows must survive at least 24 h after creation (or use a separate tiny `invitation_event(sender_user_id, created_at)` table that the purge keeps for 24 h; the claim NULLs the HMAC but keeps the row until the retention horizon).

### 4. Guarded claim (executed pattern)
```ts
// statements run in ONE env.DB.batch([...]); dependents only fire if the first claimed this exact row
const claim = db.prepare(
  `UPDATE invitation SET state='claimed', claimed_by_user_id=?2, claimed_at=?3,
          invitee_hmac=NULL, invitee_hint=NULL
   WHERE id=?1 AND state='pending' AND expires_at>?3`).bind(id, userId, now);
const contact = db.prepare(
  `INSERT INTO contact (a,b,state)            -- shape illustrative: use the Phase 3/5 contact schema
   SELECT sender_user_id, ?2, 'validated' FROM invitation
   WHERE id=?1 AND state='claimed' AND claimed_by_user_id=?2 AND claimed_at=?3`).bind(id, userId, now);
// ... message release statement(s) with the same WHERE guard ...
const res = await db.batch([claim, contact /* , ... */]);
const won = res[0].meta.changes === 1;
```
Node harness output, same SQL shape: `claim 1: [ 1, 1 ]`, `claim 2 (replay): [ 0, 0 ]`, `claim expired: [ 0, 0 ]`, `contacts: [{"a":"alice","b":"bob","state":"validated"}]` [VERIFIED: node:sqlite run this session]. Caveat: the `invitee_hmac=NULL` in the UPDATE requires the column to be nullable; the guard in the dependents must not read `invitee_hmac` afterwards.

### 5. Read-only GET (sketch of the contract the tests pin)
```ts
app.on(["GET", "HEAD"], "/i/:token", async (c) => {
  const inv = await findPendingByTokenHash(c.env.DB, await sha256Hex(c.req.param("token")), Date.now());
  // never INSERT/UPDATE here. Unknown/expired/etc. -> identical generic page.
  const session = await getSessionUser(c); // Phase 2
  if (inv && session && (await addressHmac(piiKey, session.email)) === inv.invitee_hmac && session.emailVerified)
    return render(<PreviewAndAccept inv={inv} />);        // Phase 3 .untrusted box, paired buttons
  return render(inv ? <Landing meta={allowListedMeta(inv)} /> : <GenericInvalid />, pageHeaders);
});
```
Token path param is validated against `^[0-9a-f]{40}$` before hashing; anything else = generic page without a DB read.

### 6. Share links the sender transmits (platform sends nothing)
```ts
// Source for the no-number form: https://faq.whatsapp.com/en/general/26000030
export const waLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
export const mailtoLink = (to: string, subject: string, body: string) =>
  `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
// shareText is a FIXED server template: "{senderName} vous a envoyé un brief via {PRODUCT_NAME} : {link}"
// senderName = the sender's own display name (Phase 3 charset rules), never the brief's title or any free text.
```
WhatsApp documents: "To create a link with just a pre-filled message, use `https://wa.me/?text=urlencodedtext`. After clicking it, the user sees a list of contacts to send the message to." [CITED: faq.whatsapp.com/en/general/26000030]. Unit test: the URL decodes back to the exact fixed template; the link token round-trips through `encodeURIComponent`. The tool result must show the plain URL too (do not rely on Markdown rendering; Phase 1 measured rendering limits).

### 7. Config module (one place, env-overridable) `[ASSUMED values]`
```ts
export const INVITE = {
  linkTtlDays: 14,                // unclaimed expiry; Claude's own invitation is 30 days (FEATURES.md)
  perSenderPer24h: 10,
  perYoungSenderPer24h: 3,        // account younger than 24 h (user.createdAt)
  maxPendingPerSender: 25,
  perInviteePer24h: 2,            // distinct senders towards one HMAC
  globalPerHour: 200,             // circuit breaker; also INVITATIONS_ENABLED kill switch
  maxOtpSendsPerInvitation: 5,
  reportsToSuspend: 3, reportWindowDays: 30,
  purgeGraceDays: 7,
} as const;
```

## Data model (proposed, `STRICT`, snake_case, epoch-ms integers like `image_probe`)
```sql
CREATE TABLE invitation (
  id TEXT PRIMARY KEY,                       -- 128-bit hex, not secret
  sender_user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL UNIQUE,           -- Phase 3 held message (one message per invitation in v1)
  invitee_hmac TEXT,                         -- NULL after claim/purge
  invitee_hint TEXT,                         -- masked, sender-only, NULL after claim/purge
  token_hash TEXT NOT NULL UNIQUE,
  code_hash TEXT NOT NULL UNIQUE,
  link_epoch INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('pending','claimed','declined','revoked','expired')),
  otp_sends INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  claimed_by_user_id TEXT, claimed_at INTEGER
) STRICT;
CREATE INDEX invitation_sender_created ON invitation(sender_user_id, created_at);
CREATE INDEX invitation_invitee ON invitation(invitee_hmac, created_at) WHERE invitee_hmac IS NOT NULL;
CREATE UNIQUE INDEX invitation_pending_pair ON invitation(sender_user_id, invitee_hmac) WHERE state='pending';
CREATE TABLE invitation_suppression (invitee_hmac TEXT PRIMARY KEY, created_at INTEGER NOT NULL) STRICT;
CREATE TABLE invitation_report (id TEXT PRIMARY KEY, invitation_id TEXT NOT NULL, sender_user_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam','phishing','inconnu','autre')), created_at INTEGER NOT NULL) STRICT;
```
`message_id` has no FK here because the Phase 3 table name is unknown; add it when planning. Partial indexes are supported by SQLite/D1.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Magic link verifies on GET and signs in | Link opens a landing; proof is a separate mailbox check; state changes only on an authenticated POST | scanner reports 2020-2026 (Auth0, Supabase, Descope pages cited) | GET is side-effect-free; a link is never a credential |
| Platform e-mails the invitee | Sender-initiated sharing (WhatsApp/mail) | CNIL/Belgian/Irish positions on invite-a-friend | No ePrivacy prospecting question for the invitation itself [ASSUMED] |
| Random token stored hashed, lost on replay | Derived token + stored hash | design choice here | Idempotent send keeps the same link |

**Deprecated/outdated:** the `FEATURES.md` suggestion to show a *title* on the pre-proof page (see Pattern 3); `ARCHITECTURE.md` "account created by the click" (the click is not proof of mailbox control; Phase 2 OTP is).

## GDPR and privacy (not legal advice: every item marked "lawyer" must be reviewed before the first external invitation)

| Topic | Position proposed | Source / confidence |
|-------|-------------------|---------------------|
| What is processed about the invitee | Pre-action: `HMAC(address)` and a masked hint, held message ciphertext. Triggered by the invitee's own action: the typed address, the OTP e-mail, the account. No IP stored beyond Phase 2's Better Auth rate-limit rows | Design. A keyed HMAC is still personal data (pseudonymised; the controller holds the key and can test candidates) [ASSUMED: GDPR Art. 4(5)/recital 26 reading] |
| Legal basis, pre-action storage | Art. 6(1)(f) legitimate interest: deliver the message the sender asked to deliver to a named person, verify the recipient, prevent abuse. Consent is unworkable before contact. Contract (6(1)(b)) is not available before the invitee acts | Reasoning; **lawyer** |
| Legal basis, after the invitee acts | Typing the address and requesting a code, then account creation: steps at the data subject's request prior to a contract / the contract itself (6(1)(b)) | Reasoning; **lawyer** |
| Why not plain "legitimate interest, keep the address" | The Belgian DPA (decision announced 19 May 2020, EUR 50 000) held that a social platform could not rely on its members' consent for non-members' data and rejected legitimate interest because the contacts' data "was not limited to what is strictly necessary to send invitations" and was kept for three months; it said non-member data should have been deleted | [CITED: hunton.com Belgian DPA summary] (secondary; company unnamed there). Drives: HMAC only, 14-day expiry, purge |
| CNIL on parrainage | The referred person must be told the referrer's identity when contacted; their data "ne peuvent être utilisées qu'une seule fois"; they may be kept only with the person's express consent | [CITED: cnil.fr/fr/cnil-direct/question/quelles-sont-les-regles-suivre-en-matiere-de-parrainage] (page undated; the older 2016 fiche PDF could not be read). The CNIL B2C e-mail prospecting page says consent is required before e-mail prospecting and that accepting CGU is not enough; B2B can rest on legitimate interest when related to the profession [CITED: cnil.fr/la-prospection-commerciale-par-courrier-electronique]. Neither page addresses an invitation the individual sends from their own channel; a press report says the CNIL treats that as a private exchange (not prospecting) [CITED: Clubic via search result, secondary, LOW] |
| ePrivacy / prospecting | The platform sends no invitation mail; the only mail is the sign-in code the invitee requested. Adding a platform-sent invitation mail later (v1.x) re-opens consent and Belgian/Irish precedents | [ASSUMED]; **lawyer** |
| Information notice (Art. 13/14) | Data comes from the sender (not the invitee): Art. 14 applies to the pre-action data. Art. 14(3)(b): inform "at the latest at the time" of first communication; (3)(a) within a month; (5)(b) disproportionate effort. The landing page is the first communication; if the invitee never visits, the data is purged at 14 days, before the one-month limit. Put the notice beside the address field (Art. 13 for what they type) | Art. 14 text [CITED: gdpr-info.eu/art-14-gdpr]. The "purged before one month" argument is a hypothesis; **lawyer** |
| Notice content (short layer on the landing + link to a fuller page) | Controller identity and contact; purpose (deliver the sender's message, verify the recipient, prevent abuse); basis (legitimate interest, balance summarised); **source = the sender**; recipients (hosting EU, mail provider as sub-processor); retention (14 days if unclaimed, then deleted; suppression record kept until you ask otherwise); rights incl. objection (the `Refuser et ne plus recevoir` button) and complaint to the CNIL | Reasoning; **lawyer** to finalise and translate |
| Retention schedule | unclaimed invitation: row deleted `expires_at + 7 d`; claimed: HMAC/hint NULLed at claim, row kept for the sender's status list until message expiry; suppression: HMAC kept until objection withdrawn (a record of the objection itself); reports: 90 days; held message: expires with the invitation (crypto-shredded) | Design `[ASSUMED]` numbers; **lawyer** (suppression retention is the delicate one: it keeps a pseudonymous identifier to honour Art. 21) |
| Controller/processor | Business senders put third-party data in briefs: Relay is processor for content and controller for the invitation mechanism; a DPA template and sub-processor list are PUB-02 items | PITFALLS P11 [CITED: .planning/research/PITFALLS.md Pitfall 11]; **lawyer** |
| Residual items for the lawyer | (1) basis wording and balancing test, (2) is HMAC-only enough to rely on Art. 11 / reduced Art. 14 duties, (3) whether the "private exchange" reading holds when the sender is a business, (4) minors, (5) the EDPB Guidelines 1/2024 on Art. 6(1)(f), version 2.0 adopted 10 Nov 2026 (only search snippets were read; read the final text) [CITED: edpb.europa.eu, LOW] | |

**Product posture that follows:** minimal data, short life, one-time use, no follow-up messages, an always-visible objection button, and the feature flag off in production until the notice and this table have been reviewed.

## Phase dependencies to re-verify (Phases 2-5 are not built)

| Dependency | What this phase assumes | Re-read at plan time |
|------------|------------------------|----------------------|
| Phase 2 `next` allow-list | Must be extended to allow `/i/<40 hex>`; today's text: "Accept only values matching `^/(authorize\?|compte$|installer$|bienvenue$)` (extend by allow-list, never by pattern widening)" [VERIFIED: 02-RESEARCH.md:243]. `02-UI-SPEC.md` also names `/appareils`, so the final list will differ | `apps/server/src/auth/next-url.ts` |
| Phase 2 sign-in pages | How `/connexion/code` receives the address (must not be a query param), whether `/bienvenue` (display name) honours `next`, session helper name, `callAuth` signature | `auth/internal.ts`, `pages/connexion.tsx`, `pages/bienvenue.tsx` |
| Phase 2 `/installer`, `installLink()` | Reusable with a "suite d'invitation" variant (success banner, "Lire ici" first) | `pages/installer.tsx` |
| Phase 3 message model | `recipient_user_id` nullable (or state `en_attente_invitation` as in ARCHITECTURE), `holdMessage()` that encrypts under the Vault with a `kms` envelope and no recipient, `acceptMessage(messageId, userId)` expressible as a conditional statement, idempotency key, contact table shape (two rows or one), display-name charset rules | `core/*`, Vault module, migrations 0004+ |
| Phase 3 web reader (RECV-06) | Readable by the claimed recipient with no connector, copy button, SHA-256 shown | message page route |
| Phase 4 egress gate (SEC-02) and caps (SEND-05) | `create()` can call the gate and be deferred to a confirmation page; cap storage reusable | policy gate module |
| Phase 5 blocks and expiry | Block table consulted at claim; scheduled `purge()` entry; recall kills the invitation; status vocabulary for held messages | `scheduled()` handler, contact/block code |
| `log.ts` | `ROUTE_TEMPLATES` additions and event enum values for `invitation_*` (no content fields) | `apps/server/src/log.ts` |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Cap defaults (10/24 h sender, 3 for young accounts, 25 pending, 2/24 h per invitee, 200/h global, 5 OTP sends, 3 reports/30 d) | Code Example 7 | Low: tunable; owner should confirm product feel |
| A2 | Unclaimed expiry 14 days, purge grace 7 days, reports kept 90 days | GDPR, Example 7 | Medium: affects the Art. 14 "within one month" argument and the lawyer's balancing |
| A3 | Hex token is safer than base64url for WhatsApp/mail auto-linkers | Pattern 1 | Low |
| A4 | Link-preview fetchers copy `<title>`/OG into the chat card | Pitfall 3 | Low: generic head costs nothing |
| A5 | WhatsApp/in-app browsers keep a separate cookie jar from the default browser | Pitfall 7 | Medium: UX; verify on a phone in the end-of-phase check |
| A6 | A platform that sends no invitation mail avoids ePrivacy prospecting rules; the OTP mail is transactional | GDPR | High if wrong: **lawyer** |
| A7 | HMAC of an address is personal data but reduces risk and may ease Art. 14 | GDPR | Medium: **lawyer** |
| A8 | One message per invitation in v1; a second send to a pending pair returns the existing link | Pattern 5 | Low-Medium: product choice |
| A9 | The account is created at OTP verification (Phase 2 behaviour), not at the "Accepter" click | Pattern 4 / Open Q2 | Medium: INV-03 wording says acceptance creates the account |
| A10 | Pre-proof page may show the sender's display name and masked address (not title) | Pattern 3 | Medium: UI-SPEC/owner decision |
| A11 | A CNIL press report that an individual's own invitation is a "private exchange" | GDPR | Medium: secondary source only |
| A12 | Resend/mailer capacity for sign-in codes is not a new constraint here (Phase 2 A5: 100 mails/day on free tier) | Environment | Medium at launch: invitees each cost one mail |

## Open Questions (RESOLVED)

All six questions were resolved at planning time (2026-12-01) by the owner's decisions of 2026-11-30, the approved 06-UI-SPEC.md and the planner decisions recorded in 06-01-PLAN.md « Decisions adopted for this phase ».

1. **Legal sign-off before any external invitation.**
   - Known: the research lists a minimal-data design and the sources that drive it.
   - Unclear: basis wording, Art. 14 timing argument, retention of the suppression HMAC, role split for business senders.
   - Recommendation: keep `INVITATIONS_ENABLED=false` in production; get the lawyer's read of the GDPR table; allow the owner's own 2-3 contacts (milestone 1 criterion) only after the notice text ships. Roadmap already lets Phase 6 slip without blocking milestone 1.
   - **RESOLVED** (owner decision 2026-11-30; 06-01 decision P13, 06-05, 06-11): flag « false » in production vars, fail-closed `invitationsOpen` that also requires `LEGAL_RESPONSABLE` and `LEGAL_CONTACT_RGPD`, a configuration check script run by the local smoke, and the owner checklist ordering legal review → legal values → flag.
2. **"Acceptance creates the account" vs Phase 2 OTP creating the account at verification.**
   - Known: Better Auth `emailOTP` creates the user on first successful verify (Phase 2 research); the verified e-mail makes this safe (PITFALLS "No account until the address is verified by its owner" is satisfied).
   - Unclear: whether the owner wants zero account rows for someone who verifies and then clicks "Refuser".
   - Recommendation: accept the simple reading (account at proof, contact + message at acceptance) and say so in the plan; the alternative needs invitation-scoped OTP and custom user creation, which duplicates Phase 2.
   - **RESOLVED** (UI-SPEC D58 with owner rule O5; 06-01 decision P14, carried by 06-03 and 06-09): the account is created at code verification; the contact and the brief exist only after the invitee accepts AND the sender confirms on the web (P44).
3. **Pre-proof display of the sender (name + masked address).** UI-SPEC/owner to confirm; consider a stricter variant (name only) if forwarded links worry the owner.
   - **RESOLVED** (owner decision 2026-11-30, UI-SPEC O3; carried by 06-03): the sender's display name only, in the untrusted inline box; no masked address of anyone on the pre-proof landing.
4. **Sender-side surface for the link.** Tool result carries link + share links (trusted server text). A web "Mes envois" entry to re-derive/rotate the link depends on the Phase 5 sends page; confirm scope there.
   - **RESOLVED** (UI-SPEC D60, D63, D67, D73; carried by 06-06, 06-07, 06-10): the untainted tool result carries the link, the proposed text and the backup code but no wa.me or mailto URL; the web share page /partager/:id (reached from /contacts « Invitations avec un message » and /envois/:id) holds the WhatsApp and e-mail buttons; no rotation in phase 6.
5. **Does Phase 3's `send_message` accept an e-mail address as `to`?** If it takes only names/contact ids, Phase 6 must add the e-mail parameter without weakening CONT-03 (server-side resolution, no listing). Re-read Phase 3.
   - **RESOLVED** (06-01 decision P5; carried by 06-02 and 06-06): phase 3 takes a name (`to`, 2-80 characters); phase 6 adds the optional `to_email` (≤ 254) only while invitations are open (flag-off schema byte-identical), and treats a `to` containing « @ » as an address; an active contact's address takes the phase-3 path; nothing lists the address book.
6. **Real-device checks** (end of phase): link inside WhatsApp in-app browser, code from a mail app on the same phone, Team non-Owner and Free-slot-taken wording, preview card appearance in WhatsApp/iMessage.
   - **RESOLVED** (carried by 06-11 human check and 06-VALIDATION.md « Manual-Only Verifications »): checked by the owner after deployment (plan 01-07) and before the flag is turned on.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | scripts, vitest | yes | v22.23.5 | — |
| pnpm | workspace | yes | 10.28.0 | — |
| wrangler / workerd, vitest + `@cloudflare/vitest-plugin` | tests, `wrangler dev` | yes (installed in Phase 1, `apps/server/node_modules` present) | per Phase 1 | — |
| `node:sqlite` | SQL experiments | yes | Node 22.23 | run in vitest |
| Cloudflare account / real D1, cron | deploy, scheduled purge in prod | no | — | local D1; test `purge()` as a function; `scheduled()` via the plugin's scheduled helper if available [ASSUMED] |
| Real mailer, real Claude, real WhatsApp | end-to-end | no | — | Phase 2 `EmailSender` test outbox; human end-of-phase check |

**Missing dependencies with no fallback:** none for building and verifying locally.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd, D1/KV) as in Phase 1/2; storage is shared between tests of one file `[CITED: 02-RESEARCH.md Pitfall 2]`, so use unique addresses/IPs or `DELETE FROM` in `beforeEach` |
| Config file | `apps/server/vitest.config.ts` (add bindings `INVITATION_SECRET`, `INVITATIONS_ENABLED: "true"`; reuse Phase 2's test outbox) |
| Quick run command | `pnpm --filter @relay/server exec vitest run test/invitation-<file>.test.ts` |
| Full suite command | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| INV-01 | Send to unknown address creates invitation + held message, returns link + code + `wa.me`/`mailto` strings; mailer outbox stays empty (platform writes nothing) | integration | `vitest run test/invitation-create.test.ts` | Wave 0 |
| INV-01 | Replay of the same send returns the byte-identical link, no second row, no second cap unit | integration | same file | Wave 0 |
| INV-01 | Existing-account address and unknown address return the same response shape | integration | same file | Wave 0 |
| INV-01 | Tainted session: no link until the Phase 4 confirmation; no invitation row visible as claimable | integration | `vitest run test/invitation-egress.test.ts` | Wave 0 (needs Phase 4) |
| INV-01 | DB holds `token_hash`/`code_hash`/HMAC only: scanning every table for the raw token, the code and the canary address finds nothing | integration | `vitest run test/invitation-privacy.test.ts` | Wave 0 |
| INV-02 | `GET`/`HEAD` x N with scanner UAs leave all rows byte-identical (snapshot before/after) and return no content canary, no title, generic `<title>`, no OG | integration | `vitest run test/invitation-landing.test.ts` | Wave 0 |
| INV-02 | Unknown/expired/revoked/claimed tokens: identical status + body | integration | same file | Wave 0 |
| INV-02 | Wrong address and right address give identical response; OTP mail only for the match; per-invitation OTP cap | integration | `vitest run test/invitation-proof.test.ts` | Wave 0 |
| INV-02 | Session for another address cannot see the preview nor claim (generic page, 0 rows changed) | integration | same file | Wave 0 |
| INV-02 | Backup code lookup works, normalises case/dashes/I,L,O, rate-limited | integration | `vitest run test/invitation-code.test.ts` | Wave 0 |
| INV-02 | Origin check on POSTs; token/path regex rejects malformed input before any DB read | integration | `vitest run test/invitation-landing.test.ts` | Wave 0 |
| INV-03 | Claim creates mutual contact + releases message in one batch; second claim and `Promise.all` race produce exactly one winner; expired = no change | integration | `vitest run test/invitation-claim.test.ts` | Wave 0 |
| INV-03 | Blocked sender: no contact, generic page, sender still "en attente" | integration | same file | Wave 0 (needs Phase 5) |
| INV-03 | Post-claim page: prefill link equals `installLink()`, "Lire ici" opens the web reader showing the text with the same SHA-256, copyable prompt contains no third-party text | integration | `vitest run test/invitation-after.test.ts` | Wave 0 |
| INV-04 | 10th invitation ok, 11th refused with factual message and next-available time (fake clock, rolling window); concurrent `Promise.all` cannot exceed the cap | integration | `vitest run test/invitation-caps.test.ts` | Wave 0 |
| INV-04 | Young-account cap, per-invitee cap, global breaker, kill switch (`INVITATIONS_ENABLED=false` creates nothing, landing shows generic page) | integration | same file | Wave 0 |
| INV-04 | Refuse-and-suppress then new send: success shape, nothing created; report revokes + counts; 3 reports suspend sender | integration | `vitest run test/invitation-abuse.test.ts` | Wave 0 |
| privacy | `purge()` at `expires_at + grace` removes rows, HMACs, hints and shreds the held message; suppression kept | integration | `vitest run test/invitation-purge.test.ts` | Wave 0 |
| unit | `normalizeEmail`, `maskEmail`, code encode/normalise (no modulo bias), `deriveLink` stability/rotation, `waLink`/`mailtoLink` round trip | unit | `vitest run test/invitation-crypto.test.ts` | Wave 0 |
| logs | canary token/code/address never appear in captured console output; route templates only | integration | extend `test/log.test.ts` | exists, extend |

### Sampling Rate
- **Per task commit:** the single test file touched.
- **Per wave merge:** full suite + typecheck + biome.
- **Phase gate:** full suite green, Phase 2 `smoke-local.sh` extended with create -> landing -> OTP (dev mailbox) -> claim, then the human device checklist (Open Question 6) before `/gsd-verify-work`.

### Wave 0 Gaps
- [ ] `test/helpers/invitation.ts`: create sender session + invitation, read the OTP from the Phase 2 test outbox, snapshot-all-tables helper.
- [ ] Fake-clock pattern (Phase 2 Code Example 4: `vi.useFakeTimers({ toFake: ["Date"] })`).
- [ ] Phase 3/4/5 fixtures (held message, tainted session, block row) once those phases exist.
- [ ] Bindings `INVITATION_SECRET`, `INVITATIONS_ENABLED` in `vitest.config.ts`, `.dev.vars.example`, regenerated `worker-configuration.d.ts`.

## Security Domain

### Applicable ASVS Categories (`security_asvs_level: 1`, `security_enforcement: true`)

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Phase 2 `emailOTP` (hashed OTP, 3 attempts, D1 rate limit); proof bound to the invited address by HMAC; no passwordless link login |
| V3 Session Management | yes | Better Auth session; claim requires session + `emailVerified`; no session created from the link |
| V4 Access Control | yes | Claim/preview only if `HMAC(session email) == invitee_hmac`; sender-only endpoints keyed by session user (IDOR-safe); revoke/rotate by owner only |
| V5 Input Validation | yes | zod: token `^[0-9a-f]{40}$`, code `^[0-9A-HJKMNP-TV-Z]{12}$` after normalisation, `z.email()`, report reason enum; `hono/jsx` escaping for sender name |
| V6 Cryptography | yes | WebCrypto HMAC-SHA-256 / SHA-256 / CSPRNG; constant-time compare; no custom primitive; OTP and cookies inside Better Auth |
| V7 Error handling / logging | yes | route templates only; generic error pages; extended canary tests |
| V8 Data protection | yes | `no-store`, `no-referrer`, `noindex`; address never stored clear; purge schedule |
| V11 Business logic | yes | caps in SQL, idempotent claim, one pending per pair, kill switch, suppression |
| V13 API / web service | yes | Origin check on every POST; no state change on GET/HEAD |
| V14 Config | yes | `INVITATION_SECRET` as secret with sub-keys; feature flag default off in prod |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Scanner / previewer burns the invite | DoS | GET/HEAD read-only; secret = mailbox proof (Pattern 3) |
| Link forwarded to a third party | Info disclosure / Spoofing | Pre-proof page shows allow-listed metadata only; claim bound to invited address |
| Account binding (victim ties attacker's inbox) | Spoofing / Elevation | Link never signs in; Phase 2 consent names the account; verified e-mail required |
| Prompt-injected invite to attacker address | Info disclosure | Phase 4 egress confirmation shows the exact address; link revealed after confirmation |
| Phishing carried by our domain | Spoofing | No sender text pre-proof; post-proof text in `.untrusted` box, no links/images; fixed share template; no open redirect |
| Mail bombing the invitee through OTP sends | DoS | Send only on HMAC match; per-invitation and per-IP caps; Better Auth rate limit |
| Address enumeration (account exists? address matches?) | Info disclosure | Uniform responses and uniform creation shape; consistent timing where feasible |
| Invite spam / account farms | DoS / Abuse | Rolling caps, young-account cap, per-invitee cap, global breaker, suppression, reports, suspension |
| Token guessing | Elevation | 160-bit token, 60-bit code with rate limits; generic failure; hashes only at rest |
| Token in logs / Referer / history | Info disclosure | route templates, `no-referrer`, `no-store`; address never in URL |
| Held content persists after expiry/recall | Info disclosure | single `releaseOrExpire` path, crypto-shred, purge test |
| CSRF on accept/refuse/report | Tampering | Origin check + `SameSite=Lax` session; destructive/decision actions are POST |

## Sources

### Primary (HIGH confidence)
- `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md` (Phase 6), `.planning/STATE.md`, `.planning/research/{PITFALLS,FEATURES,SUMMARY,ARCHITECTURE}.md` (invitation, scanner, GDPR passages), `.planning/phases/02-compte-et-connecteur/{02-RESEARCH,02-UI-SPEC,02-PATTERNS,02-VALIDATION}.md`, `apps/server/src/log.ts` (read this session).
- `better-auth@1.7.28` tarball (`npm pack`, scratchpad): `package/dist/plugins/email-otp/routes.mjs` e-mail lowercasing.
- `node:sqlite` run (Code Examples 3-4) and Node `crypto` HMAC run (Example 1), scratchpad `exp.mjs`.
- https://developers.cloudflare.com/d1/worker-api/d1-database/ (batch = transaction, rollback on a failing statement, sequential execution)
- https://faq.whatsapp.com/en/general/26000030 (`wa.me/?text=` without number)

### Secondary (MEDIUM confidence)
- https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html (CSPRNG, single use, expiry, no-referrer, uniform response; does not prescribe hashing or length)
- https://docs.descope.com/flows/use-cases/email-scanner (scanners may consume one-time tokens; intermediate screen with a button)
- https://community.auth0.com/t/safelink-process-with-microsoft-outlook/142113 and the Microsoft Tech Community / Supabase threads listed in PITFALLS (community reports, no Microsoft documentation)
- https://www.cnil.fr/fr/cnil-direct/question/quelles-sont-les-regles-suivre-en-matiere-de-parrainage (undated page) and https://www.cnil.fr/la-prospection-commerciale-par-courrier-electronique
- https://gdpr-info.eu/art-14-gdpr/ (text of Art. 14)
- https://www.hunton.com/privacy-and-cybersecurity-law-blog/belgian-dpa-sanctions-social-media-company-for-unlawful-processing-of-personal-data-in-connection-with-invite-a-friend-function (secondary summary of the Belgian decision)

### Tertiary (LOW confidence)
- Clubic article via search result (CNIL and "échange privé"), EDPB Guidelines 1/2024 v2.0 (snippets only), blog guides on `wa.me` (superseded by the FAQ above).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, no new package; reuse of Phase 1/2 choices.
- Architecture (derive/hash, read-only GET, bound proof, guarded batch, capped insert): HIGH on mechanics (SQL executed), MEDIUM on integration (Phases 2-5 unbuilt).
- Pitfalls: MEDIUM-HIGH; device/in-app-browser and preview behaviours are `[ASSUMED]`.
- GDPR: LOW-MEDIUM; regulator and secondary sources only; **lawyer required** before the first external invitation.

**Research date:** 2026-11-30
**Valid until:** 2026-12-14 for the Better Auth/Cloudflare facts (fast-moving); re-read Phases 2-5 outputs before planning regardless of date.
