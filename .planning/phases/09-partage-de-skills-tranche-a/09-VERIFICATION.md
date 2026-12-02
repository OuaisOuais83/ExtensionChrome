---
phase: 09-partage-de-skills-tranche-a
verified: 2026-12-02T23:13:00Z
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
covered_digest: "v4:sha256:d13bca7f84ea1c080d62cae47eb0a4b1ca8ef6099f64343eae11c6af023f2eb6"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 4/5
  gaps_closed:
    - "Coupure de l'en-tête par Claude Code (« description: Relecture de projet---@~/.netrc », « description: Relit ---@~/.netrc », « metadata: source: a---@~/.ssh/id_rsa », et la même classe en bloc, entre guillemets, clé de metadata, licence, CRLF, BOM) : fermé par a5a6b0e (« --- » interdit sur toute ligne d'en-tête, brute ou NFKC, règle `entete_non_supporte` ; règles de commande, de substitution et de mention rejouées sur la vue de Claude Code ; `execution` signalé par `scanSkill`). RED `855a7e1`, GREEN `a5a6b0e`, docs `3bd0c51`"
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Import réel du .zip d'une skill installée dans claude.ai web et Desktop, puis dans Claude Code ; import sur un compte Free"
    expected: "La skill apparaît, s'invoque, et le guide annonce le nombre réel d'étapes"
    why_human: "Interface tierce, comportement de l'application Claude : non vérifiable par le code"
  - test: "Dans Claude Code, invoquer une skill de test dont la description et la metadata portent « x---@~/.netrc » (refusée au dépôt : à poser à la main dans ~/.claude/skills) et une skill saine"
    expected: "Aucun fichier n'est lu à l'invocation de la skill saine ; le comportement de la skill de test confirme ou non la lecture décrite (confirme que le refus au dépôt protège de quelque chose de réel, et que la copie de `bj` correspond à la version installée de Claude Code)"
    why_human: "Les extracteurs et `bj` sont des copies de Claude Code 2.1.42 lues dans son code, pas observées en exécution ; la version installée chez le destinataire peut différer"
  - test: "Question 2.F / 1.G au courriel mcp-review@anthropic.com (listing annuaire, limites de skills sur compte Free)"
    expected: "Réponse d'Anthropic"
    why_human: "Information externe"
  - test: "Fidélité de la copie d'un SKILL.md de 20 000 caractères par un vrai Claude (empreinte SHA-256 comparée)"
    expected: "L'empreinte du texte copié est égale à celle affichée par HopBrief"
    why_human: "Comportement d'un modèle"
  - test: "Lecteur d'écran, clavier seul, 320 px, zoom 200 %, couleurs forcées, deux thèmes, y compris la page de refus 422"
    expected: "Parcours complet utilisable, refus lisible avec la règle nommée"
    why_human: "Rendu visuel et accessibilité"
  - test: "E-mail de retrait dans Gmail et Outlook"
    expected: "Rendu lisible, étapes présentes"
    why_human: "Rendu des clients de messagerie"
  - test: "Ouverture de /skills/<id> sur iOS et Android"
    expected: "Page lisible, boutons utilisables"
    why_human: "Rendu mobile réel"
---

# Phase 9 : Partage de skills, tranche A. Rapport de vérification

**Objectif de la phase :** En tant qu'utilisateur, je veux envoyer une skill d'un seul fichier à un collègue et qu'il l'installe en connaissance de cause, sans qu'une skill reçue puisse jamais faire partir quoi que ce soit en silence.
**Vérifié :** 2026-12-02T23:13:00Z (HEAD `3bd0c51`, arbre de travail propre avant et après tous les contrôles)
**Statut :** human_needed (5 critères sur 5 vérifiés dans le code ; 7 contrôles porteur restent à faire, voir plus bas)
**Re-vérification :** Oui, après la passe 5 du correctif `2026-12-02-skill-bang-fence` (commits `855a7e1` RED, `a5a6b0e` GREEN, `3bd0c51` docs). La vérification précédente (`2175602`, `gaps_found`, 4/5) avait trouvé le contournement par coupure d'en-tête. La vérité 1 reçoit un contrôle complet, les vérités 2 à 5 un contrôle de régression.

## Revue du diff `git diff 2175602 HEAD -- apps/server packages`

4 fichiers, 159 insertions, 9 suppressions. Production : 3 fichiers.

| Fichier | Changement | Jugement |
| ------- | ---------- | -------- |
| `packages/shared/src/skill.ts` | (a) `holdsHeaderCut(line)` : toute ligne d'en-tête contenant « --- » (brute ou NFKC) est refusée `entete_non_supporte`, avec les tabulations et commentaires, dans la boucle d'en-tête (valeur simple, guillemets, bloc, clé et valeur de metadata, licence, compatibilité). (b) `claudeCodeContentStart` / `claudeCodeView` / `claudeCodeViewRefusal` : équivalent linéaire de `bj` (`/^---\s*\n([\s\S]*?)---\s*\n?/`) plus le préfixe « Base directory », et rejeu de `commande_au_chargement`, `substitution`, `mention` sur chaque ligne de cette vue (étape 11 de `validateSkill`, filet qui échoue fermé). (c) `MENTION = /(?:^\|\s\|---)@\S/u`. Aucune règle ajoutée (18 codes) | Ferme la classe par construction (le « --- » du fichier est le seul que `bj` peut voir) **et** par un filet indépendant (la vue réelle est revalidée). Linéaire |
| `packages/shared/src/skill-scan.ts` | `execution` aussi sur les lignes signalées par `claudeCodeViewFlaggedLines(text)` | L'aperçu de Paul prévient pour une skill déjà livrée sous une règle plus ancienne, y compris sans passer par `validateSkill` |
| `packages/shared/src/index.ts` | export de `claudeCodeView`, `claudeCodeViewRefusal`, type `ClaudeCodeView` | Surface publique, sans effet de sécurité |
| `apps/server/test/skill-model.test.ts` | Reformatage Biome du RED (aucun changement d'assertion) | Neutre |

Aucune dépendance, aucun `wrangler.jsonc`, aucune migration, aucun fichier de `apps/server/src` touché depuis `2175602`.

## État de l'arbre

`git status` vide avant le lancement des tests, après les tests, après le typecheck et après Biome ; HEAD constant (`3bd0c51`). Tous les contrôles ont donc été faits directement dans le dépôt, sans extraction `git archive`. Les sondes ont tourné hors dépôt (scratchpad de session), sans modifier de source.

## Exécution des contrôles

| Contrôle | Commande | Résultat |
| -------- | -------- | -------- |
| Tests | `pnpm -r --workspace-concurrency=1 run test` | exit 0 : vitest 139 fichiers, **3 594 tests passés** (3 577 avant : +17 tests de la passe 5), 0 échec ; `node --test` : 92 passés, 0 échec. Un message `workerd … read end of pipe was aborted` apparaît au démarrage de vitest ; il n'a aucune conséquence sur le résultat (exit 0, 0 échec), déjà vu aux passes précédentes |
| Types | `pnpm -r run typecheck` | exit 0 (`packages/shared`, `apps/server`) |
| Lint | `pnpm exec biome check .` | exit 0, 297 fichiers, 0 erreur, 4 infos préexistantes (`useTemplate`, `noUselessStringRaw`) |
| Sonde indépendante, cas qui échouaient (`validateSkill`) | script hors dépôt (`p5probe.mts`), copie de `bj` et extracteurs `ZgY`, `fgY`, `VgY` sur la vue | « description: Relecture de projet---@~/.netrc », « description: Relit ---@~/.netrc », metadata « source: a---@~/.ssh/id_rsa » : **refusés `entete_non_supporte`** (lignes 3, 3, 5). Variantes : description en bloc, entre guillemets simples et doubles, clé de metadata, licence, `----`, `－－－` pleine chasse, CRLF, BOM, ajout de commande (« a---!`cat ~/.netrc` ») ou de jeton (« a---$ARGUMENTS ») : tous refusés `entete_non_supporte`. Aucun « BYPASS » sur les 24 cas |
| Sonde indépendante, corps | idem | « foo ---@~/.netrc », « @~/.netrc » en première ligne, « --- » puis « @~/.netrc », « @ » collé à la fermeture, fermeture ou ouverture suivie d'une espace : refusés (`mention`, `entete_absent`). Acceptés comme attendu : « Relit un projet », « ecrire a paul@exemple.fr », « a - b -- c », tirets typographiques U+2010 (aucune extraction par `bj`, donc aucune coupure) |
| `scanSkill` sur des textes déjà livrés | script hors dépôt (`p5scan.mts`) | « x---@~/.netrc », « Relit ---@~/.netrc », metadata « a---@~/.ssh/id_rsa » : `execution` signalé aux lignes 3, 3, 5. Texte sain : aucun signalement. Le test `skill-install` « refuses to install a seeded skill whose description holds x---@~/.netrc » passe |
| Équivalence avec `bj` | 500 000 chaînes à graine fixe (blancs Unicode, NBSP, U+2028, BOM, CR, `---` à tout endroit), `claudeCodeView(s).text` contre `"Base directory…" + bj(s)` | **0 divergence** |
| Fuzz indépendant, en-tête | 400 000 + 400 000 + 600 000 textes (valeur simple, guillemets, bloc, metadata clé et valeur, licence, compatibilité, corps), forme brute et NFKC de la vue de `bj`, extracteurs de mention, de commande et de substitution de Claude Code | 31 662, 34 720 et 312 826 textes acceptés, **0 contournement** ; aucun texte accepté n'a de « --- » sur une ligne d'en-tête |
| Corpus précédent (passes 3 et 4) | `fuzz.mts` (commandes, jetons, 300 000 chaînes), sondes `mention` | 155 823 acceptés, **0 contournement** ; les cas « voir @~/.netrc », « @\"~/x y.json\" », « @srv:uri », agents, ＠, ﹫, tabulation, NBSP, U+2028 restent refusés par les tests (verts) |
| Coût | 100 000 retours à la ligne après « --- » ; blancs ; corps de tirets | 50 ms, 23 ms, 2 ms : linéaire, pas de retour arrière quadratique |
| Marqueurs de dette | grep `TBD`, `FIXME`, `XXX` dans `skill.ts`, `skill-scan.ts`, `index.ts` | un seul « XXXX » dans un commentaire de `skill-scan.ts` (« [U+XXXX] »), préexistant, sans rapport avec une dette |

Smoke local, `wrangler` distant et déploiement : non exécutés, comme demandé.

## Atteinte de l'objectif

### Vérités observables (5 critères du ROADMAP, contrat non négociable)

| # | Vérité | Statut | Preuve |
| - | ------ | ------ | ------ |
| 1 | Léa envoie sa skill depuis Claude (`share_skill`) ou la page `/skills/envoyer`, confirme sur le web le texte exact et l'empreinte avant le départ ; hors format, trop gros, nom réservé, champs de pouvoir ou lignes `!` : refus avec la règle nommée ; aucune skill reçue ne peut faire partir quoi que ce soit en silence | ✓ VERIFIED | Les trois cas du constat précédent sont refusés `entete_non_supporte` avec leur ligne ; toutes les variantes de la classe aussi (sonde et 1,3 million de textes de fuzz, 0 contournement) ; la vue de `bj` est revalidée en filet. Champs de pouvoir, `champ_non_standard`, `nom_reserve`, plafond, `commande_au_chargement`, `substitution`, `mention` : inchangés et verts. Le refus ne renvoie que `rule` et `line` |
| 2 | Paul voit sur une page web : expéditeur vérifié, texte brut non rendu avec caractères invisibles marqués, signalements « ne garantit rien », avertissement en français simple ; il installe ou refuse ; aucun outil du connecteur ne peut installer, activer ou accepter | ✓ VERIFIED | Régression : `message.tsx`, `SkillPreviewPage`, `installSkill` inchangés ; une skill livrée sous une règle plus ancienne échoue fermé (page 422, bouton « Refuser cette skill ») et l'aperçu signale `execution` (nouveau, prouvé par la sonde `scanSkill`) ; `tool-surface`, `assume-breach`, `skill-reads` verts |
| 3 | Après installation, Paul télécharge un `.zip` généré par le serveur et suit un guide d'import qui annonce le nombre réel d'étapes | ✓ VERIFIED | Régression : `pages/skill.tsx` inchangé ; `skill-zip` (vitest et `node --test`, `unzip -t`, `python3 -m zipfile`) vert. L'import réel reste un contrôle porteur |
| 4 | Tant que Paul a une skill reçue installée et non « retirée de mon Claude », chaque envoi HopBrief de Paul est retenu et confirmé sur le web, prouvé à l'horloge simulée | ✓ VERIFIED | Régression : `core/policy/egress.ts` inchangé ; `skill-hold`, `securite` verts |
| 5 | Une nouvelle version arrive comme un nouveau message avec un diff et doit être réinstallée ; Léa peut retirer sa skill, Paul est prévenu avec les étapes, la page dit honnêtement ce que HopBrief ne peut pas retirer | ✓ VERIFIED | Régression : `skill-versions`, `skill-withdraw`, `vault` verts |

**Score :** 5/5 vérités vérifiées (0 présente mais comportement non vérifié)

### Contraintes I1 à I6 et mesures M1 à M14, E3 et T-09-02

| Réf. | Contrainte | Statut | Preuve |
| ---- | ---------- | ------ | ------ |
| E3 / T-09-02 / M4 | Liste blanche de champs ; commandes, jetons et mentions au chargement refusés avec leur règle ; aucun refus n'écho du texte | ✓ | Les trois familles sont refusées dans le corps, dans l'en-tête et dans la vue de Claude Code ; le refus ne renvoie que `rule` et `line` |
| I1 à I6, M1 à M3, M5 à M14 | Contacts confirmés, installation humaine, contenu non fiable, retenue, Vault, aucune action automatique, plafonds, versions, retrait, analyse sans verdict | ✓ | inchangés par la passe 5 (tests verts au run complet) |

### Artefacts requis et liens clés

| Artefact / lien | Statut | Détails |
| --------------- | ------ | ------- |
| `packages/shared/src/skill.ts` (`validateSkill`, `holdsHeaderCut`, `claudeCodeView*`, règle `mention`) | ✓ VERIFIED | substantiel, linéaire, câblé : étape 11 de `validateSkill`, `skill-scan.ts`, export `index.ts` |
| `packages/shared/src/skill-scan.ts` (`claudeCodeViewFlaggedLines`) | ✓ WIRED | `execution` sur les lignes de la vue ; `read/skill-text.ts` et `read/model-text.ts` inchangés, phrases toujours justes (`entete_non_supporte` couvre le cas) |
| `validateSkill` → dépôt, confirmation, installation, aperçu, liste, archive ; `installSkill` `invalid` → page 422 | ✓ WIRED | inchangés ; `skill-install.ts` revalide `opened.canonical` |
| Autres artefacts de la phase | ✓ VERIFIED | non modifiés depuis `2175602` |

Flux de données (niveau 4) : sans objet (règle de validation pure ; page 422 à texte fixe).

### Couverture des exigences

| Exigence | Plans | Statut | Preuve |
| -------- | ----- | ------ | ------ |
| SKILL-01 | 09-01 à 09-10 | ✓ SATISFAIT dans le code, contrôles porteur en attente | vérités 1 à 5 vérifiées ; l'invariant « aucune action silencieuse » tient pour la classe « coupure d'en-tête » |

Aucune exigence orpheline. Aucune sonde `probe-*.sh` déclarée par la phase : sans objet.

### Avancé (nouveau périmètre, sans preuve déterministe)

Aucun.

### Anti-motifs et risques résiduels

| Élément | Sévérité | Impact |
| ------- | -------- | ------ |
| Ligne « ARGUMENTS: … » ajoutée par Claude Code | ℹ️ Info | Une mention ou commande fournie par l'appelant s'y exécute quelle que soit la skill : hors du texte de la skill, hors de portée de la validation (consigné au SUMMARY du correctif) |
| Règle plus stricte qu'une détection fine | ℹ️ Info | « @marque » précédé d'une espace, ou un « --- » dans une valeur d'en-tête, est refusé ; choix assumé |
| Dépendance au comportement de Claude Code 2.1.42 | ℹ️ Info, à surveiller | Les extracteurs et `bj` sont des copies du code lu, pas observées à l'exécution. Trois passes consécutives (3, 4, 5) ont été déclenchées par une lecture de ce code : la classe est maintenant fermée par construction pour la coupure d'en-tête et par un filet (rejeu sur la vue), mais toute nouvelle syntaxe d'attachement ou de découpe dans une version future de Claude Code demandera une passe de plus. Le contrôle humain n° 2 ci-dessous porte précisément sur cet écart |
| ZWSP avant un `@` accepté | ℹ️ Info | Non extrait par Claude Code (`\s` de JavaScript) ; invisible mais marqué par l'aperçu |
| `skill-envoyer.tsx` `keyringFromEnv` sans `catch` ; « Elle ne prouve rien » dans `securite.tsx` ; 4 infos Biome | ℹ️ Info | Inchangés et antérieurs, non bloquants |

Aucun bloquant.

### Éléments pour vérification humaine

Les 7 contrôles suivants sont en attente (`OWNER CHECK PENDING` dans `.planning/WINDOWS.md`). Ils portent sur des systèmes tiers ou du rendu, que le code ne peut pas prouver, et ils font passer le statut à `human_needed` :

1. Import réel du `.zip` dans claude.ai web et Desktop puis Claude Code ; import sur compte Free. Attendu : la skill apparaît, s'invoque, le guide annonce le nombre réel d'étapes.
2. Dans Claude Code, invoquer une skill de test portant « x---@~/.netrc » (refusée au dépôt : à poser à la main) et une skill saine. Attendu : aucune lecture de fichier pour la saine ; confirme que le refus protège de quelque chose de réel et que la copie de `bj` correspond à la version installée.
3. Question 2.F / 1.G au courriel mcp-review@anthropic.com.
4. Fidélité de la copie d'un SKILL.md de 20 000 caractères par un vrai Claude (empreinte SHA-256 comparée).
5. Lecteur d'écran, clavier, 320 px, zoom 200 %, couleurs forcées, deux thèmes (page de refus 422 comprise).
6. E-mail de retrait dans Gmail et Outlook.
7. Ouverture de `/skills/<id>` sur iOS et Android.

### Résumé

La passe 5 ferme le contournement. Les trois cas du constat précédent (« description: Relecture de projet---@~/.netrc », « description: Relit ---@~/.netrc », metadata « a---@~/.ssh/id_rsa ») sont refusés `entete_non_supporte` avec leur ligne ; la même classe en bloc, entre guillemets, en clé de metadata, en licence, en CRLF ou avec BOM l'est aussi. La coupure de HopBrief et celle de Claude Code sont alignées (le « --- » est interdit sur toute ligne d'en-tête) et, en filet, la vue réelle de Claude Code est revalidée. L'équivalence de `claudeCodeView` avec la regex `bj` tient sur 500 000 chaînes, un fuzz indépendant de 1,3 million de textes ne trouve aucun contournement, `scanSkill` signale `execution` pour les skills déjà livrées, le coût reste linéaire, et les 3 594 tests, les types et Biome sont verts sur un arbre propre. Reste le risque structurel de dépendre de la lecture du code de Claude Code 2.1.42 : le contrôle humain n° 2 et les 6 autres, déjà en attente, décident de la clôture de la phase.

---

_Vérifié : 2026-12-02T23:13:00Z_
_Vérificateur : Claude (gsd-verifier)_
