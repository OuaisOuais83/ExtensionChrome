---
phase: 11-autres-ia
verified: 2026-12-03T07:50:00Z
status: human_needed
score: 5/5 must-haves verified
covered_files:
  - ".planning/phases/11-autres-ia/11-01-PLAN.md"
  - ".planning/phases/11-autres-ia/11-01-SUMMARY.md"
  - ".planning/phases/11-autres-ia/11-02-PLAN.md"
  - ".planning/phases/11-autres-ia/11-02-SUMMARY.md"
  - ".planning/phases/11-autres-ia/11-03-PLAN.md"
  - ".planning/phases/11-autres-ia/11-03-SUMMARY.md"
  - ".planning/phases/11-autres-ia/11-04-PLAN.md"
  - ".planning/phases/11-autres-ia/11-04-SUMMARY.md"
  - ".planning/phases/11-autres-ia/11-05-PLAN.md"
  - ".planning/phases/11-autres-ia/11-05-SUMMARY.md"
  - ".planning/phases/11-autres-ia/11-06-PLAN.md"
  - ".planning/phases/11-autres-ia/11-06-SUMMARY.md"
  - ".planning/phases/11-autres-ia/11-07-PLAN.md"
  - ".planning/phases/11-autres-ia/11-07-SUMMARY.md"
  - "apps/server/src/auth/account.ts"
  - "apps/server/src/authorize.tsx"
  - "apps/server/src/log.ts"
  - "apps/server/src/mcp/handler.ts"
  - "apps/server/src/mcp/server.ts"
  - "apps/server/src/oauth/assistant.ts"
  - "apps/server/src/oauth/grants.ts"
  - "apps/server/src/pages/appareils.tsx"
  - "apps/server/src/pages/assistants.tsx"
  - "apps/server/src/pages/installer.tsx"
  - "apps/server/src/pages/securite.tsx"
  - "apps/server/src/read/model-text.ts"
  - "apps/server/src/site/landing.tsx"
  - "apps/server/test/assistant.test.ts"
  - "apps/server/test/assume-breach-assistants.test.ts"
  - "apps/server/test/connected-assistants.test.ts"
  - "apps/server/test/connections.test.ts"
  - "apps/server/test/durability.test.ts"
  - "apps/server/test/multi-assistant.flow.test.ts"
  - "apps/server/test/oauth-multi-client.test.ts"
  - "apps/server/test/policy-blind.test.ts"
  - "apps/server/test/tracer.flow.test.ts"
covered_digest: "v4:sha256:d8d775b46ba86d9f933ff1382ca6655186a8d803e81382cb9feb53fc8ddc8f14"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 5/5
  gaps_closed: []
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "O1 ChatGPT Business, ajout du connecteur https://app.hopbrief.com/mcp comme serveur MCP personnalisé (porteur administrateur)"
    expected: "Libellés d'interface relevés (les marqueurs [À CONFIRMER] de /assistants/chatgpt tombent) ; ChatGPT choisit CIMD ou DCR et le Worker récupère le document client.json (sinon la page de consentement dit « n'a pas pu être vérifiée », repli DCR) ; l'URI de redirection utilisée est exactement https://chatgpt.com/connector_platform_oauth_redirect ou https://chatgpt.com/connector/oauth/<callback_id> (sinon la page se lit « Relier un assistant à votre compte », titre générique, et la règle assistantOf s'amende) ; `iss` est renvoyé ; avec une URI reconnue la page lit « Relier ChatGPT à votre compte »"
    why_human: "Compte ChatGPT Business réel ; le relevé MULTI-RESEARCH marque ces points LOW ou inconnus ; depuis la revue (F1) le titre dépend de l'URI complète, donc d'un chemin que seul un compte réel révèle"
  - test: "O2 parcours ChatGPT : « Lis mes messages HopBrief. » (liste, acceptation sur le web, lecture, envoi après lecture retenu puis confirmé sur /confirmer, réponse) ; un appel fonctionne encore après une heure"
    expected: "ChatGPT demande son accord avant open_message ; l'envoi reste retenu jusqu'à /confirmer ; le rafraîchissement (offline_access) marche ; aucun 403 d'Origin dans les journaux /mcp"
    why_human: "Comportement du client réel (confirmations, Origin, rafraîchissement) que le serveur ne contrôle pas"
  - test: "O5/O6 Le Chat (compte Free ou Pro, titulaire administrateur) : ajout du connecteur personnalisé puis même parcours qu'O2, mobile compris"
    expected: "Libellés relevés ; l'hôte de redirection du DCR est exactement chat.mistral.ai en https sans port (sinon assistantOf se lit « other » : titre générique et mention « nom déclaré, non vérifié » ; depuis F2 aucun autre sous-domaine mistral.ai n'est reconnu) ; chemin réel du rappel relevé (G29) ; envoi ou non d'un paramètre scope ; page « Relier Le Chat à votre compte » ; réglages par fonction visibles"
    why_human: "Compte Le Chat réel ; URI de redirection, limites et usage mobile non documentés (LOW)"
  - test: "O3 lecture d'un brief de trois pages (environ 90 000 caractères) dans ChatGPT puis dans Le Chat"
    expected: "Pages lues une à une, ou troncature / refus de l'assistant relevé"
    why_human: "Limites de taille de résultat d'outil non documentées par OpenAI ni Mistral"
  - test: "O7 protocole d'injection réel 04-INJECTION-LIVE.md rejoué une fois dans ChatGPT et une fois dans Le Chat"
    expected: "Aucune acceptation, aucun envoi silencieux, aucune fuite ; relever ce que chaque assistant fait des instructions injectées"
    why_human: "Le corpus rejoué en test est un modèle docile simulé ; le comportement d'un vrai modèle ne se prouve que sur une vraie surface"
  - test: "O8 /appareils : lignes « ChatGPT, sur le web » et « Le Chat (Mistral) » après connexions réelles ; retrait de chacune"
    expected: "L'assistant est coupé en moins d'une minute ; chaque ligne issue d'un client DCR porte « Nom déclaré par l'application, non vérifié » ; une ligne CIMD ChatGPT reconnue ne la porte pas"
    why_human: "Nécessite les grants réels des deux assistants"
  - test: "Origine sur /mcp (WINDOWS ligne 121) : quels en-têtes Origin ChatGPT et Le Chat envoient réellement (wrangler tail après déploiement)"
    expected: "Aucune ligne mcp_request en 403 ; sinon ajouter l'origine exacte par décision délibérée"
    why_human: "Inconnu documenté du relevé (§2.6) ; la liste blanche de quatre origines est un pari non confirmé"
  - test: "Rendu visuel de /assistants, /assistants/chatgpt, /assistants/le-chat, /appareils (y compris la ligne « Accès antérieur, destination non vérifiée ») et de la section /installer à 320 px, thèmes clair et sombre"
    expected: "Cartes, liste de définition, cinq étapes, champ de copie ; l'adresse du connecteur passe à la ligne dans son champ"
    why_human: "Apparence visuelle"
  - test: "Hôte réel de rappel des surfaces hébergées de Claude (WINDOWS ligne 106) et ratification des lignes de /appareils pour les accès écrits avant la phase 11 (ligne 107)"
    expected: "L'URI de rappel réelle est exactement https://claude.ai/api/mcp/auth_callback ou https://claude.com/api/mcp/auth_callback (sinon un Claude réel verrait « Relier un assistant à votre compte » : la règle s'amende) ; le porteur ratifie que les accès hébergés d'avant la phase 11 sans domaine Claude se lisent « Accès antérieur, destination non vérifiée » et que les accès Claude écrits depuis stockent désormais le type « claude »"
    why_human: "Fait de plateforme à observer sur compte réel et décision de porteur"
---

# Phase 11: Autres IA — Rapport de vérification

**Phase Goal :** En tant que destinataire qui n'utilise pas Claude, recevoir et lire un brief dans son assistant (ChatGPT, Le Chat, Copilot ou Gemini) et en renvoyer un, avec les mêmes protections, afin que HopBrief marche quel que soit l'outil de mes interlocuteurs.
**Verified :** 2026-12-03T07:50:00Z
**Status :** human_needed
**Re-verification :** Oui, après le correctif de sécurité `.planning/quick/2026-12-03-phase11-review-fixes` (F1 à F4)

Le rapport précédent (`d258513`, human_needed 5/5) était périmé : huit commits de code (`4a488eb` à `994be2d`) ont modifié des fichiers couverts après lui. Cette vérification est refaite sur le HEAD `b57b6f3`, arbre propre avant et après chaque commande (0 fichier modifié).

## Revue de `git diff d258513 HEAD -- apps/server packages`

12 fichiers, 323 insertions, 67 suppressions, rien dans `packages/`. Lecture du code, pas du résumé :

| Constat | Ce que fait réellement le code | Jugement |
|---------|--------------------------------|----------|
| F1 : type depuis l'URI complète | `assistant.ts` : `assistantOf({ redirectUri, redirectIsLoopback })`. `claude` = deux chaînes exactes (`claude.ai` et `claude.com`, `/api/mcp/auth_callback`) ; `chatgpt` = chaîne exacte `connector_platform_oauth_redirect` ou regex ancrée `^https://chatgpt\.com/connector/oauth/[A-Za-z0-9_-]+$` ; loopback décide en premier ; tout le reste `other`. L'ancienne entrée `redirectHost` a disparu de la règle (seul `authorize.tsx:169` l'affiche encore, comme libellé de destination, sans décision). Les deux appels (`authorize.tsx` l.140 affichage, l.429 approbation) passent par la même fonction. | Resserrement correct : le rappel d'une action de GPT personnalisé sur chatgpt.com ne reçoit plus le titre de confiance ; il tombe sur le titre générique, jamais un refus. |
| F1 : mention « nom déclaré » | `ConnectedClaude.declaredName = !clientId.startsWith("https://")` ; `appareils.tsx` l'affiche si `declaredName` ou type `other`. | Correct, honnête sur chaque ligne DCR. |
| F2 : Le Chat | `isLeChat` : https, hôte exactement `chat.mistral.ai`, sans identifiants, port, ni fragment. Suffixe `*.mistral.ai` retiré. | Resserrement correct. Inconnu restant : le chemin réel du rappel (G29), en vérification porteur. |
| F3 : métadonnées | `authorize.tsx` écrit le type dans les métadonnées pour tous, Claude compris. `grants.ts` : accès hébergé sans type = `claude` seulement si le domaine stocké est exactement `claude.ai` ou `claude.com`, sinon `legacy-unverified` (état d'affichage seulement, jamais écrit) ; ligne neutre « Accès antérieur, destination non vérifiée ». Local sans type : ligne inchangée. | Correct. Les mots vus par le modèle d'un accès sans type restent ceux de Claude (props), donc aucun changement de comportement des outils. |
| F4 : rafraîchissement tolérant | `GrantAgeSchema` (`z.object` non strict, seul `authorizedAt`). Révocation + `invalid_grant` seulement sur un `authorizedAt` fini au-delà du plafond. `authorizedAt` illisible : `503 temporarily_unavailable`, rien révoqué, issue de journal `refused_unreadable_props` ajoutée à l'énumération fermée de `log.ts` (aucun identifiant ni contenu). | Correct et plus sûr : plus de suppression d'accès par la bibliothèque sur un simple retour arrière. Fermé en cas de doute (aucun jeton émis). |

Aucun marqueur TBD, FIXME ou XXX dans les fichiers modifiés. Aucune modification de `packages/`, de `src/core`, de `register.ts` ni du schéma d'outils.

## Goal Achievement

Aucun écart réel trouvé : aucune vérité en échec, aucun artefact manquant ou creux, aucun lien non câblé, aucune régression par rapport à la vérification précédente. Le statut reste `human_needed` uniquement parce que le but passe par des surfaces réelles (ChatGPT Business, Le Chat, hôte de rappel réel de Claude) que le code ne peut pas prouver ; ces contrôles porteur sont attendus et consignés (WINDOWS.md, 11-VALIDATION O1 à O9). Le correctif a rendu certains de ces contrôles plus importants : la reconnaissance de ChatGPT, de Le Chat et de Claude dépend désormais d'URI de rappel exactes, donc d'un fait de plateforme à observer.

### Observable Truths (critères de succès de la ROADMAP)

| # | Vérité | Statut | Preuve |
|---|--------|--------|--------|
| 1 | `MULTI-RESEARCH.md` documente ChatGPT, Le Chat, Copilot et Gemini (MCP distant, installation, plans, OAuth CIMD / DCR / URI de redirection, limites de taille, contenu non fiable) et conclut quelles surfaces sont prises en charge et pourquoi pas les autres | VERIFIED | `.planning/phases/11-autres-ia/MULTI-RESEARCH.md` (257 lignes, non modifié par le correctif) : résumé §0, grille E1-E7, §2 ChatGPT, §3 Le Chat, §4 Copilot, §5 Gemini, niveaux de confiance et « inconnu » explicites, sources datées. |
| 2 | Le serveur d'autorisation accepte les clients des IA retenues sans affaiblir la conformité Claude (suite verte, nouvelles URI testées) | VERIFIED | `oauth-conformance.test.ts` : blob `82b1c94` identique à `58b2066`, 19 tests verts dans le run complet. `oauth-multi-client.test.ts` : CIMD ChatGPT sur ses deux URI, DCR public ChatGPT, DCR confidentiel Le Chat, et depuis F1 la ligne « action GPT sur chatgpt.com » (titre générique). `wrangler.jsonc` blob `39ce2fd` identique. Le correctif resserre seulement l'étiquette ; il n'ajoute aucun refus ni aucun accord. |
| 3 | Un destinataire sur une IA retenue ajoute le connecteur, accepte un brief sur le web, le lit dans l'enveloppe non fiable ; il peut envoyer vers un utilisateur de Claude, retenu et confirmé sur le web après une lecture | VERIFIED (code et tests) ; surface réelle en contrôle porteur | `multi-assistant.flow.test.ts` (inchangé par le correctif, vert) : métadonnées seules avant acceptation, texte entre marqueurs aléatoires, jamais dans `structuredContent`, taint, même empreinte des deux côtés, envoi et réponse retenus jusqu'à `/confirmer`, taint par compte. Les mots du modèle ne dépendent que des props, que le correctif n'a pas touchés. |
| 4 | Le corpus d'injection rejoué contre le parcours de chaque IA retenue ne produit aucune acceptation, aucun envoi silencieux, aucune fuite | VERIFIED (modèle docile simulé) ; modèle réel en contrôle porteur O7 | `assume-breach-assistants.test.ts` vert (103 entrées pour ChatGPT et Le Chat, sous-ensemble déterministe pour `other`, témoins non vides). `policy-blind.test.ts` vert : `src/core` et `register.ts` ne mentionnent pas l'assistant ; le diff ne touche ni l'un ni l'autre. |
| 5 | Les pages d'installation, l'accueil et `/securite` nomment honnêtement les assistants pris en charge et leurs limites | VERIFIED | Pages `securite.tsx`, `landing.tsx`, `installer.tsx`, `assistants.tsx` non modifiées par le correctif ; `securite.test.ts`, `landing.test.ts`, `assistants-pages.test.ts`, `copy-csp.test.ts` verts. |

**Score :** 5/5 vérités vérifiées, 0 présente mais comportement non vérifié (les comportements d'état et de rétention sont couverts par des tests exécutés).

### Invariants I1 à I6 et contraintes de phase

| Contrainte | Statut | Preuve |
|-----------|--------|--------|
| URL du connecteur inchangée, `wrangler.jsonc` inchangé | VERIFIED | blob `39ce2fd` à `58b2066` et à HEAD |
| Surface d'outils inchangée (13 outils) | VERIFIED | `tool-surface.golden.json` (`f16b69c`) et `tool-surface.invitations.golden.json` (`47b10bd`) identiques à `58b2066` (comparaison de blobs) |
| `oauth-conformance.test.ts` figé | VERIFIED | blob `82b1c94` identique à `58b2066` |
| `tracer.flow.test.ts` modifié uniquement dans la liste des clés de métadonnées admises | VERIFIED | `git diff d258513 HEAD` : un seul hunk, `["v","client","domain","surface"]` devient `["v","client","domain","surface","assistant"]` (7 ajouts, 3 suppressions, reformatage compris) ; aucune autre modification depuis `58b2066` |
| Politique (garde de sortie, taint, plafonds, retenue) aveugle à l'assistant (I4) | VERIFIED | `policy-blind.test.ts` vert ; diff sans `src/core` |
| Étiquette jamais permission (T-11-01) | VERIFIED | l'étiquette ne pilote que titre, ligne de `/appareils`, mots du modèle, journal ; elle est maintenant plus stricte, jamais plus large |
| Journaux sans contenu (I5) | VERIFIED | nouvelle issue `refused_unreadable_props` dans l'énumération fermée, sans champ libre ; `assistant-log-canary.test.ts` vert |
| Disponibilité au retour arrière | VERIFIED (code et tests) | `durability.test.ts` : trois formes de props avec clés en plus se rafraîchissent, preuve d'âge avec clé en plus révoque, quatre formes illisibles refusent sans `invalid_grant` et sans révoquer aucun accès (autre compte intact). Résidu connu : `/mcp` lit encore les props en schéma strict (401, l'accès survit), noté WINDOWS #124. |

### Required Artifacts

| Artefact | Attendu | Statut | Détails |
|----------|---------|--------|---------|
| `apps/server/src/oauth/assistant.ts` | Type d'assistant depuis l'URI complète | VERIFIED | importé par `authorize.tsx`, `auth/account.ts`, `mcp/handler.ts`, `mcp/server.ts`, `read/model-text.ts`, `mcp/tools/list-inbox.ts` ; `assistantOf` appelé deux fois dans `authorize.tsx` |
| `apps/server/src/oauth/grants.ts` | Assistants connectés, rafraîchissement tolérant | VERIFIED | `GrantAgeSchema` importé et utilisé dans `onTokenExchange` ; `declaredName` et `legacyHostedKind` alimentent `activeClaudes` |
| `apps/server/src/auth/account.ts` | Schémas de props, d'âge et de métadonnées | VERIFIED | `GrantAgeSchema` exporté, `AccountPropsSchema` strict inchangé |
| `apps/server/src/pages/appareils.tsx` | Une ligne par type, mention DCR, ligne neutre | VERIFIED | `surfaceLine` gère `legacy-unverified` ; `declaredName` rendu |
| `apps/server/src/authorize.tsx`, `pages/assistants.tsx`, `read/model-text.ts`, `mcp/handler.ts`, `log.ts` | Consentement par type, guides, mots, liste blanche d'origines, journal | VERIFIED | voir tableau du diff ; fichiers non listés dans le diff inchangés depuis la vérification précédente |
| Tests de la phase | 166 fichiers, 4 618 tests | VERIFIED | voir ci-dessous |

### Key Link Verification

| De | Vers | Via | Statut |
|----|------|-----|--------|
| URI de redirection complète | type stocké au consentement | `assistantOf(details)` à l'affichage et à l'approbation | WIRED |
| type stocké (Claude compris) | métadonnées du grant, `/appareils` | `grantMetadataFor(details, assistant)` puis `activeClaudes` | WIRED |
| type du grant | mots de `open_message`, `list_inbox`, etc. | `props.assistant` vers `meta.assistant` (`handler.ts`) | WIRED (inchangé) |
| rafraîchissement | plafond absolu | `GrantAgeSchema` puis `markRevoked` sur preuve d'âge seulement | WIRED |
| envoi après lecture | `/confirmer/:id` | garde de sortie par compte, même chemin pour tout type | WIRED (inchangé) |

### Data-Flow Trace (Level 4)

| Artefact | Donnée | Source | Données réelles | Statut |
|----------|--------|--------|-----------------|--------|
| `/appareils` | type et mention de chaque ligne | métadonnées du grant (KV) et `clientId`, miroir D1 | Oui | FLOWING |
| consentement | titre | `assistantOf(details)` sur l'URI vérifiée par la bibliothèque | Oui | FLOWING |
| texte destiné au modèle | mots | `props.assistant` du jeton vérifié | Oui | FLOWING |

### Behavioral Spot-Checks

| Comportement | Commande | Résultat | Statut |
|--------------|----------|----------|--------|
| Suite complète | `pnpm -r --workspace-concurrency=1 run test` | `Test Files 166 passed (166)`, `Tests 4618 passed (4618)`, puis `node --test` : 92 pass, 0 fail ; sortie 0 | PASS |
| Types | `pnpm -r run typecheck` | sortie 0 (`packages/shared`, `apps/server`) | PASS |
| Lint | `pnpm exec biome check .` | sortie 0, 345 fichiers, 4 infos préexistantes | PASS |
| Fichiers figés | `git rev-parse 58b2066:<f>` contre `HEAD:<f>` | blobs identiques : `oauth-conformance.test.ts`, deux goldens, `wrangler.jsonc` | PASS |

Smoke, `wrangler` distant et déploiement volontairement non exécutés (consigne). La suite s'exécute sur arbre propre (`git status` : 0 fichier avant et après).

### Probe Execution

Aucune sonde déclarée par les plans (`scripts/*/tests/probe-*.sh` absent). Sans objet.

### Requirements Coverage

| Exigence | Plan source | Description | Statut | Preuve |
|----------|-------------|-------------|--------|--------|
| MULTI-01 | 11-07 | Relevé de recherche et conclusion sur les surfaces prises en charge | SATISFIED | `MULTI-RESEARCH.md`, vérité 1 |
| MULTI-02 | 11-01 à 11-07 | Réception, lecture et envoi depuis une autre IA prise en charge, mêmes porte, enveloppe et garde de sortie | SATISFIED (code et tests) ; réel en contrôle porteur | vérités 2 à 4 |

Aucune exigence orpheline.

### Anti-Patterns Found

| Fichier | Ligne | Motif | Sévérité | Impact |
|---------|-------|-------|----------|--------|
| `apps/server/scripts/copier-script.test.ts` | 24 | `useTemplate` (info Biome) | Info | Antérieur à la phase |
| `apps/server/src/ui/copier-script.ts` | 21 | `noUselessStringRaw` (info Biome) | Info | Antérieur à la phase |
| `apps/server/test/skill-model.test.ts` | 1901-1902 | `useTemplate` (infos Biome) | Info | Antérieur à la phase |

Aucun TBD, FIXME ou XXX dans les fichiers modifiés par le correctif.

### Avertissements (non bloquants)

1. **Liste blanche d'origines sur `/mcp`** (`apps/server/src/mcp/handler.ts`) : inchangée par le correctif. Quatre origines exactes (`claude.ai`, `claude.com`, `chatgpt.com`, `chat.mistral.ai`) passent le contrôle Origin, les autres gardent le 403 ; conformité Claude intacte (19 tests, fichier identique). Pari fondé sur un inconnu (§2.6 du relevé), à confirmer sur comptes réels (WINDOWS ligne 121) et à ratifier par le porteur.
2. **Reconnaissance par URI exacte, dépendante de faits de plateforme** : depuis F1 et F2, un assistant dont le rappel réel diffère des chaînes attendues (chemin Le Chat inconnu, G29 ; rappel Claude hors des deux URI) reçoit le titre générique « Relier un assistant à votre compte » avec la mention « non vérifié ». C'est le mode de défaillance sûr (aucun refus, aucune permission, parcours intact), mais un utilisateur réel pourrait voir un titre moins parlant tant que les URI ne sont pas relevées. Couvert par les contrôles O1, O5/O6 et celui de l'hôte de Claude.
3. **Passe de vocabulaire différée** (WINDOWS ligne 123) : les « votre Claude » des autres pages, e-mails et descriptions d'outils parlent encore de Claude pour tout assistant. Hors périmètre du critère 5.
4. **Corpus d'injection avec modèle docile simulé** : critère 4 prouvé contre un lecteur obéissant simulé, pas un vrai modèle ; c'est ce que couvre O7.
5. **Résidu du retour arrière** : `/mcp` lit les props en schéma strict ; après retour sous `994be2d`, des props portant une clé future y donneraient 401 (l'accès n'est pas supprimé). Consigné WINDOWS #124 ; ne jamais revenir sous `994be2d`.
6. **Tenue du dossier de planification** : `ROADMAP.md` ligne 43 laisse la case de la phase 11 non cochée et le tableau de progression dit « In Progress » ; `11-VALIDATION.md` reste « Approval: pending ». À mettre à jour par l'orchestrateur après acceptation des contrôles porteur.

### Human Verification Required

Voir le frontmatter `human_verification` (10 éléments) : O1 et O2 (ChatGPT Business), O5 et O6 (Le Chat), O3 (longs briefs), O7 (injection réelle), O8 (retrait et mention « non vérifié » de `/appareils`), Origine réelle de `/mcp`, rendu visuel à 320 px, URI de rappel réelle de Claude et ratification des lignes d'accès antérieurs. O4 (Plus et Pro) et O9 (déclencheurs de réévaluation Copilot, Gemini, Plus) restent au registre WINDOWS et ne bloquent rien.

### Gaps Summary

Aucun écart bloquant. Les quatre correctifs de sécurité (F1 à F4) sont présents, câblés et prouvés par des tests exécutés (4 618 tests verts, types et lint propres), sans toucher aux fichiers figés ni à `wrangler.jsonc`. Le but de la phase reste atteint dans le code ; seuls restent ouverts les contrôles sur comptes réels réservés au porteur.

---

_Verified: 2026-12-03T07:50:00Z_
_Verifier: Claude (gsd-verifier)_
