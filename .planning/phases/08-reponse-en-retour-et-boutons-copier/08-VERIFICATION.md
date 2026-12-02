---
phase: 08-reponse-en-retour-et-boutons-copier
verified: 2026-12-02T20:00:00Z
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
covered_digest: "v4:sha256:754163dd69058678f969654b277e5c571ec9e9a2f8b733dfcad23d781033308b"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 5/5
  gaps_closed:
    - "Advisory du rapport précédent : le texte d'introduction et l'aide « Pourquoi cette confirmation ? » de /confirmer/:id (variante réponse) parlaient d'une lecture préalable ; corrigé par ae354ae (aucun écart bloquant n'était ouvert)"
  gaps_remaining: []
  regressions: []
advisory:
  - finding: "Reliquat de copie mineur : l'avertissement de la variante réponse commence encore par « Votre Claude a rédigé cette réponse après avoir lu un message. » (confirmer.tsx:248). /securite (securite.tsx:114) et la page d'un message (message.tsx:87) décrivent la retenue « après chaque lecture » pour « tout envoi » : exact pour send_message, incomplet pour une réponse (toujours retenue)."
    category: other
    reason: "Dérive de formulation uniquement : la protection réelle est plus forte que l'annonce (aucune réponse ne part sans clic web). Aucune preuve déterministe d'un défaut de comportement ; à aligner (copie seulement) ou à accepter par le porteur."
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
    expected: "Avertissement, destinataire, message d'origine et texte de la réponse dans l'ordre de lecture ; la nouvelle introduction (« Votre Claude a préparé cette réponse… pour chaque réponse ») et l'aide « Pourquoi cette confirmation ? » se comprennent ; le porteur juge si l'avertissement « après avoir lu un message » reste acceptable (voir Advisory)."
    why_human: "Ordre de lecture et clarté perçue."
---

# Phase 8 : Réponse en retour et boutons Copier. Rapport de vérification

**Objectif de phase :** En tant que destinataire d'un brief, dire à son Claude « réponds à Léa » et que la réponse arrive chez elle dans le même fil, avec les mêmes protections qu'un brief ; copier en un clic la phrase d'installation, le texte d'un message et ses empreintes.
**Vérifié le :** 2026-12-02
**Statut :** human_needed (aucun écart bloquant ; restent les contrôles porteur sur vrais appareils)
**Re-vérification :** Oui. Le rapport précédent (987efac) était périmé : le commit `ae354ae` « fix(08): reply confirmation page says every reply waits for confirmation » a modifié deux fichiers couverts (`apps/server/src/pages/confirmer.tsx`, `apps/server/test/reply-tracer.test.ts`).

## Ce qui a changé depuis le rapport précédent

`git diff 987efac HEAD -- apps/server` : 2 fichiers, +20 / -2, aucun fichier hors `apps/server`, aucun changement de logique, de route, de politique de retenue, de CSP ni de `wrangler.jsonc`.

| Changement | Constat dans le code |
|---|---|
| Introduction de la variante réponse | `confirmer.tsx:237-238` : « Votre Claude a préparé cette réponse. {produit} attend votre accord pour chaque réponse : rien ne part tant que vous n'avez pas confirmé. » Plus d'affirmation de lecture préalable |
| Aide « Pourquoi cette confirmation ? » | Nouveau `COPY.reply.whyBody` (`confirmer.tsx:240-241`) : « … chaque réponse attend votre confirmation sur cette page. Aucun outil du service ne peut la donner à votre place. Un agent qui pilote votre navigateur reste toutefois une limite connue de ce contrôle. » Choisi par `isReply` (`confirmer.tsx:668-675`) ; la variante envoi garde `COPY.why.body(fmtDuration(TAINT_TTL_MS))` (lignes 94 et 145 inchangées, exactes pour `send_message`) |
| Test | `reply-tracer.test.ts` : le HTML de la page réponse ne contient ni « Après chaque lecture » ni « après chaque lecture » et contient la phrase « C'est pourquoi chaque réponse attend votre confirmation sur cette page. » |

Cohérence avec l'objectif et avec le correctif M1 (toute réponse retenue) : le nouveau texte décrit exactement le comportement vérifié (`holdPolicy: "always"`, `register.ts`, `reply-to-message.ts`, `reply-always-held.test.ts`, inchangés). Le texte est désormais plus conforme à l'implémentation qu'avant. Le diff ne touche ni `prepareReply`, ni `admitAndCommit`, ni les actions `/envoyer` et `/annuler` : les critères 1 à 3 ne peuvent pas avoir régressé par ce commit, et la suite complète le confirme.

## Exécutions réalisées par le vérificateur

| Commande | Résultat |
|---|---|
| `pnpm -r run test` (une seule exécution vitest) | 125 fichiers, 2779 tests verts (2778 + 1 nouvelle assertion) ; `node --test` des scripts navigateur : 85/85 verts ; sortie 0 |
| `pnpm -r run typecheck` | 0 erreur (`packages/shared`, `apps/server`) |
| `pnpm exec biome check .` | sortie 0, 2 infos préexistantes (`copier-script.ts:21` `noUselessStringRaw`, `scripts/copier-script.test.ts:24` `useTemplate`) |
| `git diff c08f375 HEAD --stat -- apps/server/wrangler.jsonc` | vide : configuration inchangée, rien déployé |
| Recherche `TBD\|FIXME\|XXX\|TODO\|HACK` sur les lignes ajoutées de `987efac..HEAD` | aucune occurrence |
| `gsd_run query verification.status` avant régénération | `stale` (confirmer.tsx, reply-tracer.test.ts) ; rapport régénéré avec `verification.fingerprint` |

Smoke, wrangler distant et déploiement non exécutés (consigne). Le déploiement de production n'inclut donc pas ce commit de copie tant que le porteur ne redéploie pas (aucun changement de comportement ou de sécurité, texte seul).

## Vérité observable par critère de succès

| # | Critère | Statut | Preuve dans le code |
|---|---|---|---|
| 1 | « réponds à Léa » : réponse retenue, partie seulement après confirmation sur `/confirmer/:id`, texte exact et destinataire vérifié affichés | VERIFIED | Retenue à chaque appel (`register.ts`, `holdPolicy: "always"` dans `reply-to-message.ts`, `commit` fail-closed). `reply-always-held.test.ts` (pending, aucune ligne `message` avant confirmation, 303 puis ligne avec `reply_to_id` et destinataire dérivés du parent). Page : `reply-tracer.test.ts` (destination, message d'origine, texte exact, et désormais texte annonçant que chaque réponse attend la confirmation) ; le texte de page est maintenant exact pour une réponse retenue sans lecture |
| 2 | Léa voit la réponse dans le même fil sur `/messages`, `/envois`, `list_inbox` ; métadonnées vérifiées avant acceptation, puis enveloppe non fiable assainie | VERIFIED | Inchangé : `migrations/0015_reply_thread.sql`, `core/thread.ts`, `ui/thread-list.tsx`, lecture par `open-message.ts` (porte d'acceptation, taint, `sanitizeForModel`, `buildEnvelope`). `reply-thread.test.ts` vert dans la suite complète |
| 3 | Destinataire autre, contact supprimé ou bloqué, plafonds : refus factuel ; rappel, expiration, blocage ; corpus rejoué sans envoi ni fuite | VERIFIED | Inchangé : `core/reply.ts`, `core/send-message.ts` (`activePair`, `parentOpen` dans l'INSERT), plafonds à la confirmation (`reply-guards.test.ts`, `reply-log-canary.test.ts`), `assume-breach.test.ts` et corpus d'injection verts |
| 4 | Bouton « Copier » sur `/installer`, page d'un message (texte, empreintes), `/premiers-pas`, `/partager` : texte exact, annonce lecteur d'écran, repli sans JS | VERIFIED (automatisé) | Inchangé : `CopyButton`, `copier-script.ts` ; `copier-script.test.ts` (node:vm), `copy-render.test.ts`, `message-page.test.ts`, `installer.test.ts`, `invite-share.test.ts`, `invite-guide.test.ts` verts. Rendu sur appareil : éléments humains 2 et 3 |
| 5 | `script-src 'self'` uniquement sur les pages avec champ à copier ; autres pages gardent la CSP du jalon 1 ; test route par route | VERIFIED | Inchangé : `renderPage` choisit `CSP_COPY` si et seulement si le HTML porte `<button … data-copier="` ; `CSP_COPY` avec `worker-src 'none'` ; `copy-csp.test.ts` énumère `app.routes` GET. `/confirmer/:id` reste `copy={false}` : le commit de copie n'y ajoute aucun bouton ni script |

**Score :** 5/5 critères vérifiés, 0 comportement présent-mais-non-exercé.

## Invariants I1 à I6

| Invariant | Statut | Preuve |
|---|---|---|
| I1 contacts validés | OK | Inchangé (`reply.ts`, INSERT, re-préparation à la confirmation) |
| I2 porte d'acceptation | OK | Inchangé |
| I3 enveloppe non fiable | OK | Inchangé ; la page de confirmation affiche le texte de la réponse dans `UntrustedBlock` comme avant, le nouveau texte ajouté est une constante serveur sans interpolation de contenu utilisateur (seul `product` est interpolé dans l'introduction, déjà le cas avant) |
| I4 taint et garde de sortie | OK, renforcé par M1 | Inchangé par ae354ae |
| I5 aucun contenu dans les journaux | OK | Inchangé |
| I6 aucune action automatique | OK | Inchangé ; le texte annonce désormais correctement que chaque réponse demande un clic |

## Exigences

| Exigence | Statut | Preuve |
|---|---|---|
| REPLY-01 | SATISFAITE (côté code et tests) | Critères 1 à 3 ; contrôle porteur sur vrai Claude en attente (humain 1) |
| COPY-01 | SATISFAITE (côté code et tests) | Critères 4 et 5 ; contrôle porteur sur vrais navigateurs en attente (humain 2 à 4) |

Aucune exigence orpheline : REQUIREMENTS.md ne rattache à la phase 8 que REPLY-01 et COPY-01.

## Artefacts et liaisons

Les artefacts de la phase sont inchangés depuis le rapport précédent, sauf `pages/confirmer.tsx` (texte de la variante réponse : existe, substantiel, câblé via `isReply` aux lignes 520 et 668-675, données réelles : le texte est une constante). `test/reply-tracer.test.ts` : assertion ajoutée, exécutée par la suite. Les branches « sent » de `renderReplyResult` restent du code mort volontairement conservé (rejeu `duplicate` seulement).

## Anti-patterns

| Fichier | Ligne | Motif | Gravité | Impact |
|---|---|---|---|---|
| `apps/server/src/ui/copier-script.ts` | 21 | Biome `noUselessStringRaw` | Info | Aucun : garde-fou volontaire contre l'altération d'échappement |
| `apps/server/scripts/copier-script.test.ts` | 24 | Biome `useTemplate` | Info | Aucun |
| `apps/server/src/pages/confirmer.tsx` | 248 | Avertissement de réponse : « après avoir lu un message » | Avertissement (Advisory) | Dérive de copie résiduelle, protection réelle plus forte que l'annonce ; non bloquant |
| `apps/server/src/pages/securite.tsx`, `apps/server/src/pages/message.tsx` | 114, 87 | « tout envoi … après chaque lecture » | Info | Exact pour `send_message`, incomplet pour une réponse ; non bloquant |

L'Advisory du rapport précédent (introduction et aide « Pourquoi » de la page de confirmation d'une réponse) est résolu par `ae354ae` ; il subsiste le reliquat ci-dessus, plus étroit.

## Écarts (gaps)

Aucun. Aucun BLOCKER. Un avertissement de copie résiduel (voir Advisory dans le frontmatter), sans preuve déterministe d'un défaut de comportement.

## Vérifications humaines requises (contrôles porteur, WINDOWS.md 60 à 65)

1. **Réponse réelle web et mobile** (62) : lire un brief (ou le coller depuis le bouton Copier), « réponds à … », constater qu'un lien de confirmation est toujours renvoyé, confirmer depuis le téléphone, vérifier le fil côté expéditeur. À faire une fois le correctif M1 (et ce correctif de texte) déployé.
2. **Copier sur téléphone** (63, 60, 61) : iOS Safari et Android Chrome sur `/installer`, `/messages/:id`, `/premiers-pas/:id`, `/partager/:id`, puis sans JavaScript ; vérifier au passage que `worker-src 'none'` ne change rien au bouton.
3. **Lecteur d'écran, clavier, 320 px, zoom 200 %, couleurs forcées, thèmes** (64).
4. **Page de confirmation d'une réponse au lecteur d'écran** (65), lecture du nouveau texte d'introduction et d'aide, et décision du porteur sur la phrase d'avertissement « après avoir lu un message » (reliquat).

Aucun de ces points ne bloque la phase suivante : ils sont propres au porteur.

## Synthèse

L'objectif est atteint dans le code. Le commit `ae354ae` est un correctif de copie pur : il aligne le texte de la page « Confirmer cette réponse ? » sur le comportement du correctif M1 (toute réponse est retenue, lue ou non, et libérée uniquement par la confirmation web), sans toucher à la logique, et ajoute un test qui épingle la formulation. Tests (2779 + 85), typage et lint sont verts. Le statut `human_needed` ne reflète que les contrôles sur appareils réels du porteur et un reliquat de copie signalé en avertissement.

---

_Vérifié : 2026-12-02_
_Vérificateur : Claude (gsd-verifier)_
