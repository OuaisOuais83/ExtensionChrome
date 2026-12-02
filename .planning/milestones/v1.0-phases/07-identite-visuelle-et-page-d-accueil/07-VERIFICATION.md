---
phase: 07-identite-visuelle-et-page-d-accueil
verified: 2026-12-02T03:00:00Z
status: human_needed
score: 3/4 must-haves verified
covered_files:
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-01-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-01-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-02-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-02-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-03-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-03-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-04-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-04-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-05-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-05-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-06-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-06-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-07-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-07-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-08-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-08-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-09-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-09-SUMMARY.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-10-PLAN.md"
  - ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-10-SUMMARY.md"
  - "apps/server/public/assets/relay.css"
  - "apps/server/src/index.ts"
  - "apps/server/src/site/app.tsx"
  - "apps/server/src/site/config.ts"
  - "apps/server/src/site/demo.tsx"
  - "apps/server/src/site/landing.tsx"
  - "apps/server/src/site/layout.tsx"
  - "apps/server/src/site/legal.tsx"
  - "apps/server/src/ui/brand.tsx"
  - "apps/server/src/ui/figures.tsx"
  - "apps/server/src/ui/page.tsx"
  - "apps/server/src/ui/theme.tsx"
  - "apps/server/wrangler.jsonc"
covered_digest: "v4:sha256:a0c47fe484a2ecf675a6523dbe6beefbe18263e6c607a04e262d01ed6aa69623"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Approbation visuelle de l'identité (accueil et application, sombre et clair) sur les captures de 07-10-SUMMARY.md"
    expected: "L'identité convient (logo, teal, grande typographie, démo Léa vers Paul, trois figures) ; rien ne rappelle Linear, Claude ou Anthropic au-delà de l'inspiration ; l'encadré « contenu non vérifié » se distingue nettement des éléments HopBrief"
    why_human: "Goût et adéquation de marque, décision du porteur"
  - test: "Revue Critique >= 7 sur chaque dimension, page par page"
    expected: "Les 12 fiches (accueil 1440 et 375, installer, lecture de message, confirmation, contacts, en sombre et clair) tiennent 7 sur les cinq dimensions, notamment Innovation (7 « au plancher », 6 défendable selon le résumé)"
    why_human: "Les notes sont celles de l'exécutant, relues à la main sur captures ; le rapport HTML du skill Critique n'a pas été produit. Aucune reproduction automatique possible"
  - test: "Appareils réels : téléphone, clavier seul, VoiceOver/TalkBack, mouvement réduit, zoom 200 %, couleurs forcées Windows (pastille « Se déconnecter »), favicon dans un vrai onglet clair et sombre"
    expected: "Lisible et utilisable partout ; démo décrite par une seule phrase au lecteur d'écran"
    why_human: "Technologies d'assistance et appareils hors de portée de l'environnement"
  - test: "Valeurs LEGAL_* fournies, puis routage de hopbrief.com et www (07-USER-SETUP.md, étapes 1 à 9)"
    expected: "check-site.ts https://hopbrief.com --publish --www https://www.hopbrief.com affiche SITE OK ; /mcp de l'apex répond 404 ; www redirige vers l'apex ; le connecteur app.hopbrief.com/mcp est inchangé depuis Claude"
    why_human: "Identité éditoriale du porteur et routage de production réservés (orchestrateur) ; l'apex n'est volontairement pas routé tant que les quatre valeurs sont vides"
audit_acknowledged:
  milestone: v1.0
  at: 2026-12-02
  status: human_needed
---

# Phase 7 : Identité visuelle et page d'accueil, rapport de vérification

**Objectif de la phase :** une identité visuelle HopBrief soignée (sombre d'abord, typographie forte, produit en situation, illustrations au trait) sur l'application et sur une page d'accueil `hopbrief.com`, sans affaiblir la sécurité.
**Vérifié le :** 2026-12-02
**Statut :** human_needed
**Re-vérification :** non, vérification initiale

Aucun écart de code constaté. Les éléments restants sont des décisions ou des contrôles du porteur (approbation visuelle, appareils réels, valeurs légales, routage de l'apex), attendus et non comptés comme écarts.

## Exécutions indépendantes (ce vérificateur)

| Commande | Résultat |
|----------|----------|
| `pnpm -r run test` | 113 fichiers, 2602 tests vitest passent ; 46 tests node passent ; sortie 0 |
| `pnpm -r run typecheck` | `packages/shared` et `apps/server` : Done |
| `pnpm exec biome check .` | 247 fichiers, aucun problème |
| `node apps/server/scripts/check-site-config.ts` | `site config OK (apex routes: no)` |
| `node apps/server/scripts/check-invitation-config.ts` | `invitation config OK (flag false)` |

Les scripts de fumée (`smoke-local.sh`, `site-local.sh`) n'ont pas été relancés ici (consigne : pas plus d'une fois, aucun `--remote`) ; leurs résultats sont ceux de 07-10-SUMMARY.md et les tests d'intégration équivalents (`site-tracer`, `site-hosts`, `site-sweep`) passent dans la suite.

## Vérités observables

| # | Vérité (critère de succès ROADMAP) | Statut | Preuve |
|---|---|---|---|
| 1 | Logo et signature HopBrief (teal conservé, aucun asset Linear) appliqués à toutes les pages de l'application, sombre par défaut et clair, contrastes AA | VERIFIED | `apps/server/src/ui/brand.tsx` : marque « hop-h » en SVG original (tuile, deux montants, un arc), classes sans couleur en dur. `apps/server/src/ui/page.tsx:251-` : coquille unique (`<html data-theme>`, `BrandMark` + nom dans l'en-tête, favicon, pied de page avec formulaire Apparence). Les 22 modules de `src/pages/*.tsx` et `src/authorize.tsx` passent tous par `renderPage`/`renderStatus` (aucun n'en est exempt). `apps/server/src/ui/theme.tsx:26` `DEFAULT_THEME = "sombre"`, choix `sombre`/`clair`/`systeme`. Contrastes : `test/ui-contract.test.ts:539-655` recalcule le WCAG 2.1 des paires de jetons (>= 4.5) dans les deux thèmes ; `design-invariants.test.ts`, `shell-identity.test.ts`, `theme-app.test.ts` verts |
| 2 | Accueil `hopbrief.com` (et `www`) : promesse, démonstration d'un brief envoyé puis reçu, trois piliers au trait, appel à l'action vers `app.hopbrief.com`, sans script tiers ni police/image distante, mention « fonctionne avec Claude, non affilié à Anthropic » | VERIFIED (code prêt et verrouillé, apex non routé : voir note) | `src/site/landing.tsx` : hero (h1 « Envoyez un brief de votre Claude à celui de Paul. »), `DemoStage` (`src/site/demo.tsx`, Léa vers Paul), `Pillars` avec `FigSimple/FigFiable/FigSur` (`src/ui/figures.tsx`), « Comment ça marche », sécurité, FAQ selon drapeaux, clôture ; CTA `${publicBaseUrl}/connexion?next=/installer` avec `PUBLIC_BASE_URL` = `https://app.hopbrief.com` (`wrangler.jsonc:46`). Mention : `layout.tsx` pied de page « Fonctionne avec Claude. Non affilié à Anthropic. » et description/FAQ. Aucun `<script`, `style=`, `<img` ni référence hors origine : `test/site-sweep.test.ts` (52 tests, trois valeurs de thème), polices et `url()` de `relay.css` uniquement sous `/assets/fonts/` (`relay.css:159,167`, aucun `@import` ni `http`). Routeur de l'apex isolé : `src/site/app.tsx` n'importe ni OAuth, ni MCP, ni pages d'application ; `src/index.ts:58-64` dispatch d'hôte en premier ; www répond 301 vers la base canonique (`app.tsx:30-40`) ; `/mcp` et chemins OAuth sur l'apex : 404 (tests `site-hosts`, `site-tracer`) |
| 3 | Sécurité intacte : CSP stricte, aucun script sur les pages de lecture, contenu tiers confiné dans les encadrés « non vérifié » | VERIFIED | `src/ui/page.tsx:22-23` `CSP_PAGE` = `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`, appliquée par `renderSite` (`layout.tsx`) ; seule `notifications.tsx` porte `CSP_NOTIFICATIONS` (inchangé depuis 04.1-06). Aucune balise script dans `message.tsx` ni dans les pages de lecture. `git log --grep "(07"` sur `test/trust-confinement.test.ts` et `src/email` : 0 commit (test D17 et e-mails intouchés). `test/design-invariants.test.ts:222-368` : quatre invariants de l'encadré Untrusted (bordure de contrôle, remplissage réservé, deux tons, aucun décor) ; `trust-confinement.test.ts` vert ; les règles de l'accueil ne ciblent jamais `.untrusted*` (`landing.test.ts:617`) |
| 4 | Revue Critique de chaque page clé >= 7 sur chaque dimension | UNCERTAIN (avertissement, jugement du porteur) | 07-10-SUMMARY.md consigne 12 fiches toutes >= 7 (Innovation 7 « au plancher », 6 défendable), mais ce sont les notes de l'exécutant sur captures, sans rapport HTML du skill ; non reproductibles par ce vérificateur. Les contrôles mesurables associés sont, eux, verts : 0 débordement horizontal sur 420 rendus, quatre tailles de police sur l'accueil, contraste >= 5.59:1 (accueil) et 6.48:1 (app) d'après le résumé et les tests de jetons. Routé en vérification humaine |

**Score :** 3/4 vérités vérifiées (la quatrième est un jugement de goût renvoyé au porteur).

### Note sur BRAND-02 et l'apex

`wrangler.jsonc:10` ne route que `app.hopbrief.com` ; `SITE_HOSTS`, `SITE_BASE_URL` et les quatre `LEGAL_*` (vides) sont déclarés sans changer de route (`wrangler.jsonc:80-85`). `check-site-config.ts` confirme `site config OK (apex routes: no)` et refuse (code de sortie 1) un routage de l'apex tant qu'une valeur légale est non résolue ; `/mentions-legales` affiche `[À COMPLÉTER PAR LE PORTEUR]` à la place des valeurs, `check-site.ts --publish` échoue dessus, et le lien « Mentions légales » du pied de l'application reste masqué (`page.tsx`, `site?.legalLink`). Le non-routage de l'apex est donc voulu et verrouillé trois fois. BRAND-02 est jugé sur la disponibilité du code, qui est atteinte ; la mise en ligne est une étape du porteur.

## Artefacts et liaisons

| Artefact | Statut | Détails |
|---|---|---|
| `src/ui/brand.tsx`, `figures.tsx` | VERIFIED | Substantiels, utilisés par `page.tsx`, `layout.tsx`, `landing.tsx` ; `figures.test.ts` recalcule chaque chemin |
| `src/site/{app,config,layout,landing,demo,legal}.tsx/ts` | VERIFIED | Câblés : `index.ts` importe `siteApp` et `siteHostKind` ; `landingGet`, `legalGet` montés dans `app.tsx` |
| `public/assets/relay.css` | VERIFIED | Jetons sombre/clair, aucune ressource distante |
| `scripts/check-site-config.ts`, `check-invitation-config.ts` | VERIFIED | Exécutés, sorties attendues |
| `test/site-sweep.test.ts`, `landing.test.ts`, `design-invariants.test.ts`, `shell-identity.test.ts`, `theme-app.test.ts`, `legal-seo.test.ts` | VERIFIED | Présents et verts |

### Flux de données (niveau 4)

La page d'accueil construit ses nombres et phrases à partir des constantes réelles (`TAINT_TTL_MS`, `MESSAGE_TTL_MS`, `CONFIDENTIALITY_STATEMENT_FR`, `invitationsOpen(env)`, `PRODUCT_NAME`), pas de valeurs figées : FLOWING. La démo est volontairement un décor inerte (`aria-hidden`, `inert`) à contenu d'exemple.

## Couverture des exigences

| Exigence | Plans | Statut | Preuve |
|---|---|---|---|
| BRAND-01 | 07-01 à 07-06, 07-10 | SATISFAIT (approbation visuelle du porteur en attente) | Vérité 1 et 3 ; REQUIREMENTS.md:68 coché |
| BRAND-02 | 07-01, 07-02, 07-06 à 07-10 | SATISFAIT côté code, apex non routé volontairement | Vérité 2 ; REQUIREMENTS.md:69 coché ; aucune exigence orpheline |

## Anti-patterns

Aucun marqueur TBD/FIXME/XXX introduit dans les fichiers de la phase. Les `[À COMPLÉTER PAR LE PORTEUR]` de la notice légale sont le marqueur d'entrée du porteur voulu. `FREE_PLAN_CONFIRMED = false` (`landing.tsx`) est un drapeau honnête (phrase absente tant que PLAT-01 n'est pas mesuré), pas un bouchon.

Avertissements mineurs, sans effet sur le but :
- `07-VALIDATION.md` est resté en `status: draft`, `nyquist_compliant: false`, statuts de tâches « pending » : document de suivi non mis à jour, à régulariser par `/gsd-validate-phase`.
- Compromis consignés dans 07-10-SUMMARY.md et `.planning/WINDOWS.md` : gate 59 (texte cliquable sur deux lignes à 320-414 px sur le bouton d'installation et les questions de la FAQ), cinq « quick wins » esthétiques non faits, neuf états de page non rendus pendant la revue (couverts par les tests mais non vus).

## Vérification humaine requise

1. **Approbation visuelle** : parcourir les captures de 07-10-SUMMARY.md (section « À vérifier par le porteur ») ; l'identité convient-elle, rien ne rappelle-t-il Linear, Claude ou Anthropic, l'encadré « contenu non vérifié » est-il nettement distinct.
2. **Notes Critique** : confirmer ou contester les notes 7 (surtout Innovation sur les pages de l'application) ; en cas de contestation, la réponse n'est pas de la décoration mais d'accepter la sobriété.
3. **Appareils réels** : téléphone, clavier, lecteur d'écran, mouvement réduit, zoom 200 %, couleurs forcées Windows, favicon dans un vrai onglet.
4. **Mise en ligne de l'apex** : fournir les quatre valeurs `LEGAL_*`, puis étapes 1 à 9 de `07-USER-SETUP.md` ; contrôler `SITE OK`, `/mcp` en 404 sur l'apex, redirection `www`, connecteur `app.hopbrief.com/mcp` inchangé.

## Synthèse des écarts

Aucun écart bloquant. Le code livre l'identité sur toutes les pages de l'application, une page d'accueil complète, isolée et gardée côté hôte, et la sécurité est intacte (CSP, aucun script de lecture, invariants de l'encadré non vérifié, test D17 non touché). Le statut est `human_needed` uniquement à cause des contrôles réservés au porteur listés ci-dessus.

---

_Vérifié : 2026-12-02_
_Vérificateur : Claude (gsd-verifier)_
