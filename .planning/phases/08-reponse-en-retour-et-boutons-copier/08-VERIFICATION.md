---
phase: 08-reponse-en-retour-et-boutons-copier
verified: 2026-12-02T19:00:00Z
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
  - "apps/server/scripts/smoke.ts"
  - "apps/server/src/core/reply.ts"
  - "apps/server/src/core/send-message.ts"
  - "apps/server/src/mcp/register.ts"
  - "apps/server/src/mcp/tools/reply-to-message.ts"
  - "apps/server/src/mcp/tools/send-message.ts"
  - "apps/server/src/pages/confirmer.tsx"
  - "apps/server/src/read/model-text.ts"
  - "apps/server/src/static-assets.ts"
  - "apps/server/src/ui/components.tsx"
  - "apps/server/src/ui/copier-script.ts"
  - "apps/server/src/ui/page.tsx"
  - "apps/server/test/copy-csp.test.ts"
  - "apps/server/test/reply-always-held.test.ts"
  - "apps/server/test/reply-guards.test.ts"
  - "apps/server/test/reply-tracer.test.ts"
  - "apps/server/test/tool-surface.golden.json"
covered_digest: "v4:sha256:831f3c513584fe41d4b8297059683dc1447f39024e70be5dafc1ddc94e7c016c"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 5/5
  gaps_closed: []
  gaps_remaining: []
  regressions: []
advisory:
  - finding: "Le texte de la page /confirmer/:id (variante réponse) et de l'aide « Pourquoi cette confirmation ? » parle encore d'une lecture préalable (« Votre Claude a lu un message reçu… », « après chaque lecture ») alors que, depuis le correctif M1, toute réponse est retenue même sans lecture par Claude."
    category: other
    reason: "Dérive de formulation, pas de sécurité : la protection est plus forte que ce que le texte annonce (aucune réponse ne part sans clic web). Les phrases du modèle (ligne « Raison ») et la description d'outil ont été corrigées, pas le texte de la page web ni /securite. À aligner (copie seulement) ; aucune preuve déterministe d'un défaut de comportement."
    evidence_status: "none provided"
human_verification:
  - test: "Réponse réelle depuis claude.ai (web) et l'app mobile Claude (WINDOWS.md 62)"
    expected: "Lire un brief, dire « réponds à … » : Claude renvoie un lien de confirmation (même si aucun brief n'a été lu dans cette conversation) ; ouvrir le lien sur le téléphone, confirmer ; l'expéditeur voit la réponse dans le même fil (list_inbox et page web du message)."
    why_human: "Exige de vrais comptes et le connecteur déployé avec le correctif M1 ; l'observation sur un vrai Claude web et mobile n'est pas automatisable."
  - test: "Boutons Copier sur téléphone et repli sans JavaScript (WINDOWS.md 63, 60, 61)"
    expected: "iOS Safari et Android Chrome copient le texte exact sur /installer, /messages/:id (texte et deux SHA-256), /premiers-pas/:id, /partager/:id ; JavaScript coupé : boutons cachés, « sélectionner puis copier » inchangé."
    why_human: "Vrais navigateurs et vrais presse-papiers ; les tests n'utilisent qu'un double node:vm."
  - test: "Lecteur d'écran, clavier, zoom, couleurs forcées (WINDOWS.md 64)"
    expected: "VoiceOver ou TalkBack annoncent « Copié. » et le nom distinct de chaque bouton ; copie au clavier seul ; 320 px et zoom 200 % ; thèmes clair et sombre."
    why_human: "Technologies d'assistance et rendu visuel."
  - test: "Page « Confirmer cette réponse ? » lue au lecteur d'écran (WINDOWS.md 65)"
    expected: "Avertissement, destinataire, message d'origine et texte de la réponse dans l'ordre de lecture ; le porteur juge aussi si la phrase « Votre Claude a lu un message reçu » reste acceptable pour une réponse retenue sans lecture (voir Advisory)."
    why_human: "Ordre de lecture et clarté perçue."
---

# Phase 8 : Réponse en retour et boutons Copier. Rapport de vérification

**Objectif de phase :** En tant que destinataire d'un brief, dire à son Claude « réponds à Léa » et que la réponse arrive chez elle dans le même fil, avec les mêmes protections qu'un brief ; copier en un clic la phrase d'installation, le texte d'un message et ses empreintes.
**Vérifié le :** 2026-12-02
**Statut :** human_needed (aucun écart bloquant ; restent les contrôles porteur sur vrais appareils)
**Re-vérification :** Oui, après la correction de sécurité M1 (`.planning/quick/2026-12-02-reply-always-held/SUMMARY.md`) : le rapport précédent (92e937f) était périmé, les fichiers couverts ayant changé ensuite.

## Ce qui a changé depuis le rapport précédent

Diff `92e937f..HEAD` sur `apps/` : 21 fichiers (7 sources, 13 tests, 1 script de smoke) et 575 insertions.

| Changement | Constat dans le code |
|---|---|
| Politique de retenue au niveau egress | `register.ts` : `EgressHoldPolicy = "after-read" \| "always"`, champ obligatoire sans défaut, valeur inconnue = `tool_egress_hold_policy_invalid` au montage du serveur (`assertDeclaration`). `runEgress` retient si `taint.tainted \|\| def.holdPolicy === "always"` (`register.ts:266`). |
| `reply_to_message` | `holdPolicy: "always"` (`reply-to-message.ts:191`) ; son `commit` échoue fermé, rien n'est écrit (`reply-to-message.ts:~313`) : seule la confirmation web (`/confirmer/:id`, via `prepareReply` + `admitAndCommit`, `pages/confirmer.tsx:849-882`) fait partir une réponse. |
| `send_message` | `holdPolicy: "after-read"` : comportement inchangé (`send-message.ts:643`). |
| Texte modèle | `REPLY_HELD_REASON_LINE` : la ligne « Raison » n'affirme plus de lecture (`model-text.ts:556-571`). |
| CSP de copie | `CSP_COPY = CSP_PAGE; script-src 'self'; worker-src 'none'` (`ui/page.tsx:47`) : un script de même origine (`activer.js`, `sw.js`) ne peut plus enregistrer de service worker depuis une page de copie. `CSP_NOTIFICATIONS` (`worker-src 'self'`) inchangée, `wrangler.jsonc` inchangé. |

## Exécutions réalisées par le vérificateur

| Commande | Résultat |
|---|---|
| `pnpm -r run test` (un seul vitest à la fois) | 125 fichiers, 2778 tests verts ; `node --test` des scripts navigateur : 85/85 verts ; sortie 0 |
| `pnpm -r run typecheck` | 0 erreur (`packages/shared`, `apps/server`) |
| `pnpm exec biome check .` | 0 erreur, 2 infos préexistantes (`copier-script.ts:21` `noUselessStringRaw`, `scripts/copier-script.test.ts:24` `useTemplate`) |
| `git diff c08f375 HEAD -- apps/server/wrangler.jsonc` | vide : configuration inchangée, rien déployé |
| Recherche `TBD\|FIXME\|XXX\|TODO\|HACK` sur les lignes ajoutées de `92e937f..HEAD` | aucune occurrence |

Smoke local, wrangler distant et déploiement non exécutés (consigne). Le smoke vert déclaré par le quick SUMMARY n'est pas utilisé comme preuve.

## Vérité observable par critère de succès

| # | Critère | Statut | Preuve dans le code |
|---|---|---|---|
| 1 | « réponds à Léa » : réponse retenue, partie seulement après confirmation sur `/confirmer/:id`, texte exact et destinataire vérifié affichés | VERIFIED (renforcé) | Plus fort que le libellé « retenue (taint) » : retenue à chaque appel (`register.ts:266`), marque ou non. Tests `reply-always-held.test.ts` : lecture web seule sans `open_message` (aucune marque) puis marque expirée à l'horloge factice (`t0 + 2 h + 1 min`) : statut `pending`, aucune ligne `message` avant confirmation, deuxième appel identique = même demande, POST `/confirmer/:id/envoyer` répond 303 et la ligne créée a `reply_to_id` = parent et `recipient_id` = auteur du parent ; politique déclarée `{send_message: "after-read", reply_to_message: "always"}`. Page : `reply-tracer.test.ts` (destination, message d'origine, texte exact) |
| 2 | Léa voit la réponse dans le même fil sur `/messages`, `/envois`, `list_inbox` ; métadonnées vérifiées avant acceptation, puis enveloppe non fiable assainie | VERIFIED | Inchangé par M1 : colonnes `reply_to_id` / `thread_id` (`migrations/0015_reply_thread.sql`), `core/thread.ts`, `ui/thread-list.tsx`. Lecture par `open-message.ts` (porte d'acceptation, taint avant tout octet, `sanitizeForModel`, `buildEnvelope`). `reply-thread.test.ts` (31 cas) tourne désormais via `sentReply` (appel retenu puis confirmation web) et reste vert : la réponse confirmée arrive `delivered`, dans le même fil |
| 3 | Destinataire autre, contact supprimé ou bloqué, plafonds : refus factuel ; rappel, expiration, blocage ; corpus rejoué sans envoi ni fuite | VERIFIED | Dérivation et recontrôle du destinataire inchangés (`core/reply.ts`, `core/send-message.ts`, `activePair` + `parentOpen` dans l'INSERT). Les plafonds d'envoi s'appliquent désormais au moment de la confirmation (409 avec texte factuel, aucun message écrit, vérifié dans `reply-guards.test.ts` et `reply-log-canary.test.ts`) ; la création de demande retenue compte dans les plafonds de demandes (`limite_demandes_heure`, ouvertes à la fois). `assume-breach.test.ts` et le corpus d'injection : aucune réponse `sent` / `duplicate` sur la parole du modèle, vrai par construction (le `commit` de l'outil échoue fermé). Champ destinataire forgé : statut `pending`, jamais `sent` |
| 4 | Bouton « Copier » sur `/installer`, page d'un message (texte, empreintes), `/premiers-pas`, `/partager` : texte exact, annonce lecteur d'écran, repli sans JS | VERIFIED (automatisé) | Inchangé : `CopyButton` rendu côté serveur, `hidden`, `role="status" aria-live="polite"` ; script sans phrase, agit seulement si `navigator.clipboard.writeText` existe, repli par sélection. `copier-script.test.ts` (node:vm), `copy-render.test.ts`, `message-page.test.ts`, `installer.test.ts`, `invite-share.test.ts`, `invite-guide.test.ts` verts. Rendu réel sur appareil : éléments humains 2 et 3 |
| 5 | `script-src 'self'` uniquement sur les pages avec champ à copier ; autres pages gardent la CSP du jalon 1 ; test route par route | VERIFIED | `renderPage` choisit `CSP_COPY` si et seulement si le HTML porte `<button … data-copier="` (`ui/page.tsx`), `throw` sur autre CSP. `CSP_COPY` désormais avec `worker-src 'none'` (durcissement), pinée dans `copy-render.test.ts` et `notifications-page.test.ts` ; `copy-csp.test.ts` énumère toujours `app.routes` GET avec la triple équivalence bouton / `CSP_COPY` / balise unique. `/confirmer/:id` passe `copy={false}`. L'exception reste « page par page, un seul fichier de même origine, aucun tiers » ; elle devient plus étroite, pas plus large |

**Score :** 5/5 critères vérifiés, 0 comportement présent-mais-non-exercé (la retenue est exercée par un test qui passe, y compris à l'horloge factice).

## Invariants I1 à I6

| Invariant | Statut | Preuve |
|---|---|---|
| I1 contacts validés | OK | Deux contacts `active` exigés à la préparation (`reply.ts`) et dans l'INSERT ; la confirmation web re-prépare la réponse (`confirmer.tsx:849-882`) |
| I2 porte d'acceptation | OK | `open_message` refuse `delivered` ; aucun outil d'acceptation ; la réponse confirmée arrive `delivered` |
| I3 enveloppe non fiable | OK | `buildEnvelope` + `sanitizeForModel` ; ligne d'en-tête de fil faite d'ids et de dates serveur ; la ligne « Raison » est une constante serveur |
| I4 taint et garde de sortie | OK, renforcé | Un seul portail (`runEgress`), `holdPolicy` obligatoire et validé au montage ; la réponse ne dépend plus du taint pour être retenue (fermeture des deux contournements de M1 : texte collé depuis « Copier », fenêtre de 2 h expirée) |
| I5 aucun contenu dans les journaux | OK | `reply-log-canary.test.ts` (adapté : l'issue `sent` n'apparaît jamais dans les lignes de l'outil) |
| I6 aucune action automatique | OK, renforcé | Aucun envoi de réponse sans clic web, même sans lecture |

## Exigences

| Exigence | Statut | Preuve |
|---|---|---|
| REPLY-01 | SATISFAITE (côté code et tests) | Critères 1 à 3 ; contrôle porteur sur vrai Claude en attente (humain 1) |
| COPY-01 | SATISFAITE (côté code et tests) | Critères 4 et 5 ; contrôle porteur sur vrais navigateurs en attente (humain 2 à 4) |

Aucune exigence orpheline : REQUIREMENTS.md ne rattache à la phase 8 que REPLY-01 et COPY-01.

## Artefacts et liaisons (niveaux 1 à 4)

| Artefact | Existe | Substantiel | Câblé | Données réelles |
|---|---|---|---|---|
| `mcp/register.ts` (`holdPolicy`, `relayEgressHoldPolicies`) | oui | validation au montage, branche `always` dans `runEgress` | utilisé par les deux outils egress | `holdSend` écrit une vraie ligne `pending` (D1) |
| `mcp/tools/reply-to-message.ts` | oui | `held` complet (URL de confirmation, id du parent) ; `commit` fail-closed volontaire | enregistré dans `mcp/server.ts`, golden à jour | oui |
| `pages/confirmer.tsx` (confirmation d'une réponse) | oui | re-prépare via `prepareReply`, plafonds via `admitAndCommit` | déjà joint à la demande retenue | oui |
| `ui/page.tsx` (`CSP_COPY`) | oui | politique complète | choisie par `renderPage` | sans objet |
| `test/reply-always-held.test.ts` | oui | 3 cas, scénarios M1 de bout en bout | exécuté par la suite | oui |
| Autres artefacts de phase | inchangés | voir rapport précédent (migration 0015, `core/reply.ts`, `core/thread.ts`, `copier-script.ts`, `CopyButton`) | | |

Branches « sent » de `renderReplyResult` : code mort volontairement conservé (rejeu `duplicate` seulement, déclaré dans le quick SUMMARY) ; aucun effet, pas une pile « stub ».

## Anti-patterns

| Fichier | Ligne | Motif | Gravité | Impact |
|---|---|---|---|---|
| `apps/server/src/ui/copier-script.ts` | 21 | Biome `noUselessStringRaw` | Info | Aucun : garde-fou volontaire contre l'altération d'échappement |
| `apps/server/scripts/copier-script.test.ts` | 24 | Biome `useTemplate` | Info | Aucun |
| `apps/server/src/pages/confirmer.tsx` | 94, 145, 238, 592 | Texte « Votre Claude a lu un message reçu… / après chaque lecture » inexact pour une réponse retenue sans lecture ; idem `securite.tsx:114`, `message.tsx:87` (décrivent la retenue après lecture, qui reste vraie pour `send_message`) | Avertissement (Advisory) | Dérive de copie, la protection réelle est plus forte que l'annonce. Non bloquant ; à aligner |

## Écarts (gaps)

Aucun. Aucun BLOCKER. Un avertissement de copie (voir Advisory dans le frontmatter), sans preuve déterministe d'un défaut de comportement.

## Vérifications humaines requises (contrôles porteur, WINDOWS.md 60 à 65)

1. **Réponse réelle web et mobile** (62) : lire un brief (ou le coller depuis le bouton Copier), « réponds à … », constater qu'un lien de confirmation est toujours renvoyé, confirmer depuis le téléphone, vérifier le fil côté expéditeur. À faire une fois le correctif M1 déployé.
2. **Copier sur téléphone** (63, 60, 61) : iOS Safari et Android Chrome sur `/installer`, `/messages/:id`, `/premiers-pas/:id`, `/partager/:id`, puis sans JavaScript ; vérifier au passage que `worker-src 'none'` ne change rien au bouton.
3. **Lecteur d'écran, clavier, 320 px, zoom 200 %, couleurs forcées, thèmes** (64).
4. **Page de confirmation d'une réponse au lecteur d'écran** (65), et décision du porteur sur la phrase « Votre Claude a lu un message reçu » pour une réponse retenue sans lecture.

Aucun de ces points ne bloque la phase suivante : ils sont propres au porteur.

## Synthèse

L'objectif est atteint dans le code et renforcé par le correctif M1 : toute réponse est un envoi egress retenu à chaque appel et libéré uniquement par la confirmation web (destinataire dérivé du parent, recontrôlé dans l'INSERT, plafonds appliqués à la confirmation), et les boutons Copier reposent sur un unique script de même origine dont la CSP, désormais `worker-src 'none'`, suit le contenu rendu. Tests (2778 + 85), typage et lint sont verts. Le statut `human_needed` ne reflète que les contrôles sur appareils réels du porteur, plus une dérive de copie signalée en avertissement.

---

_Vérifié : 2026-12-02_
_Vérificateur : Claude (gsd-verifier)_
