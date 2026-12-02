---
quick_id: 2026-12-02-reply-always-held
phase: 8
subsystem: egress-policy
tags: [security, prompt-injection, reply, csp]
status: complete
date: 2026-12-02
finding: M1 (revue de sécurité indépendante, MEDIUM, exploitable)
branch: claude/friendly-wright-4kg7lv
plan_head_before: 92e937f
commits:
  - 8936220 test(quick-m1) RED — toute réponse retenue
  - 346d55d fix(quick-m1) GREEN — holdPolicy au niveau egress
  - 2e0a15f test(quick-m1) RED — worker-src 'none' dans CSP_COPY
  - 9e04689 fix(quick-m1) GREEN — worker-src 'none'
  - cd5f212 fix(quick-m1) — contrôle du smoke placé sur la seule étape de réponse
key-files:
  modified:
    - apps/server/src/mcp/register.ts
    - apps/server/src/mcp/tools/reply-to-message.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/ui/page.tsx
    - apps/server/scripts/smoke.ts
  created:
    - apps/server/test/reply-always-held.test.ts
---

# Quick task 2026-12-02 : toute réponse est retenue pour confirmation web (M1)

## Constat (M1)

`reply_to_message` ne retenait une réponse que si la session était marquée (`readTaint`, posé 2 h par
`open_message`). Deux scénarios contournaient la confirmation web alors que le texte injecté était
dans le contexte de Claude :

1. le destinataire accepte le brief sur le site, clique « Copier » sur `/messages/:id` (copie de
   `opened.canonical` sans marqueurs « non fiable »), colle dans Claude : pas de marque, parent
   `accepted`, la réponse partait aussitôt vers l'attaquant ;
2. la marque expire (2 h) alors que le texte injecté reste dans la même conversation.

Le destinataire d'une réponse est par construction l'auteur d'un contenu non fiable : la réponse est
un canal d'exfiltration à un argument vers l'attaquant.

## Décision (orchestrateur, option a)

Chaque appel `reply_to_message` est retenu et n'est libéré que par la confirmation web sur
`/confirmer/:id`, marque ou non. `send_message` inchangé. Décision enregistrée dans STATE.md
(`state.add-decision`, phase 8).

## Réalisation

- **Couche egress (`register.ts`)** : chaque outil egress déclare `holdPolicy: "after-read" | "always"`
  (champ obligatoire, aucun défaut ; une valeur inconnue fait échouer la construction du serveur,
  `tool_egress_hold_policy_invalid`). `runEgress` retient si `taint.tainted || holdPolicy === "always"`.
  `relayEgressHoldPolicies(server)` expose les politiques déclarées pour les tests.
- `reply_to_message` : `holdPolicy: "always"` ; son étape `commit` échoue désormais fermé (refus
  `REPLY_FAILED_TEXT`, rien d'écrit) : seule la confirmation web fait partir une réponse.
  `send_message` : `holdPolicy: "after-read"` (comportement identique).
- Texte modèle : la ligne « Raison » d'une réponse retenue devient
  « Raison : chaque réponse est confirmée par l'utilisateur sur une page web avant de partir. »
  (`REPLY_HELD_REASON_LINE`), pour ne jamais prétendre à une lecture qui n'a pas eu lieu. La ligne
  « Ouvrir dans le navigateur pour confirmer : <url> » est conservée.
- Description de l'outil : la dernière phrase devient « Chaque réponse est mise en attente jusqu'à
  confirmation de l'utilisateur sur une page web. » (goldens et 08-UI-SPEC.md mis à jour).
- **Durcissement CSP** : `CSP_COPY` = `CSP_PAGE; script-src 'self'; worker-src 'none'`. Sans
  `worker-src`, la directive retombe sur `script-src 'self'` : un script de même origine
  (`activer.js`, `sw.js`) pouvait enregistrer un service worker depuis une page de copie.

## Tests

RED d'abord (8936220, 2e0a15f), puis GREEN (346d55d, 9e04689). Le RED de la réponse échouait sur
`expected 'sent' to be 'pending'` pour les deux scénarios.

Nouveau fichier `apps/server/test/reply-always-held.test.ts` :
- scénario 1 : aucun `open_message` dans la session (lecture web seule, `read_taint` absent) :
  réponse `pending`, aucune ligne `message` avant confirmation, deuxième appel identique = même
  demande, puis `/confirmer/:id/envoyer` répond 303 et la réponse part, rattachée au parent, vers son auteur ;
- scénario 2 : marque expirée par horloge factice (`t0 + 2 h + 1 min`, reconnexion du même compte
  car le jeton d'accès dure 1 h) : même résultat ;
- la politique est déclarée au niveau egress : `{ send_message: "after-read", reply_to_message: "always" }`.

Modifications délibérées de tests existants :

| Fichier | Changement |
|---------|------------|
| `test/helpers/phase8.ts` | nouveau helper `sentReply` : appel retenu puis confirmation web, renvoie l'id du message créé |
| `test/reply-tracer.test.ts` | « replies at once when nothing was read » devient « holds the reply even when nothing was read; once confirmed … a repeat is a duplicate » ; clé d'idempotence en conflit et lecture par le destinataire via `sentReply` |
| `test/reply-guards.test.ts` | champ destinataire forgé : statut attendu `pending` (plus `sent`) ; plafond horaire et plafond d'attente du destinataire : la réponse est retenue et c'est la confirmation web qui refuse (409, texte de la page vérifié, aucun message écrit), puis le plafond d'attente se lève ; helper local via `sentReply` |
| `test/reply-thread.test.ts` | `sendReply` passe par `sentReply` |
| `test/reply-log-canary.test.ts` | réponse initiale via `sentReply` ; plafond horaire refusé à la confirmation (409) ; l'issue `sent` n'est plus attendue des lignes de l'outil et il est vérifié qu'elle n'apparaît jamais |
| `test/copy-csp.test.ts`, `test/ui-pages.test.ts` | mondes de test : les trois réponses « livrées » passent par `sentReply` |
| `test/tool-surface.test.ts` | `holdPolicy` ajouté à la définition egress de test ; nouveau cas : politique inconnue refusée |
| `test/tool-surface.golden.json`, `test/tool-surface.invitations.golden.json` | nouvelle phrase de description |
| `test/copy-render.test.ts`, `test/notifications-page.test.ts` | `CSP_COPY` épinglé avec `worker-src 'none'` |
| `scripts/smoke.ts` | étape `reply-hold` vérifie la nouvelle ligne Raison ; étapes `copy-asset` attendent `worker-src 'none'` sur `/installer` et `/messages` |

Assume-breach / modèle compromis : aucune attente à changer (ils exigeaient déjà qu'aucune réponse ne
soit `sent`/`duplicate` sur la parole du modèle ; la règle est désormais vraie par construction, et
le cas « sans lecture » est couvert par `reply-always-held.test.ts`).

## Vérification

- `pnpm -r run test` : 125 fichiers, 2 778 tests vitest + 85 tests node, tous verts.
- `pnpm -r run typecheck` : OK (shared et server).
- `pnpm exec biome check .` : aucune erreur (2 infos préexistantes hors périmètre).
- `bash apps/server/scripts/smoke-local.sh` : `SMOKE OK http://localhost:8787` puis
  `SMOKE PUBLIC OK http://localhost:8787`, sortie 0.
- Aucun déploiement, aucune commande distante, `wrangler.jsonc` intact.

## Écarts

1. **[Rule 1 - Bug] contrôle du smoke placé deux fois** : la première édition de `smoke.ts` a ajouté
   la vérification de la ligne Raison de réponse aussi dans l'étape `hold` (send_message), qui garde
   la raison de phase 4 ; le premier smoke a échoué (« SMOKE FAILED hold »). Corrigé en cd5f212.
   Les relances suivantes ont buté sur la limite de connexion par minute de Better Auth (429,
   compteur glissant de 60 s sur `/sign-in/email-otp`) puis sur un chevauchement de deux lancements
   (le mien en arrière-plan et le mien au premier plan, même processus `wrangler dev`). Le lancement
   final, seul et après refroidissement, est vert.

## Conséquence produit à connaître

Chaque réponse crée désormais une demande retenue : elle compte dans les plafonds des demandes
(5 créations par heure, 3 ouvertes à la fois, `LIMITS.pendingCreationsPerHour` / `openPendings`),
et les plafonds d'envoi s'appliquent au moment de la confirmation web. Toute réponse coûte un clic
de confirmation, même sans lecture par Claude. Les branches « sent » de `renderReplyResult` ne
servent plus qu'au rejeu (`duplicate`) : code mort laissé en place, sans effet.

## Self-Check: PASSED

- Fichiers : `apps/server/test/reply-always-held.test.ts` présent ; sources modifiées présentes.
- Commits 8936220, 346d55d, 2e0a15f, 9e04689, cd5f212 présents sur la branche.
