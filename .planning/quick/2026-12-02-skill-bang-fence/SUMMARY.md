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
