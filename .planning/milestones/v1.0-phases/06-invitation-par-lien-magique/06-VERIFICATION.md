---
phase: 06-invitation-par-lien-magique
verified: 2026-12-01T00:00:00Z
status: human_needed
score: 5/5 must-haves verified
covered_files:
  - ".planning/phases/06-invitation-par-lien-magique/06-01-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-01-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-02-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-02-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-03-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-03-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-04-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-04-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-05-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-05-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-06-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-06-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-07-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-07-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-08-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-08-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-09-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-09-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-10-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-10-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-11-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-11-SUMMARY.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-12-PLAN.md"
  - ".planning/phases/06-invitation-par-lien-magique/06-12-SUMMARY.md"
  - "apps/server/migrations/0013_invitations.sql"
  - "apps/server/migrations/0014_pending_send_invitee.sql"
  - "apps/server/scripts/check-invitation-config.ts"
  - "apps/server/src/core/invite/config.ts"
  - "apps/server/src/core/invite/create.ts"
  - "apps/server/src/core/invite/sender.ts"
  - "apps/server/src/core/invite/visitor.ts"
  - "apps/server/src/mcp/tools/send-message.ts"
  - "apps/server/src/pages/invite.tsx"
  - "apps/server/src/pages/premiers-pas.tsx"
covered_digest: "v4:sha256:e0845d2f3393f16770135732fb7799ea9d6c3a888874625488bbd8db9a0bd327"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Lien envoyé par WhatsApp, ouvert dans le navigateur intégré de WhatsApp ; code lu depuis l'application Mail du même téléphone ; page /premiers-pas en session scindée"
    expected: "La preuve par code et l'acceptation aboutissent sans perdre la session ; le guide /premiers-pas s'affiche"
    why_human: "Appareils et applications réels (recherche A5, piège 7) ; non simulable en workerd"
  - test: "Cartes d'aperçu WhatsApp et iMessage d'un lien /i/<jeton>"
    expected: "Titre générique « Un message vous attend », aucune image, aucun nom d'expéditeur ni extrait du brief"
    why_human: "Applications de messagerie réelles (recherche A4)"
  - test: "Parcours sans installation sur de vrais comptes Claude : forfait Free avec emplacement de connecteur déjà pris, membre non propriétaire d'une organisation Team"
    expected: "Le texte « emplacement déjà pris / membre non propriétaire » est compris ; le brief se lit, se copie et se télécharge sur /messages/<id> sans rien installer"
    why_human: "Comptes Claude réels (hérite du [À CONFIRMER] de la phase 2)"
  - test: "« Lis mes messages HopBrief » dans un Claude relié au nouveau compte de l'invité, sur le web, Desktop et mobile (hôte déployé, plan 01-07)"
    expected: "Le brief confirmé est lu avec la même empreinte SHA-256 que celle de l'expéditeur"
    why_human: "Surfaces Claude réelles sur l'hôte déployé ; seul Claude Code est joignable en local"
  - test: "Largeurs 320/375/414/768, zoom 200 %, clavier seul, VoiceOver ou TalkBack sur P33, P35, P38, P44, thème sombre, forced-colors, double envoi sur réseau bridé sur chaque POST"
    expected: "Pas de débordement, ordre des boutons annoncé (sûr d'abord), nom encadré annoncé, un seul effet par double clic"
    why_human: "Contrôles visuels et technologies d'assistance (06-12-SUMMARY, WINDOWS 27 et 28)"
  - test: "Relecture juridique de la mention de la page du lien et de /securite#invitations ; renseigner LEGAL_RESPONSABLE et LEGAL_CONTACT_RGPD ; appliquer les migrations distantes 0013 et 0014 avant le code ; poser INVITATION_SECRET (wrangler secret) ; seulement ensuite INVITATIONS_ENABLED = \"true\""
    expected: "Le contrôle de configuration refuse le drapeau ouvert tant qu'une valeur légale est vide ; en production, l'ouverture suit la relecture"
    why_human: "Décision et action du porteur et d'un juriste ; le drapeau reste « false » d'ici là (aucune commande distante n'a été lancée par cette vérification)"
audit_acknowledged:
  milestone: v1.0
  at: 2026-12-02
  status: human_needed
---

# Phase 6 : Vérification de « Invitation par lien magique »

**Objectif de la phase :** En tant qu'utilisateur, je veux envoyer un brief à quelqu'un qui n'a pas de compte, afin qu'il le lise et rejoigne le service en quelques clics (mode MVP).
**Vérifié le :** 2026-12-01
**Statut :** human_needed (aucun écart de code ; il reste uniquement les contrôles du porteur sur appareils réels et juridiques)
**Re-vérification :** Non, vérification initiale

## Preuves exécutées par cette vérification

| Contrôle | Commande | Résultat |
|---|---|---|
| Tests | `pnpm -r run test` | EXIT 0 : 100 fichiers, 2298 tests vitest passés ; 43 tests node passés |
| Types | `pnpm -r run typecheck` | EXIT 0 (`packages/shared` et `apps/server`) |
| Lint | `pnpm exec biome check .` | EXIT 0, 221 fichiers, aucune correction |
| Configuration | `node apps/server/scripts/check-invitation-config.ts` | « invitation config OK (flag false) » |
| Fumée locale (une seule exécution) | `bash apps/server/scripts/smoke-local.sh` | exit 0 ; étapes `invite`, `landing`, `proof`, `claim`, `confirm`, `read-invite`, `share` toutes `ok` ; « SMOKE OK » et « SMOKE PUBLIC OK » (serveur local, `http://localhost:8787`) |
| Arbre de travail | `git status --short` après la fumée | vide : aucune modification de source |

Aucune commande `wrangler deploy`, `secret` ou `--remote` n'a été lancée.

## Réalisation de l'objectif

### Vérités observables (critères de réussite du ROADMAP)

| # | Vérité | Statut | Preuve |
|---|--------|--------|--------|
| 1 | Envoyer à une adresse sans compte crée une invitation avec message retenu et rend à l'expéditeur un lien qu'il transmet lui-même ; la plateforme n'écrit pas à l'invité | ✓ VERIFIED | `apps/server/src/mcp/tools/send-message.ts:680-722` (`to_email` sous drapeau, repli sur `to` contenant `@`, `addressStep`) ; `:340-446` crée l'invitation et renvoie `link` et `backupCode` ; `create.ts:296-346` INSERT unique scellé par le Vault. Aucun appel à `EmailSender` ni `notificationStatement` dans `create.ts` ni dans la création de `send-message.ts` (le seul `dispatchNotification`, `send-message.ts:250`, annonce un envoi retenu à l'expéditeur). Liens WhatsApp/e-mail sans destinataire : `partager.tsx`, `core/invite/share.ts`. Tests : `invite-create`, `invite-tracer`, `invite-share`, `invite-egress`, `invite-mail` (suite complète verte). Fumée : étape `invite` ok |
| 2 | Sur la page du lien, l'invité ne voit que des métadonnées vérifiées avant la preuve de l'adresse ; l'ouverture par un scanner ne consomme pas l'invitation | ✓ VERIFIED | `pages/invite.tsx:493-557` : `inviteGet` ne contient aucune écriture, la page de décision n'est servie que si `emailVerified` et `addressHmac(session.email) === row.invitee_hmac` ; la page d'atterrissage (`LandingPage`) ne porte que les cinq faits ; `visitor.ts:41-60` recherche en lecture seule par `token_hash` ; `visitor.ts:73-135` la demande de code est uniforme (même page quel que soit le résultat) et comptée (5 par invitation, 10 par IP/minute). Comportement exercé par tests : `invite-scanner.test.ts`, `phase6-guards.test.ts` (porte 4 : 14 routes en GET et HEAD avec quatre User-Agents de scanner, toutes les tables identiques octet pour octet), `trust-confinement.test.ts` (cinq faits, noms dans `.untrusted`). Fumée : étapes `landing` (GET 200 et HEAD sans corps) et `proof` ok |
| 3 | Après la preuve, l'invité accepte : compte et contact mutuel créés, puis guidé jusqu'à l'installation du connecteur et lecture du brief dans son Claude | ✓ VERIFIED (avec la nuance O5 ci-dessous) | Compte créé à la vérification du code (emailOTP phase 2 réutilisé). `visitor.ts:187-262` `claimInvitation` : un seul `db.batch`, UPDATE gardé par `invitee_hmac` du compte prouvé, blocages dans les deux sens, une seule gagnante. `sender.ts:73-160` `confirmInvitationRequest` : un lot qui confirme les deux lignes de contact, insère le message `accepted` avec la même empreinte `content_sha256`, copie la clé enveloppée et efface les octets de l'invitation. `sender.ts:264-336` `getGuideView` et `premiers-pas.tsx:194-310` guident vers l'installation ou la lecture. Tests : `invite-claim`, `invite-confirm`, `invite-guide`, `invite-confirmer`, `invite-tracer`. Fumée : étapes `claim`, `confirm`, `read-invite` (SHA-256 de `original.md` égal à l'empreinte canonique du brief) ok |
| 4 | Un invité qui ne peut pas installer le connecteur (emplacement Free pris, membre non Owner) lit et copie le brief sur le web sans rien installer | ✓ VERIFIED | `premiers-pas.tsx:63` (texte « plan gratuit … connecteur personnalisé … organisation dont vous n'êtes pas propriétaire … rien à installer »), `:248` lien « Lire le message ici » vers `/messages/<id>` ; `pages/message.tsx` offre « Copier ou télécharger » (`CopyField`, `#copier`). Tests : `invite-guide.test.ts`, `open-message.test.ts`. Fumée : `read-invite` télécharge le brief sur le web. Le libellé sur de vrais comptes reste un contrôle du porteur (voir plus bas) |
| 5 | Au-delà du plafond quotidien, l'expéditeur ne peut plus en créer ce jour-là et en est informé par un message factuel | ✓ VERIFIED | `core/invite/config.ts:13-35` (`perSenderPer24h: 10`, `perYoungSenderPer24h: 3`, `maxOpenPerSender: 25`, `globalPerHour: 200`, fenêtre glissante de 24 h) ; `create.ts:296-346` les plafonds sont des sous-requêtes dans l'INSERT lui-même (atomiques, sans course) ; `send-message.ts:386-414` et `read/invite-text.ts:144-163` message factuel « Invitation refusée (limite_invitations_jour) : 10 invitations par période de 24 heures … Nouvelle invitation possible à partir de … » ; suspension et disjoncteur ont le même texte (`invitationServiceLimitText`). Tests : `invite-caps.test.ts` (courses `Promise.all`), `invite-create.test.ts`, `invite-contacts.test.ts` (compteur de `/contacts`) |

**Score :** 5/5 vérités vérifiées (0 présente mais comportement non vérifié : chaque vérité dépendant d'un comportement a un test qui l'exerce et qui passe)

### Nuance : confirmation par l'expéditeur (règle O5)

Le critère 3 du ROADMAP dit « son compte et le contact mutuel sont créés » à l'acceptation. Le code, conformément à la règle du porteur O5 (UI-SPEC D56/D58, RESEARCH Open Question 2 « RESOLVED »), crée le compte à la preuve de l'adresse mais ne crée le contact mutuel et ne libère le brief qu'après la confirmation de l'expéditeur sur le web (`sender.ts:73-160`). C'est une décision documentée du porteur qui renforce l'exigence de sécurité du projet (contacts validés, correction d'une adresse mal saisie), pas un écart ; le texte du critère 3 n'a simplement pas été mis à jour. Aucune action requise, au plus une reformulation du ROADMAP.

### Artefacts requis

| Artefact | Attendu | Statut | Détails |
|----------|---------|--------|---------|
| `apps/server/migrations/0013_invitations.sql`, `0014_pending_send_invitee.sql` | Tables d'invitations, refus définitifs, signalements ; reconstruction de `pending_send` | ✓ VERIFIED | Numérotées après 0012_lifecycle (le ROADMAP attendait 0012/0013 « après la plus haute existante ») ; appliquées par la fumée locale et par `test/apply-migrations.ts` |
| `apps/server/src/core/invite/{config,crypto,create,visitor,sender,retention,state,share}.ts` | Noyau d'invitation | ✓ VERIFIED | Substantiels (4 301 lignes avec les pages), câblés depuis `app.ts`, `send-message.ts`, `egress.ts:237` |
| `apps/server/src/pages/{invite,invite-code,invite-decline,partager,premiers-pas}.tsx` + `invitation.tsx` | Pages de l'invité et de l'expéditeur | ✓ VERIFIED | Routées dans `app.ts:249-253` derrière `invitationsGate` (`app.ts:178-197`) |
| `apps/server/scripts/check-invitation-config.ts` | Garde de configuration de production | ✓ VERIFIED | Exécuté : « invitation config OK (flag false) » ; appelé par `smoke-local.sh` |
| `apps/server/test/tool-surface.golden.json` | Surface fermée inchangée | ✓ VERIFIED | Dernière modification : `8548bab` (phase 5) ; aucun changement de phase 6 |
| `apps/server/test/tool-surface.invitations.golden.json` | Surface ouverte | ✓ VERIFIED | Présent et vérifié par `tool-surface.test.ts` (suite verte) |

### Vérification des liens clés

| De | Vers | Via | Statut | Détails |
|----|------|-----|--------|---------|
| `send_message` | création d'invitation | `addressStep` → `admitInvitationSend` → `createInvitation` | WIRED | `send-message.ts:359-446` |
| Session tachée | garde de sortie phase 4 | `heldAddressStep` → `holdSend` ; `/confirmer/:id` variante invitation | WIRED | `send-message.ts:491-` ; tests `invite-egress`, `invite-confirmer` |
| `/i/:token` | lecture seule puis POST gardés | `inviteGet`, `inviteCodePost`, `inviteAcceptPost` | WIRED | `app.ts:252-253`, `invite.tsx:493,584,639` |
| Acceptation | demande de contact phase 3 | `claimInvitation` écrit `contact_invitation` en état `claimed` + notification | WIRED | `visitor.ts:187-262` |
| Confirmation | message lisible | `confirmInvitationRequest` → `message` + `message_key` | WIRED | `sender.ts:73-160` |
| Cron horaire | maintenance des invitations | `runEgressMaintenance` → `maintainInvitations` | WIRED | `policy/egress.ts:237` ; `retention.ts:33` |
| Drapeau | toutes les surfaces | `invitationsOpen` (drapeau exact « true » ET deux valeurs légales résolues) | WIRED | `config.ts:62-81`, `app.ts:178-197`, `send-message.ts:305-314` ; production : `wrangler.jsonc:72-74` drapeau « false », valeurs légales vides |

### Données (niveau 4)

| Artefact | Variable | Source | Données réelles | Statut |
|----------|----------|--------|-----------------|--------|
| `invite.tsx` `LandingPage`/`DecisionPage` | `row` | `findByToken` (SELECT D1 jointure `user`) | Oui | ✓ FLOWING |
| `premiers-pas.tsx` | `view` | `getGuideView` (SELECT D1 + `listConnectedClaudes`) | Oui | ✓ FLOWING |
| `partager.tsx` | vue de partage | `getShareView` / `listSenderInvitations` | Oui | ✓ FLOWING |

### Vérifications comportementales

| Comportement | Commande | Résultat | Statut |
|---|---|---|---|
| Parcours à deux côtés en HTTP réel | `bash apps/server/scripts/smoke-local.sh` | étapes `invite`..`share` ok, SMOKE OK | ✓ PASS |
| Pages et états de phase 6 sous le contrat de page | `vitest` (`ui-pages`, `trust-confinement`, `phase6-guards`, `phase6-log-canary`) | inclus dans 2298 tests passés | ✓ PASS |
| Aucun clair à l'arrêt (adresse, jeton, code, brief) | `phase6-guards.test.ts` (balayage de chaque colonne de chaque table, avant et après la tâche horaire) | passé | ✓ PASS |

### Exécution de sondes

Aucune sonde `probe-*.sh` déclarée par la phase ; la fumée locale fait office de contrôle d'exécution réelle (ci-dessus).

### Couverture des exigences

| Exigence | Plan source | Description | Statut | Preuve |
|----------|-------------|-------------|--------|--------|
| INV-01 | 06-01..06-03, 06-07..06-09, 06-11 | Envoi à une adresse sans compte, message retenu, l'expéditeur transmet le lien | ✓ SATISFIED | Vérité 1 |
| INV-02 | 06-02..06-06 | Métadonnées vérifiées seulement avant la preuve du contrôle de l'adresse | ✓ SATISFIED | Vérité 2 |
| INV-03 | 06-05, 06-10, 06-11 | Acceptation, compte, contact mutuel, guide, lecture web de repli | ✓ SATISFIED | Vérités 3 et 4 |
| INV-04 | 06-01, 06-06, 06-07, 06-08 | Plafond quotidien par compte | ✓ SATISFIED | Vérité 5 |

Aucune exigence orpheline : INV-01 à INV-04 sont les quatre seules exigences mappées à la phase 6 dans `REQUIREMENTS.md:56-59,192-195`, toutes réclamées par des plans.

### Anti-motifs

| Fichier | Ligne | Motif | Gravité | Impact |
|---------|-------|-------|---------|--------|
| (fichiers de phase 6 : `core/invite/*`, `pages/invite*.tsx`, `partager.tsx`, `premiers-pas.tsx`, `send-message.ts`, `invite-text.ts`, migrations 0013/0014, script de configuration) | n/a | `TBD`, `FIXME`, `XXX`, `TODO`, `HACK` : aucun | ℹ️ Info | Aucun marqueur de dette |

Aucun stub, aucune donnée codée en dur affichée, aucun retour vide : les correspondances de motifs d'état initial sont écrasées par des lectures D1.

### Constats non bloquants (avertissements de tenue de dossier)

- `06-VALIDATION.md` reste en `status: draft`, `nyquist_compliant: false`, `wave_0_complete: false` et ses cases de validation (Wave 0, `nyquist_compliant`) ne sont pas cochées, alors que les fichiers de Wave 0 existent et que la suite passe. À régler par `/gsd-validate-phase` ; sans effet sur l'objectif.
- Les migrations distantes 0013 et 0014 et `INVITATION_SECRET` ne sont pas appliqués en production (voulu : l'hôte est vivant, le drapeau reste fermé). Cela relève de l'ordre de déploiement, pas du code.
- Les « quick-wins » de style de 06-12 (espacement de la légende de P33, légende sous l'adresse masquée de P42, répétition de « Lire le message ici » dans P36 R1) sont renvoyés à la phase 7 ; non bloquants.

### Vérification humaine requise

Voir le bloc `human_verification` du frontmatter (six éléments) :

1. Lien WhatsApp ouvert dans le navigateur intégré, code lu dans Mail sur le même téléphone, session scindée sur `/premiers-pas`.
2. Cartes d'aperçu WhatsApp et iMessage : titre générique, aucune image.
3. Forfait Free avec emplacement pris et membre non propriétaire Team : libellé du chemin sans installation, sur de vrais comptes.
4. « Lis mes messages HopBrief » sur web, Desktop et mobile avec le compte de l'invité (hôte déployé, plan 01-07).
5. Largeurs, zoom, clavier, lecteur d'écran, forced-colors, double envoi sur P33, P35, P38, P44.
6. Relecture juridique, valeurs `LEGAL_*`, migrations distantes, secret, puis ouverture du drapeau.

### Synthèse des écarts

Aucun écart. Chaque critère de réussite du ROADMAP et chaque exigence INV-01 à INV-04 est établi par du code lu (pas seulement par les SUMMARY), par la suite complète verte (100 fichiers, 2298 tests), par les types et le lint propres, par la garde de configuration, et par une exécution réelle de la fumée locale à deux côtés. Le statut est `human_needed` uniquement parce que les contrôles sur appareils réels et juridiques appartiennent au porteur.

---

_Vérifié le : 2026-12-01_
_Vérificateur : Claude (gsd-verifier)_
