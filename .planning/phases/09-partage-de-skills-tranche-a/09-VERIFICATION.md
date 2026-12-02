---
phase: 09-partage-de-skills-tranche-a
verified: 2026-12-02T22:10:00Z
status: human_needed
score: 5/5 must-haves verified
covered_files:
  - .planning/phases/09-partage-de-skills-tranche-a/09-01-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-01-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-02-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-02-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-03-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-03-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-04-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-04-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-05-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-05-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-06-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-06-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-07-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-07-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-08-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-08-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-09-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-09-SUMMARY.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-10-PLAN.md
  - .planning/phases/09-partage-de-skills-tranche-a/09-10-SUMMARY.md
  - apps/server/migrations/0016_skills.sql
  - apps/server/scripts/skill-zip.test.ts
  - apps/server/src/app.ts
  - apps/server/src/auth/next-url.ts
  - apps/server/src/core/messages.ts
  - apps/server/src/core/notify.ts
  - apps/server/src/core/policy/egress.ts
  - apps/server/src/core/sent.ts
  - apps/server/src/core/skill-install.ts
  - apps/server/src/core/skill-withdraw.ts
  - apps/server/src/core/skill.ts
  - apps/server/src/email/notifications.ts
  - apps/server/src/log.ts
  - apps/server/src/mcp/register.ts
  - apps/server/src/mcp/server.ts
  - apps/server/src/mcp/tools/list-inbox.ts
  - apps/server/src/mcp/tools/list-sent.ts
  - apps/server/src/mcp/tools/open-message.ts
  - apps/server/src/mcp/tools/send-message.ts
  - apps/server/src/mcp/tools/set-reminders.ts
  - apps/server/src/mcp/tools/share-skill.ts
  - apps/server/src/pages/confirmer.tsx
  - apps/server/src/pages/envois-en-attente.tsx
  - apps/server/src/pages/envois.tsx
  - apps/server/src/pages/installer.tsx
  - apps/server/src/pages/message.tsx
  - apps/server/src/pages/messages.tsx
  - apps/server/src/pages/securite.tsx
  - apps/server/src/pages/skill-envoyer.tsx
  - apps/server/src/pages/skill.tsx
  - apps/server/src/read/content-parts.ts
  - apps/server/src/read/model-text.ts
  - apps/server/src/read/skill-text.ts
  - apps/server/src/ui/components.tsx
  - apps/server/src/ui/page.tsx
  - apps/server/src/ui/typography.ts
  - apps/server/src/vault/rewrap.ts
  - apps/server/test/assume-breach.test.ts
  - apps/server/test/skill-core.test.ts
  - apps/server/test/skill-deposit.test.ts
  - apps/server/test/skill-hold.test.ts
  - apps/server/test/skill-install.test.ts
  - apps/server/test/skill-log-canary.test.ts
  - apps/server/test/skill-model.test.ts
  - apps/server/test/skill-reads.test.ts
  - apps/server/test/skill-scan.test.ts
  - apps/server/test/skill-tracer.test.ts
  - apps/server/test/skill-versions.test.ts
  - apps/server/test/skill-withdraw.test.ts
  - apps/server/test/skill-zip.test.ts
  - packages/shared/src/index.ts
  - packages/shared/src/line-diff.ts
  - packages/shared/src/reply.ts
  - packages/shared/src/skill-scan.ts
  - packages/shared/src/skill.ts
  - packages/shared/src/stored-zip.ts
covered_digest: "v4:sha256:e132b8cfce94b19468850fd3e4ff590ba36a3d61ef03dbd850c4c1eaadc85a77"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Import réel du .zip téléchargé sur /skills/<id> dans claude.ai (web et Desktop, compte sur ordinateur) : Personnaliser > Skills > + > Créer une skill > Importer une skill ; compter les étapes réelles, relever les libellés exacts, faire les captures, puis vérifier que la skill apparaît dans Claude Code connecté au même compte (WINDOWS.md, OWNER CHECK PENDING (1) et #1126)"
    expected: "L'archive <nom>/SKILL.md est acceptée ; GUIDE_STEPS (5 étapes) et la note Claude Code de apps/server/src/pages/skill.tsx:59-65 et :82-83 correspondent à la réalité, sinon à corriger"
    why_human: "Compte claude.ai réel nécessaire ; les libellés de menu peuvent changer ; aucune vérification programmatique possible"
  - test: "Import sur un compte Free (WINDOWS.md OWNER CHECK PENDING (2))"
    expected: "Dire si un compte Free peut importer une skill ; sinon ajouter la phrase au guide et au bloc « Si l'import est refusé »"
    why_human: "Deux pages officielles se contredisent ; il faut un compte Free réel"
  - test: "Ajouter la question 2.F / 1.G (skills d'utilisateur à utilisateur via un connecteur) au courriel prévu à mcp-review@anthropic.com (WINDOWS.md OWNER CHECK PENDING (3))"
    expected: "Question envoyée ; réponse d'Anthropic consignée"
    why_human: "Envoi d'un courriel et réponse d'un tiers"
  - test: "Partage réel depuis claude.ai d'un SKILL.md de 20 000 caractères (« envoie ma skill X à Paul »), puis comparer l'empreinte SHA-256 affichée sur /confirmer/<id> avec `shasum -a 256 SKILL.md` (WINDOWS.md OWNER CHECK PENDING (4))"
    expected: "Les deux empreintes sont identiques ; sinon le dire sur la page de confirmation et dans la description de l'outil"
    why_human: "Nécessite un vrai Claude : la fidélité de la copie du texte par le modèle ne se teste pas sans lui"
  - test: "Lecteur d'écran (VoiceOver / TalkBack), clavier seul, 320 px, zoom 200 %, mode couleurs forcées, thèmes clair et sombre, sur l'aperçu (/messages/<id> d'une skill), la page installée (/skills/<id>), le dépôt (/skills/envoyer et ses ré-affichages 422/413/409) et la confirmation expéditeur (/confirmer/<id>) (WINDOWS.md OWNER CHECK PENDING (5) et ceux de 09-04 à 09-09)"
    expected: "Ordre de lecture correct de la liste des signalements, de la source numérotée et du manifeste ; aucune information portée par la seule couleur ; pas de débordement à 320 px"
    why_human: "Technologie d'assistance et appareils réels"
  - test: "E-mail de retrait (« Une skill reçue de <adresse> a été retirée ») dans de vraies boîtes Gmail et Outlook (WINDOWS.md OWNER CHECK PENDING (6))"
    expected: "Objet, rendu et lien vers /skills/<id> corrects, la page s'ouvre après connexion"
    why_human: "Le transport de test n'envoie rien par Resend ; rendu dépendant du client de messagerie"
  - test: "Ouvrir /skills/<id> sur un téléphone iOS et Android (WINDOWS.md OWNER CHECK PENDING (7))"
    expected: "La note « Sur un téléphone : ouvrez cette page sur un ordinateur pour importer la skill. » s'affiche et le lien de téléchargement fonctionne"
    why_human: "Appareils réels"
---

# Phase 9 : Partage de skills, tranche A. Rapport de vérification

**Objectif de la phase :** En tant qu'utilisateur, je veux envoyer une skill d'un seul fichier à un collègue et qu'il l'installe en connaissance de cause, sans qu'une skill reçue puisse jamais faire partir quoi que ce soit en silence.
**Vérifié :** 2026-12-02T22:10:00Z (HEAD `10d0635`)
**Statut :** human_needed (aucun écart bloquant ; il reste uniquement les contrôles porteur sur comptes et appareils réels)
**Re-vérification :** Non, vérification initiale

## Exécution des contrôles (cette session, un seul run vitest à la fois)

| Contrôle | Commande | Résultat |
| -------- | -------- | -------- |
| Tests | `pnpm -r run test` | exit 0 : vitest 139 fichiers, 3 522 tests passés ; `node --test` push-scripts, copier-script, skill-zip : 92 passés, 0 échec |
| Types | `pnpm -r run typecheck` | exit 0 (`packages/shared` et `apps/server`, `tsc --noEmit`) |
| Lint | `pnpm exec biome check .` | exit 0, 297 fichiers, 0 erreur, 4 infos (`useTemplate` dans `apps/server/test/skill-model.test.ts` ~676-679, antérieures, non bloquantes) |
| Production intacte | `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc` | inchangé |
| Marqueurs de dette | grep `TBD`, `FIXME`, `XXX`, `TODO`, `HACK`, `PLACEHOLDER` dans les 43 fichiers `src`, `migrations` et `shared` modifiés | aucun |

Smoke local, `wrangler` distant et déploiement : non exécutés, comme demandé. Les étapes skill du smoke existent dans `apps/server/scripts/smoke.ts` (lancé par `smoke-local.sh`), non rejouées ici.

## Atteinte de l'objectif

### Vérités observables (5 critères du ROADMAP, contrat non négociable)

| # | Vérité | Statut | Preuve |
| - | ------ | ------ | ------ |
| 1 | Léa envoie sa skill depuis Claude (`share_skill`) ou la page `/skills/envoyer`, confirme sur le web le texte exact et l'empreinte avant le départ ; hors format, trop gros, nom réservé, champs de pouvoir ou lignes `!` : refus avec la règle nommée | ✓ VERIFIED | `packages/shared/src/skill.ts:378-640` : `validateSkill` (champs de pouvoir refusés par leur nom avant lecture de la valeur, l. 529-531 ; `champ_non_standard`, `nom_reserve`, plafond 100 000 octets, `commande_au_chargement` l. 616-621 sur `` !` `` et fences ``` ```! ``` / `~~~!`). Refus sans écho du texte (seuls `rule`, `line`, `field` ∈ liste fixe) ; phrases serveur dans `apps/server/src/read/skill-text.ts:34-75`. `share_skill` : `apps/server/src/mcp/tools/share-skill.ts:96` `holdPolicy: "always"`, `commit` échoue fermé l. 250-253. Dépôt web : `apps/server/src/pages/skill-envoyer.tsx:320-495` (same-origin, corps borné à 300 000 octets avant analyse, `SKILL.md` seul, UTF-8 strict, `prepareSkill`, `holdSend`, 303 vers `/confirmer/:id`). Confirmation : `pages/confirmer.tsx` variante skill (texte brut numéroté `SkillSource`, `SkillFlags`, `SkillManifest` avec SHA-256 « calculée par … non signée par l'expéditeur », avertissement) ; `confirmerSendPost` re-prépare via `prepareSkill` et compare `digest.sha256 !== view.sha256` (~l. 1064-1083). Tests verts : `skill-model`, `skill-tracer`, `skill-deposit`, `skill-core`, `tool-surface`, `reply-always-held` |
| 2 | Paul voit sur une page web : expéditeur vérifié, texte brut non rendu avec caractères invisibles marqués, signalements « ne garantit rien », avertissement en français simple ; il installe ou refuse ; aucun outil du connecteur ne peut installer, activer ou accepter | ✓ VERIFIED | Aperçu : `apps/server/src/pages/message.tsx:376-479` (`SkillPreviewPage` : `EmailAddress` + « vérifié par », `SKILL_COPY.warn`, `UntrustedBlock`, `SkillFlags`, `SkillSource`, deux formulaires POST `refuser` / `installer`). `ui/components.tsx:932-962` `SkillSource` (`<ol>`, `markInvisible`, jamais Markdown ni HTML) ; `:1060-1090` `SkillFlags` (« Cette analyse ne garantit rien », jamais de badge « sûr »). Aucun outil : `core/messages.ts:182-188` `decideMessage` exclut `canon_v = 3` (l'acceptation générique est fermée) ; `installSkill` et `markRemoved` ne sont référencés que par `pages/*` et `core/*` (grep dans `src/mcp` : aucun) ; `tool-surface.test.ts:41-42` `FORBIDDEN_NAME` durci (`install|activ|enable|apply`) ; `messageOriginalGet` (`pages/message.tsx:1118`) refuse une skill ; `open_message` d'une skill non décidée ne renvoie que l'URL d'examen (`open-message.ts:147-151`), `markTransmitted` (`core/messages.ts:235-238`) n'ouvre une skill qu'avec une installation active. Tests : `skill-install`, `skill-reads`, `skill-tracer`, `tool-surface`, `assume-breach` (corpus de 103 entrées rejoué par les chemins skill) verts |
| 3 | Après installation, Paul télécharge un `.zip` généré par le serveur et suit un guide d'import qui annonce le nombre réel d'étapes | ✓ VERIFIED | `pages/skill.tsx:59-65` `GUIDE_STEPS` (5 étapes), titre calculé `COPY.guideHeading(GUIDE_STEPS.length)` l. 329. `:531-579` `skillZipGet` : copie scellée rouverte et re-hachée (`openInstalledCopy`, `core/skill-install.ts:296-327`), `storedZip` (`packages/shared/src/stored-zip.ts:77-165`, méthode 0, CRC-32, dossier + `SKILL.md`, horodatage déterministe), en-têtes `nosniff`, `CSP default-src 'none'; sandbox`, `no-store`, 404 identique pour tout refus. Lecture indépendante : `apps/server/scripts/skill-zip.test.ts` (`unzip -t`, `python3 -I -m zipfile -t`, 7 sous-tests passés) et `test/helpers/zip-reader.ts`. Le texte de l'archive a le même SHA-256 que l'empreinte affichée (`skill-install.test.ts:888-892`). L'import réel dans claude.ai reste un contrôle porteur (voir ci-dessous) |
| 4 | Tant que Paul a une skill reçue installée et non « retirée de mon Claude », chaque envoi HopBrief de Paul est retenu et confirmé sur le web, prouvé à l'horloge simulée | ✓ VERIFIED | `core/policy/egress.ts:110-148` `readTaint` : une seule requête lit la fenêtre de lecture et `EXISTS (SELECT 1 FROM skill_install WHERE user_id = ?1 AND removed_at IS NULL AND replaced_at IS NULL)`, cause `"skill"` sans limite de durée, échec fermé (`taint_unreadable`). Mécanisme existant réutilisé : `mcp/register.ts:259-288` (`runEgress`) ; mêmes lecteurs : branche invitation de `send_message` et `set_reminders`. Test comportemental : `skill-hold.test.ts:91-` « holds every egress tool 3 h and 40 days after the install, with no read at all (fake clock) » (`vi.useFakeTimers({ toFake: ["Date"] })`, `setSystemTime(t0 + 3 h)` puis `t0 + 40 j`) ; autres tests : retrait par l'expéditeur ne lève pas la retenue (l. 209), plusieurs installations (l. 235), cause lecture vs skill (l. 274), « marquer retirée » lève la retenue et un envoi part aussitôt (l. 411). Tous passés au run complet |
| 5 | Une nouvelle version arrive comme un nouveau message avec un diff et doit être réinstallée ; Léa peut retirer sa skill, Paul est prévenu avec les étapes, la page dit honnêtement ce que HopBrief ne peut pas retirer | ✓ VERIFIED | Version : `core/skill-install.ts:460-494` `findPreviousInstall` (même expéditeur, même nom validé, calculé à l'affichage, aucun nom en clair stocké) ; aperçu `pages/message.tsx:419-436` + `SkillDiff` (`ui/components.tsx:1009-1054`, `diffLines` Myers borné à 2 000 modifications) ; aucune mise à jour automatique : le remplacement n'a lieu que dans le lot de `installSkill` (`replacementStatements`, l. 503-541). Retrait : `core/skill-withdraw.ts:45-130` (un lot : message rappelé et contenu effacé même après lecture, `withdrawn_at` sur l'installation en gardant la copie de la personne, e-mail `skill_withdrawn` en métadonnées seulement, `core/notify.ts:288-312`) ; la retenue n'est pas levée par le retrait (`notify.ts:136-140`, `readTaint`). Honnêteté : `pages/envois.tsx:213` (« ${product} ne peut pas l'en retirer »), `pages/skill.tsx:100-104` (« Désactivez-la dans Claude … ne peut pas retirer une skill de votre Claude »). Tests : `skill-versions`, `skill-withdraw`, `vault` (rotation des clés `rewrap.ts:163-229` couvre `skill_install`) verts |

**Score :** 5/5 vérités vérifiées (0 présente mais comportement non vérifié)

### Contraintes I1 à I6 et mesures M1 à M14 (ROADMAP phase 9)

| Réf. | Contrainte | Statut | Preuve |
| ---- | ---------- | ------ | ------ |
| I1 / M1 | Contacts confirmés des deux côtés, jamais par invitation | ✓ | `core/skill.ts:41-64` (résolveur de contacts + ligne inverse active) ; pas de champ `to_email` (`share-skill.ts:42-52`) ; liste du dépôt `listSkillRecipients` exige les deux lignes actives (`core/skill.ts:90-116`) ; `commitSend` re-vérifie |
| I2 / M2 | Installation humaine hors modèle | ✓ | voir vérité 2 |
| I3 | Contenu tiers étiqueté non fiable | ✓ | texte, nom et description uniquement dans `UntrustedBlock` / `UntrustedInline` / `SkillSource` ; réponses d'outil limitées aux phrases serveur (`assertServerAuthoredText`) |
| I4 | Retenue web des envois | ✓ | vérité 4 ; `share_skill` toujours retenu (E12) |
| I5 / M14 | Contenu scellé par le Vault, absent des journaux | ✓ | `core/skill-install.ts:102-110` `seal` sous le sujet `skl_<id>` ; `log.ts:36-41,403-419` enums fermés (aucun nom, texte, taille, hash, id) ; migration `0016_skills.sql` sans colonne en clair ; `skill-log-canary.test.ts` (canari absent des journaux, e-mails, KV, de toute colonne ; présent seulement là où il doit apparaître) vert |
| I6 | Aucune action automatique à la réception | ✓ | arrivée = message `delivered` ; seule la personne installe (POST web same-origin) ; aucune mise à jour automatique |
| M3 / M13 | Aperçu complet, brut, rien rendu ni exécuté | ✓ | `SkillSource` (liste de lignes échappées, caractères invisibles `[U+XXXX]`) ; `.zip` généré depuis le texte stocké |
| M4 / M5 / M6 | Liste blanche, plafonds, noms réservés | ✓ | `skill.ts:26-97` ; `RESERVED_SKILL_PREFIXES` + `RESERVED_SKILL_NAMES` |
| M7 / M8 | Empreinte attestée serveur, non signée | ✓ | `SkillManifest` (`ui/components.tsx:1122-1127`) |
| M9 / M10 | Versions figées + diff, retrait honnête | ✓ | vérité 5 |
| M11 / M12 | Analyse heuristique sans verdict, avertissement simple | ✓ | `packages/shared/src/skill-scan.ts` (10 codes fermés, motifs linéaires, test de coût) ; `SKILL_COPY.warn` |

### Artefacts requis

| Artefact | Attendu | Statut | Détails |
| -------- | ------- | ------ | ------- |
| `packages/shared/src/skill.ts` (640 l.) | validateSkill, forme canonique v3 | ✓ VERIFIED | substantiel, importé par core et pages, `index.ts` |
| `packages/shared/src/skill-scan.ts`, `line-diff.ts`, `stored-zip.ts` | scan, diff, zip | ✓ VERIFIED | utilisés par `message.tsx`, `confirmer.tsx`, `skill.tsx`, `components.tsx` |
| `apps/server/migrations/0016_skills.sql` | `skill_install`, `pending_send.canon_v`, notification reconstruite, index | ✓ VERIFIED | pins de migration et reconstruction sur copie peuplée testés (`phase9-interfaces`) |
| `core/skill.ts`, `core/skill-install.ts`, `core/skill-withdraw.ts` | cas d'usage | ✓ VERIFIED | lots atomiques, propriétaire dans chaque WHERE |
| `mcp/tools/share-skill.ts` | outil d'envoi toujours retenu | ✓ VERIFIED | enregistré (`mcp/server.ts`), golden et liste des politiques de retenue mis à jour |
| `pages/skill-envoyer.tsx`, `pages/skill.tsx`, `pages/message.tsx`, `pages/confirmer.tsx`, `pages/envois.tsx` | dépôt, installation, `.zip`, retrait | ✓ VERIFIED | routes enregistrées `app.ts:301-336` |
| `read/skill-text.ts` | phrases de règles et signalements | ✓ VERIFIED | |
| `vault/rewrap.ts` | rotation des clés des copies installées | ✓ VERIFIED | mise à jour conditionnelle sur place |

### Liens clés

| De | Vers | Via | Statut |
| -- | ---- | --- | ------ |
| `share_skill` | retenue web | `registerRelayTool` / `runEgress` (`holdPolicy: "always"`) | ✓ WIRED |
| dépôt web | `/confirmer/:id` | `holdSend` puis redirection 303 | ✓ WIRED |
| `/confirmer/:id` POST | départ réel | `prepareSkill` + preuve du hash | ✓ WIRED |
| installation | retenue (E10) | ligne `skill_install` lue par `readTaint` | ✓ WIRED |
| installation | `.zip` | `getInstall` + `openInstalledCopy` + `storedZip` | ✓ WIRED |
| retrait expéditeur | e-mail destinataire | `notificationStatement` + `dispatchNotification` (`pages/envois.tsx:1347-1385`) | ✓ WIRED |
| acceptation générique | skills | `decideMessage` `canon_v <> 3` | ✓ FERMÉE |

### Flux de données (niveau 4)

| Artefact | Variable | Source | Données réelles | Statut |
| -------- | -------- | ------ | --------------- | ------ |
| Aperçu `SkillPreviewPage` | `skill.text`, `previous.text` | `readAccepted` (Vault) puis `findPreviousInstall` | oui | ✓ FLOWING |
| `/skills/:id` | texte, nom | `openInstalledCopy` (copie scellée, hash re-vérifié) | oui | ✓ FLOWING |
| `/skills` | nom par ligne | copie ouverte et re-validée par ligne | oui | ✓ FLOWING |
| Retenue | `skill_active` | `skill_install` (D1) | oui | ✓ FLOWING |

### Vérifications comportementales ponctuelles

| Comportement | Commande | Résultat | Statut |
| ------------ | -------- | -------- | ------ |
| Retenue à 3 h et 40 jours (horloge simulée) | inclus dans `pnpm -r run test` (`skill-hold.test.ts`) | 3 522 tests passés | ✓ PASS |
| Archive lue par outils indépendants | `node --test scripts/skill-zip.test.ts` (dans `pnpm -r run test`) | 7 sous-tests passés | ✓ PASS |
| Corpus d'injection rejoué par les chemins skill | `assume-breach.test.ts` (dans le run complet) | aucun message créé, aucune acceptation, aucune installation par un outil | ✓ PASS |
| Canari de contenu | `skill-log-canary.test.ts` (dans le run complet) | absent des journaux, e-mails, KV, colonnes | ✓ PASS |

### Exécution des sondes

Aucune sonde `probe-*.sh` déclarée par la phase : sans objet.

### Couverture des exigences

| Exigence | Plans | Description | Statut | Preuve |
| -------- | ----- | ----------- | ------ | ------ |
| SKILL-01 | 09-01 à 09-10 | Envoi d'une skill `SKILL.md` à un contact confirmé après confirmation web ; refus nommé ; aperçu destinataire ; `.zip` et guide ; aucun outil n'installe ; version avec diff ; retrait ; retenue tant qu'installée | ✓ SATISFAIT (automatisé) | vérités 1 à 5 ; l'import réel dans claude.ai reste un contrôle porteur |

Aucune exigence orpheline : seule SKILL-01 est mappée à la phase 9 dans `REQUIREMENTS.md`.

### Anti-motifs trouvés

| Fichier | Ligne | Motif | Sévérité | Impact |
| ------- | ----- | ----- | -------- | ------ |
| `apps/server/src/pages/skill-envoyer.tsx` | 410 | `await keyringFromEnv(c.env)` sans `catch` dans `skillEnvoyerPost` (les routes sœurs `skill.tsx:547` et `message.tsx:1121` font `.catch(() => null)`) | ℹ️ Info | Une clé du Vault absente donne une 500 générique au lieu d'une page d'erreur de la phase ; échec fermé, rien ne part, aucune fuite |
| `apps/server/src/pages/securite.tsx` | 99 | La page sécurité dit « Elle ne prouve rien » là où ROADMAP/UI-SPEC disent « ne garantit rien » (mots imposés par un test existant qui interdit la racine « garanti » sur cette page) | ℹ️ Info | Écart de formulation assumé et documenté (09-10-SUMMARY) ; l'aperçu, la confirmation et le dépôt portent bien « ne garantit rien » (`ui/components.tsx:1067,1072`) |
| `apps/server/test/skill-model.test.ts` | 676-679 | 4 infos Biome `useTemplate` | ℹ️ Info | Non bloquant, antérieur au présent contrôle |

Aucun écart bloquant. Les modifications de tests existants sont additives ou renforcent les garde-fous (liste des diffs relue : aucune assertion de sécurité retirée ou affaiblie ; `FORBIDDEN_NAME` plus strict).

### Éléments pour vérification humaine

Les 7 contrôles du frontmatter `human_verification` (tous consignés `OWNER CHECK PENDING` dans `.planning/WINDOWS.md`) : import réel du `.zip` (claude.ai web et Desktop, puis Claude Code), import sur compte Free, question 2.F / 1.G au courriel Anthropic, fidélité de la copie d'un SKILL.md de 20 000 caractères par un vrai Claude, passes lecteur d'écran / clavier / 320 px / zoom / couleurs forcées / deux thèmes, e-mail de retrait dans Gmail et Outlook, ouverture de `/skills/<id>` sur téléphone. Ce sont des contrôles porteur attendus par la phase (champ « Owner-dependent » du ROADMAP) : ils ne bloquent pas le code livré, mais empêchent `passed`.

### Résumé des écarts

Aucun écart réel : les 5 critères de succès, SKILL-01 et les contraintes I1 à I6 / M1 à M14 sont atteints dans le code, câblés de bout en bout, et prouvés par des tests comportementaux qui ont tous passé dans cette session (3 522 tests vitest, 92 tests `node --test`, typecheck et Biome propres). Seuls restent les contrôles sur comptes et appareils réels, qui sortent du périmètre automatisable.

---

_Vérifié : 2026-12-02T22:10:00Z_
_Vérificateur : Claude (gsd-verifier)_
