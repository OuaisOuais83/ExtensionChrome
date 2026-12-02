---
phase: 09-partage-de-skills-tranche-a
verified: 2026-12-02T22:21:00Z
status: gaps_found
score: 4/5 must-haves verified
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
  - apps/server/test/securite.test.ts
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
covered_digest: "v4:sha256:bb5450efed2be3d60d6f8cacb1dc99549176754dabd069200fc1386ece8c8b52"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 5/5
  gaps_closed:
    - "Commande au chargement (```! / !`) acceptée hors début de ligne (finding HIGH du 2026-12-02, fermé par 561be4d)"
    - "/securite : durée d'une demande retenue inexacte (fermé par 561be4d)"
  gaps_remaining:
    - "Commande au chargement masquée par un jeton de substitution (second finding du 2026-12-02)"
  regressions: []
gaps:
  - truth: "Hors format, trop gros, nom réservé, champs de pouvoir ou lignes `!` : refus avec la règle nommée (critère 1 ; E3 / T-09-02 : commandes au chargement refusées partout dans le fichier)"
    status: failed
    reason: "Une clôture ou un `!` séparés par un jeton que Claude Code substitue avant d'extraire (`$9`, `$ARGUMENTS`, `$1`, `${…}`) sont acceptés par validateSkill : « ```$9!id``` » et « ```$ARGUMENTS!\nid\n``` » donnent ok: true. Preuve déterministe : tests rouges au commit 132521f (`pnpm exec vitest run test/skill-model.test.ts -t substitut` : 2 échecs, « Error: accepted » et « $ARGUMENTS!id``` : expected true to be false »). La prémisse (substitution avant extraction) vient du second finding de la revue de sécurité consigné dans ces tests ; elle ne se vérifie pas hors ligne contre Claude Code, mais la règle de la phase doit refuser un sur-ensemble de ce que Claude extrait"
    artifacts:
      - path: "packages/shared/src/skill.ts"
        issue: "hasLoadTimeCommand / fenceThenBang ne tiennent pas compte des jetons de substitution entre l'ouvreur et le `!`"
    missing:
      - "Refuser (commande_au_chargement) toute ligne qui contient une variable ($ARGUMENTS, $N, ${…}) ET un accent grave, un tilde ou un `!` (correctif en cours, hors de ce commit : attendu de skill-core.test.ts l. 424)"
      - "Faire passer skill-model.test.ts (2 tests), skill-install.test.ts (« fence meets its bang once $9 is substituted »), skill-scan.test.ts, skill-tracer.test.ts, puis revérifier"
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
  - test: "Lecteur d'écran (VoiceOver / TalkBack), clavier seul, 320 px, zoom 200 %, mode couleurs forcées, thèmes clair et sombre, sur l'aperçu (/messages/<id> d'une skill), la page installée (/skills/<id>), le dépôt (/skills/envoyer et ses ré-affichages 422/413/409) et la confirmation expéditeur (/confirmer/<id>), ainsi que la nouvelle page de refus 422 « Cette skill ne peut pas être installée » (WINDOWS.md OWNER CHECK PENDING (5) et ceux de 09-04 à 09-09)"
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
**Vérifié :** 2026-12-02T22:21:00Z (code de production de `6e67487`, HEAD `132521f`)
**Statut :** gaps_found (un écart bloquant : second finding sur la règle de commande au chargement, tests rouges commités en `132521f`, correctif non encore livré ; les 7 contrôles porteur sur comptes et appareils réels restent à faire)
**Re-vérification :** Oui, après le correctif de sécurité `2026-12-02-skill-bang-fence` (commits `f43404c` RED, `561be4d` GREEN, `6e67487` docs). La vérification précédente (`d65a48c`, `human_needed`, 5/5) n'avait aucun `gaps:` : toutes les vérités ont été revérifiées. Le diff `d65a48c..6e67487` a été relu en entier et le run complet a été exécuté sur `6e67487` ; en cours de session, un autre processus a commité `132521f` (tests RED d'un second finding, sans correctif) : HEAD au moment de la rédaction. `132521f` ne touche que des tests, donc le code de production relu est celui de `6e67487`.

## Revue du diff `git diff d65a48c HEAD -- apps/server packages`

| Fichier | Changement | Jugement |
| ------- | ---------- | -------- |
| `packages/shared/src/skill.ts` | `opensBangFence` (ancré en début de ligne) remplacé par `hasLoadTimeCommand(line)` exportée : `includes("```!")`, `includes("!`")`, ou suite de 3 accents graves/tildes puis blancs Unicode (`\s`) ou caractères de format (`\p{Cf}`) puis `!`, partout sur la ligne ; mêmes tests refaits sur la forme NFKC | Ferme le trou E3 / T-09-02 : la règle est un sur-ensemble des deux motifs que le CLI de Claude Code extrait sans ancrage de ligne. Balayage linéaire (regex collante `BLANK_RUN`, blancs sautés une fois) |
| `packages/shared/src/skill-scan.ts` | `scanSkill` ajoute le signalement `execution` sur toute ligne qui satisfait `hasLoadTimeCommand`, hors de la garde `line.length >= 3` | Défense en profondeur pour l'aperçu ; pas de cycle d'import (`skill.ts` n'importe que `brief.ts`) |
| `apps/server/src/core/skill-install.ts` | Nouveau résultat `{ kind: "invalid" }` : `installSkill` revalide `opened.canonical` avec `validateSkill` et exige que ce soit son propre canonique ; l'ancien chemin « texte non valide installé tel quel » est supprimé | Une skill livrée sous l'ancienne règle ne peut plus être installée ; rien n'est écrit, le message reste `delivered` |
| `apps/server/src/pages/message.tsx` | `invalidSkill` : page 422 à texte fixe (aucun caractère de la skill) avec un seul formulaire POST vers `/messages/:id/refuser` ; l'aperçu GET et le POST d'installation l'utilisent ; journal `skill_install` = `refused` (valeur déjà au schéma) | Réutilise la route de refus same-origin existante ; la page « corrompu » reste réservée au texte dont l'empreinte diffère |
| `apps/server/src/pages/securite.tsx` | Phrase de retenue corrigée : demande confirmable dans les `fmtDuration(PENDING_TTL_MS)` (30 min, constante runtime `egress.ts:45`), expiration sans rien envoyer, règle « sans limite de durée » | Corrige une affirmation inexacte (l'ancienne phrase laissait croire qu'une demande retenue attendait sans limite) ; la durée vient de la constante, pas d'un littéral |
| Tests | `skill-model` (+153 l. : 16 formes, CRLF/CR, test de propriété avec les deux regex de Claude Code copiées, 1 800 variantes + 4 000 chaînes à graine fixe), `skill-install` (+95), `skill-scan` (+7), `securite` (+26) | Seules lignes supprimées : la phrase de retenue périmée et son assertion, remplacées par la phrase exacte corrigée. Aucune assertion de sécurité affaiblie |

Aucun fichier hors des 5 `src` ci-dessus n'a bougé côté production (`git diff --quiet d65a48c -- apps/server/wrangler.jsonc` : inchangé).

## Exécution des contrôles (cette session, un seul run vitest à la fois)

| Contrôle | Commande | Résultat |
| -------- | -------- | -------- |
| Tests (sur `6e67487`) | `pnpm -r --workspace-concurrency=1 run test` | exit 0 : vitest 139 fichiers, 3 534 tests passés (3 522 avant le correctif, +12) ; `node --test` : 92 passés, 0 échec |
| Test nommé (sur `132521f`) | `pnpm exec vitest run test/skill-model.test.ts -t substitut` (dans `apps/server`) | **exit 1 : 2 échecs** (`refuses a substitution token on a line with a backtick, a tilde or a bang…` : « Error: accepted » ; `refuses whatever Claude Code would extract after its argument substitution: a property` : `"$ARGUMENTS!id```\n"` accepté). Le run complet n'a pas été rejoué sur `132521f` : ces tests RED sont rouges par construction |
| Types | `pnpm -r run typecheck` | exit 0 (`packages/shared` et `apps/server`) |
| Lint | `pnpm exec biome check .` | exit 0, 297 fichiers, 0 erreur, 4 infos `useTemplate` préexistantes (`skill-model.test.ts` ~832) |
| Sonde indépendante, second finding | script hors dépôt, `validateSkill` sur « Contexte : ```$9!id``` fin », « ```$ARGUMENTS!\nid\n``` », « !$1`id` » | les 3 **acceptées** (`ok: true`) sur le code de production actuel | ✗ écart |
| Sonde indépendante de la règle | script hors dépôt appelant `validateSkill` sur 14 formes (liste « - ```! », citation, milieu de phrase, ligne unique, NBSP, U+3000, U+2003 avec `~~~`, U+200B, U+2028, `！｀id｀` pleine chasse, « ````! », « x !` ») | les 13 refusées `commande_au_chargement` avec le numéro de ligne, la 14e (U+0085) refusée par `controle` ; texte bénin (« !important », code en ligne, bloc ```` ``` js ````) accepté ; ligne hostile de 90 000 espaces : 2 ms |
| Production intacte | `git diff --quiet d65a48c -- apps/server/wrangler.jsonc` | inchangé |
| Marqueurs de dette | grep `TBD`, `FIXME`, `XXX`, `TODO`, `HACK`, `PLACEHOLDER` dans les 5 fichiers `src` modifiés | un seul motif, `[U+XXXX]` dans un commentaire de format de `skill-scan.ts:38` (déjà présent à `d65a48c`, ce n'est pas un marqueur de dette) |

Smoke local, `wrangler` distant et déploiement : non exécutés, comme demandé.

## Atteinte de l'objectif

### Vérités observables (5 critères du ROADMAP, contrat non négociable)

| # | Vérité | Statut | Preuve |
| - | ------ | ------ | ------ |
| 1 | Léa envoie sa skill depuis Claude (`share_skill`) ou la page `/skills/envoyer`, confirme sur le web le texte exact et l'empreinte avant le départ ; hors format, trop gros, nom réservé, champs de pouvoir ou lignes `!` : refus avec la règle nommée | ✗ FAILED (BLOCKER) : refus partiel | `packages/shared/src/skill.ts` : `validateSkill` (champs de pouvoir refusés par leur nom, `champ_non_standard`, `nom_reserve`, plafond 100 000 octets) ; la règle 8 `commande_au_chargement` appelle désormais `hasLoadTimeCommand` (l. 649) et refuse « ```! » / « !` » **partout sur la ligne**, y compris formes Unicode et NFKC, avec le numéro de ligne et sans écho du texte. Chemins d'envoi inchangés : `share-skill.ts` `holdPolicy: "always"`, dépôt web `skill-envoyer.tsx`, `confirmerSendPost` re-prépare via `prepareSkill` et compare le SHA-256. Le premier trou (ancrage en début de ligne) est bien fermé (sonde indépendante, test de propriété de `skill-model`), mais le texte « ```$9!id``` » (jeton de substitution entre la clôture et le `!`) est encore accepté par `validateSkill` : tests nommés rouges au commit `132521f` (voir le tableau d'exécution et `gaps:`). Les autres vérifications de ce critère (`skill-deposit`, `skill-core` hors son attendu mis à jour, `skill-tracer`) étaient vertes sur `6e67487` |
| 2 | Paul voit sur une page web : expéditeur vérifié, texte brut non rendu avec caractères invisibles marqués, signalements « ne garantit rien », avertissement en français simple ; il installe ou refuse ; aucun outil du connecteur ne peut installer, activer ou accepter | ✓ VERIFIED (renforcé) | Aperçu `message.tsx` `SkillPreviewPage` inchangé pour une skill valide ; une skill dont le texte échoue à `validateSkill` n'est plus affichée ni installable : page 422 à texte fixe avec le seul bouton « Refuser cette skill » (`invalidSkill`, `message.tsx` ~l. 836-850). `scanSkill` signale `execution` sur ces lignes. Aucun outil MCP n'importe `installSkill` (grep dans `src/mcp` : aucun) ; `decideMessage` exclut `canon_v = 3` ; `tool-surface`, `assume-breach`, `skill-install`, `skill-reads` verts |
| 3 | Après installation, Paul télécharge un `.zip` généré par le serveur et suit un guide d'import qui annonce le nombre réel d'étapes | ✓ VERIFIED | `pages/skill.tsx` inchangé (`GUIDE_STEPS` = 5, `skillZipGet` rouvre la copie scellée et la re-hache, `storedZip`) ; `installSkill` ne scelle plus qu'un texte qui passe `validateSkill`, donc l'archive ne peut plus contenir une commande au chargement ; `skill-zip` (7 sous-tests `unzip -t` / `python3 -m zipfile -t`) et `skill-install` verts. L'import réel dans claude.ai reste un contrôle porteur |
| 4 | Tant que Paul a une skill reçue installée et non « retirée de mon Claude », chaque envoi HopBrief de Paul est retenu et confirmé sur le web, prouvé à l'horloge simulée | ✓ VERIFIED | `core/policy/egress.ts` `readTaint` inchangé ; `skill-hold.test.ts` (3 h et 40 jours, horloge simulée) vert. Le correctif de `/securite` rend la page exacte : la **règle** est sans limite de durée, une **demande** retenue expire après 30 minutes sans rien envoyer (`PENDING_TTL_MS`, `egress.ts:45`, `expiresAt = now + PENDING_TTL_MS` l. 386) ; `securite.test.ts` fixe la phrase et la tire de la constante |
| 5 | Une nouvelle version arrive comme un nouveau message avec un diff et doit être réinstallée ; Léa peut retirer sa skill, Paul est prévenu avec les étapes, la page dit honnêtement ce que HopBrief ne peut pas retirer | ✓ VERIFIED | `findPreviousInstall` est maintenant appelé après la revalidation (le nom provient toujours du texte validé : la branche « texte non valide sans nom » a disparu, `installSkill` refuse en amont) ; remplacement dans le seul lot de `installSkill` ; `skill-versions`, `skill-withdraw`, `vault` verts ; phrases d'honnêteté de `envois.tsx` et `skill.tsx` inchangées |

**Score :** 4/5 vérités vérifiées (0 présente mais comportement non vérifié)

### Contraintes I1 à I6 et mesures M1 à M14 (ROADMAP phase 9), E3 et T-09-02

| Réf. | Contrainte | Statut | Preuve |
| ---- | ---------- | ------ | ------ |
| E3 / T-09-02 / M4 | Liste blanche de champs ; commandes au chargement (`` !` `` n'importe où, fence ```! ou ~~~!) refusées avec leur règle ; aucun refus n'écho du texte | ✗ partiel (premier trou fermé, second ouvert) | Avant le correctif, un « ```! » hors début de ligne (liste, citation, milieu de phrase, ligne unique, espace insécable) était accepté alors que le CLI de Claude Code l'extrait et l'exécute : écart réel de T-09-02, désormais fermé (règle appliquée partout sur la ligne, NFKC, test de propriété contre les deux regex de Claude Code, sonde indépendante). Le refus ne renvoie que `rule` et `line`. **Reste ouvert** : un jeton de substitution (`$9`, `$ARGUMENTS`, `$1`, `${…}`) glissé entre l'ouvreur et le `!` contourne la règle (`gaps:`) |
| I1 / M1 | Contacts confirmés des deux côtés, jamais par invitation | ✓ | inchangé (`core/skill.ts`, `share-skill.ts`, `commitSend`) |
| I2 / M2 | Installation humaine hors modèle | ✓ | vérité 2 ; la nouvelle page 422 ne propose que le refus |
| I3 | Contenu tiers étiqueté non fiable | ✓ | la page 422 n'affiche aucun caractère de la skill (canari absent, testé dans `skill-install.test.ts`) |
| I4 | Retenue web des envois | ✓ | vérité 4 |
| I5 / M14 | Contenu scellé par le Vault, absent des journaux | ✓ | le journal du refus d'installation (`skill_install` = `refused`) est un enum fermé, sans contenu ; `skill-log-canary` vert |
| I6 | Aucune action automatique à la réception | ✓ | inchangé ; revalidation seulement à l'action humaine d'installer |
| M3 / M13 | Aperçu complet, brut, rien rendu ni exécuté | ✓ | `SkillSource` inchangé ; commande au chargement désormais refusée au dépôt, à la confirmation (`prepareSkill`), à l'aperçu et à l'installation |
| M5 / M6 / M7 / M8 / M9 / M10 / M11 / M12 | Plafonds, noms réservés, empreinte, versions, retrait, analyse sans verdict, avertissement | ✓ | inchangés ; `scanSkill` reste sans verdict (un code de plus alimenté) |

### Artefacts requis

| Artefact | Attendu | Statut | Détails |
| -------- | ------- | ------ | ------- |
| `packages/shared/src/skill.ts` | validateSkill, forme canonique v3, `hasLoadTimeCommand` | ✓ VERIFIED | substantiel (balayage linéaire, NFKC), importé par `core/*`, `pages/*`, `skill-scan.ts` |
| `packages/shared/src/skill-scan.ts`, `line-diff.ts`, `stored-zip.ts` | scan, diff, zip | ✓ VERIFIED | `scanSkill` câblé à `hasLoadTimeCommand` |
| `apps/server/src/core/skill-install.ts` | `installSkill` avec revalidation et résultat `invalid` | ✓ VERIFIED | appelé par `messageInstallPost`, résultat `invalid` traité (`message.tsx` ~l. 1110) |
| `apps/server/src/pages/message.tsx`, `securite.tsx` | page 422 de refus, phrase de retenue exacte | ✓ VERIFIED | routes déjà enregistrées (`app.ts`), aucune nouvelle route |
| Autres artefacts de la phase (migration `0016`, `core/skill*.ts`, `share-skill.ts`, pages skill, `read/skill-text.ts`, `vault/rewrap.ts`) | voir vérification précédente | ✓ VERIFIED | non modifiés depuis `d65a48c` ; tests verts au run complet |

### Liens clés

| De | Vers | Via | Statut |
| -- | ---- | --- | ------ |
| `validateSkill` | dépôt, confirmation, installation, aperçu, liste, archive | `hasLoadTimeCommand` (règle 8) | ✓ WIRED |
| `scanSkill` | aperçu | `hasLoadTimeCommand` | ✓ WIRED |
| `installSkill` `invalid` | page 422 puis `/messages/:id/refuser` | `messageInstallPost` / `skillPreview` → `invalidSkill` | ✓ WIRED |
| `share_skill`, dépôt web, `/confirmer/:id`, installation → `.zip`, retenue, retrait | inchangés | | ✓ WIRED |

### Flux de données (niveau 4)

| Artefact | Variable | Source | Données réelles | Statut |
| -------- | -------- | ------ | --------------- | ------ |
| Page 422 | texte fixe | `SKILL_COPY.invalid` (aucune donnée de la skill par construction) | sans objet | ✓ |
| Aperçu, `/skills/:id`, retenue | texte, nom, `skill_active` | Vault et D1 | oui | ✓ FLOWING |

### Vérifications comportementales ponctuelles

| Comportement | Commande | Résultat | Statut |
| ------------ | -------- | -------- | ------ |
| Toute ligne que les regex de Claude Code extraient est refusée | `skill-model.test.ts` (test de propriété, dans le run complet) | 3 534 tests passés | ✓ PASS |
| Installation d'un texte livré sous l'ancienne règle | `skill-install.test.ts` (`installSkill` → `invalid`, aucune ligne `skill_install`, message toujours `delivered`, POST 422, refus 303) | passé | ✓ PASS |
| Sonde indépendante de `validateSkill` | script hors dépôt (14 formes + texte bénin + ligne de 90 000 blancs) | 13 refus nommés, 1 refus `controle`, bénin accepté, 2 ms | ✓ PASS |
| Retenue à 3 h et 40 jours ; archive lue par outils indépendants ; corpus d'injection ; canari | `skill-hold`, `skill-zip`, `assume-breach`, `skill-log-canary` | verts | ✓ PASS |

### Exécution des sondes

Aucune sonde `probe-*.sh` déclarée par la phase : sans objet.

### Couverture des exigences

| Exigence | Plans | Description | Statut | Preuve |
| -------- | ----- | ----------- | ------ | ------ |
| SKILL-01 | 09-01 à 09-10 | Envoi d'une skill `SKILL.md` à un contact confirmé après confirmation web ; refus nommé ; aperçu destinataire ; `.zip` et guide ; aucun outil n'installe ; version avec diff ; retrait ; retenue tant qu'installée | ✓ SATISFAIT (automatisé) | vérités 1 à 5 ; l'import réel dans claude.ai reste un contrôle porteur |

Aucune exigence orpheline.

### Avancé (nouveau périmètre, sans preuve déterministe)

Aucun. Aucune observation nouvelle ne repose sur une assertion sans test ni commande reproductible.

### Anti-motifs trouvés

| Fichier | Ligne | Motif | Sévérité | Impact |
| ------- | ----- | ----- | -------- | ------ |
| `apps/server/src/pages/skill-envoyer.tsx` | 410 | `await keyringFromEnv(c.env)` sans `catch` dans `skillEnvoyerPost` | ℹ️ Info | Inchangé depuis la vérification précédente ; 500 générique si la clé du Vault manque, échec fermé |
| `apps/server/src/pages/securite.tsx` | 99 | « Elle ne prouve rien » au lieu de « ne garantit rien » (contrainte d'un test existant) | ℹ️ Info | Écart assumé ; l'aperçu, la confirmation et le dépôt portent « ne garantit rien » |
| `apps/server/test/skill-model.test.ts` | ~832 | 4 infos Biome `useTemplate` | ℹ️ Info | Non bloquant, antérieur |
| Skills **déjà installées** sous l'ancienne règle | n/a | Leur liste, leur page et leur archive passent par `validateSkill` et échouent désormais fermé (nom non affiché, page « ne peut pas être affichée », archive refusée) ; elles restent comptées pour la retenue tant que la personne ne les marque pas retirées | ℹ️ Info | Échec fermé, aucune fuite ; aucune donnée de production connue (service en test) ; purge ou message dédié hors périmètre du correctif, consigné dans son SUMMARY |
| Dépendance au comportement du CLI de Claude Code | n/a | La règle est calquée sur deux motifs observés ; un nouveau motif d'exécution au chargement côté Claude demanderait de mettre la règle à jour | ℹ️ Info | Atténué : règle volontairement plus large que les deux motifs, test de propriété qui les rejoue ; à resurveiller lors des évolutions de Claude Code |

**Un écart bloquant** (E3 / T-09-02, jeton de substitution), voir `gaps:`.

### Éléments pour vérification humaine

Les 7 contrôles du frontmatter `human_verification` (tous consignés `OWNER CHECK PENDING` dans `.planning/WINDOWS.md`) : import réel du `.zip` (claude.ai web et Desktop, puis Claude Code), import sur compte Free, question 2.F / 1.G au courriel Anthropic, fidélité de la copie d'un SKILL.md de 20 000 caractères par un vrai Claude, passes lecteur d'écran / clavier / 320 px / zoom / couleurs forcées / deux thèmes (la nouvelle page de refus 422 y est ajoutée), e-mail de retrait dans Gmail et Outlook, ouverture de `/skills/<id>` sur téléphone. Ce sont des contrôles porteur attendus par la phase ; ils ne bloquent pas le code livré mais empêchent `passed`.

### Résumé des écarts

Le correctif `561be4d` comble l'écart d'ancrage de E3 / T-09-02 (commande au chargement acceptée hors début de ligne) et l'inexactitude de `/securite` sur l'expiration d'une demande retenue, sans régression sur `6e67487` : 3 534 tests vitest et 92 tests `node --test` passent, typecheck et Biome propres. Mais un second finding reste ouvert : un jeton de substitution (`$9`, `$ARGUMENTS`) entre la clôture et le `!` est accepté par `validateSkill` (sonde indépendante, tests RED `132521f`). Tant que le correctif en cours n'est pas livré et revérifié, la phase est `gaps_found` ; ensuite resteront les contrôles sur comptes et appareils réels (`human_needed`).

---

_Vérifié : 2026-12-02T22:19:00Z_
_Vérificateur : Claude (gsd-verifier)_
