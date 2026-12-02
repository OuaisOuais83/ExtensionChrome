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
