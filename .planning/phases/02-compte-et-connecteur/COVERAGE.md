# API Coverage — Phase 2 (Better Auth, Google OAuth, Resend, serveur OAuth du connecteur, ressources statiques Cloudflare, lien d'installation claude.ai)

> Full coverage by default. Opt-outs are explicit, reasoned decisions.
> Surfaces: `better-auth` 1.7.28 (identity library and its HTTP endpoints), Google OAuth 2.0 / OpenID Connect (through Better Auth), Resend e-mail API (`POST /emails` over fetch), `@cloudflare/workers-oauth-provider` 1.4.0 (re-decided from the Phase 1 matrix), Cloudflare Workers static assets, claude.ai custom-connector install link. Plans: 02-01 to 02-08.

## Better Auth 1.7.28 (identity)

| capability | decision | reason |
|---|---|---|
| emailOTP sign-in (6 digits, hashed, 3 attempts, 10 min) | INTEGRATE | |
| sessions (cookie, getSession, sign-out, updateAge) | INTEGRATE | |
| update-user (display name) | INTEGRATE | |
| Google social sign-in with linking of verified e-mails | INTEGRATE | |
| rate limiting with database storage | INTEGRATE | |
| trusted origins / origin check | INTEGRATE | |
| database hooks (account.create.before) and user.validateUserInfo | INTEGRATE | |
| built-in Kysely D1 dialect (database: env.DB) | INTEGRATE | |
| schema validation (validateSchema) | INTEGRATE | used only by the contract test; off in production (research Pitfall 1) |
| logger hook | INTEGRATE | rerouted to the metadata-only log seam |
| emailOTP types email-verification and forget-password | OPT-OUT | not needed — no password exists; only the sign-in type is accepted (research Pitfall 10) |
| email and password sign-in | OPT-OUT | explicitly out of scope — AUTH-01 is passwordless |
| magicLink plugin | OPT-OUT | not needed — GET verification is consumed by mail scanners (research, PITFALLS P10); emailOTP chosen |
| other social providers | OPT-OUT | not needed yet — AUTH-01 names Google only |
| list-sessions / revoke-session / revoke-other-sessions endpoints | OPT-OUT | not needed yet — the account page lists connected Claudes (OAuth grants), not web sessions; endpoints kept non-public (02-06 allow-list) |
| change-email, delete-user | OPT-OUT | not needed yet — no account settings page in milestone 1; endpoints non-public |
| other plugins (2FA, passkey, organization, admin, JWT, OIDC, MCP) | OPT-OUT | not needed — the OAuth authorization server is workers-oauth-provider (Phase 1 decision); no team accounts in milestone 1 |
| telemetry | OPT-OUT | explicitly out of scope — disabled (no third-party reporting) |
| @better-auth/cli schema generation | OPT-OUT | not needed — migration 0002 generated once with getMigrations and pinned by the contract test |
| Drizzle adapter | OPT-OUT | not needed — research A6 (built-in D1 dialect, raw SQL migrations) |

## Google OAuth 2.0 / OpenID Connect (through Better Auth)

| capability | decision | reason |
|---|---|---|
| authorization code flow with PKCE and state | INTEGRATE | |
| token endpoint (code exchange) | INTEGRATE | |
| id_token claims (sub, email, email_verified, name) | INTEGRATE | |
| scopes openid, email, profile | INTEGRATE | |
| profile picture | OPT-OUT | not needed — avatar dropped (mapProfileToUser → image null), no third-party image on our pages |
| access/refresh token storage for later Google API calls | OPT-OUT | explicitly out of scope — the app never calls Google again; tokens nulled before storage |
| incremental authorization (include_granted_scopes) | OPT-OUT | not needed — fixed minimal scopes |
| Google One Tap / ID token sign-in | OPT-OUT | not needed — requires client JavaScript, banned on milestone 1 pages (UI-SPEC) |

## Resend e-mail API

| capability | decision | reason |
|---|---|---|
| POST /emails (from, to, subject, text, html) | INTEGRATE | |
| API key authentication (Bearer) | INTEGRATE | |
| verified sending domain (SPF/DKIM) | INTEGRATE | owner setup at deploy time (02-08 user_setup, plan 01-07) |
| Idempotency-Key header | OPT-OUT | not needed yet — one sign-in mail per explicit user request; a duplicate only sends a second code |
| batch sending, scheduling, templates, attachments, tags | OPT-OUT | not needed yet — one plain transactional mail; notification templates arrive in phase 3 |
| webhooks (delivery, bounce, complaint events) | OPT-OUT | not needed yet — deliverability monitoring belongs to the public launch (PUB-02) |
| audiences, contacts, broadcasts | OPT-OUT | explicitly out of scope — no marketing e-mail |
| official `resend` SDK and `react-email` | OPT-OUT | not needed yet — one endpoint over fetch (research Standard Stack); revisit in phase 3 |

## workers-oauth-provider 1.4.0 (re-decided from the Phase 1 matrix for this phase)

| capability | decision | reason |
|---|---|---|
| consent helpers (parse, describe, begin, approve, deny, complete) | INTEGRATE | |
| grant metadata and props | INTEGRATE | props { userId, authorizedAt }, metadata without personal data |
| listUserGrants / revokeGrant | INTEGRATE | AUTH-05 (was OPT-OUT "not needed yet" in Phase 1) |
| unwrapToken | INTEGRATE | test-only pinning of the token format |
| tokenExchangeCallback | INTEGRATE | D1 grant mirror, absolute cap, revocation guard |
| accessTokenTTL / refreshTokenTTL / refreshTokenIdleTTL | INTEGRATE | 3 600 s / 90 days / 90 days sliding (research A2) |
| OAuthError from callbacks (invalid_grant, temporarily_unavailable) | INTEGRATE | |
| remembered consent (isConsentRemembered / rememberConsent) | OPT-OUT | explicitly out of scope — AUTH-03 wants the consent screen every time (research Deferred Ideas) |
| revokeExistingGrants on completeAuthorization | OPT-OUT | not needed — would sign the user's other Claude installations out (research Pitfall 9) |
| upstream sign-in (beginUpstream / finishUpstream) | OPT-OUT | not needed — Better Auth handles Google before /authorize |
| purgeExpiredData | OPT-OUT | not needed yet — KV TTLs cover the volume; scheduled purge arrives with message expiry (phase 5) |
| token exchange (RFC 8693), Enterprise-Managed Authorization | OPT-OUT | not needed — no downstream API, no enterprise customer |

## Cloudflare Workers static assets

| capability | decision | reason |
|---|---|---|
| assets directory with ASSETS binding | INTEGRATE | |
| _headers file (cache rules) | INTEGRATE | |
| ASSETS.fetch from the Worker (screenshot existence check) | INTEGRATE | |
| _redirects file | OPT-OUT | not needed — the only redirect (/ → /installer) is in the Worker; no cross-host redirect allowed |
| run_worker_first / SPA fallback | OPT-OUT | not needed — no client application in milestone 1 |

## claude.ai custom-connector install link

| capability | decision | reason |
|---|---|---|
| prefill link (modal=add-custom-connector, connectorName, connectorUrl) | INTEGRATE | |
| organisation admin link (admin-settings/connectors) | OPT-OUT | not needed yet — the organisation section tells members to send the page to their Owner; the admin variant is reconciled at the real-account check (plan 01-07) |
| Claude Code `claude mcp add --transport http` command | INTEGRATE | |
