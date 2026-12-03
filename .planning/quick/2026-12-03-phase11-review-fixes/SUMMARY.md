---
quick_id: 2026-12-03-phase11-review-fixes
phase: 11
subsystem: oauth-assistants
tags: [security, oauth, assistant-kind, dcr, rollback, consent]
status: complete
date: 2026-12-03
finding: revue indépendante de la phase 11 (4 LOW)
branch: claude/friendly-wright-4kg7lv
plan_head_before: ca643116d87c9188af047c37e999996f8df6803c
plan_head_after: 994be2d4120babb34e33b1670a2b2ea48e90b7da
commits:
  - 4a488eb test(quick-p11r) RED — le type d'assistant vient de l'URI de redirection complète (F1)
  - 1b81e0c fix(quick-p11r) GREEN — type d'assistant depuis l'URI complète, mention « nom déclaré » sur chaque client DCR (F1)
  - a82dc7e test(quick-p11r) RED — Le Chat seulement pour l'hôte exact chat.mistral.ai (F2)
  - a3fb124 fix(quick-p11r) GREEN — Le Chat seulement pour l'hôte exact chat.mistral.ai (F2)
  - b17b5a5 test(quick-p11r) RED — un accès hébergé sans type ne se lit plus comme Claude (F3)
  - 605e7f0 fix(quick-p11r) GREEN — accès Claude marqué « claude », accès antérieur non prouvé affiché neutre (F3)
  - be32c70 test(quick-p11r) RED — le rafraîchissement ne détruit un accès que sur une preuve d'âge (F4)
  - 994be2d fix(quick-p11r) GREEN — âge d'un accès lu avec un schéma tolérant au rafraîchissement (F4)
interleaved_foreign_commits:
  - d258513 docs(11): phase verification (vérificateur, pas de ce quick)
key-files:
  modified:
    - apps/server/src/oauth/assistant.ts
    - apps/server/src/oauth/grants.ts
    - apps/server/src/auth/account.ts
    - apps/server/src/authorize.tsx
    - apps/server/src/pages/appareils.tsx
    - apps/server/src/log.ts
    - apps/server/test/assistant.test.ts
    - apps/server/test/connected-assistants.test.ts
    - apps/server/test/oauth-multi-client.test.ts
    - apps/server/test/connections.test.ts
    - apps/server/test/durability.test.ts
    - apps/server/test/tracer.flow.test.ts
    - .planning/phases/11-autres-ia/11-CONTEXT.md
    - .planning/WINDOWS.md
actuals:
  tokens: 10800
  tasks: 4
  commits: 9
---

# Quick task 2026-12-03 : correctifs de la revue de la phase 11

Quatre constats LOW de la revue indépendante, chacun traité RED puis GREEN (le test échoue sur le
code d'avant, puis passe). Le compte `commits: 9` mesuré par `git rev-list` inclut le commit
`d258513` du vérificateur, intercalé ; ce quick en a fait 8 (plus le commit de documentation).

## F1 — le type d'assistant venait de l'hôte seul

**Scénario.** N'importe quelle URI `https://chatgpt.com/...`, par exemple le rappel d'une action de
GPT personnalisé (`/aip/g-<id>/oauth/callback`) enregistré par un attaquant via le DCR ouvert,
recevait le titre de confiance « Relier ChatGPT à votre compte ».

**Décision.** Le type vient de l'URI de redirection COMPLÈTE :
- `claude` = exactement `https://claude.ai/api/mcp/auth_callback` ou `https://claude.com/api/mcp/auth_callback` ;
- `chatgpt` = exactement `https://chatgpt.com/connector_platform_oauth_redirect` ou `^https://chatgpt\.com/connector/oauth/[A-Za-z0-9_-]+$` ;
- `local` = loopback (décide en premier) ; `lechat` voir F2 ; tout le reste `other`.
Comparaison par chaîne exacte : requête, fragment, barre finale, autre casse (hôte compris), port
explicite, autre schéma → `other` (titre générique, jamais un refus).

**Réalisation.**
- `assistantOf({ redirectUri, redirectIsLoopback })` (`src/oauth/assistant.ts`) ; `redirectHost`
  n'est plus une entrée de la règle (garde `@ts-expect-error` dans le test).
- `ConnectedClaude.declaredName` = le `clientId` n'est pas une URL https (client DCR) ; « Assistants
  connectés » affiche « Nom déclaré par l'application, non vérifié » sur chaque ligne DCR, quel que
  soit le type, et toujours sur une ligne `other`. Une ligne CIMD (ChatGPT) ne la porte pas.
- Tests : table complète dans `assistant.test.ts` (action GPT, requête, fragment, barre finale,
  casse, port, look-alikes), ligne « action GPT sur chatgpt.com » sur la page de consentement
  (`oauth-multi-client.test.ts`), mention DCR vs CIMD (`connected-assistants.test.ts`).

## F2 — suffixe *.mistral.ai trop large

**Décision.** `lechat` seulement pour l'hôte exact `chat.mistral.ai`, tout chemin https (sans
identifiants, port explicite ni fragment). Règle de suffixe retirée. Le chemin réel du rappel
reste une vérification du propriétaire (G29).

**Tests.** `mistral.ai`, `callback.mistral.ai`, `console.mistral.ai`, `api.chat.mistral.ai`,
`evil.chat.mistral.ai` → `other` (RED sur l'ancien code), plus http, port, fragment, identifiants.

## F3 — métadonnées sans type lues comme Claude

**Décision et réalisation.**
- Désormais chaque accès écrit `assistant` dans ses métadonnées, **Claude compris**
  (`authorize.tsx` : `grantMetadataFor(details, assistant)`).
- **Modification délibérée de `tracer.flow.test.ts`** (la seule permise) : la liste des clés de
  métadonnées admises passe de `v, client, domain, surface` à `v, client, domain, surface, assistant`.
- Accès hébergé SANS type (écrit avant la phase 11) : Claude seulement si le domaine stocké
  (hôte CIMD) est exactement `claude.ai` ou `claude.com` ; sinon `assistant: "legacy-unverified"`,
  ligne neutre « Accès antérieur, destination non vérifiée ». Métadonnées illisibles : même ligne
  neutre. Un accès local sans type garde « Claude Code, sur un ordinateur ».
- Les mots vus par le modèle pour un accès sans type restent ceux de Claude (props sans
  `assistant` → `legacy`, inchangé) : aucun changement de comportement des outils.

## F4 — un retour arrière détruisait les accès

**Scénario.** Avec un build d'avant la phase 11, des props portant `assistant` échouaient au
schéma strict → `authorizedAt` NaN → `markRevoked` + `invalid_grant` → la bibliothèque supprime
l'accès.

**Réalisation.**
- `GrantAgeSchema` (`src/auth/account.ts`, `z.object` non strict, seul `authorizedAt` lu) dans
  `onTokenExchange` : une clé inconnue ou un type inconnu (`assistant: "gemini"`) n'empêchent plus
  le rafraîchissement.
- Révocation seulement sur une vraie preuve d'âge (`authorizedAt` fini au-delà du plafond absolu).
- `authorizedAt` absent ou invalide : refus fermé en `503 temporarily_unavailable` (pas
  `invalid_grant`, qui ferait supprimer l'accès), rien de révoqué en D1, issue de journal
  `refused_unreadable_props` (ajoutée à l'énumération fermée de `log.ts`).
- Tests (`durability.test.ts`) : trois formes de props avec clés en plus se rafraîchissent ; preuve
  d'âge avec clé en plus → `invalid_grant` + révocation ; quatre formes illisibles → refus sans
  `invalid_grant`, ni cet accès ni celui d'un autre compte révoqué, l'autre compte rafraîchit et
  appelle `ping`.
- Ligne de sûreté de retour arrière : WINDOWS #124 (ne jamais revenir sous `994be2d` ; un build
  d'avant la phase 11 révoquerait encore, au rafraîchissement, les accès écrits depuis la phase 11).

## Fichiers figés

- `apps/server/test/oauth-conformance.test.ts` et les deux goldens d'outils
  (`tool-surface.golden.json`, `tool-surface.invitations.golden.json`) : identiques à `58b2066`
  (`git diff --quiet` vérifié).
- `apps/server/wrangler.jsonc` : non touché.

## Vérifications

- `pnpm -r --workspace-concurrency=1 run test` : 166 fichiers, 4618 tests vitest + 92 tests node, tout passe.
- `pnpm -r run typecheck` : propre.
- `pnpm exec biome check .` : aucune erreur (4 infos préexistantes, hors périmètre).
- `bash apps/server/scripts/smoke-local.sh` : SMOKE OK et SMOKE PUBLIC OK (une seule exécution).
- Aucun déploiement, aucune commande distante.

## Deviations from Plan

- **[Rule 2] mention « nom déclaré » conservée sur toute ligne `other`**, même CIMD : le nom d'un
  document CIMD d'un domaine inconnu n'est attesté par rien de visible sur cette page.
- **[Rule 2] Le Chat refuse identifiants, port explicite et fragment** (la décision dit « any https path »).
- **[Rule 1] tests existants ajustés à la décision** : la ligne héritée DCR porte la mention
  (F1) ; la ligne héritée sans domaine et les métadonnées illisibles montrent la ligne neutre (F3) ;
  `oauth-multi-client.test.ts` attend `assistant: "claude"` dans les métadonnées d'un accès Claude ;
  `connections.test.ts` : champ `declaredName` ajouté à une fixture typée.
- `11-CONTEXT.md` G1 amendé (renvoi vers ce quick).

## Known Stubs

Aucun.

## Threat Flags

Aucune nouvelle surface : la règle se resserre (moins d'URI nommées), l'issue de journal ajoutée
ne porte aucun identifiant.

## Résidu connu

`/mcp` lit toujours les props avec le schéma strict : après un retour arrière, des props portant
une clé future y répondent 401 (l'accès survit, il n'est pas supprimé). Hors décision F4, noté
dans WINDOWS #124.

## Self-Check: PASSED

- Fichiers modifiés présents ; les 8 commits du quick sont ancêtres de HEAD
  (`git merge-base --is-ancestor`).
