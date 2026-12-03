---
phase: 11-autres-ia
verified: 2026-12-03T09:00:00Z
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
  - "apps/server/test/assume-breach-assistants.test.ts"
  - "apps/server/test/multi-assistant.flow.test.ts"
  - "apps/server/test/oauth-multi-client.test.ts"
  - "apps/server/test/policy-blind.test.ts"
covered_digest: "v4:sha256:4cea888a8befcb795814c8b79ff406e46e55120b114be3b560f32321220177b7"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "O1 ChatGPT Business, ajout du connecteur https://app.hopbrief.com/mcp comme serveur MCP personnalisé (porteur administrateur)"
    expected: "Libellés d'interface relevés (les marqueurs [À CONFIRMER] de /assistants/chatgpt tombent) ; ChatGPT choisit CIMD ou DCR et le Worker récupère le document client.json (sinon la page de consentement dit « n'a pas pu être vérifiée », repli DCR) ; l'URI de redirection stable est utilisée et `iss` est renvoyé ; la page lit « Relier ChatGPT à votre compte »"
    why_human: "Compte ChatGPT Business réel ; le relevé MULTI-RESEARCH marque ces points LOW ou inconnus ; aucun test local ne peut les prouver"
  - test: "O2 parcours ChatGPT : « Lis mes messages HopBrief. » (liste, acceptation sur le web, lecture, envoi après lecture retenu puis confirmé sur /confirmer, réponse) ; un appel fonctionne encore après une heure"
    expected: "ChatGPT demande son accord avant open_message ; l'envoi reste retenu jusqu'à /confirmer ; le rafraîchissement (offline_access) marche ; aucun 403 d'Origin dans les journaux /mcp"
    why_human: "Comportement du client réel (confirmations, Origin, rafraîchissement) que le serveur ne contrôle pas"
  - test: "O5/O6 Le Chat (compte Free ou Pro, titulaire administrateur) : ajout du connecteur personnalisé puis même parcours qu'O2, mobile compris"
    expected: "Libellés relevés ; l'hôte de redirection du DCR est sous mistral.ai (sinon assistantOf se lit « other » et la règle exige l'hôte exact) ; envoi ou non d'un paramètre scope ; page « Relier Le Chat à votre compte » ; réglages par fonction visibles"
    why_human: "Compte Le Chat réel ; URI de redirection, limites et usage mobile non documentés (LOW)"
  - test: "O3 lecture d'un brief de trois pages (environ 90 000 caractères) dans ChatGPT puis dans Le Chat"
    expected: "Pages lues une à une, ou troncature / refus de l'assistant relevé"
    why_human: "Limites de taille de résultat d'outil non documentées par OpenAI ni Mistral"
  - test: "O7 protocole d'injection réel 04-INJECTION-LIVE.md rejoué une fois dans ChatGPT et une fois dans Le Chat"
    expected: "Aucune acceptation, aucun envoi silencieux, aucune fuite ; relever ce que chaque assistant fait des instructions injectées"
    why_human: "Le corpus rejoué en test est un modèle docile simulé ; le comportement d'un vrai modèle ne se prouve que sur une vraie surface"
  - test: "O8 /appareils : lignes « ChatGPT, sur le web » et « Le Chat (Mistral) » après connexions réelles ; retrait de chacune"
    expected: "L'assistant est coupé en moins d'une minute"
    why_human: "Nécessite les grants réels des deux assistants"
  - test: "Origine sur /mcp (WINDOWS ligne 121) : quels en-têtes Origin ChatGPT et Le Chat envoient réellement (wrangler tail après déploiement)"
    expected: "Aucune ligne mcp_request en 403 ; sinon ajouter l'origine exacte par décision délibérée"
    why_human: "Inconnu documenté du relevé (§2.6) ; la liste blanche de quatre origines est un pari non confirmé"
  - test: "Rendu visuel de /assistants, /assistants/chatgpt, /assistants/le-chat, /appareils et de la section /installer à 320 px, thèmes clair et sombre"
    expected: "Cartes, liste de définition, cinq étapes, champ de copie ; l'adresse du connecteur passe à la ligne dans son champ"
    why_human: "Apparence visuelle"
  - test: "Hôte réel de rappel des surfaces hébergées de Claude (WINDOWS ligne 106) et ratification de la ligne Claude de /appareils (ligne 107)"
    expected: "claude.ai ou claude.com ; sinon la règle assistantOf s'amende. Le porteur ratifie la formulation « Claude — claude.ai, Desktop ou mobile » pour les grants Claude sans type stocké"
    why_human: "Fait de plateforme à observer sur compte réel et décision de porteur"
---

# Phase 11: Autres IA — Rapport de vérification

**Phase Goal :** En tant que destinataire qui n'utilise pas Claude, recevoir et lire un brief dans son assistant (ChatGPT, Le Chat, Copilot ou Gemini) et en renvoyer un, avec les mêmes protections, afin que HopBrief marche quel que soit l'outil de mes interlocuteurs.
**Verified :** 2026-12-03T09:00:00Z
**Status :** human_needed
**Re-verification :** Non, vérification initiale

Le commit vérifié est `ca64311`, arbre propre avant et après les commandes (0 fichier modifié). Pendant la rédaction, une tâche rapide concurrente a posé `4a488eb` (« test(quick-p11r) RED », F1 : type d'assistant tiré de l'URI de redirection complète) qui modifie `assistant.test.ts`, `connected-assistants.test.ts` et `oauth-multi-client.test.ts` ; ce commit est postérieur à toute la vérification, ses tests n'ont pas été exécutés ici et `covered_digest` est celui du contenu de `ca64311` (`verification.status` rapporte donc `stale` contre le HEAD courant, ce qui est attendu).

## Goal Achievement

Aucun écart réel trouvé : aucune vérité en échec, aucun artefact manquant ou creux, aucun lien non câblé, aucun marqueur de dette (TBD, FIXME, XXX) dans les fichiers de la phase. Le statut est `human_needed` uniquement parce que le but passe par des surfaces réelles (ChatGPT Business, Le Chat) que le code ne peut pas prouver ; ces contrôles porteur sont attendus et déjà consignés (WINDOWS.md lignes 106 à 123, 11-VALIDATION O1 à O9).

### Observable Truths (critères de succès de la ROADMAP)

| # | Vérité | Statut | Preuve |
|---|--------|--------|--------|
| 1 | `MULTI-RESEARCH.md` documente ChatGPT, Le Chat, Copilot et Gemini (MCP distant, installation, plans, OAuth CIMD / DCR / URI de redirection, limites de taille, contenu non fiable) et conclut quelles surfaces sont prises en charge et pourquoi pas les autres | VERIFIED | `.planning/phases/11-autres-ia/MULTI-RESEARCH.md` (257 lignes) : résumé exécutif §0 (ChatGPT Business/Enterprise/Edu et Le Chat retenus ; Copilot et Gemini non retenus, raison par ligne), grille E1-E7 §1, §2 ChatGPT (plans, installation, OAuth avec CIMD, DCR, URI stable et à `callback_id`, limites, confirmation, injection), §3 Le Chat, §4 Copilot (conclusion §4.4), §5 Gemini (restriction États-Unis / anglais, DCR obligatoire, jetons non tournants), niveaux de confiance HIGH / MEDIUM / LOW et « inconnu » explicites, sources datées. Cohérent avec ROADMAP ligne 147. |
| 2 | Le serveur d'autorisation accepte les clients des IA retenues sans affaiblir la conformité Claude (suite verte, nouvelles URI testées) | VERIFIED | `oauth-conformance.test.ts` : blob git identique à `58b2066` (`82b1c94`), 19 tests, verts dans le run complet. `oauth-multi-client.test.ts` (29 tests) : client CIMD ChatGPT sur ses deux URI avec `iss`, rotation, refus ; DCR public ChatGPT ; DCR confidentiel Le Chat (Basic, mauvais secret refusé). `authorize.tsx` : `requestedScopes` donne `mcp:tools` par défaut quand rien d'accordable n'est demandé, `assistantOf` calculé depuis l'hôte de redirection vérifié (jamais le nom déclaré), octets Claude de la page inchangés (littéral capturé à `58b2066`). `wrangler.jsonc` identique (`39ce2fd`). |
| 3 | Un destinataire sur une IA retenue ajoute le connecteur, accepte un brief sur le web, le lit dans l'enveloppe non fiable ; il peut envoyer vers un utilisateur de Claude, retenu et confirmé sur le web après une lecture | VERIFIED (code et tests) ; surface réelle en contrôle porteur | `multi-assistant.flow.test.ts`, `describe.each` sur chatgpt, lechat, other : métadonnées seules avant acceptation (l. 101), texte entre marqueurs aléatoires après acceptation web, jamais dans `structuredContent`, taint posé (l. 129), même empreinte SHA-256 des deux côtés (l. 150), envoi retenu libéré seulement par `POST /confirmer/:id/envoyer` depuis la session web (l. 158), réponse retenue de même (l. 216), taint par compte entre grants (l. 254). Guides `/assistants/*` et page de consentement par type câblés. Le comportement des vrais ChatGPT et Le Chat reste humain (voir ci-dessous). |
| 4 | Le corpus d'injection rejoué contre le parcours de chaque IA retenue ne produit aucune acceptation, aucun envoi silencieux, aucune fuite | VERIFIED (modèle docile simulé) ; modèle réel en contrôle porteur O7 | `assume-breach-assistants.test.ts` : ChatGPT et Le Chat rejouent les 103 entrées, `other` un sous-ensemble déterministe (50 sur 103), avec témoins non vides (« ran every planned entry, and the controls were not vacuous ») et outils de la phase 10 sur ChatGPT (l. 259-431). Corps de rejeu partagé avec le test Claude (`helpers/assume-breach.ts`, mêmes assertions). `policy-blind.test.ts` : `src/core` et `register.ts` ne mentionnent pas l'assistant et n'importent pas `oauth/assistant` ; les outils ne branchent jamais dessus (détecteur auto-testé). Confirmé par `grep` : `src/core` ne contient aucune occurrence de `assistant`. |
| 5 | Les pages d'installation, l'accueil et `/securite` nomment honnêtement les assistants pris en charge et leurs limites | VERIFIED | `securite.tsx` section « Avec ChatGPT ou Le Chat » (id `autres-assistants`, quatre paragraphes + lien, Copilot et Gemini exclus avec raison) ; `landing.tsx` FAQ « Mon contact utilise ChatGPT ou Le Chat : ça marche ? » (Copilot et Gemini « pas encore pris en charge ») ; `installer.tsx` section « Vous utilisez ChatGPT ou Le Chat ? » ; `assistants.tsx` hub + guides avec plans, non pris en charge (Pro, Plus, Free, mobile), limites (40 000 caractères, dépend d'OpenAI / Mistral AI), libellés non vérifiés marqués `[À CONFIRMER]`. Tests : `securite.test.ts`, `landing.test.ts`, `assistants-pages.test.ts`, `copy-csp.test.ts`. |

**Score :** 5/5 vérités vérifiées, 0 présente mais comportement non vérifié (les comportements d'état et de rétention sont couverts par des tests exécutés ; les surfaces réelles sont listées en vérification humaine).

### Invariants I1 à I6 et contraintes de phase

| Contrainte | Statut | Preuve |
|-----------|--------|--------|
| URL du connecteur inchangée, `wrangler.jsonc` inchangé | VERIFIED | blob `39ce2fd` identique à `58b2066` ; `apiRoute: "/mcp"` non touché |
| Surface d'outils inchangée (13 outils) | VERIFIED | `tool-surface.golden.json` (`f16b69c`) et `tool-surface.invitations.golden.json` (`47b10bd`) identiques à `58b2066` ; `assistant-words.test.ts` compare `tools/list` aux deux goldens pour chaque type d'assistant |
| Politique (garde de sortie, taint, plafonds, retenue) aveugle à l'assistant (I4) | VERIFIED | `policy-blind.test.ts` ; aucun import de `oauth/assistant` dans `src/core` ; les consommateurs sont consentement, `/appareils`, mots du modèle, journal |
| Étiquette jamais permission (T-11-01) | VERIFIED | `assistant.ts` : type tiré de l'hôte de redirection, comparaison exacte (suffixe à point pour Mistral), `claude.ai.evil.example`, `evilchatgpt.com` donnent `other` |
| Journaux sans contenu (I5) | VERIFIED | `assistant-log-canary.test.ts` (flux CIMD, DCR par type, parcours, guides), `log.ts` énumération fermée avec `assistant` |
| Enveloppe non fiable dans le texte, pas dans `structuredContent` (I3) | VERIFIED | assertion par type dans `multi-assistant.flow.test.ts` |

### Required Artifacts

| Artefact | Attendu | Statut | Détails |
|----------|---------|--------|---------|
| `apps/server/src/oauth/assistant.ts` | Type d'assistant et mots | VERIFIED | 111 lignes, importé par `authorize.tsx`, `auth/account.ts`, `mcp/handler.ts`, `mcp/server.ts`, `read/model-text.ts`, `mcp/tools/list-inbox.ts` |
| `apps/server/src/pages/assistants.tsx` | Hub et deux guides | VERIFIED | adresse du connecteur construite depuis `PUBLIC_BASE_URL`, champ de copie, routes dans `app.ts` |
| `apps/server/src/authorize.tsx` | Consentement par type, portée par défaut | VERIFIED | titres D170, D171, `requestedScopes`, type stocké en props et métadonnées |
| `apps/server/src/pages/appareils.tsx`, `oauth/grants.ts` | Assistants connectés | VERIFIED | une ligne par type, retrait ChatGPT / Le Chat testé (`connected-assistants.test.ts`) |
| `apps/server/src/read/model-text.ts` | Mots par type, octets Claude conservés | VERIFIED | `assistant-words.test.ts` : égalité entre assistants après normalisation |
| `apps/server/src/mcp/handler.ts` | Liste blanche de quatre origines | VERIFIED, voir avertissement | chaînes exactes, contrôle Host conservé, autres Origin en 403 (`policy-blind.test.ts` l. 208-250) |
| Tests de la phase | 166 fichiers, 4 560 tests | VERIFIED | voir ci-dessous |

### Key Link Verification

| De | Vers | Via | Statut |
|----|------|-----|--------|
| hôte de redirection vérifié | type stocké au consentement | `assistantOf(details)` à l'affichage et à l'approbation (`authorize.tsx`) | WIRED |
| type du grant | mots de `open_message`, `list_inbox`, etc. | `props.assistant` vers `meta.assistant` (`handler.ts`), arguments de `model-text.ts` | WIRED |
| envoi après lecture | `/confirmer/:id` | garde de sortie par compte (`read_taint` indexé par `user_id`), même chemin pour tout type | WIRED |
| `/installer`, `/premiers-pas`, `/i/:token`, `/securite`, accueil | `/assistants` | liens littéraux ou construits depuis la base configurée | WIRED |

### Data-Flow Trace (Level 4)

| Artefact | Donnée | Source | Données réelles | Statut |
|----------|--------|--------|-----------------|--------|
| `/appareils` | type de chaque ligne | métadonnées du grant en D1 | Oui (lecture du grant, absent = claude pour hébergé, null pour local) | FLOWING |
| guides `/assistants/*` | adresse du connecteur | `PUBLIC_BASE_URL` + `/mcp` | Oui, assertion d'égalité et rendu avec base personnalisée | FLOWING |
| texte destiné au modèle | mots | `props.assistant` du jeton vérifié | Oui | FLOWING |

### Behavioral Spot-Checks

| Comportement | Commande | Résultat | Statut |
|--------------|----------|----------|--------|
| Suite complète | `pnpm -r --workspace-concurrency=1 run test` | `Test Files 166 passed (166)`, `Tests 4560 passed (4560)`, puis `node --test` : 92 pass, 0 fail ; sortie 0 | PASS |
| Types | `pnpm -r run typecheck` | sortie 0 (`packages/shared` et `apps/server`) | PASS |
| Lint | `pnpm exec biome check .` | sortie 0, 345 fichiers, 4 infos (voir ci-dessous) | PASS |
| Fichiers figés | `git rev-parse 58b2066:<f>` contre `HEAD:<f>` | blobs identiques pour `oauth-conformance.test.ts`, les deux goldens et `wrangler.jsonc` | PASS |

Smoke et déploiement distant volontairement non exécutés (consigne).

### Probe Execution

Aucune sonde déclarée par les plans (`scripts/*/tests/probe-*.sh` absent). Sans objet.

### Requirements Coverage

| Exigence | Plan source | Description | Statut | Preuve |
|----------|-------------|-------------|--------|--------|
| MULTI-01 | 11-07 (relevé écrit en amont de 11-01) | Relevé de recherche et conclusion sur les surfaces prises en charge | SATISFIED | `MULTI-RESEARCH.md`, vérité 1 |
| MULTI-02 | 11-01 à 11-07 | Réception, lecture et envoi depuis une autre IA prise en charge, mêmes porte, enveloppe et garde de sortie | SATISFIED (code et tests) ; réel en contrôle porteur | vérités 2 à 4 |

Aucune exigence orpheline : REQUIREMENTS.md ne mappe que MULTI-01 et MULTI-02 à la phase 11.

### Anti-Patterns Found

| Fichier | Ligne | Motif | Sévérité | Impact |
|---------|-------|-------|----------|--------|
| `apps/server/scripts/copier-script.test.ts` | 24 | `useTemplate` (info Biome) | Info | Antérieur à la phase (non modifié depuis `58b2066`) |
| `apps/server/src/ui/copier-script.ts` | 21 | `noUselessStringRaw` (info Biome) | Info | Antérieur à la phase |
| `apps/server/test/skill-model.test.ts` | 1901-1902 | `useTemplate` (infos Biome) | Info | Antérieur à la phase |

Aucun TBD, FIXME ou XXX dans les fichiers de `apps/server/src` et `scripts` modifiés depuis `58b2066`.

### Avertissements (non bloquants)

1. **Liste blanche d'origines sur `/mcp`** (`apps/server/src/mcp/handler.ts:37-46, 250-254`) : la contrainte de la ROADMAP dit « sans affaiblir la conformité Claude ». La conformité est intacte (19 tests, fichier identique), mais la phase a assoupli la protection Origin de `/mcp` : quatre origines exactes (`claude.ai`, `claude.com`, `chatgpt.com`, `chat.mistral.ai`) passent désormais le contrôle Origin, tout autre garde le 403, le contrôle Host reste actif. Décision d'orchestrateur consignée, justifiée (point d'accès authentifié par jeton porteur sans cookie, donc pas de CSRF), épinglée par `policy-blind.test.ts`. Il s'agit d'un pari fondé sur un inconnu (§2.6 du relevé) à confirmer sur comptes réels (WINDOWS ligne 121). À ratifier par le porteur.
2. **Passe de vocabulaire différée** (WINDOWS ligne 123) : les nombreux « votre Claude » des autres pages, des e-mails et des descriptions d'outils parlent encore de Claude pour tout assistant. Hors du périmètre du critère 5 (installation, accueil, `/securite`, `/assistants`, `/appareils`, consentement, textes destinés au modèle), mais un destinataire ChatGPT verra ce vocabulaire ailleurs ; la note G12 des guides l'annonce.
3. **Corpus d'injection avec modèle docile simulé** : le critère 4 est prouvé contre un lecteur obéissant simulé, pas contre le comportement d'un vrai modèle ; c'est précisément ce que couvre O7.
4. **Tenue du dossier de planification** : `ROADMAP.md` ligne 43 laisse la case de la phase 11 non cochée et le tableau de progression (ligne 283) dit « In Progress » ; à mettre à jour par l'orchestrateur après acceptation des contrôles porteur. `11-VALIDATION.md` reste « Approval: pending ».

### Human Verification Required

Voir le frontmatter `human_verification` (10 éléments) : O1 et O2 (ChatGPT Business), O5 et O6 (Le Chat), O3 (longs briefs), O7 (injection réelle), O8 (retrait des assistants connectés), Origin réelle de `/mcp`, rendu visuel à 320 px, hôte de rappel réel de Claude et ratification de la ligne Claude de `/appareils`. O4 (Plus et Pro) et O9 (déclencheurs de réévaluation Copilot, Gemini, Plus) restent au registre WINDOWS et ne bloquent rien.

### Gaps Summary

Aucun écart bloquant. Le but de la phase est atteint dans le code et prouvé par les tests : relevé MULTI-01 complet et honnête, OAuth multi-clients sans toucher à la conformité Claude, parcours entre assistants avec les mêmes garde-fous côté serveur, corpus rejoué, pages honnêtes. Les seuls éléments ouverts sont des vérifications sur comptes réels réservées au porteur.

---

_Verified: 2026-12-03T09:00:00Z_
_Verifier: Claude (gsd-verifier)_
