# Phase 7 — Publishing hopbrief.com (owner input and orchestrator deploy steps)

> Written at planning time (2026-12-01) from 07-UI-SPEC.md D101 and D107; **updated by plan 07-09 (2026-12-02) to the scripts as built.**
> **No phase-7 plan changes production routes.** Adding the apex and `www` custom domains is this document's deploy step, run by the orchestrator only, after phase 7 is verified and the four publisher values exist.
> Until then the app (`https://app.hopbrief.com`, connector `/mcp`) can be deployed with the phase-7 restyle on its own: the footer link « Mentions légales » stays hidden while the publisher values are empty (07-01 decision B7), so no page links to a host that does not answer.
> The committed `apps/server/wrangler.jsonc` keeps the four `LEGAL_*` values **empty** and **no apex or `www` route**. That state is deliberate and must not be "completed" by anyone but the owner.

## 1. Owner input (blocks the apex deploy, D107)

The owner fills exactly **four** variables, in the `vars` block of `apps/server/wrangler.jsonc` (each currently `""`):

| Variable | What the owner supplies | Shown on `/mentions-legales` |
|---|---|---|
| `LEGAL_PUBLISHER` | Name of the publisher: the person (« Prénom Nom, entrepreneur individuel ») or the company (name and legal form, capital, RCS if any) | « Éditeur » (« Ce site est édité par {LEGAL_PUBLISHER}, {LEGAL_ADDRESS}. ») |
| `LEGAL_ADDRESS` | Postal address of the publisher | « Éditeur » |
| `LEGAL_DIRECTOR` | Name of the publication director | « Directeur de la publication » |
| `LEGAL_CONTACT_EMAIL` | A contact address that is **read** (dedicated address recommended, for example on `hopbrief.com` with a mailbox or forwarding: the Resend setup only **sends** from `hopbrief.com`). It becomes a `mailto:` link | « Contact » |

Rules for the values:

- They are public by nature (LCEN): they live in `wrangler.jsonc` `vars`, never in a secret.
- A value counts as filled only if it is non-empty and contains neither `{` nor `[À`. Anything else is treated as unresolved.
- Nothing in the repository, the tests or the scripts invents a value: with an empty value the page shows « [À COMPLÉTER PAR LE PORTEUR] » in its place, `check-site-config.ts` refuses to deploy the apex routes, and `check-site.ts --publish` fails on a page that still shows the placeholder.
- There is no separate SIRET or capital variable. If the owner's status requires them (company), they go inside `LEGAL_PUBLISHER`.

Also at publication (decision B8): check the host block against Cloudflare's current legal notice. The page shows « Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis. » (constant `HOST_FR` in `apps/server/src/site/legal.tsx`). If the address changed, correct that constant. This is a deploy checklist item only: no « à vérifier » text is ever rendered on the page.

## 2. Orchestrator steps (in this order)

1. **Preconditions.** Phase 7 verified (07-10 human check answered for the local items). On the commit to deploy:
   - `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` green.
   - `bash apps/server/scripts/site-local.sh` (starts a second local `wrangler dev` on port 8788, treats `localhost:8788` as the apex, contacts no production host, stops what it started). Expected output, in order: `ok landing`, `ok legal`, `ok isolation`, `ok robots`, `ok assets`, `ok theme`, `SITE OK`, then the publish gate run prefixed `publish: ` and one final line:
     - while the four values are empty (today): `publish: ok landing`, `publish: FAIL legal`, then `publish gate refuses placeholders`. This is the **expected** result before step 2.
     - once the four values are filled in `wrangler.jsonc`: `publish: ok landing` … `publish: SITE OK`, then `publish gate passes filled values`.
     - any other ending (`site-local: the preview host was not served as the site`, `site-local: port 8788 is already in use by another process; stop it first`, `site-local: the publish gate did not …`) stops the deploy.
   - `www` cannot be checked locally (the preview rewrites the request host to `localhost:8788`); the `www` → apex 301 is covered by `test/site-hosts.test.ts` and checked for real in step 8.
2. **Fill the four values** in `apps/server/wrangler.jsonc` `vars` (owner-supplied only); commit (`chore(deploy): publisher values for hopbrief.com`). Re-run `bash apps/server/scripts/site-local.sh`: it must now end with `publish gate passes filled values`.
3. **Check before routing:** `node apps/server/scripts/check-site-config.ts` must print exactly `site config OK (apex routes: no)`.
4. **DNS (Cloudflare zone `hopbrief.com`).** Make sure no A, AAAA or CNAME record already exists on `hopbrief.com` (apex) or `www.hopbrief.com`: a Worker custom domain creates its own record and refuses to attach over an existing one. Leave the Resend records (MX, SPF/TXT, DKIM) untouched.
5. **Routes.** In `apps/server/wrangler.jsonc`, keep `{ "pattern": "app.hopbrief.com", "custom_domain": true }` first and add `{ "pattern": "hopbrief.com", "custom_domain": true }` and `{ "pattern": "www.hopbrief.com", "custom_domain": true }`. Commit (`chore(deploy): route hopbrief.com and www to the Worker`).
6. **Check after routing:** `node apps/server/scripts/check-site-config.ts` must print exactly `site config OK (apex routes: yes)`. Any other line (`site config: legal values unresolved`, `site config: app host listed`, `site config: site base not listed`, `site config: unreadable`) stops the deploy. With empty values and the routes added, the line is `site config: legal values unresolved`: the apex can never ship with the placeholder.
7. **Deploy** with the usual command (`pnpm --filter @relay/server exec wrangler deploy`). Phase 7 has no D1 migration and no new secret.
8. **Post-deploy checks:**
   - `node apps/server/scripts/check-site.ts https://hopbrief.com --publish --www https://www.hopbrief.com` must print, in order, `ok landing`, `ok legal`, `ok isolation`, `ok robots`, `ok assets`, `ok theme`, `ok www`, `SITE OK`. A `FAIL <name>` line names the step that failed and nothing else (no header, cookie or body is ever printed): `landing` (status, strict page CSP, `Cache-Control: no-cache`, a `<h1`, no `<script`, no cross-origin `src` or stylesheet link, at most 60 000 bytes), `legal` (status 200, no « [À COMPLÉTER » with `--publish`), `isolation` (`/mcp`, `/authorize`, both `/.well-known` documents, `POST /token` and `POST /register` must be 404 without `WWW-Authenticate`), `robots`, `assets` (stylesheet, favicon, and `/assets/push/sw.js` must be 404 on the apex), `theme` (`POST /apparence` answers 303 with an `apparence=clair` cookie, and 403 from a foreign origin), `www` (301 to the apex path). Exit status is 1 at the first failure.
   - `node apps/server/scripts/smoke.ts --from-config` (or `--public https://app.hopbrief.com`) prints `SMOKE PUBLIC OK https://app.hopbrief.com`: the connector host is unchanged.
   - From Claude: the connector `https://app.hopbrief.com/mcp` still lists the tools of the account (no change expected).
9. **Record** in STATE.md (orchestrator): Worker version, commit, `SITE OK`, `SMOKE PUBLIC OK`.

## 3. Owner's checks after the deploy (07-10 human check, deployed items)

- `https://hopbrief.com` on a phone and on a computer, theme « Sombre », « Clair » and « Comme l'appareil » round trip.
- `https://www.hopbrief.com` lands on `https://hopbrief.com`.
- `https://hopbrief.com/mentions-legales` shows the four values, no placeholder, and the contact is a working `mailto:` link.
- The favicon in a real browser tab (light and dark browser themes).
- « Créer un compte » leads to `https://app.hopbrief.com/connexion?next=/installer`.
- Search engines: the landing and the legal page carry `index, follow`, a canonical URL on `https://hopbrief.com` and Open Graph tags (no image yet); the application pages stay `noindex`. A preview image can be added later as a bundled same-origin PNG.

## 4. Rollback

Remove the two routes added in step 5 and deploy again: the apex and `www` stop answering; the app host and the connector are untouched (host dispatch only serves the site on the hosts listed in `SITE_HOSTS`, and the connector host can never be one of them).
