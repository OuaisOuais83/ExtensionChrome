---
phase: 09-partage-de-skills-tranche-a
verified: 2026-12-02T22:43:00Z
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
  - apps/server/test/log.test.ts
  - apps/server/test/model-text.test.ts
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
covered_digest: "v4:sha256:e4092f6d3cb7c5e72969982723856fdf44b5ecb9901cfbf8891f21298f680758"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 4/5
  gaps_closed:
    - "Commande au chargement masquée par un jeton de substitution (« ```$9!id``` », « ```$ARGUMENTS!\\nid\\n``` », « !$1`id` ») : fermé par bba1a46 (règle stricte jeton + `, ~ ou !), puis par c7bc25e (règle `substitution` : aucun jeton dans une skill partagée)"
    - "Risque résiduel de la passe 2 (« $ARGUMENTS » seul sur une ligne, puis commande, puis « ``` » : l'ouvreur vient de l'appelant) : fermé par c7bc25e"
  gaps_remaining: []
  regressions: []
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
  - test: "Lecteur d'écran (VoiceOver / TalkBack), clavier seul, 320 px, zoom 200 %, mode couleurs forcées, thèmes clair et sombre, sur l'aperçu (/messages/<id> d'une skill), la page installée (/skills/<id>), le dépôt (/skills/envoyer et ses ré-affichages 422/413/409) et la confirmation expéditeur (/confirmer/<id>), ainsi que la page de refus 422 « Cette skill ne peut pas être installée » (WINDOWS.md OWNER CHECK PENDING (5) et ceux de 09-04 à 09-09)"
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
**Vérifié :** 2026-12-02T22:43:00Z (HEAD `94d618d`, arbre propre)
**Statut :** human_needed (les 5 critères du ROADMAP sont vérifiés par le code et les tests ; restent 7 contrôles porteur sur comptes et appareils réels, tous consignés `OWNER CHECK PENDING` dans `.planning/WINDOWS.md`)
**Re-vérification :** Oui, après les passes 2 et 3 du correctif `2026-12-02-skill-bang-fence` (commits `132521f` RED, `bba1a46` GREEN, `1696bf5` docs, `07bed3b` RED, `c7bc25e` GREEN, `94d618d` docs). La vérification précédente (`f3eaf64`, `gaps_found`, 4/5) avait un écart ; il est le seul revérifié en profondeur, les vérités 2 à 5 reçoivent un contrôle de régression (code de production inchangé hors des fichiers listés ci-dessous, run complet vert).

## Revue du diff `git diff f3eaf64 HEAD -- apps/server packages`

10 fichiers, 342 insertions, 117 suppressions ; aucun fichier de production hors `shared` et `read/`.

| Fichier | Changement | Jugement |
| ------- | ---------- | -------- |
| `packages/shared/src/skill.ts` | Passe 2 : `holdsAnyForm(line)` = commande de la passe 1, ou `tokenBesideCommand` (`/\$ARGUMENTS\|\$\d\|\$\{/` et `/[`~!]/` sur la même ligne), ou commande de la passe 1 sur la ligne privée de ses jetons (`SUBSTITUTION_TOKEN`, forme brute et NFKC). Passe 3 : nouvelle règle fermée `substitution` (17e code de `SKILL_RULES`), `hasSubstitutionToken(line)` = `HAS_TOKEN` sur la ligne puis sur sa forme NFKC, étape 9 de `validateSkill` sur tout le fichier (en-tête et corps), après `commande_au_chargement` | Ferme le contournement : les trois cas du second finding sont refusés ; et plus aucune substitution n'est possible dans une skill partagée, donc le cas où l'ouvreur vient de l'appelant (« $ARGUMENTS » seul sur une ligne, puis commande, puis « ``` ») est refusé aussi. Regex sans répétition imbriquée : linéaire |
| `packages/shared/src/skill-scan.ts` | `execution` si `hasLoadTimeCommand(line) \|\| hasSubstitutionToken(line)` | Défense en profondeur de l'aperçu, même fonction partagée |
| `apps/server/src/read/skill-text.ts`, `read/model-text.ts` | Phrases de `commande_au_chargement` élargie et de `substitution` (web et modèle ; la phrase modèle n'a aucun accent grave, convention conservée) | Honnêtes : la règle stricte refuse aussi une ligne sans commande réelle (« Prix $12 ! »), la phrase le dit |
| Tests | `skill-model` (propriété avec X01 de Claude Code 2.1.42 copié, 21 jeux d'arguments, corpus de 13×13×12 et 3 000 chaînes à graine fixe), `skill-scan`, `skill-install`, `skill-tracer`, `skill-core`, `model-text` | Deux tests existants modifiés délibérément (« seize » devient « dix-sept » codes ; « accepte $ARGUMENTS sur une ligne sans `, ~ ou ! » devient « le refuse »). Aucune assertion de sécurité affaiblie : la règle ne s'est que durcie |

Aucune dépendance, aucun `wrangler.jsonc`, aucune migration touchés depuis `f3eaf64`.

## Exécution des contrôles (cette session, un seul run vitest à la fois, arbre propre avant et après)

| Contrôle | Commande | Résultat |
| -------- | -------- | -------- |
| Tests | `pnpm -r --workspace-concurrency=1 run test` | exit 0 : vitest 139 fichiers, **3 558 tests passés**, 0 échec ; `node --test` : 92 passés, 0 échec |
| Types | `pnpm -r run typecheck` | exit 0 (`packages/shared` et `apps/server`) |
| Lint | `pnpm exec biome check .` | exit 0, 297 fichiers, 0 erreur, 4 infos `useTemplate` préexistantes |
| Sonde indépendante, cas qui échouaient | script hors dépôt (scratchpad de session), `validateSkill` sur « Contexte : ```$9!id``` fin », « ```$ARGUMENTS!\nid\n``` », « !$1`id` » | les 3 **refusées** `commande_au_chargement` (ligne 5) |
| Sonde indépendante, « $ARGUMENTS seul puis clôture » | « Relis ceci :\n$ARGUMENTS\nls -la ~\n``` » | refusée `substitution` (ligne 6) ; « $ARGUMENTS » seul, `$ARGUMENTS[0]`, `${CLAUDE_SESSION_ID}`, `${CLAUDE_SKILL_DIR}`, « ＄ARGUMENTS », « $１ », « x $0 », jeton dans la description (en-tête) : tous refusés `substitution` ; « ```!id``` » refusée `commande_au_chargement` ; texte bénin (« Prix 5 $ ok !important ») accepté |
| Fuzz indépendant, non écrit par la phase | 300 000 chaînes à graine fixe (atomes : accents graves, tildes, `!`, `$`, chiffres, `ARGUMENTS`, `{`, `}`, ZWSP, NBSP, pleine chasse, CR, TAB) ; pour chaque skill **acceptée** (155 823), substitution simulée avec argument vide et « x » (`$ARGUMENTS[n]`, `$n`, `$ARGUMENTS`, `${…}`), puis les deux regex d'extraction de Claude Code, plus ces regex sur la forme NFKC du texte brut | **0 contournement** (144 177 refusées) |
| Marqueurs de dette | grep `TBD`, `FIXME`, `XXX` dans `skill.ts`, `skill-scan.ts`, `skill-text.ts`, `model-text.ts` | aucun nouveau (le seul motif, `[U+XXXX]` de `skill-scan.ts`, est un commentaire de format antérieur) |

Smoke local, `wrangler` distant et déploiement : non exécutés, comme demandé.

## Atteinte de l'objectif

### Vérités observables (5 critères du ROADMAP, contrat non négociable)

| # | Vérité | Statut | Preuve |
| - | ------ | ------ | ------ |
| 1 | Léa envoie sa skill depuis Claude (`share_skill`) ou la page `/skills/envoyer`, confirme sur le web le texte exact et l'empreinte avant le départ ; hors format, trop gros, nom réservé, champs de pouvoir ou lignes `!` : refus avec la règle nommée | ✓ VERIFIED | `validateSkill` : champs de pouvoir, `champ_non_standard`, `nom_reserve`, plafond 100 000 octets inchangés ; `commande_au_chargement` partout sur la ligne (NFKC compris) ; jeton de substitution à côté de `, ~ ou ! refusé ; règle `substitution` sur tout le fichier. Cas qui échouaient à `f3eaf64` désormais refusés (sonde indépendante) ; fuzz indépendant sans contournement ; tests `skill-model`, `skill-tracer` (refus de `share_skill` avec la phrase modèle exacte et `skillRule: "substitution"` au journal), `skill-install`, `skill-scan`, `skill-core` verts. Chemins d'envoi inchangés : `share-skill.ts` `holdPolicy: "always"`, `skill-envoyer.tsx`, `confirmerSendPost` re-prépare via `prepareSkill` et compare le SHA-256 |
| 2 | Paul voit sur une page web : expéditeur vérifié, texte brut non rendu avec caractères invisibles marqués, signalements « ne garantit rien », avertissement en français simple ; il installe ou refuse ; aucun outil du connecteur ne peut installer, activer ou accepter | ✓ VERIFIED | Régression : `message.tsx`, `SkillPreviewPage` inchangés depuis `f3eaf64` ; `scanSkill` signale `execution` aussi pour les jetons ; une skill livrée sous une règle plus ancienne échoue fermé (page 422 à texte fixe, bouton « Refuser cette skill », `installSkill` → `invalid`, prouvé pour `$9` et `$ARGUMENTS`) ; `tool-surface`, `assume-breach`, `skill-reads` verts |
| 3 | Après installation, Paul télécharge un `.zip` généré par le serveur et suit un guide d'import qui annonce le nombre réel d'étapes | ✓ VERIFIED | Régression : `pages/skill.tsx` inchangé ; `installSkill` ne scelle qu'un texte qui passe `validateSkill` ; `skill-zip` et `skill-install` verts. L'import réel dans claude.ai reste un contrôle porteur |
| 4 | Tant que Paul a une skill reçue installée et non « retirée de mon Claude », chaque envoi HopBrief de Paul est retenu et confirmé sur le web, prouvé à l'horloge simulée | ✓ VERIFIED | Régression : `core/policy/egress.ts` inchangé ; `skill-hold` (3 h et 40 jours) et `securite` verts |
| 5 | Une nouvelle version arrive comme un nouveau message avec un diff et doit être réinstallée ; Léa peut retirer sa skill, Paul est prévenu avec les étapes, la page dit honnêtement ce que HopBrief ne peut pas retirer | ✓ VERIFIED | Régression : `skill-versions`, `skill-withdraw`, `vault` verts ; phrases d'honnêteté de `envois.tsx` et `skill.tsx` inchangées |

**Score :** 5/5 vérités vérifiées (0 présente mais comportement non vérifié)

### Contraintes I1 à I6 et mesures M1 à M14, E3 et T-09-02

| Réf. | Contrainte | Statut | Preuve |
| ---- | ---------- | ------ | ------ |
| E3 / T-09-02 / M4 | Liste blanche de champs ; commandes au chargement refusées avec leur règle, partout dans le fichier ; aucun refus n'écho du texte | ✓ | Commande en début, milieu ou fin de ligne ; jeton de substitution (brut ou NFKC) interdit dans tout le fichier : l'appelant ne peut plus fabriquer un ouvreur ou une clôture à partir de la skill. Le refus ne renvoie que `rule` et `line` |
| I1 à I6, M1 à M3, M5 à M14 | Contacts confirmés, installation humaine, contenu non fiable, retenue, Vault, aucune action automatique, plafonds, versions, retrait, analyse sans verdict | ✓ | inchangés par les passes 2 et 3 (tests verts au run complet) |

### Artefacts requis et liens clés

| Artefact / lien | Statut | Détails |
| --------------- | ------ | ------- |
| `packages/shared/src/skill.ts` (`validateSkill`, `hasLoadTimeCommand`, `hasSubstitutionToken`, règle `substitution`) | ✓ VERIFIED | substantiel, importé par `core/*`, `pages/*`, `skill-scan.ts`, `read/*` |
| `packages/shared/src/skill-scan.ts`, `apps/server/src/read/skill-text.ts`, `read/model-text.ts` | ✓ VERIFIED | câblés à `hasSubstitutionToken` / `SkillRule` ; l'enum de journal `skillRule` dérive de `SKILL_RULES` (testé par `log.test.ts`) |
| `validateSkill` → dépôt, confirmation, installation, aperçu, liste, archive ; `scanSkill` → aperçu ; `installSkill` `invalid` → page 422 → `/messages/:id/refuser` | ✓ WIRED | inchangés depuis `f3eaf64` |
| Autres artefacts de la phase | ✓ VERIFIED | non modifiés depuis `f3eaf64` |

Flux de données (niveau 4) : sans objet pour les passes 2 et 3 (règle de validation pure) ; page 422 à texte fixe, aucune donnée de la skill.

### Couverture des exigences

| Exigence | Plans | Statut | Preuve |
| -------- | ----- | ------ | ------ |
| SKILL-01 | 09-01 à 09-10 | ✓ SATISFAIT (automatisé) | vérités 1 à 5 ; l'import réel dans claude.ai reste un contrôle porteur |

Aucune exigence orpheline. Aucune sonde `probe-*.sh` déclarée par la phase : sans objet.

### Avancé (nouveau périmètre, sans preuve déterministe)

Aucun.

### Anti-motifs et risques résiduels

| Élément | Sévérité | Impact |
| ------- | -------- | ------ |
| Dépendance au comportement du CLI de Claude Code (CLI 2.1.42 : substitution puis extraction de ```! et !`) | ℹ️ Info | Règle volontairement plus large que les deux motifs et que la substitution ; le test de propriété les rejoue, mon fuzz indépendant aussi. La prémisse n'est pas vérifiable hors ligne contre Claude Code. À resurveiller lors des évolutions de Claude Code |
| Ligne « ARGUMENTS: … » ajoutée par Claude Code à toute skill sans jeton | ℹ️ Info | Une commande fournie par l'appelant s'y exécute quelle que soit la skill : hors du texte de la skill, hors de portée de la validation, consigné dans le SUMMARY du correctif |
| La règle est plus stricte qu'une détection fine | ℹ️ Info | « $1 » ou « $ARGUMENTS » légitimes (« Copie $1 », « Prix $12 ! ») sont refusés ; choix produit assumé (sécurité d'abord, tranche A), la phrase de refus le dit |
| Skills déjà installées sous une règle plus ancienne | ℹ️ Info | Échec fermé, aucune fuite ; aucune donnée de production connue |
| `skill-envoyer.tsx:410` `keyringFromEnv` sans `catch` ; « Elle ne prouve rien » dans `securite.tsx:99` ; 4 infos Biome | ℹ️ Info | Inchangés et antérieurs, non bloquants |

Aucun écart bloquant.

### Éléments pour vérification humaine

Les 7 contrôles du frontmatter `human_verification` (tous `OWNER CHECK PENDING` dans `.planning/WINDOWS.md`) : import réel du `.zip` (claude.ai web et Desktop, puis Claude Code), import sur compte Free, question 2.F / 1.G au courriel Anthropic, fidélité de la copie d'un SKILL.md de 20 000 caractères par un vrai Claude, passes lecteur d'écran / clavier / 320 px / zoom / couleurs forcées / deux thèmes (page de refus 422 comprise), e-mail de retrait dans Gmail et Outlook, ouverture de `/skills/<id>` sur téléphone. Ce sont des contrôles porteur attendus par la phase ; ils ne bloquent pas le code livré mais empêchent `passed`.

### Résumé

Le second finding (jeton de substitution entre la clôture et le `!`) est fermé et, au-delà, la classe entière l'est : plus aucun jeton de substitution n'est accepté dans une skill partagée. Les trois cas du finding, le cas « $ARGUMENTS seul puis clôture » et les formes NFKC sont refusés ; 3 558 tests vitest et 92 tests `node --test` passent, typecheck et Biome sont propres, et un fuzz indépendant de 300 000 chaînes ne trouve aucun contournement. Les 5 critères du ROADMAP sont vérifiés. Restent les 7 contrôles sur comptes et appareils réels : statut `human_needed`.

---

_Vérifié : 2026-12-02T22:43:00Z_
_Vérificateur : Claude (gsd-verifier)_
