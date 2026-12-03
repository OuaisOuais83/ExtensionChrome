---
quick_id: 2026-12-03-no-transform
phase: quick
subsystem: worker-entry
tags: [security, cloudflare, csp, third-party-script, cache-control, smoke]
status: complete
date: 2026-12-03
finding: le bord Cloudflare injectait une balise Web Analytics tierce dans le HTML des deux hôtes
branch: claude/friendly-wright-4kg7lv
plan_head_before: cc800e215870d0ef9aaac88c7c39f63a1528170f
plan_head_after: 8c9fe2c75b8ec604e5a7a2f6e0f2600a4a068835
commits:
  - f939b3e test(quick-no-transform) RED — chaque réponse HTML des deux hôtes porte no-transform
  - faf73f9 fix(quick-no-transform) GREEN — no-transform sur chaque réponse HTML, ajouté à l'entrée du Worker
  - 8c9fe2c test(quick-no-transform) — le smoke public exige no-transform sur une page app et une page de l'apex
key-files:
  created:
    - apps/server/src/no-transform.ts
    - apps/server/test/no-transform.test.ts
  modified:
    - apps/server/src/index.ts
    - apps/server/scripts/smoke.ts
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/site-sweep.test.ts
    - apps/server/test/ui-pages.test.ts
    - apps/server/test/invite-scanner.test.ts
actuals:
  tokens: 9500
  tasks: 3
  commits: 3
---

# Quick task 2026-12-03 : `no-transform` sur chaque réponse HTML

## Problème

En production, le bord Cloudflare injecte dans tout HTML servi à une requête de navigateur
(`Accept: text/html`), sur `app.hopbrief.com` et `hopbrief.com`, un
`<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/…" data-cf-beacon=…>`.
La CSP le bloque, mais le produit promet aucun script tiers et le smoke public échouait
(« /assistants carries a script element »). Les réglages de zone donnent `rum=off`, la source de
l'injection n'est pas identifiée. Cloudflare respecte `Cache-Control: no-transform` pour ne pas
modifier le contenu au bord.

## Ce qui a changé

- `apps/server/src/no-transform.ts` : `withNoTransform(response)` ajoute `no-transform` au
  `Cache-Control` des seules réponses `text/html` (en-tête créé s'il manque, aucun doublon, statut,
  corps, autres en-têtes et chaque `Set-Cookie` conservés). Toute autre réponse est rendue telle
  quelle (même objet).
- `apps/server/src/index.ts` : appliqué une seule fois en sortie de `fetch`, pour l'hôte app (pages,
  consentement, statuts et erreurs, notifications) comme pour l'apex. Aucune route ne peut l'oublier.
  Le JSON, les ressources statiques, MCP, les points OAuth, `.zip` et `.md` ne bougent pas.
- `apps/server/scripts/smoke.ts` : `no-transform` exigé sur `/assistants` et les deux guides ; les
  contrôles « aucun élément script » restent, avec en plus l'absence de `cloudflareinsights` et de
  `data-cf-beacon` ; nouvelle étape `apex-no-transform` (`/` de `SITE_BASE_URL` : 200, `no-transform`,
  aucun script). L'étape est sautée en local avec une ligne visible, un `wrangler dev` n'ayant pas
  d'hôte apex (un `Host: hopbrief.com` local est redirigé vers `/installer`).
- `wrangler.jsonc` non touché.

## Tests

- RED : `no-transform.test.ts` (module absent ; unités de `withNoTransform`, passage par l'entrée sur
  l'hôte app et l'apex, JSON, assets et robots sans la directive), assertion `no-transform` ajoutée à
  `copy-csp.test.ts` (chaque état de chaque route GET de `app.routes`) et à `site-sweep.test.ts` (les
  pages de l'apex dans les trois thèmes).
- GREEN : presque tous les tests passent par `SELF.fetch`, donc par l'entrée du Worker : les
  assertions de `Cache-Control` exact des pages HTML ont été mises à jour délibérément
  (`no-store, no-transform`, `no-cache, no-transform`), dans 18 fichiers. Restent inchangées : les
  redirections (303/302, sans corps HTML, donc sans la directive) et les réponses prises directement
  sur l'app Hono avec un `env` personnalisé (`viaApp` dans `ui-pages.test.ts`), qui n'ont pas
  traversé l'entrée. `invite-scanner.test.ts` : l'aide `expectLinkPageHeaders` prend la valeur
  attendue (`no-store` pour les deux redirections).
- Vérifications finales : `pnpm -r --workspace-concurrency=1 run test` (167 fichiers, 4627 tests,
  suites `node --test` des scripts comprises), `pnpm -r run typecheck`, `pnpm exec biome check .`
  (0 erreur, 4 infos préexistantes), `bash apps/server/scripts/smoke-local.sh` (SMOKE OK et SMOKE
  PUBLIC OK).

## Décision

Voir STATE.md. L'orchestrateur a aussi désactivé le réglage `email_obfuscation` de la zone (il
réécrirait les adresses e-mail en un script, bloqué lui aussi). `no-transform` couvre ces
réécritures du bord côté Worker ; le réglage de zone est la ceinture, l'en-tête les bretelles.

## Deviations from Plan

None - plan executed exactly as written. (Le choix de l'enveloppe à l'entrée du Worker plutôt que
dans l'app Hono impose la mise à jour des assertions exactes, ce que la consigne prévoyait pour les
tests qui passent par l'entrée.)

## Reste à faire par l'orchestrateur

- Déployer (non fait ici), puis lancer `node apps/server/scripts/smoke.ts --from-config` : l'étape
  `apex-no-transform` ne s'exerce qu'avec une base déployée.
- Vérifier au bord que `Cache-Control` revient avec `no-transform` et que la balise a disparu ; si
  l'injection persiste malgré l'en-tête, la source n'est pas un traitement de contenu de la zone.

## Known Stubs

None.

## Self-Check: PASSED
