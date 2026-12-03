---
quick_id: 2026-12-03-phase10-review-fixes
phase: 10
subsystem: briefs-comfort
tags: [security, recall, versions, consent, read-once, canonical]
status: complete
date: 2026-12-03
finding: revue de sécurité de la phase 10 (1 MEDIUM, 2 LOW, 1 mineur)
branch: claude/friendly-wright-4kg7lv
plan_head_before: 0d07df0c7a94d8b94e058676e72bdaab767b9b15
commits:
  - 9849d1e test(quick-p10r) RED — une version n'est rappelable qu'avant son acceptation (F1)
  - cf0d446 fix(quick-p10r) GREEN — version rappelable seulement « delivered » (F1)
  - 99f03a0 test(quick-p10r) RED — consentement d'avancement après fermeture (F2)
  - 59cfa50 fix(quick-p10r) GREEN — un brief fermé ne garde aucun consentement (F2)
  - 49d98b8 test(quick-p10r) RED — lecture unique web, rien d'effacé avant la page (F3)
  - 9d8baa2 fix(quick-p10r) GREEN — page construite avant l'effacement (F3)
  - 65fa09b test(quick-p10r) RED — ligne « ## Actions à suivre » réservée (F4)
  - d920e03 fix(quick-p10r) GREEN — reserved_heading dans validateBrief (F4)
key-files:
  created:
    - apps/server/test/recall-version.test.ts
    - apps/server/test/consent-closed.test.ts
    - apps/server/test/read-once-web-failure.test.ts
    - apps/server/test/canonical-collision.test.ts
  modified:
    - apps/server/src/core/message-state.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/core/action-progress.ts
    - apps/server/src/core/version.ts
    - apps/server/src/core/retention.ts
    - apps/server/src/core/read-once.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/pages/message.tsx
    - apps/server/src/pages/envois.tsx
    - apps/server/src/pages/securite.tsx
    - apps/server/src/read/model-text.ts
    - packages/shared/src/brief.ts
    - packages/shared/src/brief-actions.ts
    - packages/shared/src/reply.ts
    - .planning/phases/10-confort-des-briefs/10-UI-SPEC.md
---

# Quick task 2026-12-03 : correctifs de la revue de sécurité de la phase 10

Les reproductions du relecteur (`scratchpad/sec10/recall-bypass.sec.test.ts`, `consent.sec.test.ts`)
sont devenues des tests réels dans `apps/server/test`. Pour chaque constat : RED d'abord (le test
échoue sur le code d'avant), puis GREEN.

## F1 — MEDIUM : un rappel après une version effaçait une version déjà lue

**Scénario.** A envoie v1, B l'accepte et son Claude la lit (v1 n'est plus rappelable). A envoie v2,
B l'accepte : le lot d'acceptation efface v1. A rappelle aussitôt v2 (acceptée, non lue) : B n'a plus
rien, alors que v1 ne pouvait plus être rappelée.

**Décision.** Une version (`version_no` non nul) n'est rappelable que tant qu'elle est `delivered` ;
son acceptation est le point de non-retour, comme la lecture pour un brief racine.

**Réalisation.**
- `recallMessage` : `AND (version_no IS NULL OR state = 'delivered')` dans le WHERE de l'UPDATE ;
  l'issue d'un refus sur une version acceptée est `too_late`.
- `isRecallable` prend `version_no` (champ requis) : `toSentRow.recallable`, `/envois/:id`,
  `/envois/:id/rappeler` (redirection 303) et `list_sent` suivent la même règle que l'instruction SQL.
- Page de lecture du destinataire : la phrase « l'expéditeur peut le rappeler » n'apparaît plus pour
  une version acceptée.
- `/securite` : « Dès que vous l'avez acceptée, une nouvelle version ne peut plus être rappelée par son
  expéditeur, même si votre Claude ne l'a pas encore lue. » (texte exact testé).

**Tests.** `recall-version.test.ts` : scénario du relecteur ; version encore `delivered` rappelable
avec v1 intacte ; brief racine inchangé ; pages expéditeur et destinataire. Tests existants modifiés
délibérément : `version-reads.test.ts` « a newer version accepted then recalled… » devient « once
accepted, can no longer be recalled » (issue `too_late`, v1 effacée à l'acceptation, v2 lisible) ;
`sent.test.ts` passe `version_no` à `isRecallable` et gagne le cas version.

## F2 — LOW : retrait du consentement impossible après fermeture, avancement figé chez l'expéditeur

**Décision (a + b).**
- (a) `setConsent(share = false)` : WHERE `id = ? AND recipient_id = ? AND canon_v = 4 AND
  action_count > 0`, quels que soient l'état, le texte et la validité. Accorder reste limité à un brief
  ouvert (`WRITABLE`). Les pages « remplacée » et « fermée » (rappelée, expirée) gardent, tant qu'un
  consentement est stocké, une section « Actions à suivre » avec l'Alert « Avancement partagé avec … »
  et le bouton « Ne plus partager » (rien du brief ni des actions) ; le flash de retrait s'y affiche.
  `progressRefused` renvoie aussi la page remplacée vers elle-même (303) au lieu du 404.
- (b) `CLEAR_PROGRESS_SET` (`progress_shared_at = NULL, actions_done = 0, progress_updated_at = NULL`)
  dans le même lot que le rappel (même UPDATE), que l'effacement par une version acceptée
  (`eraseEarlierVersionsStatements`) et que la purge horaire (5e instruction bornée : briefs v4 avec
  actions, état fermé ou `superseded_at` non nul ; elle nettoie aussi les lignes fermées par le code
  d'avant). `progressForSender(db, id, senderId, now)` exige en plus `state IN ('accepted','read') AND
  expires_at > now AND superseded_at IS NULL` : rien pour un brief fermé, même avant le passage
  horaire. Les coches sont effacées elles aussi : aucune page ne les montre après fermeture, ce qui
  reste conforme à l'UI-SPEC.
- `/envois/:id` : pour un brief rappelé, expiré ou remplacé, la section dit « Ce brief est fermé : son
  avancement n'est plus affiché. » au lieu de « … n'a pas choisi de partager l'avancement. ».
- `/securite` : « … ce choix se retire à tout moment sur la page du message, même après la fermeture
  du brief : l'expéditeur ne voit alors plus rien de l'avancement, pas même un nombre. Il n'en voit
  plus rien non plus quand le brief est rappelé, expire ou est remplacé par une version acceptée. »
- `10-UI-SPEC.md` : amendements de D158 et D165.

**Tests.** `consent-closed.test.ts`, 8 cas : rappel ; version acceptée ; expiration lue avant purge
puis purge ; nettoyage d'une ligne héritée ; retrait sur brief rappelé et expiré, jamais d'octroi ;
personne d'autre ne retire ; formulaire sur la page expirée avec POST et flash ; formulaire sur la
page remplacée. Test existant modifié délibérément : `action-progress.test.ts` « keeps the progress
as numbers only once the text is recalled… » devient « shows nothing of the progress once the brief
is recalled or expired » ; ses appels à `progressForSender` passent `now`.

## F3 — LOW : la lecture unique web effaçait avant de construire la page

**Réalisation.** Le `render` de `consumeReadOnce` peut être asynchrone et il est attendu. Dans
`messageReadOncePost`, `threadFor` et le rendu complet de la page (`renderPage`) se font dans ce hook,
avant le lot qui efface. Un échec (exception ou rejet) sort de `consumeReadOnce` sans rien effacer. La
réponse renvoyée est la page construite dans le hook.

**Tests.** `read-once-web-failure.test.ts` : `worker.fetch` en processus avec un D1 qui échoue sur la
requête du fil (`dbFailingOn(/OR m\.thread_id = \?1/)`) : aucun 200, aucun texte, `read_at` nul,
chiffré et clé intacts ; la lecture suivante montre le texte puis l'efface. Un `render` qui rejette
n'efface rien.

## F4 — mineur : collision des formes canoniques v1 et v4

**Choix (le moins disruptif).** Les formes canoniques ne changent pas : hachages et ids existants
intacts. `validateBrief` refuse, dans un champ de corps, une ligne exactement égale à
`## Actions à suivre` (raison `reserved_heading`, erreur de champ). Phrase partagée par
`send_message`, `send_to_list`, `send_brief_version` et le compositeur web : « le champ {champ}
contient une ligne identique au titre réservé aux actions à suivre ». La constante est définie une
fois dans `brief.ts` (`ACTIONS_HEADING_LINE`, réexportée sous le nom `ACTIONS_HEADING`), sans cycle
d'import ; `ReplyRefusal` exclut la nouvelle raison.

**Tests.** `canonical-collision.test.ts` : la collision documentée ; le refus dans les cinq champs de
corps (LF et CRLF) ; les variantes proches acceptées ; forme canonique v1 inchangée ; refus par le cœur
d'envoi et par l'outil, sans écho de la valeur.

## Notes sans changement de code (demandées)

- `send_brief_version` garde `holdPolicy: "after-read"` : même risque que `send_message` vers le même
  contact. Le destinataire d'une version est déjà un contact confirmé de l'expéditeur, et la version
  passe par la même politique egress (retenue après lecture).
- `list_sent` qui affiche « Envoyé via une liste » à côté de chaque destinataire ne montre à
  l'expéditeur que ses propres données (ses envois, ses destinataires). Rien ne part vers un tiers et
  le nom de la liste n'est jamais rendu.

## Vérification

- `pnpm -r --workspace-concurrency=1 run test` : 156 fichiers, 4 066 tests vitest et 92 tests node,
  tous verts (sortie 0).
- `pnpm -r run typecheck` : OK (shared et server).
- `pnpm exec biome check .` : aucune erreur (4 infos préexistantes hors périmètre :
  `copier-script.test.ts`, `copier-script.ts`, `skill-model.test.ts`).
- `bash apps/server/scripts/smoke-local.sh` (un seul lancement, sans 429) : `SMOKE OK` puis
  `SMOKE PUBLIC OK http://localhost:8787`, sortie 0 ; le `wrangler dev` lancé par le script s'est
  arrêté avec lui.
- Aucun déploiement, aucune commande distante, `wrangler.jsonc` intact, aucune migration.

## Écarts

1. **[Rule 2] Phrase de l'expéditeur pour un brief fermé** : sans elle, `/envois/:id` aurait affiché
   « … n'a pas choisi de partager l'avancement » pour un brief dont le partage vient d'être effacé par
   sa fermeture, ce qui serait faux. Nouvelle phrase « Ce brief est fermé : son avancement n'est plus
   affiché. » (UI-SPEC D165 amendé).
2. **[Rule 2] Garde de lecture dans `progressForSender`** : en plus de l'effacement dans les lots, la
   requête exige un brief ouvert, pour que « rien pour un brief fermé » soit vrai dès l'expiration et
   pas seulement après la purge horaire. Signature changée (`now` requis), deux appelants mis à jour.
3. **[Rule 1] Issue du rappel** : un rappel refusé sur une version acceptée est journalisé `too_late`
   (au lieu de `already_closed`) ; la page affiche toujours le flash « rappel impossible ».

## Self-Check: PASSED

- Fichiers de test créés présents : `recall-version.test.ts`, `consent-closed.test.ts`,
  `read-once-web-failure.test.ts`, `canonical-collision.test.ts`.
- Commits 9849d1e, cf0d446, 99f03a0, 59cfa50, 49d98b8, 9d8baa2, 65fa09b, d920e03 présents sur la
  branche `claude/friendly-wright-4kg7lv`.
