# Phase 7 — Publishing hopbrief.com (owner input and orchestrator deploy steps)

> Written at planning time (2026-12-01) from 07-UI-SPEC.md D101 and D107; plan 07-09 updates every command to the scripts as built.
> **No phase-7 plan changes production routes.** Adding the apex and `www` custom domains is this document's deploy step, run by the orchestrator only, after phase 7 is verified and the four publisher values exist.
> Until then the app (`https://app.hopbrief.com`, connector `/mcp`) can be deployed with the phase-7 restyle on its own: the footer link « Mentions légales » stays hidden while the publisher values are empty (07-01 decision B7), so no page links to a host that does not answer.

## 1. Owner input (blocks the apex deploy, D107)

| Variable (`apps/server/wrangler.jsonc` → `vars`) | What the owner supplies | Shown on |
|---|---|---|
| `LEGAL_PUBLISHER` | Name of the publisher: the person (« Prénom Nom, entrepreneur individuel ») or the company (name and legal form, capital, RCS if any) | `/mentions-legales` « Éditeur » |
| `LEGAL_ADDRESS` | Postal address of the publisher | « Éditeur » |
| `LEGAL_DIRECTOR` | Name of the publication director | « Directeur de la publication » |
| `LEGAL_CONTACT_EMAIL` | A contact address that is read (dedicated address recommended, for example on `hopbrief.com` with a mailbox or forwarding: the Resend setup only **sends** from `hopbrief.com`) | « Contact » (mailto link) |

These values are public by nature (LCEN): they live in `wrangler.jsonc` vars, never in a secret. While any of them is empty, `/mentions-legales` renders « [À COMPLÉTER PAR LE PORTEUR] » in its place and the checks below refuse to publish.

Also at publication (decision B8): check the host block against Cloudflare's current legal notice — « Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis » — and correct `src/site/legal.tsx` if the address changed.

## 2. Orchestrator steps (in this order)

1. **Preconditions.** Phase 7 verified (07-10 human check answered for the local items). On the commit to deploy: `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` green; `bash apps/server/scripts/site-local.sh` prints `SITE OK`.
2. **Fill the four values** in `apps/server/wrangler.jsonc` `vars`; commit (`chore(deploy): publisher values for hopbrief.com`).
3. **Check before routing:** `node apps/server/scripts/check-site-config.ts` must print exactly `site config OK (apex routes: no)`.
4. **DNS (Cloudflare zone `hopbrief.com`).** Make sure no A, AAAA or CNAME record already exists on `hopbrief.com` (apex) or `www.hopbrief.com`: a Worker custom domain creates its own record and refuses to attach over an existing one. Leave the Resend records (MX, SPF/TXT, DKIM) untouched.
5. **Routes.** In `apps/server/wrangler.jsonc`, keep `{ "pattern": "app.hopbrief.com", "custom_domain": true }` first and add `{ "pattern": "hopbrief.com", "custom_domain": true }` and `{ "pattern": "www.hopbrief.com", "custom_domain": true }`. Commit (`chore(deploy): route hopbrief.com and www to the Worker`).
6. **Check after routing:** `node apps/server/scripts/check-site-config.ts` must print exactly `site config OK (apex routes: yes)`. Any other line (`site config: legal values unresolved`, `site config: app host listed`, `site config: site base not listed`, `site config: unreadable`) stops the deploy.
7. **Deploy** with the usual command (`pnpm --filter @relay/server exec wrangler deploy`). Phase 7 has no D1 migration and no new secret.
8. **Post-deploy checks:**
   - `node apps/server/scripts/check-site.ts https://hopbrief.com --publish --www https://www.hopbrief.com` prints `SITE OK` (landing under the strict CSP, legal page without placeholder, `/mcp` and every OAuth endpoint 404 without `WWW-Authenticate`, robots, assets, theme form, `www` → apex 301).
   - `node apps/server/scripts/smoke.ts --from-config` (or `--public https://app.hopbrief.com`) prints `SMOKE PUBLIC OK https://app.hopbrief.com`: the connector host is unchanged.
   - From Claude: the connector `https://app.hopbrief.com/mcp` still lists the tools of the account (no change expected).
9. **Record** in STATE.md (orchestrator): Worker version, commit, `SITE OK`, `SMOKE PUBLIC OK`.

## 3. Owner's checks after the deploy (07-10 human check, deployed items)

- `https://hopbrief.com` on a phone and on a computer, theme « Sombre », « Clair » and « Comme l'appareil » round trip.
- `https://www.hopbrief.com` lands on `https://hopbrief.com`.
- `https://hopbrief.com/mentions-legales` shows the four values, no placeholder.
- The favicon in a real browser tab (light and dark browser themes).
- « Créer un compte » leads to `https://app.hopbrief.com/connexion?next=/installer`.

## 4. Rollback

Remove the two routes added in step 5 and deploy again: the apex and `www` stop answering; the app host and the connector are untouched (host dispatch only serves the site on the hosts listed in `SITE_HOSTS`, and the connector host can never be one of them).
