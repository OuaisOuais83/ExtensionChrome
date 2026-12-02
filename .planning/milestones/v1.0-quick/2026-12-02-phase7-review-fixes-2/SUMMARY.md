---
phase: 07
plan: quick-2026-12-02-phase7-review-fixes-2
subsystem: ui
tags: [revue-independante, design, nav, untrusted, pied-de-page, demo, adresses]
status: complete
requires: [quick-2026-12-02-phase7-review-fixes]
provides: [correctifs-revue-phase-7-passe-2]
key-files:
  modified:
    - apps/server/public/assets/relay.css
    - apps/server/src/site/layout.tsx
    - apps/server/src/ui/page.tsx
    - apps/server/src/ui/components.tsx
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/messages.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/src/pages/contacts.tsx
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/helpers/signin.ts
  created: []
decisions:
  - "Pieds de page : le site public (accueil, mentions légales, 404/403 de l'apex) dit « Fonctionne avec Claude. Non affilié à Anthropic. » à côté du logo (D108, Ft2) ; le pied de l'application garde la phrase verrouillée de la phase 2. Annule pour l'apex seulement l'unification de la passe 1 (state.add-decision)"
  - "Exception de gate : Innovation 6 sur /installer et /contacts non relevée par de la décoration (pages de confiance et de tâche) ; à accepter par le propriétaire (WINDOWS #53, state.add-decision)"
  - "Empreintes SHA-256 de /messages/:id laissées sur le fond sunken : CommandBlock fait partie de l'ensemble réservé de D100 (invariant 2) ; consigné (WINDOWS #56)"
metrics:
  duration: "~25 min"
  completed: 2026-12-02
plan_head_before: 89ac227f2cb10ddf67261750683219ec054b57a2
plan_head_after: 5b823f0
---

# Quick 2026-12-02 : correctifs de la revue indépendante de la phase 7, passe 2

Badge du nom déclaré posé sur la ligne de texte, navigation de l'application sur plusieurs rangées sous 40 rem, vide de la démo réduit de 388 à 160 px à 1440, pied de page du site public conforme à D108 et Ft2, plus six retouches de la liste NICE-TO-HAVE et une septième trouvée au rendu. L'exception Innovation 6 et cinq points verrouillés sont consignés pour le propriétaire.

Chemins relatifs à `apps/server/`. Chaque correctif : un commit `test(07-review-2)` rouge, puis un commit `fix(07-review-2)` vert, avec typecheck et biome passés avant chaque commit vert.

## MUST-FIX

| # | Ce qui a changé | Test |
|---|-----------------|------|
| 1 | Badge « nom choisi, non vérifié » sur /contacts : `.untrusted--inline` reçoit `overflow: visible; vertical-align: baseline` (`public/assets/relay.css:989`) ; le cadre bloc `.untrusted` garde `overflow: hidden`. Dans une ligne de liste, `.row-meta .untrusted--inline` passe en `display: block; width: fit-content` sous son libellé (`relay.css:1275`). Le libellé ne se coupe plus. D100 inchangé. | `test/design-invariants.test.ts:365` |
| 2 | Navigation sous 40 rem : `.nav { overflow-x: visible }`, `.nav ul { flex-wrap: wrap; row-gap: 0 }` (`relay.css:382`, `:393`) ; dès 40 rem `overflow-x: auto`, `flex-wrap: nowrap` (`relay.css:1622`, `:1627`). Liste et ordre inchangés (D47/D111). À 375, tous les items visibles, cibles de 48 px. | `test/shell-identity.test.ts:331` |
| 3 | Démo en CSS uniquement (D106) : dès 64 rem, colonnes `4fr 8fr` (`relay.css:2156`), panneau de Léa en `auto 1fr` avec conversation centrée (`:2161`, `:2165`). Vide : 388 → 160 px à 1440, 347 → 153 px à 1024. WINDOWS #43 `fixed`. | `test/landing.test.ts:538` |
| 4 | `SitePage` (`src/site/layout.tsx:125`) : `div.footer-brand` = logo + « Fonctionne avec Claude. Non affilié à Anthropic. », rangée flex (`relay.css:2079`). Le pied de l'application garde `affiliationSentence()` (`src/ui/page.tsx:95`). | `test/site-sweep.test.ts:157`, `:174`, `test/landing.test.ts`, `test/site-tracer.test.ts` |

## NICE-TO-HAVE

| Point | Résultat |
|-------|----------|
| « Comment ça marche » | Fait : `.how-num` sur 2 rangées, `.how-step h3` en `text-wrap: balance` (`relay.css:1936`, `:1954`) ; écart titre-texte de 8 px partout. `test/landing.test.ts:841`. |
| « · » en fin de ligne | Fait : `MetaTail` (`src/ui/components.tsx:632`) dans `messages.tsx`, `envois.tsx`, `envois-en-attente.tsx`, `contacts.tsx` ; plus `.row-meta time { white-space: nowrap }` (`relay.css:1269`) après une coupure de date vue au rendu. |
| Adresse coupée au trait d'union | Fait pour l'adresse en taille titre : `EmailAddress` (`src/ui/components.tsx:618`) avec `<wbr/>` avant « @ » et `.addr-part` (`relay.css:1401`) dans `confirmer.tsx` et `message.tsx`. Adresses dans des phrases : WINDOWS #57. |
| Bandeau « Écrit par … » à 375 | Fait par retrait suspendu (`relay.css:1010`, `:1647`) au lieu d'une grille, pour garder une seule suite de texte. `design-invariants.test.ts:394`. |
| Empreintes sur fond sunken | Non appliqué : `CommandBlock` fait partie de l'ensemble réservé de D100. WINDOWS #56. |
| Pied de l'application aligné sur la colonne | Fait : `<footer class="site-footer"><div class="wrap">` (`src/ui/page.tsx:332`). `test/shell-identity.test.ts:310`. |
| Notes pour le propriétaire | WINDOWS #51 (trois formes de « Adresse vérifiée »), #52 (badge sombre qui ressemble à un champ), #53 (exception Innovation 6), #54 (boutons Copier par script de même origine, jalon 2), #55 (ordre D27 sur mobile). |

## Vérifications

- 2626 tests vitest (114 fichiers) et 46 tests node verts ; `tsc` et `biome` sans erreur.
- `smoke-local.sh` : `SMOKE OK` puis `SMOKE PUBLIC OK`. `site-local.sh` : `SITE OK`, contrôle de publication qui refuse les valeurs provisoires (attendu).
- `check-site-config.ts` : `site config OK (apex routes: no)` ; `check-invitation-config.ts` : `invitation config OK (flag false)`.
- Captures du propriétaire remplacées dans le scratchpad de session (deviceScaleFactor 2), plus `contacts-ligne-{clair,sombre}.png` et `nav-375-sombre.png`.
- Rien de déployé, aucune commande distante, `wrangler.jsonc` intact.

## Écarts

1. Date coupée dans les lignes de métadonnées (effet de bord de `MetaTail`) : corrigé.
2. Bandeau non vérifié : retrait suspendu au lieu de `display: grid`, même résultat sans changement de balisage.
3. Adresse : les deux moitiés en `inline-block`, `hyphens: none` seul ne suffisant pas (UAX 14).
4. Cinq tests lisant l'adresse en HTML brut adaptés avec `addressHtml()`.

Note : ce SUMMARY a été écrit par l'orchestrateur à partir du rapport de l'exécuteur (l'outil d'écriture refusait les fichiers de résumé aux sous-agents).
