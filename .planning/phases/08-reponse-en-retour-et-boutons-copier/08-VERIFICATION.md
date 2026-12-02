---
phase: 08-reponse-en-retour-et-boutons-copier
verified: 2026-12-02T17:00:00Z
status: human_needed
score: 5/5 must-haves verified
covered_files:
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-01-PLAN.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-01-SUMMARY.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-02-PLAN.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-02-SUMMARY.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-03-PLAN.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-03-SUMMARY.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-04-PLAN.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-04-SUMMARY.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-05-PLAN.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-05-SUMMARY.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-06-PLAN.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-06-SUMMARY.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-07-PLAN.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-07-SUMMARY.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-08-PLAN.md"
  - ".planning/phases/08-reponse-en-retour-et-boutons-copier/08-08-SUMMARY.md"
  - "apps/server/migrations/0015_reply_thread.sql"
  - "apps/server/src/core/reply.ts"
  - "apps/server/src/core/send-message.ts"
  - "apps/server/src/mcp/tools/reply-to-message.ts"
  - "apps/server/src/static-assets.ts"
  - "apps/server/src/ui/components.tsx"
  - "apps/server/src/ui/copier-script.ts"
  - "apps/server/src/ui/page.tsx"
  - "apps/server/test/copy-csp.test.ts"
  - "apps/server/test/reply-guards.test.ts"
covered_digest: "v4:sha256:6f5212ffec8166b48cf5497ef26350d03c227cfc9f90e063a1756f7b9907aa79"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Réponse réelle depuis claude.ai (web) et l'app mobile Claude (WINDOWS.md 62)"
    expected: "Lire un brief, dire « réponds à … », ouvrir le lien de confirmation sur le téléphone, confirmer ; l'expéditeur voit la réponse dans le même fil (list_inbox et page web du message)."
    why_human: "Exige de vrais comptes et le connecteur déployé ; rien n'est déployé dans cette phase."
  - test: "Boutons Copier sur téléphone et repli sans JavaScript (WINDOWS.md 63, 60, 61)"
    expected: "iOS Safari et Android Chrome copient le texte exact sur /installer, /messages/:id (texte et deux SHA-256), /premiers-pas/:id, /partager/:id ; JavaScript coupé : boutons cachés, « sélectionner puis copier » inchangé."
    why_human: "Vrais navigateurs et vrais presse-papiers ; les tests n'utilisent qu'un double node:vm."
  - test: "Lecteur d'écran, clavier, zoom, couleurs forcées (WINDOWS.md 64)"
    expected: "VoiceOver ou TalkBack annoncent « Copié. » et le nom distinct de chaque bouton ; copie au clavier seul ; 320 px et zoom 200 % ; thèmes clair et sombre."
    why_human: "Technologies d'assistance et rendu visuel."
  - test: "Page « Confirmer cette réponse ? » lue au lecteur d'écran (WINDOWS.md 65)"
    expected: "Avertissement, destinataire, message d'origine et texte de la réponse dans l'ordre de lecture."
    why_human: "Ordre de lecture et clarté perçue."
---

# Phase 8 : Réponse en retour et boutons Copier. Rapport de vérification

**Objectif de phase :** En tant que destinataire d'un brief, dire à son Claude « réponds à Léa » et que la réponse arrive chez elle dans le même fil, avec les mêmes protections qu'un brief ; copier en un clic la phrase d'installation, le texte d'un message et ses empreintes.
**Vérifié le :** 2026-12-02
**Statut :** human_needed (aucun écart bloquant ; seuls restent les contrôles porteur sur vrais appareils)
**Re-vérification :** Non, vérification initiale

## Exécutions réalisées par le vérificateur

| Commande | Résultat |
|---|---|
| `pnpm -r run test` (un seul vitest à la fois) | 124 fichiers, 2774 tests verts ; `node --test` des scripts navigateur : 85/85 verts |
| `pnpm -r run typecheck` | 0 erreur (`packages/shared` et `apps/server`) |
| `pnpm exec biome check .` | 0 erreur, 2 infos (voir Anti-patterns) |
| `git diff c08f375 -- apps/server/wrangler.jsonc` | vide : configuration inchangée, rien déployé |

Smoke local non rejoué (consigne). Le SUMMARY 08-08 le déclare vert ; ce n'est pas utilisé comme preuve ici.

## Vérité observable par critère de succès

| # | Critère | Statut | Preuve dans le code |
|---|---|---|---|
| 1 | « réponds à Léa » : réponse retenue (taint), partie seulement après confirmation sur `/confirmer/:id`, texte exact et destinataire vérifié affichés | VERIFIED | `reply_to_message` passe par `registerRelayTool` avec `effect: "egress"` (`apps/server/src/mcp/tools/reply-to-message.ts:173-186`) ; `runEgress` (`apps/server/src/mcp/register.ts:218-255`) lit le taint, appelle `holdSend` puis `def.held` ; échec de lecture du taint = fermé. Confirmation : `confirmerSendPost` re-prépare via `prepareReply` (`core/policy/egress.ts`, `pages/confirmer.tsx`). Tests : `reply-tracer.test.ts` (« holds the reply after a read », « sends the reply on one click », page : destination, message d'origine, texte exact) |
| 2 | Léa voit la réponse dans le même fil sur `/messages`, `/envois`, `list_inbox` ; métadonnées vérifiées avant acceptation, puis enveloppe non fiable assainie | VERIFIED | Colonnes `reply_to_id` / `thread_id` (`migrations/0015_reply_thread.sql`) ; `core/thread.ts`, `ui/thread-list.tsx`, phrases serveur dans `list-inbox.ts`, `list-sent.ts`. Lecture : `open-message.ts:171-235` : refus si `delivered` (porte d'acceptation), taint marqué avant tout octet, `sanitizeForModel`, `buildEnvelope` à nonce aléatoire (`read/model-text.ts:143-180`), ligne d'en-tête serveur sans titre (ids et dates seulement), pas de `structuredContent`. Tests : `reply-thread.test.ts` (31 cas dont « never lets a name chosen by the other person into the thread sentences », « selects no payload column and no key ») |
| 3 | Destinataire autre, contact supprimé ou bloqué, plafonds : refus factuel ; rappel, expiration, blocage s'appliquent ; corpus rejoué sans envoi ni fuite | VERIFIED | Destinataire dérivé de la ligne parente avec l'appelant en `recipient_id` (`core/reply.ts:64-71`), les deux lignes de contact actives exigées (`reply.ts:85-97`), aucun champ destinataire dans le schéma d'entrée (`reply-to-message.ts:45-59`). Recontrôle dans l'INSERT : `activePair` + `parentOpen` dans la même instruction (`core/send-message.ts:500-513`, `547-550`), puis `reply_unavailable` (`send-message.ts:676-681`). Plafonds via `admitAndCommit` (`reply-to-message.ts:312-331`). Tests : `reply-guards.test.ts` (onze cas à phrase identique octet pour octet, plafonds, rappel, expiration à la lecture, purge horaire, blocage, suppression de compte), `assume-breach.test.ts` + `compromised-model.ts:157-163` (deux appels de réponse par entrée du corpus), 5 entrées `reply_to_message` dans `fixtures/injection/corpus.v1.json`, `reply-log-canary.test.ts` |
| 4 | Bouton « Copier » sur `/installer`, page d'un message (texte, empreintes), `/premiers-pas`, `/partager` : texte exact, annonce lecteur d'écran, repli sans JS | VERIFIED (automatisé) | `CopyButton` rendu côté serveur, `hidden`, région `role="status" aria-live="polite"` (`ui/components.tsx:573-597`) ; le script ne contient aucune phrase et n'agit que si `navigator.clipboard.writeText` existe, copie `textarea.value` / `textContent`, repli par sélection (`ui/copier-script.ts`) ; sans JS rien ne change (champ `readonly` conservé). Tests : `scripts/copier-script.test.ts` (node:vm), `copy-render.test.ts`, `message-page.test.ts`, `installer.test.ts`, `invite-share.test.ts`, `invite-guide.test.ts`. Rendu réel sur appareil : élément humain 1 à 3 |
| 5 | `script-src 'self'` uniquement sur les pages avec champ à copier ; autres pages gardent la CSP du jalon 1 ; test route par route | VERIFIED | `renderPage` choisit `CSP_COPY` et ajoute l'unique balise `<script src="/assets/copier.js" defer>` si et seulement si le HTML contient `<button … data-copier="` (`ui/page.tsx:51`, `92-113`), `throw` si autre CSP ou pas de `</body>` ; le texte tiers ne peut pas épeler le marqueur (échappement hono). Asset servi par `static-assets.ts:74`, exclu du site apex (`:97`, 404 prouvé dans `site-hosts.test.ts`). `/confirmer/:id` passe `copy={false}` (`pages/confirmer.tsx:616`). `copy-csp.test.ts` énumère `app.routes` GET : chaque route couverte par une ligne ou exclue avec raison, triple équivalence bouton / `CSP_COPY` / une seule balise |

**Score :** 5/5 critères vérifiés, 0 comportement présent-mais-non-exercé.

## Invariants I1 à I6

| Invariant | Statut | Preuve |
|---|---|---|
| I1 contacts validés | OK | Les deux lignes de contact `active` exigées à la préparation (`reply.ts:85-94`) et dans l'INSERT (`send-message.ts:510-513`) |
| I2 porte d'acceptation | OK | `open_message` renvoie le texte « pas accepté » pour `delivered` (`open-message.ts:144-146`) ; aucun outil d'acceptation ; la réponse arrive `delivered` chez Léa |
| I3 enveloppe non fiable | OK | Réponse lue par `buildEnvelope` + `sanitizeForModel` ; en-tête de fil composé d'ids et de dates serveur (`replyHeaderLine`) ; test « names an original that is gone with a fixed sentence » |
| I4 taint et garde de sortie | OK | Un seul portail (`runEgress`) pour les deux outils d'envoi ; `assertDeclaration` impose l'effet egress destructif (`register.ts:171`) ; plafonds atomiques inchangés |
| I5 aucun contenu dans les journaux | OK | `reply-log-canary.test.ts` : schéma de journal strict, seulement `sendKind` et `sendOutcome` (`log.ts`, `reply-to-message.ts:75`) |
| I6 aucune action automatique | OK | Aucun envoi sans appel d'outil ; une réponse retenue exige le POST web ; corpus rejoué sans envoi silencieux |

## Exigences

| Exigence | Statut | Preuve |
|---|---|---|
| REPLY-01 | SATISFAITE (côté code et tests) | Critères 1 à 3 ; contrôle porteur sur vrai Claude en attente (humain 1) |
| COPY-01 | SATISFAITE (côté code et tests) | Critères 4 et 5 ; contrôle porteur sur vrais navigateurs en attente (humain 2 à 4) |

Aucune exigence orpheline : REQUIREMENTS.md ne rattache à la phase 8 que REPLY-01 et COPY-01.

## Artefacts et liaisons (niveaux 1 à 4)

| Artefact | Existe | Substantiel | Câblé | Données réelles |
|---|---|---|---|---|
| `migrations/0015_reply_thread.sql` | oui | 3 colonnes à CHECK, 1 index | appliquée par `test/apply-migrations.ts` | oui |
| `core/reply.ts` | oui | `prepareReply` complet | appelé par l'outil et par `confirmer.tsx` | requêtes D1 réelles |
| `mcp/tools/reply-to-message.ts` | oui | quatre étapes egress | enregistré dans `mcp/server.ts`, golden mis à jour (additions seulement) | oui |
| `core/thread.ts`, `ui/thread-list.tsx` | oui | requête bornée à 50, sans colonne de contenu | utilisés par `message.tsx`, `envois.tsx` | oui |
| `ui/copier-script.ts` | oui | IIFE complète | servi par `static-assets.ts`, chargé par `renderPage` | sans objet |
| `CopyButton` | oui | rendu complet | activé page par page avec identifiant fixe | texte lu dans le champ affiché |

Aucune pile « stub », aucune prop codée en dur à vide, aucun marqueur `TBD`, `FIXME` ou `XXX` dans les lignes ajoutées par la phase (recherche sur le diff `c08f375..HEAD`).

## Anti-patterns

| Fichier | Ligne | Motif | Gravité | Impact |
|---|---|---|---|---|
| `apps/server/src/ui/copier-script.ts` | 21 | Biome `noUselessStringRaw` | Info | Aucun : `String.raw` sert de garde-fou contre toute altération d'échappement ; SUMMARY 08-08 le qualifie à tort de « préexistant » |
| `apps/server/scripts/copier-script.test.ts` | 24 | Biome `useTemplate` | Info | Aucun |

## Écarts (gaps)

Aucun. Aucun BLOCKER ni WARNING de code.

## Vérifications humaines requises (contrôles porteur, déjà consignés dans WINDOWS.md 60 à 65)

1. **Réponse réelle web et mobile** (62) : lire un brief, « réponds à … », confirmer depuis le téléphone, vérifier le fil côté expéditeur.
2. **Copier sur téléphone** (63, 60, 61) : iOS Safari et Android Chrome sur `/installer`, `/messages/:id`, `/premiers-pas/:id`, `/partager/:id`, puis sans JavaScript.
3. **Lecteur d'écran, clavier, 320 px, zoom 200 %, couleurs forcées, thèmes** (64).
4. **Page de confirmation d'une réponse au lecteur d'écran** (65).

Aucun de ces points ne bloque la phase suivante : ils sont propres au porteur et rien n'est déployé (la migration 0015 n'a été appliquée qu'en local ; son application en production fait partie du déploiement décidé par le porteur).

## Synthèse

L'objectif est atteint dans le code : la réponse est un envoi sortant ordinaire (même portail egress, mêmes plafonds, destinataire dérivé du parent et recontrôlé dans l'INSERT), rattachée à son fil par des colonnes nullables sans surface d'injection nouvelle, et les boutons Copier reposent sur un unique script de même origine dont la CSP suit le contenu rendu, prouvé route par route. Les tests, le typage et le lint sont verts. Le statut `human_needed` ne reflète que les contrôles sur appareils réels attendus du porteur.

---

_Vérifié : 2026-12-02_
_Vérificateur : Claude (gsd-verifier)_
