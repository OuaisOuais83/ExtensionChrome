---
phase: 09-partage-de-skills-tranche-a
verified: 2026-12-02T23:02:00Z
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
covered_digest: "v4:sha256:13c2253f88bf9b4d91f75112b1830cb22db9fafacfe707b7d0902863b9e2413a"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 5/5
  gaps_closed:
    - "Mentions @ (« voir @~/.netrc », « @\"~/x y.json\" », « @srv:uri », « @agent-foo », « @/etc/passwd », ＠ et ﹫ par NFKC, après tabulation, espace insécable, U+2028, dans la description, un bloc ou la metadata) : fermé par 3c56d13 (règle `mention`, 18e code de `SKILL_RULES`)"
  gaps_remaining:
    - "Coupure de l'en-tête par Claude Code : « description: x---@~/.netrc » est encore acceptée à HEAD (voir gaps)"
  regressions:
    - "Vérité 1 (« hors format ... lignes `!` : refus avec la règle nommée ») : VERIFIED à 77029f4, FAILED à HEAD pour la classe « --- collé à un @ dans une valeur d'en-tête », révélée par la revue indépendante de la passe 4"
gaps:
  - truth: "Léa envoie sa skill ... ; hors format, ... : refus avec la règle nommée ; et, objectif de la phase, aucune skill reçue ne peut faire partir quoi que ce soit en silence"
    status: failed
    reason: "La règle `mention` (/(^|\\s)@\\S/u) suppose que le texte vu par Claude Code est le texte du fichier. Or Claude Code 2.1.42 (cli.js, `bj`: /^---\\s*\\n([\\s\\S]*?)---\\s*\\n?/) ferme l'en-tête au premier « --- » rencontré, même au milieu d'une ligne : tout ce qui suit ce « --- » devient le contenu, donc le début d'une ligne vue par le moteur d'extraction. Un « @ » collé au « --- » (« description: x---@~/.netrc ») n'est précédé d'aucun blanc dans le fichier (accepté par `validateSkill` et non signalé `execution` par `scanSkill`), mais l'est (« \\n ») dans la vue de Claude Code : les extracteurs ZgY copiés lisent alors ~/.netrc à l'invocation, sans demande, comme dans le constat de la passe 4. Sonde indépendante à HEAD : 3 entrées sur 3 acceptées par `validateSkill` (« description: Relecture de projet---@~/.netrc », « description: Relit ---@~/.netrc », « metadata: source: a---@~/.ssh/id_rsa »), extraction « \\n@~/.netrc » / « \\n@~/.ssh/id_rsa » sur la vue de `bj`. Les commandes (`!`, ```!) et les jetons ($) ne sont pas touchés : leurs règles portent sur la ligne entière, sans condition de frontière"
    artifacts:
      - path: "packages/shared/src/skill.ts"
        issue: "`MENTION` exige un blanc ou le début de ligne devant « @ » sur la ligne du fichier ; aucune règle n'interdit « --- » dans une ligne d'en-tête ni ne valide la vue obtenue après la coupure de `bj`"
      - path: "packages/shared/src/skill-scan.ts"
        issue: "`hasMention(line)` ne signale pas `execution` pour « x---@~/.netrc » : l'aperçu de Paul ne prévient pas"
    missing:
      - "Refuser « --- » sur toute ligne d'en-tête (valeur simple, guillemets, bloc, clé ou valeur de metadata, NFKC) avec la règle `entete_non_supporte`, et/ou valider les règles de commande, de substitution et de mention sur la vue de `bj`"
      - "Faire signaler `execution` par `scanSkill` pour ce cas, faire refuser `installSkill` pour une skill déjà livrée (« description: x---@~/.netrc »)"
      - "Passer au vert les tests RED de 855a7e1 (« coupure de l'en-tête par Claude Code »), écrits par la passe 5 en cours"
---

# Phase 9 : Partage de skills, tranche A. Rapport de vérification

**Objectif de la phase :** En tant qu'utilisateur, je veux envoyer une skill d'un seul fichier à un collègue et qu'il l'installe en connaissance de cause, sans qu'une skill reçue puisse jamais faire partir quoi que ce soit en silence.
**Vérifié :** 2026-12-02T23:02:00Z (HEAD `855a7e1`, code de production identique à `b23c3ff` ; voir « État de l'arbre »)
**Statut :** gaps_found (4 critères sur 5 vérifiés ; la règle `mention` de la passe 4 se contourne par la coupure d'en-tête de Claude Code)
**Re-vérification :** Oui, après la passe 4 du correctif `2026-12-02-skill-bang-fence` (commits `c6f1734` RED, `3c56d13` GREEN, `b23c3ff` docs). La vérification précédente (`77029f4`, `human_needed`, 5/5) n'avait pas ce risque en vue : il est apparu après elle. La vérité 1 reçoit un contrôle complet, les vérités 2 à 5 un contrôle de régression.

## Revue du diff `git diff 77029f4 HEAD -- apps/server packages`

11 fichiers, 881 insertions, 11 suppressions à HEAD (dont 438 insertions de tests ajoutées par `855a7e1`, le RED de la passe 5). Production : 4 fichiers seulement, ceux de `b23c3ff`.

| Fichier | Changement | Jugement |
| ------- | ---------- | -------- |
| `packages/shared/src/skill.ts` | `mention` ajouté en dernier à `SKILL_RULES` (18e code) ; `MENTION = /(?:^|\s)@\S/u`, `hasMention(line)` sur la ligne brute puis sur sa forme NFKC ; étape 10 de `validateSkill` sur tout le fichier (en-tête compris), après `commande_au_chargement` et `substitution` | Ferme la classe « @ au début de ligne ou après un blanc » : plus large que les extracteurs de Claude Code (qui exigent aussi une frontière de mot). Regex sans répétition : linéaire. **Ne tient pas compte de la coupure d'en-tête de `bj`** |
| `packages/shared/src/skill-scan.ts` | `execution` aussi pour `hasMention(line)` | Défense en profondeur de l'aperçu, même fonction partagée. Même angle mort |
| `apps/server/src/read/skill-text.ts`, `read/model-text.ts` | Phrase web (« mention @ ») et phrase modèle (« mention par arobase », sans symbole de syntaxe) | Honnêtes : la règle dit qu'elle refuse aussi un pseudonyme précédé d'une espace |
| Tests (passe 4) | `skill-model` (extracteurs `ZgY`, `fgY`, `VgY` copiés, propriété non vide, corpus 13×5×12 + 3 000 chaînes à graine), `skill-scan`, `skill-install`, `skill-tracer`, `skill-deposit`, `model-text`, `skill-core` | Deux tests existants durcis délibérément (17 devient 18, puis 19 codes avec `pas_skill_md`). Aucune assertion de sécurité affaiblie |
| Tests (passe 5, `855a7e1`) | RED : copie de `bj`, `---` interdit sur les lignes d'en-tête, propriétés rejouées sur la vue de `bj` | Confirme indépendamment l'écart ci-dessous ; pas encore de GREEN commité |

Aucune dépendance, aucun `wrangler.jsonc`, aucune migration touchés depuis `77029f4`.

## État de l'arbre

Pendant cette vérification, un autre agent (passe 5 du correctif) a commité `855a7e1` (tests RED) puis modifié `packages/shared/src/{index,skill,skill-scan}.ts` dans l'arbre de travail, non commités. Je n'y ai pas touché. L'arbre n'étant jamais propre durablement, les contrôles de types, de lint et l'empreinte ont été faits sur `git archive HEAD` extrait hors du dépôt (scratchpad de session, `node_modules` liés) ; le run de tests a été lancé à `b23c3ff` avec un arbre propre (vérifié avant le lancement). Le verdict porte sur le code de production commité à HEAD, qui est celui de `b23c3ff`.

## Exécution des contrôles

| Contrôle | Commande | Résultat |
| -------- | -------- | -------- |
| Tests | `pnpm -r --workspace-concurrency=1 run test` (arbre propre au lancement, `b23c3ff`) | exit 0 : vitest 139 fichiers, **3 577 tests passés**, 0 échec ; `node --test` : 92 passés, 0 échec |
| Types | `pnpm -r run typecheck` sur `git archive HEAD` | exit 0 (`packages/shared`, `apps/server`). Sur l'arbre vivant au même moment : échec de `apps/server`, uniquement à cause du brouillon de tests de la passe 5 d'un autre agent (noms `claudeCodeView` non encore définis), hors HEAD |
| Lint | `pnpm exec biome check .` sur `git archive HEAD` | exit 0, 297 fichiers, 0 erreur, 4 infos `useTemplate`/`noUselessStringRaw` préexistantes. Sur l'arbre vivant : 1 erreur de format dans le même brouillon, hors HEAD |
| Tests RED de la passe 5 | `vitest run test/skill-install.test.ts -t "x---@"` | **non concluant** : un premier lancement a échoué (attendu pour un RED), un second, après que l'autre agent a modifié `packages/shared`, a réussi ; `@relay/shared` se résout vers l'arbre vivant, impossible d'isoler HEAD. Le contournement est établi par la sonde ci-dessous, lancée quand `packages/` et `apps/server/src` étaient propres (`git status` vide) |
| Sonde indépendante, cas demandés | script hors dépôt, `validateSkill` | « voir @~/.netrc », « @"~/x y.json" », « @srv:uri », « @/etc/passwd » en début de ligne, « @agent-foo », tabulation, espace insécable, `＠`, `﹫`, U+2028, CRLF, `- @x`, `> @x`, description (ligne 3), description en bloc (ligne 4), valeur de metadata (ligne 5) : tous **refusés `mention`** ; `scanSkill` signale `execution` sur « voir @~/.netrc » et rien sur « écrire à paul@exemple.fr » |
| Sonde indépendante, acceptés attendus | idem | « écrire à paul@exemple.fr », « a@b.fr et c.d@e.com », « Le signe @ seul », « fin @ », « (@x) », « «@x» », « a@@b », « config:@x », « "@x" », « [@x] », « x/@y », « `@x` » : **acceptés** (aucun n'est extrait par les regex de Claude Code) ; « a<ZWSP>@x » accepté (U+200B n'est pas `\s` en JavaScript, donc non extrait ; marqué par l'aperçu) |
| Fuzz indépendant, non écrit par la phase | 300 000 chaînes à graine fixe sur 23 atomes (`@`, `＠`, `﹫`, blancs, NBSP, U+202F, U+3000, ZWSP, U+2028, BOM, CRLF…) dans le corps ; pour chaque skill acceptée (248 855), recherche de `(^\|\s)@\S` sur le texte brut et sur sa forme NFKC | **0 contournement** dans le corps |
| Sonde indépendante, coupure d'en-tête | `validateSkill` + copie de `bj` + extracteurs `ZgY` (copiés du test de phase) sur « description: Relecture de projet---@~/.netrc », « description: Relit ---@~/.netrc », « metadata:\n  source: a---@~/.ssh/id_rsa » | **3 acceptées sur 3** par `validateSkill` ; extraction `"\n@~/.netrc"` et `"\n@~/.ssh/id_rsa"` sur la vue de Claude Code : **contournement** |
| Marqueurs de dette | grep `TBD`, `FIXME`, `XXX` dans `skill.ts`, `skill-scan.ts`, `skill-text.ts`, `model-text.ts` | aucun nouveau |

Smoke local, `wrangler` distant et déploiement : non exécutés, comme demandé.

## Atteinte de l'objectif

### Vérités observables (5 critères du ROADMAP, contrat non négociable)

| # | Vérité | Statut | Preuve |
| - | ------ | ------ | ------ |
| 1 | Léa envoie sa skill depuis Claude (`share_skill`) ou la page `/skills/envoyer`, confirme sur le web le texte exact et l'empreinte avant le départ ; hors format, trop gros, nom réservé, champs de pouvoir ou lignes `!` : refus avec la règle nommée | ✗ FAILED | Régression par rapport à `77029f4`. Tout ce qui est listé reste refusé (champs de pouvoir, `champ_non_standard`, `nom_reserve`, plafond, `commande_au_chargement`, `substitution`, et désormais `mention` dans le corps ; sonde et fuzz indépendants). Mais une skill dont la description contient « x---@~/.netrc » est acceptée, confirmée puis livrée, et fait lire `~/.netrc` à l'invocation dans Claude Code (voir `gaps`) : l'objectif « sans qu'une skill reçue puisse jamais faire partir quoi que ce soit en silence » n'est pas atteint pour cette classe |
| 2 | Paul voit sur une page web : expéditeur vérifié, texte brut non rendu avec caractères invisibles marqués, signalements « ne garantit rien », avertissement en français simple ; il installe ou refuse ; aucun outil du connecteur ne peut installer, activer ou accepter | ✓ VERIFIED | Régression : `message.tsx`, `SkillPreviewPage`, `installSkill` inchangés ; une skill livrée sous une règle plus ancienne échoue fermé (page 422, bouton « Refuser cette skill », prouvé pour « @~/.netrc » par `skill-install`) ; `tool-surface`, `assume-breach`, `skill-reads` verts. Réserve : pour le cas du gap, l'aperçu montre le texte mais ne signale pas `execution` |
| 3 | Après installation, Paul télécharge un `.zip` généré par le serveur et suit un guide d'import qui annonce le nombre réel d'étapes | ✓ VERIFIED | Régression : `pages/skill.tsx` inchangé ; `skill-zip`, `skill-install` verts. L'import réel reste un contrôle porteur |
| 4 | Tant que Paul a une skill reçue installée et non « retirée de mon Claude », chaque envoi HopBrief de Paul est retenu et confirmé sur le web, prouvé à l'horloge simulée | ✓ VERIFIED | Régression : `core/policy/egress.ts` inchangé ; `skill-hold`, `securite` verts |
| 5 | Une nouvelle version arrive comme un nouveau message avec un diff et doit être réinstallée ; Léa peut retirer sa skill, Paul est prévenu avec les étapes, la page dit honnêtement ce que HopBrief ne peut pas retirer | ✓ VERIFIED | Régression : `skill-versions`, `skill-withdraw`, `vault` verts |

**Score :** 4/5 vérités vérifiées (0 présente mais comportement non vérifié)

### Contraintes I1 à I6 et mesures M1 à M14, E3 et T-09-02

| Réf. | Contrainte | Statut | Preuve |
| ---- | ---------- | ------ | ------ |
| E3 / T-09-02 / M4 | Liste blanche de champs ; commandes au chargement refusées avec leur règle ; aucun refus n'écho du texte | ✗ pour les mentions | Commandes et jetons : refusés partout, y compris dans une valeur d'en-tête coupée par `---` (les règles n'exigent aucune frontière). Mentions : refusées dans le corps et dans l'en-tête tant que l'`@` est précédé d'un blanc dans le fichier ; **acceptées si l'`@` suit directement un `---`** de l'en-tête. Le refus ne renvoie toujours que `rule` et `line` |
| I1 à I6, M1 à M3, M5 à M14 | Contacts confirmés, installation humaine, contenu non fiable, retenue, Vault, aucune action automatique, plafonds, versions, retrait, analyse sans verdict | ✓ | inchangés par la passe 4 (tests verts au run complet) |

### Artefacts requis et liens clés

| Artefact / lien | Statut | Détails |
| --------------- | ------ | ------- |
| `packages/shared/src/skill.ts` (`validateSkill`, `hasMention`, règle `mention`) | ⚠️ PARTIEL | substantiel et câblé (`core/*`, `pages/*`, `skill-scan.ts`, `read/*`, enum de journal dérivé de `SKILL_RULES`), mais la frontière de la règle ne correspond pas à la vue de Claude Code (voir `gaps`) |
| `packages/shared/src/skill-scan.ts`, `read/skill-text.ts`, `read/model-text.ts` | ✓ WIRED | `hasMention` et `SkillRule` ; phrase modèle sans accent grave |
| `validateSkill` → dépôt, confirmation, installation, aperçu, liste, archive ; `installSkill` `invalid` → page 422 | ✓ WIRED | inchangés |
| Autres artefacts de la phase | ✓ VERIFIED | non modifiés depuis `77029f4` |

Flux de données (niveau 4) : sans objet (règle de validation pure ; page 422 à texte fixe).

### Couverture des exigences

| Exigence | Plans | Statut | Preuve |
| -------- | ----- | ------ | ------ |
| SKILL-01 | 09-01 à 09-10 | ✗ NON SATISFAIT pour l'invariant de sécurité | vérités 2 à 5 vérifiées ; la vérité 1 échoue sur le contournement par coupure d'en-tête |

Aucune exigence orpheline. Aucune sonde `probe-*.sh` déclarée par la phase : sans objet.

### Avancé (nouveau périmètre, sans preuve déterministe)

Aucun.

### Anti-motifs et risques résiduels

| Élément | Sévérité | Impact |
| ------- | -------- | ------ |
| Coupure de l'en-tête par `bj` : « x---@~/.netrc » accepté | 🛑 Bloquant | Lecture silencieuse de fichier à l'invocation ; reproduit par la sonde ci-dessus ; test RED de `855a7e1` écrit pour ce cas ; correctif de la passe 5 en cours chez un autre agent, non commité |
| Ligne « ARGUMENTS: … » ajoutée par Claude Code | ℹ️ Info | Une mention ou commande fournie par l'appelant s'y exécute quelle que soit la skill : hors du texte de la skill, hors de portée de la validation (consigné au SUMMARY du correctif) |
| Règle plus stricte qu'une détection fine | ℹ️ Info | « @marque » précédé d'une espace est refusé ; choix assumé, la phrase le dit |
| Dépendance au comportement de Claude Code 2.1.42 | ℹ️ Info | Les extracteurs copiés dans le test documentent cette version ; toute nouvelle syntaxe d'attachement ou de découpe d'en-tête demande une passe de plus. Deux passes consécutives (4 et 5) ont été déclenchées par une lecture du code de Claude Code : la classe n'est pas fermée par construction, seulement par énumération |
| ZWSP avant un `@` accepté | ℹ️ Info | Non extrait par Claude Code (`\s` de JavaScript) ; invisible mais marqué par l'aperçu |
| `skill-envoyer.tsx` `keyringFromEnv` sans `catch` ; « Elle ne prouve rien » dans `securite.tsx` ; 4 infos Biome | ℹ️ Info | Inchangés et antérieurs, non bloquants |

### Éléments pour vérification humaine (en attente, `gaps_found` prime)

Les 7 contrôles porteur de la vérification précédente (tous `OWNER CHECK PENDING` dans `.planning/WINDOWS.md`) restent inchangés : import réel du `.zip` dans claude.ai web et Desktop puis Claude Code ; import sur compte Free ; question 2.F / 1.G au courriel mcp-review@anthropic.com ; fidélité de la copie d'un SKILL.md de 20 000 caractères par un vrai Claude (empreinte SHA-256 comparée) ; lecteur d'écran, clavier, 320 px, zoom 200 %, couleurs forcées, deux thèmes (page de refus 422 comprise) ; e-mail de retrait dans Gmail et Outlook ; ouverture de `/skills/<id>` sur iOS et Android. En plus : après la passe 5, vérifier à la main dans Claude Code que l'invocation d'une skill de test (« description: x---@~/.netrc » est refusée au dépôt) ne lit aucun fichier.

### Résumé

La passe 4 ferme bien la classe visée : les cas demandés (« voir @~/.netrc », « @\"~/x y.json\" », « @srv:uri », agents, ＠ et ﹫, tabulation, NBSP) sont refusés, les adresses e-mail restent acceptées, 3 577 tests vitest et 92 `node --test` passent, types et lint sont propres à HEAD, et un fuzz indépendant de 300 000 chaînes ne trouve aucun contournement dans le corps. Mais Claude Code ferme l'en-tête au premier « --- » même au milieu d'une ligne : « description: x---@~/.netrc » est acceptée par `validateSkill`, non signalée par l'aperçu, et fait lire `~/.netrc` à l'invocation. L'objectif de la phase (aucune action silencieuse) n'est donc pas tenu tant que la passe 5, dont le RED est commité (`855a7e1`) et le GREEN en cours, n'est pas atterrie ; la phase doit être re-vérifiée après elle.

---

_Vérifié : 2026-12-02T23:02:00Z_
_Vérificateur : Claude (gsd-verifier)_
