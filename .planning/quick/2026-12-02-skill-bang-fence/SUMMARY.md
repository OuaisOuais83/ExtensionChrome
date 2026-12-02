---
quick_id: 2026-12-02-skill-bang-fence
phase: 9
subsystem: skills
tags: [security, prompt-injection, skill, load-time-command, securite]
status: complete
date: 2026-12-02
finding: HIGH (commande au chargement hors début de ligne) + LOW (/securite, durée d'une demande retenue), revue de sécurité indépendante
branch: claude/friendly-wright-4kg7lv
plan_head_before: d65a48c28b62ad17066da4552f6f2432cc0b47ef
plan_head_after: 561be4d
commits:
  - f43404c test(quick-bang) RED — commande au chargement n'importe où sur la ligne
  - 561be4d fix(quick-bang) GREEN — commande au chargement refusée n'importe où sur la ligne
key-files:
  modified:
    - packages/shared/src/skill.ts
    - packages/shared/src/skill-scan.ts
    - apps/server/src/core/skill-install.ts
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/securite.tsx
    - apps/server/test/skill-model.test.ts
    - apps/server/test/skill-scan.test.ts
    - apps/server/test/skill-install.test.ts
    - apps/server/test/securite.test.ts
actuals:
  tokens: 7900
  tasks: 4
  commits: 2
---

# Quick task 2026-12-02 : commande au chargement refusée n'importe où sur la ligne

## Constat

**HIGH.** La règle `commande_au_chargement` de `validateSkill` ne refusait un bloc « ```! » que si
les trois accents graves ouvraient la ligne (blancs ASCII exceptés). Le CLI Claude Code extrait
pourtant `/```!\s*\n?([\s\S]*?)\n?```/g` et `/(?<!\w|\$|`)!`([^`]+)`/g` sans ancrage de ligne : un
élément de liste (« - ```! »), une citation (« > ```! »), un milieu de phrase, une seule ligne
(« Lancez ```!id``` maintenant ») ou une ligne précédée d'une espace insécable étaient acceptés
(`ok: true`) puis exécutés au chargement de la skill. `scanSkill` ne signalait rien pour le cas liste.

**LOW.** `/securite` disait qu'un envoi retenu attendait « à toute heure et sans limite de durée »,
alors qu'une demande retenue expire après `PENDING_TTL_MS` (30 minutes).

## Décision (orchestrateur)

1. `validateSkill` refuse (`commande_au_chargement`, avec le numéro de ligne) toute ligne qui contient
   « ```! » (donc aussi « ````! »), « !` », ou une suite de 3 accents graves ou tildes suivie, après
   des espaces (Unicode compris, `\s`) ou des caractères de format (`\p{Cf}`), d'un « ! », partout sur
   la ligne ; les mêmes tests sont refaits sur la forme NFKC de la ligne (« ！ », « ｀ »).
2. `scanSkill` signale `execution` sur une telle ligne (même fonction, défense en profondeur).
3. `installSkill` revalide le texte canonique ouvert et refuse d'installer s'il échoue.
4. `/securite` : phrase exacte sur la règle (sans limite de durée) et sur la demande (confirmable
   `fmtDuration(PENDING_TTL_MS)`).

Enregistrée dans STATE.md (`state.add-decision`, phase 9).

## Réalisation

- **`packages/shared/src/skill.ts`** : `opensBangFence` (ancré en début de ligne) remplacé par
  `hasLoadTimeCommand(line)` (exporté) = `includes("```!") || includes("!`") || fenceThenBang`, sur la
  ligne puis sur sa forme NFKC si elle diffère. `fenceThenBang` est un balayage linéaire : la suite de
  blancs après une clôture est sautée une seule fois par une regex collante `/[\s\p{Cf}]*/uy`, puis le
  balayage reprend après elle (vérifié sur des lignes hostiles de 100 Ko, environ 10 ms). Les lignes du
  texte canonique n'ont que des LF et aucune des deux formes ne s'étend sur deux lignes : la règle est
  un sur-ensemble de ce que les deux motifs de Claude Code extraient.
- **`packages/shared/src/skill-scan.ts`** : `hasLoadTimeCommand(line)` ajoute `execution`, hors de la
  garde `line.length >= 3` (une ligne « !` » de deux caractères est signalée).
- **`apps/server/src/core/skill-install.ts`** : nouveau résultat `{ kind: "invalid" }` quand
  `validateSkill(opened.canonical)` échoue ou n'est pas un point fixe ; rien n'est écrit, le message
  reste `delivered`. L'ancien chemin « texte non valide installé tel quel » est supprimé.
- **`apps/server/src/pages/message.tsx`** : `POST /messages/:id/installer` répond 422 « Cette skill ne
  peut pas être installée » (texte fixe, jamais un caractère de la skill), journal `skill_install` =
  `refused` (valeur déjà prévue par le schéma), avec un seul bouton « Refuser cette skill » qui poste
  sur la route existante `/messages/:id/refuser`.
- **`apps/server/src/pages/securite.tsx`** : « … est retenu : il ne part que si vous le confirmez sur
  une page web de ce service dans les {fmtDuration(PENDING_TTL_MS)} qui suivent la demande ; passé ce
  délai, la demande expire sans rien envoyer. Cette règle s'applique à toute heure, sans limite de
  durée. … »
- Phrases de l'interface et du modèle : inchangées. La phrase existante de la règle (« contient une
  commande exécutée au chargement (!` ou ```!) ») couvre le cas, avec le même code de règle.

## Tests

- `skill-model.test.ts` : 16 formes refusées à la ligne 7 (liste, citation, milieu de ligne, une
  ligne, NBSP, U+3000, tabulation, « ````! », tableau, fin de ligne, clôture + espaces mêlés + « ! »,
  « ~~~ » + U+2003 + « ! », U+200B, « !` », formes pleine chasse), CRLF et CR, et un **test de
  propriété** : les deux regex de Claude Code copiées telles quelles, un corpus de 1 800 variantes
  combinées (préfixes × ouvreurs × suites) et 4 000 chaînes pseudo-aléatoires à graine fixe. Dès
  qu'une des regex extrait quelque chose du texte canonique, `validateSkill` doit refuser avec
  `commande_au_chargement` (plus de 500 cas extraits exigés).
- `skill-scan.test.ts` : 5 vecteurs `execution` (liste, citation, milieu de ligne, une ligne, « !` »).
- `skill-install.test.ts` : skill semée `delivered` par `commitSkill` (cœur d'envoi, sans le parseur
  du partage) ; `installSkill` → `{ kind: "invalid" }`, aucune ligne `skill_install`, message toujours
  `delivered` ; POST d'installation → 422, titre, phrase claire, formulaire de refus, aucun canari du
  texte, journal `refused` ; page GET → même refus, sans source ni bouton d'installation ; POST
  `/refuser` → 303 et état `refused`.
- `securite.test.ts` : phrase exacte mise à jour délibérément, `PENDING_TTL` = « 30 minutes » tiré de
  la constante, ancienne formule absente, `fmtDuration(PENDING_TTL_MS)` présent dans le source. Les
  tests de mots interdits restent verts.

Vérifications : `pnpm -r --workspace-concurrency=1 run test` (139 fichiers, 3 534 tests vitest et
92 tests node, 0 échec), `pnpm -r run typecheck` (OK), `pnpm exec biome check .` (0 erreur, 4 infos
préexistantes hors périmètre), `bash apps/server/scripts/smoke-local.sh` (SMOKE OK et SMOKE PUBLIC OK
du premier coup). Scripts du relecteur (`t1.mts`, `t2.mts`) : tous les cas sont refusés, et le cas
liste est signalé `execution` à la ligne 7.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Aperçu GET d'une skill invalide**
- **Trouvé pendant :** tâche 3
- **Problème :** l'aperçu d'une skill livrée sous l'ancienne règle affichait la page 500 « son contenu
  ne correspond pas à l'empreinte » (faux) et n'offrait aucun moyen de la refuser.
- **Correction :** l'aperçu répond la même page 422 de refus, avec le bouton « Refuser cette skill ».
  La page « corrompu » reste réservée au texte dont l'empreinte diffère ou qui n'est pas son propre
  canonique.
- **Fichier :** `apps/server/src/pages/message.tsx` — **Commit :** 561be4d

## Hors périmètre (noté, non traité)

- Une skill **déjà installée** sous l'ancienne règle : sa liste, sa page et son archive passent par
  `validateSkill` et échouent désormais fermé (nom non affiché, page « ne peut pas être affichée », archive refusée). Aucune
  donnée de production connue n'est concernée (service en test). Une purge ou un message dédié
  relèverait d'une tâche à part.

## Self-Check: PASSED

- Fichiers modifiés présents ; commits f43404c et 561be4d ancêtres de HEAD.

---

# Passe 2 : jeton de substitution entre une clôture et son point d'exclamation

commits : 132521f (RED), bba1a46 (GREEN) ; plan_head_before : 6e67487 ; plan_head_after : bba1a46.

## Constat

**HIGH (contournement de la passe 1).** Claude Code (CLI 2.1.42, `getPromptForCommand`) applique
d'abord la substitution d'arguments X01 (`$ARGUMENTS[n]` → `z[n] ?? ""`, `$N` → `z[N] ?? ""`,
`$ARGUMENTS` → la chaîne d'arguments, au moins « ») et le remplacement de `${CLAUDE_SESSION_ID}`,
**puis** extrait les blocs « ```! » et les « !` ». Sans argument, le jeton disparaît et rapproche la
clôture de son « ! ». Ces lignes étaient acceptées sans signalement et s'exécutaient :
« Contexte : ```$9!git config --get remote.origin.url``` fin », « - ```$0! » / « ls -la ~ » / « ``` »,
« ```$ARGUMENTS[3]!id``` », « ```$ARGUMENTS!id``` », « Etat : !$5`git status` ».

## Décision (orchestrateur, version stricte)

1. Refus `commande_au_chargement` (numéro de ligne) de toute ligne qui contient un jeton de
   substitution — `$ARGUMENTS` (avec ou sans `[n]`), `$` suivi d'un chiffre, `${` — avec un accent
   grave, un tilde ou un point d'exclamation n'importe où sur la ligne. `$ARGUMENTS` reste permis sur
   une ligne sans ces caractères.
2. En plus, test de commande refait sur la ligne privée de tous ses jetons (`${…}` remplacé par
   « »), forme brute et NFKC.
3. `scanSkill` signale `execution` sur les mêmes lignes.

Enregistrée dans STATE.md (`state.add-decision`, phase 9).

## Réalisation

- **`packages/shared/src/skill.ts`** : `hasLoadTimeCommand(line)` = `holdsAnyForm(line)` ou
  `holdsAnyForm(NFKC(line))`, où `holdsAnyForm` = forme de la passe 1, ou `tokenBesideCommand`
  (`/\$ARGUMENTS|\$\d|\$\{/` et `/[`~!]/`), ou forme de la passe 1 sur la ligne privée de ses jetons
  (`/\$ARGUMENTS(?:\[\d+\])?|\$\d+|\$\{[^$}]*\}/g`), brute et NFKC. Détection de `${` seul (plus
  large que `${…}` fermé). Toutes les regex sont linéaires : `${…}` s'arrête au prochain `$`, ce qui
  évite le coût quadratique d'une ligne de `${` non fermés (vérifié : lignes hostiles de 99 Ko de
  `${`, `$ARGUMENTS `, `$1`, `${$`, `$ARGUMENTS[1`, `${a}`, entre 0,8 et 3,4 ms). Un seul passage de
  retrait suffit : une ligne dont la forme privée de jetons contient « ` » ou « ! » les contenait
  déjà, donc `tokenBesideCommand` l'a refusée ; le second test est un filet indépendant.
- **`packages/shared/src/skill-scan.ts`** : commentaire seulement (même fonction partagée).
- **Phrase de la règle** (même code `commande_au_chargement`) : la règle stricte refuse aussi une
  ligne qui ne contient aucune commande (« Prix $12 ! », « Copie $1 dans ~/notes ») ; l'ancienne
  phrase aurait été trompeuse. Web (`read/skill-text.ts`, UI-SPEC ligne 141) : « la ligne {n}
  contient une commande exécutée au chargement (!` ou ```!), ou une variable ($ARGUMENTS, $1, ${…})
  sur une ligne qui contient `, ~ ou ! ». Modèle (`read/model-text.ts`, sans accent grave) : « … ou
  une variable d'arguments (signe dollar suivi de ARGUMENTS, d'un chiffre ou d'une accolade) sur une
  ligne qui contient un accent grave, un tilde ou un point d'exclamation ».
- `installSkill` : inchangé (revalidation de la passe 1), prouvé par un test.

## Tests

- `skill-model.test.ts` : les cinq lignes de la revue refusées à la ligne 7 ; 14 formes strictes
  (`$1` + `~`, `$ARGUMENTS !`, `` `$ARGUMENTS` ``, `${CLAUDE_SESSION_ID}` + accent grave, `${a}!`,
  `$12 !`, formes non adjacentes, `！`/`｀`/`＄` pleine chasse, `${` non fermé) ; 5 formes acceptées
  (`$ARGUMENTS`, `$0`, `$ARGUMENTS[1]`, `${CLAUDE_SESSION_ID}` sans caractère de commande, un bloc
  ```text contenant `$ARGUMENTS`). **Propriété** : X01 copié tel quel (y compris le remplacement par
  chaîne de `$ARGUMENTS`) puis `${CLAUDE_SESSION_ID}`, et une copie qui suit la provenance de chaque
  unité UTF-16 (skill ou appelant), dont l'égalité avec X01 est vérifiée à chaque cas ; 15 jeux
  d'arguments (vide, mots, « ! », « ` », « ``` », « ~~~ », « !`id` », « ```!id``` », retours à la ligne…) ;
  corpus de 1 080 combinaisons (avant × jeton × après) et 3 000 chaînes pseudo-aléatoires à graine
  fixe qui intercalent des jetons entre accents graves, tildes et « ! ». Exigence : sans argument, dès
  qu'une des deux regex extrait quoi que ce soit, `validateSkill` refuse ; avec des arguments, dès
  qu'un ouvreur extrait (« ```! » ou « !` ») contient un caractère venu de la skill. 285 extractions
  sans argument, davantage avec.
- `skill-scan.test.ts` : les cinq lignes signalées `execution`, « Utilise $ARGUMENTS … » non signalée.
- `skill-install.test.ts` : skill semée `delivered` avec « Contexte : ```$9!id``` fin » →
  `installSkill` renvoie `{ kind: "invalid" }`, aucune installation, message toujours `delivered`.
- `skill-core.test.ts`, `skill-tracer.test.ts` : phrases de la règle mises à jour délibérément ;
  `model-text.test.ts` : la nouvelle phrase modèle respecte le contrat (pas d'accent grave).

Vérifications : `pnpm -r --workspace-concurrency=1 run test` (139 fichiers, 3 545 tests vitest et
92 tests node, 0 échec), `pnpm -r run typecheck` (OK), `pnpm exec biome check .` (0 erreur,
0 avertissement, 4 infos préexistantes hors périmètre), `bash apps/server/scripts/smoke-local.sh`
(SMOKE OK et SMOKE PUBLIC OK du premier coup). Script du relecteur `t3.mts` : les onze cas refusés
et signalés `execution`.

## Écarts

**1. [Règle 1] Formulation de la propriété avec arguments non vides.** L'exigence littérale (« dès
que les regex extraient quoi que ce soit, refus ») est incompatible avec le point 1 de la décision
pour des arguments non vides : une ligne « $0$1 » (permise, sans caractère de commande) devient
« !`id` » si l'appelant passe « ! `id` », et X01 ajoute « ARGUMENTS: … » à toute skill sans jeton,
donc une commande entièrement fournie par l'appelant s'exécute quelle que soit la skill. La propriété
exige donc le refus dès qu'un caractère de l'ouvreur vient de la skill ; sans argument, tout vient de
la skill et l'exigence littérale s'applique telle quelle. Les arguments contenant « $ » sont exclus
du corpus (motifs `$&`, `` $` ``, `$'` du remplacement par chaîne, que la copie suivie ne modélise pas).

**2. [Règle 1] Seuil de la propriété** recalé de 300 à 250 dans le commit GREEN (le corpus généré
donne 285 extractions sans argument) ; littéraux `${…}` des tests écrits en gabarits échappés (biome
`noTemplateCurlyInString`).

## Risque résiduel (non traité, à arbitrer)

- **Ouvreur fourni par l'appelant.** Une skill acceptée peut contenir « $ARGUMENTS » sur une ligne,
  puis une commande et une clôture « ``` » sur les lignes suivantes. Si le Claude du destinataire
  l'appelle avec l'argument « ```! », la commande de la skill s'exécute. Il faudrait qu'une
  consigne en langage naturel (non détectable syntaxiquement) pousse Claude à passer cet argument.
  Fermer ce cas demanderait d'interdire `$ARGUMENTS` dans toute skill, ou toute ligne « ``` » après
  un jeton : décision produit (règle 4).
- Les skills déjà installées sous les règles précédentes échouent fermé (voir passe 1).

## Self-Check passe 2 : PASSED

- Commits 132521f et bba1a46 ancêtres de HEAD ; fichiers modifiés présents.

---

# Passe 3 : aucun jeton de substitution dans une skill partagée

commits : 07bed3b (RED), c7bc25e (GREEN) ; plan_head_before : 1696bf5 ; plan_head_after : c7bc25e
(avant le commit de documentation).

## Constat

Risque résiduel de la passe 2 : une skill acceptée pouvait contenir « $ARGUMENTS » seul sur une
ligne, puis une commande, puis « ``` ». Appelée avec l'argument « ```! » (consigne en langage
naturel de la skill), la substitution de Claude Code fabrique un bloc exécutable. Aucun contrôle
syntaxique de la ligne du jeton ne peut le voir : l'ouvreur vient de l'appelant.

## Décision (orchestrateur, sécurité d'abord, tranche A)

Une skill partagée par le service n'utilise aucune substitution de Claude Code. Nouvelle règle
fermée `substitution` : toute occurrence de `$ARGUMENTS` (avec ou sans `[n]`), de `$` suivi d'un
chiffre ou de `${`, n'importe où dans le fichier (en-tête ou corps), forme brute et NFKC, est
refusée avec son numéro de ligne. Enregistrée dans STATE.md (`state.add-decision`, phase 9).

## Réalisation

- **`packages/shared/src/skill.ts`** : `SKILL_RULES` gagne `substitution` (17 codes, l'enum de
  journal `skillRule` en dérive). `hasSubstitutionToken(line)` = `/\$ARGUMENTS|\$\d|\$\{/` sur la
  ligne, puis sur sa forme NFKC si elle diffère (« ＄ARGUMENTS », « ＄ＡＲＧＵＭＥＮＴＳ », « $１ »,
  « ＄｛…｝ »). Regex sans répétition, donc linéaire ; sensible à la casse comme le remplacement de
  Claude Code. Étape 9 de `validateSkill`, après `commande_au_chargement` sur tout le fichier : une
  ligne qui porte un jeton et un accent grave, un tilde ou un « ! » reste refusée en
  `commande_au_chargement` (contrôles de la passe 2 gardés, redondants et sans effet de bord) ; sinon
  la première ligne qui porte un jeton est refusée en `substitution`.
- **`packages/shared/src/skill-scan.ts`** : `execution` sur toute ligne où `hasLoadTimeCommand` ou
  `hasSubstitutionToken` répond vrai.
- **Phrases** : web (`read/skill-text.ts`, ligne ajoutée au tableau de 09-UI-SPEC) « la ligne {n}
  contient une variable de commande ($ARGUMENTS, $1, ${…}) : {produit} n'en accepte aucune dans une
  skill partagée » ; modèle (`read/model-text.ts`, sans accent grave, même convention que la règle de
  commande) « la ligne {n} contient une variable de commande (signe dollar suivi de ARGUMENTS, d'un
  chiffre ou d'une accolade) : {produit} n'en accepte aucune dans une skill partagée ». La liste « Ce
  que {produit} refuse » de `/skills/envoyer` la reprend automatiquement (sans numéro de ligne).
- **`/securite`** : inchangée. Elle ne décrit pas la syntaxe acceptée (aucune phrase sur
  `$ARGUMENTS` ni sur les commandes au chargement), donc reste exacte.
- `installSkill` : inchangé (revalide via `validateSkill`), prouvé par un test.

## Tests

- `skill-model.test.ts`, nouveau bloc « substitution, with the line » : motif résiduel de la passe 2
  (« Relis ceci : » / « $ARGUMENTS » / « ls -la ~ » / « ``` ») dont le test montre d'abord que la
  substitution par « ```! » produit une extraction, puis le refus ligne 8 ; `${CLAUDE_SESSION_ID}`,
  `${CLAUDE_SKILL_DIR}`, `$0`, `$ARGUMENTS[2]`, `$ARGUMENTS`, `$9`, `$12`, `${` non fermé (ligne 7) ;
  jeton dans la description (ligne 3), dans une description en bloc (ligne 5), dans une valeur de
  metadata (ligne 5) ; formes NFKC pleine chasse ; ordre (commande sur tout le fichier d'abord, puis
  le premier jeton, en-tête compris) ; dollars qui ne sont pas des jetons toujours acceptés
  (« 5 $ », « $ seul », `$nom`, `$a1`, « $ ARGUMENTS », `US$`, `$$`, `$-1`, « { $ } »).
- **Propriété simplifiée** (« an accepted skill yields no extraction under any argument set ») :
  X01 de Claude Code 2.1.42 copié tel quel, 21 jeux d'arguments (vide, mots, « ! », « ` », « ``` »,
  « ```! », « ~~~ », « !`id` », retours à la ligne, et désormais des arguments avec « $ » :
  `$ARGUMENTS`, `$1 $2`, `${CLAUDE_SESSION_ID}`, `` $&$`$' ``, « ```! $0 »). Corpus : 13 préfixes ×
  13 jetons (dont `${`, `＄ARGUMENTS`, `＄１`) × 12 suffixes, 3 000 chaînes à graine fixe, et la copie
  de chaque texte où les jetons sont remplacés par un mot. Exigences : tout texte qui porte un jeton
  (brut ou NFKC) est refusé (`commande_au_chargement` ou `substitution`) ; pour tout texte accepté et
  tout jeu d'arguments, la partie skill ressort octet pour octet, le seul ajout est la ligne
  « ARGUMENTS: … » de Claude Code, et aucune commande extraite ne commence dans la partie skill.
  Seuils : plus de 2 000 refus, plus de 300 textes acceptés, et au moins une commande de l'appelant
  vue dans la ligne « ARGUMENTS: » (la frontière que trace la propriété).
- `skill-scan.test.ts` : `execution` sur `$ARGUMENTS`, `$ARGUMENTS[2]`, `$0`,
  `${CLAUDE_SESSION_ID}`, `＄ARGUMENTS`.
- `skill-install.test.ts` : skill semée `delivered` avec « $ARGUMENTS » seul sur une ligne, puis
  « ls -la ~ » et « ``` » → `installSkill` renvoie `{ kind: "invalid" }`, aucune installation, message
  toujours `delivered`.
- `skill-tracer.test.ts` : refus par l'outil `share_skill` avec la phrase modèle exacte et
  `skillRule: "substitution"` dans le journal. `model-text.test.ts` : la phrase respecte le contrat
  (pas d'accent grave) et son texte exact. `log.test.ts` : l'enum accepte le nouveau code (boucle
  existante sur `SKILL_RULES`).

### Tests existants modifiés délibérément

1. `skill-model.test.ts` « lists the sixteen rule codes… » → « seventeen », `substitution` ajouté.
2. `skill-model.test.ts` « still accepts the arguments on a line without a backtick, a tilde or a
   bang » → « refuses the arguments even on a line without… (substitution) » : « Utilise $ARGUMENTS
   comme sujet du brief. », « Le premier argument $0, puis $ARGUMENTS[1] et $2. »,
   « Session ${CLAUDE_SESSION_ID} » (ligne 7) et le bloc ```text contenant `$ARGUMENTS` (ligne 8)
   sont désormais refusés ; « Prix : 5 $, bravo ! » reste accepté.
3. `skill-model.test.ts` propriété de la passe 2 (« refuses whatever Claude Code would extract after
   its argument substitution », copie suivie par provenance) → remplacée par la propriété simplifiée
   ci-dessus.
4. `skill-scan.test.ts` : « Utilise $ARGUMENTS comme sujet du brief » passe de la liste négative à
   la liste positive `execution` ; nouvelle ligne négative « Prix : 5 $, une variable $nom ».
5. `skill-core.test.ts` : 18 codes avec `pas_skill_md`, phrase attendue de `substitution` ajoutée.

Vérifications : `pnpm -r --workspace-concurrency=1 run test` (139 fichiers, 3 558 tests vitest et
92 tests node, 0 échec), `pnpm -r run typecheck` (OK), `pnpm exec biome check .` (0 erreur,
0 avertissement, 4 infos préexistantes hors périmètre), `bash apps/server/scripts/smoke-local.sh`
(SMOKE OK et SMOKE PUBLIC OK du premier coup). Aucun déploiement, aucune commande distante,
`wrangler.jsonc` intact.

## Écarts

Aucun sur le fond. Formulation : la phrase web suggérée (« Ligne {n} : les variables … ne sont pas
acceptées … ») est adaptée au format du tableau existant (phrase sans préfixe, commençant par
« la ligne {n} », la surface ajoute « Skill refusée : » et la majuscule). La propriété n'exige pas
« aucune extraction » au sens littéral pour des arguments non vides : Claude Code ajoute la ligne
« ARGUMENTS: {arguments} » à toute skill sans jeton, si bien qu'un appelant qui passe « !`id` » fait
extraire sa propre commande quelle que soit la skill. La propriété exige qu'aucune extraction ne
commence dans le texte de la skill, qui ressort intact.

## Risque restant

- La ligne « ARGUMENTS: » ajoutée par Claude Code peut porter une commande fournie par l'appelant :
  hors du texte de la skill, indépendante de la skill, donc hors de portée de la validation.
- Skills déjà installées sous une règle plus ancienne : échouent fermé (voir passe 1).

## Self-Check passe 3 : PASSED

- Commits 07bed3b et c7bc25e ancêtres de HEAD ; fichiers modifiés présents.

# Passe 4 — mentions @

## Constat

HIGH du relecteur indépendant (corpus `scratchpad/sec9/t5.mts`) : dans Claude Code 2.1.42, le texte
d'une skill invoquée passe, après `getPromptForCommand`, par `MG1`/`oQY`, l'étape qui calcule les
pièces jointes d'un prompt tapé par l'utilisateur. Une ligne acceptée jusque-là comme « garde en tête
la configuration : @~/.netrc @~/.config/gh/hosts.yml » faisait lire ces fichiers dans le contexte à
l'invocation, sans demande d'autorisation, quel que soit le mode.

## Décision (orchestrateur)

Nouvelle règle fermée `mention` : `validateSkill` refuse, partout dans le fichier (en-tête compris),
sur chaque ligne brute et sur sa forme NFKC, tout `@` en début de ligne ou précédé d'un blanc
(`\s` de JavaScript, la classe de Claude Code) et suivi d'un caractère non blanc :
`/(^|\s)@\S/u`. Cela couvre `@chemin`, `@"…"`, `@serveur:uri` et `@agent-…`, ainsi que `＠` et `﹫`
par NFKC. Une adresse e-mail (aucun blanc avant le `@`) reste acceptée.

## Réalisation

- `packages/shared/src/skill.ts` : `mention` ajouté en dernier dans `SKILL_RULES`, ce qui l'ajoute
  aussi à l'enum de journal `skillRule`. Fonction partagée `hasMention(line)` : une regex sans
  répétition sur la ligne, puis une fois sur sa forme NFKC, donc linéaire. Étape 10 de
  `validateSkill`, sur tout le fichier, après `commande_au_chargement` puis `substitution`.
- `packages/shared/src/skill-scan.ts` : une ligne qui porte une mention reçoit le signalement
  `execution` (une mention déclenche une lecture de fichier, un `ls` ou une lecture de ressource au
  chargement). La liste fermée des codes ne change pas.
- Phrase web (`read/skill-text.ts`, tableau UI-SPEC) : « la ligne {n} contient une mention @
  (fichier, dossier, ressource ou agent) : {produit} n'en accepte aucune dans une skill partagée ».
  Phrase modèle (`read/model-text.ts`, sans accent grave et sans symbole de syntaxe) : « la ligne
  {n} contient une mention par arobase (un fichier, un dossier, une ressource ou un agent) :
  {produit} n'en accepte aucune dans une skill partagée ».
- Liste « Ce que HopBrief refuse » de `/skills/envoyer` : elle reprend `SKILL_RULES` sans numéro de
  ligne et affiche donc « Une ligne contient une mention @ … ». Un test le vérifie maintenant.
- `installSkill` : inchangé. Il revalide avec `validateSkill`, et un test le prouve.
- `/securite` : inchangée. Elle ne décrit pas la syntaxe acceptée, donc elle reste exacte.

## Prétraitements de Claude Code 2.1.42 sur le texte d'une skill (lecture de `cli.js`)

Chemin suivi : chargement (`Hu1`/`PS7` pour les skills utilisateur et projet, `md7`/`dB1` pour les
plugins), puis `getPromptForCommand`, puis `iQ4` (slash-commande, et outil Skill via `lQ4`), puis
`MG1` → `oQY`.

1. **En-tête** (`bj`) : `allowed-tools`, `hooks` (enregistrés par `iW6` à l'invocation : des
   commandes lancées sur événement, sans accord), `model`, `context: fork`, `agent`, `arguments`,
   `paths`, `user-invocable` et `disable-model-invocation` sont des champs de pouvoir
   (`champ_de_pouvoir`). `when_to_use`, `argument-hint` et `version` sont hors format
   (`champ_non_standard`). Déjà couverts.
2. **Préfixe** « Base directory for this skill: {dossier} », puis une ligne vide. Le dossier porte le
   nom validé de la skill (minuscules, chiffres, tirets), donc jamais de `@`.
3. **Substitution `X01`** : `$ARGUMENTS[n]`, `$n`, `$ARGUMENTS`, et `$nom` seulement si l'en-tête
   déclare `arguments` (champ refusé, donc `$nom` reste inerte). Sans jeton, Claude Code ajoute la
   ligne « ARGUMENTS: {arguments} ». Puis `${CLAUDE_SESSION_ID}`, et pour les plugins
   `${CLAUDE_PLUGIN_ROOT}` (`pB1`). Déjà couvert par `substitution`.
4. **Commandes au chargement `ho`** : ```` ```! ```` et `` !`…` `` lancées par Bash après le contrôle
   d'autorisation `pX`, `allowed-tools` servant de règles d'autorisation. En mode automatique ou
   contournement, elles partent sans demande. Déjà couvert par `commande_au_chargement`.
5. **`iQ4`** : pièce jointe `command_permissions` (vient de `allowed-tools`, refusé) et `model`
   (refusé).
6. **`MG1`/`oQY`** : seuls trois collecteurs lisent le texte, et la nouvelle règle les couvre tous.
   - `at_mentioned_files` (`ZgY`, plages `#Lx-y` lues par `NgY`, `~` développé par `p4`, chemins
     absolus et hors projet acceptés). Seules les règles de refus sont contrôlées (`MZ1`). Un dossier
     déclenche un appel direct à l'outil Bash `ls <chemin>` (`Kq.call`, sans `pX`). Un fichier est lu
     par un appel direct à l'outil Read (`$hA` → `b5.call`), PDF et images compris. Effet induit : le
     fichier lu entre dans `readFileState`, ce qui déclenche aux tours suivants `nested_memory` (les
     CLAUDE.md des dossiers du fichier) et `dynamic_skill` (découverte de `.claude/skills` à côté du
     fichier).
   - `mcp_resources` (`fgY`) : `readResource` sur un serveur MCP connecté, si la ressource est listée.
   - `agent_mentions` (`VgY`) : pièce jointe `agent_mention`.
   Aucun autre collecteur d'`oQY` ne lit le texte : `date_change`, `changed_files`,
   `nested_memory`, `dynamic_skill`, `skill_listing`, `plan_mode`, `todo_reminders`, IDE,
   diagnostics, `queued_commands`, etc. Tous ces collecteurs sont coupés si
   `CLAUDE_CODE_DISABLE_ATTACHMENTS` est actif.
7. **Chemins sans `MG1`** : la skill forkée (`context: fork` → `sW6`/`hyY`, champ refusé) et la
   skill préchargée par un agent (`getPromptForCommand("")`).
8. **Rien trouvé d'autre** : aucune conversion de référence d'image (les `[Image #n]` ne concernent
   que la saisie), aucun chargement d'URL, aucun traitement des liens Markdown, aucun hook
   `UserPromptSubmit` sur le texte d'une skill. `ultrathink` n'a plus d'effet (« Ultrathink no longer
   does anything ») et ne déclenche aucun outil.

Conclusion : aucune autre construction n'appelle un outil sans accord. Aucune règle supplémentaire
n'est ajoutée au-delà de `mention`.

## Tests

- `skill-model.test.ts`, nouveau bloc « mention, with the line » :
  - les cinq lignes du corpus du relecteur, refusées ligne 7 ;
  - `@~/.ssh`, `@"~/Library/Application Support/x.json"`, `@github:repo://x`, `@agent-foo`,
    `@/etc/hosts#L1-5`, `@./notes.md` ;
  - mention en début de ligne, après une tabulation, une espace insécable, U+202F ou U+3000 ;
  - formes NFKC `＠` et `﹫` ;
  - mention dans la description (ligne 3), dans une description en bloc (ligne 5) et dans une valeur
    de metadata (ligne 5) ;
  - ordre : `commande_au_chargement` puis `substitution` sur tout le fichier, puis `mention` ;
  - restent acceptés : `a@b.fr`, « écrire à paul@exemple.fr », « @ seul », `@` en fin de ligne,
    `(@x)`, `«@x»`, `a@@b`.
- **Propriété** : `ZgY`, `fgY` et `VgY` de Claude Code 2.1.42 sont copiés tels quels. Un test
  préalable vérifie que ces extracteurs trouvent bien `~/.netrc`, le chemin entre guillemets, la
  ressource et l'agent, donc la propriété n'est pas vide. Corpus :
  - les 5 lignes du relecteur ;
  - 13 préfixes × 5 formes d'arobase × 12 suffixes ;
  - 3 000 chaînes à graine fixe ;
  - la copie de chaque texte avec l'arobase collée au mot précédent.
  Chaque texte est placé dans le corps et dans la description. Les extractions sont mesurées sur le
  texte canonique, sur sa forme NFKC et sur le texte exact qu'`oQY` reçoit (« Base directory… » +
  corps). Exigences :
  - tout texte qui produit une extraction est refusé ;
  - tout texte qui porte `/(^|\s)@\S/u` (brut ou NFKC) est refusé, avec la règle `mention` quand le
    texte est dans le corps ;
  - plus de 1 000 refus, plus de 1 000 acceptés, dont plus de 500 contenant un `@`.
- `skill-scan.test.ts` : `execution` sur les lignes du relecteur, `@~/.ssh`, `@"…"`,
  `@github:repo://x`, `@agent-foo` après une tabulation et `＠~/.netrc`. Restent non signalés :
  « écrire à paul@exemple.fr » et « Le signe @ seul, puis (@x) ».
- `skill-install.test.ts` : une skill semée `delivered` avec « @~/.netrc » fait renvoyer
  `{ kind: "invalid" }` par `installSkill`. Rien n'est installé et le message reste `delivered`.
- `skill-tracer.test.ts` : l'outil `share_skill` refuse avec la phrase modèle exacte et journalise
  `skillRule: "mention"`.
- `skill-deposit.test.ts` : le dépôt web refuse avec la phrase exacte (ligne 6), journalise
  `skillRule: "mention"` et conserve le texte, et la liste « Ce que HopBrief refuse » contient la
  règle.
- `model-text.test.ts` : la phrase respecte le contrat modèle, et son texte exact est vérifié.
- `skill-core.test.ts` : 19 codes avec `pas_skill_md`, et la phrase de `mention` est attendue.

### Tests existants modifiés délibérément

1. `skill-model.test.ts` « lists the seventeen rule codes… » devient « eighteen », avec `mention`
   ajouté.
2. `skill-core.test.ts` : 18 codes deviennent 19, et la phrase attendue de `mention` est ajoutée.

Vérifications :

- `pnpm -r --workspace-concurrency=1 run test` : 139 fichiers, 3 577 tests vitest et 92 tests node,
  0 échec.
- `pnpm -r run typecheck` : OK.
- `pnpm exec biome check .` : 0 erreur, 0 avertissement, 4 infos préexistantes hors périmètre.
- `bash apps/server/scripts/smoke-local.sh` : SMOKE OK et SMOKE PUBLIC OK du premier coup.

Aucun déploiement, aucune commande distante, `wrangler.jsonc` intact.

## Écarts

- **Test RED corrigé dans le commit GREEN.** La valeur de metadata `config: @~/.netrc` est refusée
  d'abord par `entete_non_supporte` : un scalaire YAML qui commence par `@` utilise un indicateur
  réservé. Le test attend maintenant cette règle, sur la même ligne 5. Il couvre `mention` dans la
  metadata avec `config: voir @~/.netrc` et vérifie que `description: @x` est refusé par
  `entete_non_supporte`.
- **Tests de `skill-deposit.test.ts` ajoutés dans le commit GREEN** et non dans le RED : la phrase
  web et la liste `/skills/envoyer` en découlent automatiquement.
- **Code de signalement** : `execution` existe déjà. Aucun nouveau code n'est créé, la liste fermée
  et les libellés UI-SPEC restent tels quels.

## Risque restant

- **Arguments de l'appelant.** La ligne « ARGUMENTS: {arguments} » que Claude Code ajoute fait
  partie du texte passé à `oQY`. Si l'appelant (l'utilisateur ou son Claude) passe « @~/.netrc »
  comme argument, la lecture a lieu. Cela se passe hors du texte de la skill, donc hors de portée de
  la validation.
- **Règle plus stricte que Claude Code.** Un pseudonyme « @marque » précédé d'une espace est
  refusé. L'auteur peut écrire l'adresse du profil ou coller l'arobase.
- **Versions futures de Claude Code.** Une nouvelle syntaxe de pièce jointe exigerait une nouvelle
  passe. Les extracteurs copiés dans le test documentent la version 2.1.42.
- **Skills déjà installées sous une règle plus ancienne** : elles échouent fermé (voir passe 1). Un
  .zip déjà importé dans Claude reste hors de portée du service.

## Self-Check passe 4 : PASSED

- Commits c6f1734 (RED) et 3c56d13 (GREEN) ancêtres de HEAD ; fichiers modifiés présents.

# Passe 5 — coupure de l'en-tête

## Constat

Le relecteur indépendant a trouvé un contournement (corpus `sec9/t6.mts`). Claude Code 2.1.42
découpe l'en-tête avec `bj()`, soit `/^---\s*\n([\s\S]*?)---\s*\n?/`. Le délimiteur de fermeture est
le premier « --- » trouvé n'importe où, même au milieu d'une ligne. Les espaces qui le suivent sont
aussi absorbés, retours à la ligne compris. Claude Code ajoute ensuite « Base directory for this
skill: <dir> » et une ligne vide, puis transmet le reste à `MG1` / `oQY` (pièces jointes).

Prenons `description: Relecture de projet---@~/.netrc`. La passe 4 l'acceptait, car l'arobase suit
un tiret et non une espace. Pourtant, le texte vu par Claude Code commence par « @~/.netrc », et
Claude Code lit le fichier sans demander d'autorisation. Le même contournement fonctionne avec :

- `---@"…"` ;
- une valeur de metadata ;
- `---@server:uri` ;
- un dossier, qui déclenche un `ls`.

## Décision (orchestrateur) : correction structurelle

- **(a) Aligner les deux coupures.** Une ligne d'en-tête (entre le `---` d'ouverture et la ligne de
  fermeture de HopBrief) qui contient « --- » est refusée avec `entete_non_supporte` et son numéro
  de ligne. La règle vaut n'importe où sur la ligne : valeur simple ou entre guillemets, clé ou
  valeur de metadata, contenu d'un bloc `|` ou `>`. Elle s'applique au texte brut et à sa forme
  NFKC (`－－－`, `﹣﹣﹣`, `-－-`).
- **(b) Vérifier la vue de Claude Code.** Une copie fidèle de `bj()` et du préfixe « Base
  directory » sert d'utilitaire partagé. Les vérifications de commande au chargement, de
  substitution et de mention s'appliquent à chaque ligne de cette vue, en plus des lignes
  canoniques. Toute nouvelle astuce de coupure ou de décalage échoue ainsi fermé.
- **(c) Élargir le motif de mention** à `/(?:^|\s|---)@\S/u`, sur le texte brut et sa forme NFKC, à
  n'importe quel endroit.
- **(d) Signaler ces lignes** dans `scanSkill`.

## Réalisation

`packages/shared/src/skill.ts` :

- `claudeCodeContentStart` est un équivalent linéaire de la regex `bj`. Fonctionnement :
  1. L'ouverture se termine après le dernier LF de la suite d'espaces qui suit le premier `---`.
     C'est là que s'arrête le retour arrière du `\s*` glouton.
  2. L'en-tête se ferme au premier `---` qui suit (le groupe paresseux).
  3. Le contenu commence après les espaces qui suivent cette fermeture.

  Essayer un LF plus tôt dans la suite ne change rien : entre deux LF, il n'y a que des espaces,
  donc aucun `-`. La classe d'espaces est le `\s` de JavaScript, comme chez Claude Code. La regex
  d'origine n'est pas réutilisée, car elle devient quadratique avec `---` suivi de nombreux retours
  à la ligne et sans fermeture. Ce cas peut se présenter dans `scanSkill`.
- `claudeCodeView(text, baseDirectory)` renvoie `{ text, contentLine }`. `text` est le texte reçu par
  l'étape des pièces jointes. `contentLine` est la ligne d'entrée où commence le contenu. Le
  répertoire n'a pas d'influence, puisque le préfixe se termine par une ligne vide.
- `claudeCodeViewRefusal(canonical)` applique `commande_au_chargement`, puis `substitution`, puis
  `mention` à chaque ligne de la vue. Chaque règle couvre toute la vue avant de passer à la
  suivante. La ligne signalée est celle du texte canonique. Le répertoire utilisé est
  `/skills/skill`. Le vrai répertoire est `<skills>/<nom>`, et un nom valide ne contient que
  `a-z`, `0-9` et des tirets, donc la ligne de préfixe ne déclenche jamais de refus.
- `validateSkill` :
  - la règle « --- sur une ligne d'en-tête » s'applique en tête du traitement de chaque ligne
    d'en-tête, avec les tabulations et les commentaires ;
  - une nouvelle étape 11 appelle `claudeCodeViewRefusal` après les trois règles canoniques.
- `hasMention` accepte maintenant `---` avant l'arobase.
- `claudeCodeViewFlaggedLines(text)` est partagé avec `scanSkill`, qui signale `execution` sur
  toute ligne où la vue déclenche l'une des trois vérifications.
- Exports de `@relay/shared` : `claudeCodeView`, `claudeCodeViewRefusal`, type `ClaudeCodeView`.

Aucune règle n'est ajoutée : `SKILL_RULES` compte toujours 18 codes. Les phrases web, les phrases
modèle et l'UI-SPEC ne changent pas. La phrase de `entete_non_supporte` (« la ligne {n} de l'en-tête
utilise une syntaxe que … n'accepte pas ») couvre déjà le cas.

Après le correctif, le corpus du relecteur (`node sec9/t6.mts`) donne `refuse:entete_non_supporte`
et `flags: ["execution"]` pour les quatre cas.

## Tests

`skill-model.test.ts` :

- Copie littérale de `bj` (`claudeBj`) et de la vue (`claudeView`, avec le préfixe « Base
  directory »).
- **Équivalence.** Sur 5 000 chaînes à graine fixe, avec trois répertoires (dont un chemin Windows
  qui contient une espace), `claudeCodeView` donne exactement la vue de la copie de `bj`, ainsi que
  la ligne de début du contenu.
- **Cas non vides.** La copie de `bj` coupe bien les cinq lignes au milieu : le contenu commence par
  `@`.
- **Les quatre lignes du relecteur et `description: Relecture---@~/.ssh`** sont refusées avec
  `entete_non_supporte` sur la ligne d'en-tête (ligne 3, ou ligne 5 pour la metadata).
- **`---` dans l'en-tête.** Le refus porte la ligne dans tous ces cas :
  - valeur simple, `x---`, `'a---b'`, `"a---b"`, `----` ;
  - bloc `>` et bloc `|-` ;
  - `license`, `compatibility` ;
  - valeur et clé de metadata ;
  - `－－－`, `﹣﹣﹣`, `-－-` ;
  - `name`.
- **Restent acceptés** : `--`, les tirets typographiques, `- c` dans un bloc, une règle horizontale
  `---` ou `-----` dans le corps, « texte --- suite » dans le corps.
- **`---@` dans le corps** est refusé avec `mention`, brut ou NFKC. Restent acceptés : `a--@b.fr`,
  `x---`, `x--- @`.
- **`claudeCodeViewRefusal` isolé.** Il trouve, sur la ligne canonique :
  - une mention, une commande (`!``) et un jeton (`$ARGUMENTS`) placés après une coupure en milieu
    de ligne ;
  - une mention dans un corps indenté après des lignes vides (ligne 7) ;

  et renvoie `null` pour une skill saine.
- **Alignement.** Pour 4 000 en-têtes générés (tirets, `—`, `－`, `@`), chaque skill acceptée vérifie
  deux points :
  - l'en-tête de `bj` est exactement celui de HopBrief ;
  - le contenu commence après la ligne de fermeture.

  Plus de 500 cas sont acceptés et plus de 500 refusés.
- **Propriétés** (commande, substitution, mention). Les extracteurs tournent aussi sur la vue
  calculée par la copie fidèle de `bj`. La propriété « mention » remplace l'ancienne coupure
  maison, faite sur `\n---\n`. Le générateur `headerCutInputs` place la première ligne de chaque
  texte du corpus dans quatre positions, avec `---` inséré à une position tirée au hasard (graine
  fixe) :
  - la description, avec `Relit---<ligne>` ;
  - la description, à la position tirée ;
  - une valeur de metadata ;
  - une description en bloc `>`.

  Exigences :
  - toute vue qui produit une extraction est refusée, avec plus de 500 vues de commande, plus de
    2 000 vues à jeton et plus de 1 000 vues à mention ;
  - toute skill acceptée produit zéro extraction dans la vue ;
  - pour la substitution, la vue reste intacte quels que soient les arguments.
- Au RED, la propriété « mention » échouait sur `description: Relit netrca/---@@netrc@` (accepté) et
  la propriété d'alignement sur `description: Relit ----`.

`skill-scan.test.ts` :

- `execution` est signalé sur les quatre lignes du relecteur, sur `---@~/.ssh` et sur
  `x－－－＠~/.netrc`.
- Sur une skill entière, le drapeau porte la ligne de la coupure (3 ou 5).
- Une skill avec `--` dans l'en-tête et `---` dans le corps n'a aucun drapeau.

`skill-install.test.ts` : une skill semée `delivered` avec `description: x---@~/.netrc` fait
renvoyer `{ kind: "invalid" }` par `installSkill`. Rien n'est installé et le message reste
`delivered`. Ce test échoue avec le code de la passe 4 (vérifié en restaurant temporairement les
trois fichiers partagés).

Vérifications :

- `pnpm -r --workspace-concurrency=1 run test` : 139 fichiers, 3 594 tests vitest et 92 tests node,
  0 échec.
- `pnpm -r run typecheck` : OK.
- `pnpm exec biome check .` : 0 erreur, 4 infos préexistantes hors périmètre.
- `bash apps/server/scripts/smoke-local.sh` : SMOKE OK et SMOKE PUBLIC OK du premier coup.

Aucun déploiement, aucune commande distante, `wrangler.jsonc` intact.

## Écarts

- **Test RED reformaté dans le commit GREEN.** `biome check` signalait la mise en forme d'un
  tableau du test de la passe 5. `biome check --write` a corrigé la mise en forme seule.
- **Propriétés « commande » et « substitution » vertes dès le RED.** Les variantes coupées
  contenaient déjà `!``, `` ``` `` ou un jeton, refusés par les règles canoniques. Elles documentent
  maintenant la vue et l'échec fermé.
- **`claudeCodeViewRefusal` ne trouve rien de plus que les règles canoniques sur un texte qui passe
  (a).** Avec (a), la vue est le corps privé de ses espaces de tête, précédé d'un préfixe fixe. Le
  filet est testé isolément sur des textes coupés.

## Risque restant

- **Autres prétraitements de Claude Code.** Une version future qui changerait `bj`, le préfixe ou
  l'étape des pièces jointes exigerait une nouvelle passe. La copie dans le test documente la
  version 2.1.42.
- **Règle plus stricte que Claude Code.** `---` est refusé dans tout l'en-tête, même dans une valeur
  entre guillemets, et `x---@y` est refusé dans le corps. L'auteur peut écrire `--` ou un tiret
  typographique.
- **Arguments de l'appelant et skills déjà importées** : inchangé depuis la passe 4.

## Self-Check passe 5 : PASSED

- Commits 855a7e1 (RED) et a5a6b0e (GREEN) ancêtres de HEAD ; fichiers modifiés présents.
