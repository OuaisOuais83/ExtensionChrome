---
phase: 07
plan: quick-2026-12-02-phase7-review-fixes
subsystem: ui
tags: [revue-independante, design, nav, untrusted, copie, dates]
status: complete
requires: [07-10]
provides: [correctifs-revue-phase-7]
key-files:
  modified:
    - apps/server/public/assets/relay.css
    - apps/server/src/ui/page.tsx
    - apps/server/src/core/claude-link.ts
    - apps/server/src/site/landing.tsx
    - apps/server/src/site/demo.tsx
    - apps/server/src/site/layout.tsx
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/messages.tsx
    - apps/server/src/pages/premiers-pas.tsx
    - apps/server/src/pages/appareils.tsx
    - apps/server/src/pages/contacts.tsx
  created:
    - apps/server/test/french-dates.test.ts
decisions:
  - "Phrase magique unique « Lis mes messages HopBrief. » construite par openInClaudePhrase (src/core/claude-link.ts), remplace « Ouvre mes briefs HopBrief en attente » (décision de l'orchestrateur, enregistrée dans STATE.md)"
  - "MUST-FIX 2 et 4 non appliqués tels quels : 03 D17 (nom de l'expéditeur en 16 px / 400) et 04 D27 (ordre des boutons) sont verrouillés ; consignés pour le propriétaire"
  - "MUST-FIX 3 en variante minimale conforme : jeu d'items et ordre D47 et trait D111 conservés ; correction structurelle (cadre large, une rangée qui ne passe jamais à la ligne, défilement latéral)"
metrics:
  duration: "~55 min"
  completed: 2026-12-02
actuals:
  tokens: 26000
  tasks: 8
  commits: 24
plan_head_before: 0bd7d60c69f381e73beaedabdcb718ffb7131eaf
plan_head_after: 703c696df9932881a5388912ef32e00732fd9867
---

# Quick 2026-12-02 : correctifs de la revue indépendante de la phase 7

Bandeau « non vérifié » pleine largeur, navigation d'une seule rangée dans le cadre large, « 1er » des dates, empreinte « calculée à partir du texte », une seule phrase magique « Lis mes messages HopBrief. », questions de la FAQ insécables au trait d'union, plus sept retouches de la liste NICE-TO-HAVE. Les ordres de boutons et la taille du nom de l'expéditeur, verrouillés par des décisions antérieures, sont consignés pour le propriétaire.

Chemins relatifs à `apps/server/`. Chaque correctif : un commit `test(07-review)` rouge, puis un commit `fix(07-review)` vert (typecheck et biome passés avant chaque commit vert).

## MUST-FIX

| # | Ce qui a changé | Test |
|---|-----------------|------|
| 1 | Cadre « non vérifié » : la règle globale `p { max-width: var(--measure) }` (65ch) coupait le bandeau 7 px avant la bordure droite. `.untrusted-label` reçoit `max-width: none` et perd ses deux rayons propres (`public/assets/relay.css:1003`) ; le cadre `.untrusted` porte `overflow: hidden` et seul le rayon (`relay.css:976-978`). Mesure Playwright : bandeau = largeur intérieure du cadre (638 / 638 px à 1440, 341 / 341 à 375, sur /messages/:id et /confirmer/:id, deux thèmes). Zooms : `frame-non-verifie-clair.png`, `frame-non-verifie-sombre.png`. | `test/design-invariants.test.ts`, « D100 invariant 3b » |
| 2 | **Non appliqué tel quel (décision verrouillée).** 03-UI-SPEC D17 fixe le nom de l'expéditeur à 16 px / 400 (« the name sits on the baseline of the 14 px label »), 04 D28 et 07 D100 le reprennent, et 07-UI-SPEC exige que le test D17 reste inchangé et vert. La différence de taille est le marqueur voulu du texte d'autrui. Consigné dans WINDOWS.md (deviation) pour décision du propriétaire. | `test/trust-confinement.test.ts`, `test/ui-contract.test.ts` (D17, inchangés) |
| 3 | Navigation : en-tête et pied de l'application dans le cadre de l'accueil (`wrap wrap--wide`, `src/ui/page.tsx:289` et `:330`) ; `.nav` en `flex: 0 1 auto`, `min-width: 0`, `overflow-x: auto`, marge négative de 8 px pour aligner les libellés sur le logo (`relay.css:381`) ; `.nav ul` en `flex-wrap: nowrap` (`relay.css:395`) ; items avec 8 px de padding et 8 px d'écart (texte à 24 px) ; anneau de focus dessiné à l'intérieur (`relay.css:423`) ; « Se déconnecter » sur la même ligne de base que les liens (`relay.css:1577`, bordure 0 0 2px). Résultat mesuré : une rangée à 1440 px (logo à gauche, nav à droite), une rangée défilante sous le logo à 375 px, aucun débordement horizontal de page. **Variante minimale conforme** : D47 (jeu d'items et ordre, « Sécurité » et « Se déconnecter » en dernier) et D111 (trait de 1 px avant « Se déconnecter » dès 40 rem) sont verrouillés, donc conservés ; une rangée qui ne passe jamais à la ligne ne peut plus laisser le trait en début de rangée. Les items conditionnels (Envois en attente, Installer) varient toujours selon l'état du compte (D26, D47). | `test/shell-identity.test.ts`, « one header frame, one row of items (review fix 3) » ; `test/nav-installer.test.ts` inchangé et vert |
| 4 | **Non appliqué (décision verrouillée).** 04-UI-SPEC D27 inverse l'ordre exprès sur /confirmer (option sûre d'abord pour l'envoi sortant irréversible) et indique que P12b, P13a et P15-A gardent « accepter d'abord » ; les UI-SPEC 05 et 06 n'appliquent l'option sûre en premier qu'aux actions irréversibles. Ordre conservé : page de décision [Accepter ce message (principal)][Refuser ce message], /confirmer [Annuler l'envoi][Confirmer l'envoi (principal)]. La démo de l'accueil suit déjà la page de décision. Consigné dans WINDOWS.md (deviation). | tests existants de `confirm-page` et `message-page` (ordre DOM), inchangés |
| 5 | Un seul formateur de jour : `fmtDay` (`src/ui/page.tsx:129`) remplace la partie « jour » `1` par `1er` (formatToParts, heure de Paris) ; `/appareils` abandonne ses deux `Intl.DateTimeFormat` et passe par `fmtDay` + `fmtTime` (`src/pages/appareils.tsx:82`). Deux expressions régulières de test acceptent l'ordinal. | `test/french-dates.test.ts` (nouveau, 3 tests) ; `test/connections.test.ts` (« 1er juillet 2026 » sur /appareils) |
| 6 | « L'empreinte SHA-256 est calculée à partir du texte : si une seule lettre change, elle change aussi. » (`src/pages/message.tsx:122`). Aucun autre emploi de « signature » dans les textes affichés (recherche sur `src` et `public`). | `test/message-page.test.ts`, « explains the fingerprint without calling it a signature » |
| 7 | `openInClaudePhrase` renvoie `Lis mes messages ${PRODUCT_NAME}.` (`src/core/claude-link.ts:10`) ; la démo (`src/site/demo.tsx:77`), la phrase d'aide de /messages (`src/pages/messages.tsx:35`), la page de lecture (`src/pages/message.tsx:95`) et le guide du nouveau venu (`src/pages/premiers-pas.tsx:66`) l'appellent ; le bouton, son champ à copier et le champ `ask` du push l'utilisaient déjà. Le guide d'installation ne cite pas la phrase. Règle inchangée : texte fixe, jamais le nom ni le contenu. Décision enregistrée par `state.add-decision` (phase 7). | `test/open-in-claude.test.ts` (dont « one phrase, one source » : aucune phrase littérale dans les quatre pages qui la citent), `test/push-dispatch.test.ts`, `test/invite-guide.test.ts`, `test/inbox.test.ts`, `test/message-page.test.ts`, `scripts/push-scripts.test.ts` |
| 8 | `keepHyphenated()` (`src/site/landing.tsx:157`) place chaque mot à trait d'union d'une question dans `span.nobr` ; `.nobr { white-space: nowrap }` (`relay.css:1990`). Geist n'a pas U+2011 (vérifié avec fontTools), d'où le span. `nobr` ajouté à `PHASE7_CSS_CLASSES`. | `test/landing.test.ts`, « never breaks a question at the hyphen… » (faut-il, doit-elle, peut-il, reste-t-il, est-il) |

## NICE-TO-HAVE

| Point | Résultat |
|-------|----------|
| Accueil 1440 : vide sous la conversation de Léa | **Consigné (WINDOWS.md, todo)** : `align-items: start` n'enlève pas le vide (c'est le cadre lui-même), et un état final « Paul a accepté » ajouterait du texte hors de la copie verrouillée P55 § 2 en suggérant une notification vers le Claude de Léa que le produit n'envoie pas. Décision de mise en page à prendre. |
| Accueil 1440 : titre de l'étape 1 sur deux lignes, colonnes décalées | **Fait** : dès 64 rem, chaque titre réserve deux lignes et centre sa première ligne sur la pastille (`relay.css:2127`). Test `landing.test.ts`. |
| Accueil 375 : figures d'environ 1000 px | **Fait** : `.pillar .fig` à 10 rem sur téléphone, 15 rem dès 40 rem (`relay.css:1868`, `:2055`). Test `landing.test.ts`. |
| Accueil 375 : « paul@atelier- / sud.example » | **Fait** : l'adresse de la pastille est dans `span.nobr` (`src/site/demo.tsx:32`). Test `landing.test.ts`. |
| Démo contre produit réel (texte « Adresse vérifiée par HopBrief », bouton principal accentué, ordre) | **Consigné (WINDOWS.md, deviation)** : D106 réserve le seul remplissage accent de l'accueil au bouton du héros et P55 § 2 fixe l'étiquette « Adresse vérifiée » ; l'ordre Accepter puis Refuser est déjà celui de la page réelle. |
| Pied de page : une seule formulation de la non-affiliation | **Fait** : `affiliationSentence()` (`src/ui/page.tsx:95`) porte la phrase verrouillée de la phase 2 ; le pied de l'accueil l'utilise (`src/site/layout.tsx:127`). Tests `landing.test.ts`, `site-tracer.test.ts`. |
| « Touchez ou cliquez le texte » | **Fait** : « Touchez {le texte, le lien, l'empreinte, la phrase, le code} ou cliquez dessus pour {le, la} sélectionner, puis copiez-{le, la}. » dans les sept fichiers concernés (mobile conservé, « cliquer sur » respecté). Tests mis à jour : `confirm-page`, `contacts-flow`, `ui-contract`, `installer`. |
| « Nom affiché : » sur /contacts | **Fait** : « Nom choisi par cette personne, non vérifié : » (`src/pages/contacts.tsx:98`). Tests `contacts-flow`, `contacts-confirm`. |
| Deux invitations masquées identiques | **Fait** : « Envoyée le {jour} à {heure} » (`src/pages/contacts.tsx:298`). Test `invite-contacts`. Limite : deux invitations créées dans la même minute restent identiques (cas des données de démonstration). |
| Liens de fin de page centrés | **Fait** : `.btn--link` en `justify-self: start; justify-content: flex-start; text-align: start` (`relay.css:678`). Test `design-invariants.test.ts`. Résout aussi la partie « liens centrés » des entrées WINDOWS 14 et 20. |
| « Heures de Paris. » à côté des heures | **Consigné (WINDOWS.md, todo)** : la légende figure en fin de neuf pages dont l'ordre DOM est verrouillé par les UI-SPEC 3 à 6. |
| Boutons « Copier » (Clipboard API) | **Consigné (WINDOWS.md, todo, jalon 2)** : `CSP_PAGE` vaut `default-src 'none'` sans `script-src` ; un script même d'origine exigerait une nouvelle exception de CSP par page (seule /notifications en a une, D81). |
| Logo qui se lit « n » | **Consigné pour le propriétaire (WINDOWS.md)** ; logo non modifié. |

## Vérifications

- Suite complète : **2617 tests vitest verts** (114 fichiers) + **46 tests node** (`scripts/push-scripts.test.ts`).
- `tsc --noEmit` : OK. `biome check .` : 248 fichiers, aucune erreur.
- `smoke-local.sh` (une fois) : `SMOKE OK` puis `SMOKE PUBLIC OK`.
- `site-local.sh` (une fois) : `SITE OK` ; contrôle de publication refusé comme attendu tant que les valeurs LEGAL_* sont vides (« publish gate refuses placeholders »).
- `check-site-config.ts` : `site config OK (apex routes: no)`. `check-invitation-config.ts` : `invitation config OK (flag false)`.
- Rendu Playwright (wrangler dev local lancé et arrêté par l'exécuteur, 8787 et 8788) : jeu du propriétaire remplacé dans `scratchpad/p7-shots/` (mêmes noms, deviceScaleFactor 2), avec en plus `message-a-decider-375-{clair,sombre}.png` et les zooms `frame-non-verifie-{clair,sombre}.png`. Mesures relevées à chaque capture : aucune page ne déborde horizontalement ; navigation sur une rangée partout ; bandeau égal au cadre sur toutes les pages qui l'affichent. Chaque image a été regardée. Aucune note Critique attribuée par l'exécuteur : la relecture indépendante est à refaire.
- Rien n'a été déployé, aucune commande distante, `wrangler.jsonc` intact.

## Écarts par rapport à la consigne

1. **MUST-FIX 2** : non appliqué, D17 verrouillé (voir tableau).
2. **MUST-FIX 3** : variante minimale (D47 et D111 conservés, pas de déplacement d'items vers le pied).
3. **MUST-FIX 4** : non appliqué, D27 verrouillé.
4. **[Règle 3] Mise en forme** : deux commits `style(07-review)` pour des lignes que biome voulait couper après les changements de copie.

## Entrées WINDOWS.md ajoutées

Huit entrées « 07 review fix pass (2026-12-02) » : vide de la démo (todo), démo contre produit réel (deviation), « Heures de Paris. » (todo), boutons Copier (todo, jalon 2), logo (unrun-verify, propriétaire), MUST-FIX 2 (deviation), MUST-FIX 4 (deviation), MUST-FIX 3 variante minimale (deviation). Les entrées 5, 14, 20 et 42 restent ouvertes car elles contiennent d'autres points ; leurs parties « trait orphelin », « Se déconnecter décalé de 1 px » et « liens centrés » sont résolues par cette passe.

## Self-Check: PASSED

- Fichiers : `apps/server/test/french-dates.test.ts` présent ; les 11 fichiers modifiés listés en tête existent.
- Commits : les 24 commits de `0bd7d60..703c696` sont des ancêtres de HEAD (`git log --oneline 0bd7d60..HEAD`).
