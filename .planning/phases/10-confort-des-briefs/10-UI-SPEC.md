---
phase: 10
slug: confort-des-briefs
status: approved
shadcn_initialized: false
preset: none
created: 2026-12-02
reviewed_at: 2026-12-02
---

# Phase 10 — UI Design Contract (versions, lists, actions, read once, templates)

Inherits every rule of the phase 2-9 contracts (`.planning/milestones/v1.0-phases/0[2-7]-*/0[2-7]-UI-SPEC.md`, `.planning/phases/08-*/08-UI-SPEC.md`, `.planning/phases/09-*/09-UI-SPEC.md`): tokens, shells (`app`, `focus`), components, the Untrusted invariants D100, French typography (`fr()`, U+00A0), Paris dates (`fmtDay`, `fmtTime`), app titles `{Page} — HopBrief`, one primary button per page, safe option first on decision pages (D27, D34, D35), the model-facing text contract of phase 4 (`assertServerAuthoredText`: no markdown, no imperative, no tool name in answers, plain URLs, ASCII spaces only), the copy mechanism of phase 8 (D127-D132, none on `/confirmer`), the skill notice D144 on every `/confirmer` variant, the diff markup of D140. Only the deltas below are new. Inputs: `10-CONTEXT.md` (F1-F14, G1-G36), `10-RESEARCH.md`.

## Binding inputs and defaults

### Owner / orchestrator decisions applied as written
F1-F14 of `10-CONTEXT.md`. Owner standing instruction « finis tout »: the defaults below are decided, not proposed.

### Defaults (decided under the standing instruction; changeable later without touching a DOM contract)

| ID | Decision | Rationale | Alternative kept for later |
|----|----------|-----------|----------------------------|
| D151 | **Vocabulary.** « nouvelle version », « version {n} », « remplacée » (earlier version); « liste d'envoi », « membres »; « actions à suivre », « avancement », « partager l'avancement »; « lecture unique », « Lire maintenant »; « modèle » with the labels « Passation de dossier », « Brief freelance », « Intégration ». Never « supprimé définitivement » about a read-once text beyond what the server does (« effacé de {produit} »). | One word per concept; honest about what is erased where. | — |
| D152 | **Tags** (D120 pattern, plain `Tag`, after the status tag, no icon): « Version {n} », « Lecture unique », « Liste » (sender side only), « Remplacée » (an earlier version whose text was erased), « Modèle » is a fact, never a tag. A row carries at most two kind tags (status + one kind; version wins over read-once, which cannot co-exist anyway). | The kind is secondary to the state. | — |
| D153 | **No new CSS class, no new token, no new icon.** Lists of checkboxes reuse `fieldset.choices` + one `ChoiceField` checkbox per item (distinct names); diffs reuse `SkillDiff` (its `label` prop says « Ce qui change entre la version {n−1} et la version {n} »); read-once notices are `Alert` kinds; progress is a `DefinitionList`. `test/helpers/css-classes.ts` is unchanged. | Phase-7 tokens only; no class-set edit. | — |
| D154 | **Decision page of a brief** (`/messages/:id`, delivered): adds facts « Modèle » (label) when set and « Actions à suivre » (« {n} actions ») when set; a **warn Alert** when read-once: lead « Brief à lecture unique. » body « Après la première lecture, sur ce site ou par votre Claude, son texte sera effacé de {produit} : ni vous ni {e-mail} ne pourrez le rouvrir. » | F9 « avant la lecture ». | — |
| D155 | **Decision page of a version** (delivered, version_no ≥ 2): h1 « Nouvelle version d'un brief »; lead « {e-mail} a envoyé la version {n} d'un brief que vous avez reçu le {jour}. » ; section h2 « Ce qui change » with `SkillDiff` (previous canonical vs this one; two context lines, folds); when the previous text is gone: « La version précédente n'est plus disponible : vous lirez le texte complet après acceptation. »; info Alert « Si vous acceptez cette version, le texte des versions précédentes est effacé de {produit} et votre Claude ne lira plus que celle-ci. »; forms « Refuser cette version » (secondary, first) · « Accepter cette version » (primary). | F2, F3, G11. | Side-by-side diff. |
| D156 | **Superseded states** (recipient): an earlier version not yet erased but superseded (a newer one is open): info Alert « Une version plus récente de ce brief existe. » + link « Voir la version {n} » (to the newer message); its accept form is hidden (refuse stays). An erased one (`superseded_at`): page « Version remplacée » (h1), body « Le texte de cette version a été effacé de {produit} le {jour}, quand vous avez accepté la version {n}. » + link. | G10, G12. | — |
| D157 | **Reading page deltas** (accepted brief): facts « Modèle » and, for a version, « Version » → « {n} (remplace la version du {jour}) » + the sentence « La version précédente a été effacée de {produit} quand vous avez accepté celle-ci. »; the actions part is shown inside the `UntrustedBlock` like the other parts (label « Actions à suivre »). | G2, G11. | — |
| D158 | **Actions section** (reading page, canon_v 4): h2 « Actions à suivre »; lead « Cochez ce qui est fait. Cette liste n'est visible que par vous, sauf si vous choisissez de partager l'avancement. »; `fieldset.choices` legend « Actions » with one checkbox per action, label = the action text through `UntrustedInline` prefixed by « {i}. »; secondary button « Enregistrer ». Then the **consent block** h3 « Partager l'avancement avec {e-mail} ? »: not shared → body « {e-mail} ne voit rien de ce que vous cochez. Si vous partagez, cette personne verra quelles actions sont faites et la date de la dernière mise à jour. Vous pourrez arrêter à tout moment. » + secondary button « Partager l'avancement »; shared → info Alert « Avancement partagé avec {e-mail} depuis le {jour}. » + secondary button « Ne plus partager ». Flash after POST: « Avancement enregistré. », « Avancement partagé. », « Avancement n'est plus partagé. » (the last as « Vous ne partagez plus l'avancement. »). **Amendment (quick 2026-12-03-phase10-review-fixes, F2):** on the recalled, expired and replaced pages, while a consent is still stored, a section h2 « Actions à suivre » keeps the info Alert « Avancement partagé avec {e-mail} depuis le {jour}. » and the « Ne plus partager » button (nothing of the brief or its actions); the withdrawal flash shows there too. | F8, G20. | — |
| D159 | **Read-once reading** (accepted, unread): no text on the GET page; h1 « Brief à lecture unique »; warn Alert lead « Une seule lecture possible. » body « Dès que vous l'ouvrez ici ou que votre Claude le lit, son texte est effacé de {produit}. Choisissez le moment : un ordinateur, le temps de le lire en entier. Pensez à noter ce dont vous aurez besoin. »; primary button « Lire maintenant (une seule fois) » (`POST /messages/:id/lire`). The POST answer is the reading page (no download button, copy button allowed) with an info Alert « Son texte vient d'être effacé de {produit}. Cette page ne pourra pas être rechargée. » and `Cache-Control: no-store`. Consumed: h1 « Brief à lecture unique, déjà lu »; body « Lu le {jour} à {heure}. Son texte a été effacé de {produit}. » (the surface of the read is not stored, so the sentence does not name it). | F9, G18. | — |
| D160 | **Lists pages.** `/listes` (app shell, `activeNav` contacts): h1 « Listes d'envoi »; lead « Une liste regroupe des contacts confirmés. Un brief envoyé à une liste part en un message séparé pour chaque membre : personne ne voit les autres membres ni le nom de la liste. »; list of `ListRow` (title = list name as plain text, meta « {n} membres · {k} recevraient un brief aujourd'hui »), link « Gérer » (hidden suffix « la liste {nom} »); create form `Field` « Nom de la nouvelle liste » + secondary button « Créer la liste »; empty state « Aucune liste pour le moment. »; cap reached: field error « Vous avez déjà {20} listes. Supprimez-en une pour en créer une autre. ». `/listes/:id`: h1 = the list name (plain text); fieldset legend « Membres » of checkboxes (label = verified e-mail, helper = safe display name with « nom choisi par ce contact »), one per active mutual contact, checked when a member; members whose contact ended listed below in a plain list « Ne recevront rien (contact terminé ou bloqué) : {e-mail} »; primary button « Enregistrer les membres »; rename `Field` + secondary button « Renommer »; link « Supprimer la liste » to `GET /listes/:id/supprimer` (focus shell: h1 « Supprimer la liste « {nom} » ? », body « Les messages déjà envoyés ne changent pas. », buttons « Garder la liste » (secondary, first, link) · « Supprimer » (primary)). Member cap: error « Une liste compte au plus {10} membres. ». Entry: `/contacts` header link « Listes d'envoi ». | G13, G14, G34. | Nav item later. |
| D161 | **`/confirmer/:id` list variant** (no copy button): h1 « Confirmer l'envoi à la liste ? »; lead « Rien ne part tant que vous n'avez pas confirmé. Chaque membre reçoit son propre message et ne voit pas les autres. »; facts « Liste » → name (plain text), « Membres qui le recevront » → `{n}`; plain `ul` of the verified e-mails that will receive it; when some won't: sentence « {k} membres de cette liste ne recevront rien (contact terminé ou bloqué). »; option notices (D163); content `UntrustedBlock` (self wording); if-confirm « Si vous confirmez : {n} messages partent, un par membre, chacun compté dans vos limites d'envoi. »; if-cancel; decision line « Vous confirmez l'envoi de ce brief ({taille}) à {n} personnes. »; hidden input `members`; buttons « Annuler l'envoi » (secondary, first) · « Envoyer à {n} personnes » (primary). 409 when the members changed: warn Alert « La liste a changé depuis l'affichage de cette page. Vérifiez les membres avant de confirmer. » and the page re-rendered with the new members. Capacity refusal: error Alert « Vos limites d'envoi ne permettent pas d'envoyer à {n} personnes maintenant. {phrase du plafond}. Rien n'est parti. » (request stays open). Result (200, also the decided view): h1 « Envoi à la liste terminé »; a list « {e-mail} : envoyé | déjà envoyé | non envoyé (limite d'envoi) | non envoyé (contact terminé) »; link « Voir vos envois ». | F6, G17. | — |
| D162 | **`/confirmer/:id` version variant**: h1 « Confirmer cette nouvelle version ? »; lead « Elle remplacera la version {n−1} envoyée le {jour} à {e-mail}. »; h2 « Ce qui change » + `SkillDiff` (self label « Ce qui change, texte que vous envoyez »); then the content block; if-confirm « Si vous confirmez : la version {n} part vers {e-mail}. Quand votre contact l'accepte, le texte des versions précédentes est effacé de {produit}. »; buttons « Annuler l'envoi » · « Envoyer la nouvelle version ». | F1, F3. | — |
| D163 | **Option notices on `/confirmer/:id`** (brief, version and list variants): fact « Modèle » → label; fact « Actions à suivre » → « {n} » (the actions are in the content block); info Alert when read-once: lead « Lecture unique. » body « Après sa première lecture, le texte sera effacé de {produit}. Vous ne pourrez pas le relire non plus. » | F9 « avant l'envoi ». | — |
| D164 | **Composer `/briefs/nouveau`** (app shell, `activeNav` envoyes): h1 « Écrire un brief » (version mode: « Nouvelle version d'un brief »); lead « Avant qu'il parte, vous vérifierez le texte exact sur la page suivante. »; section « Partir d'un modèle » with three links (`?modele=passation|freelance|integration`, current one marked `aria-current="true"` and the text « (choisi) ») and « Sans modèle »; `ChoiceField` radio « Destinataire » (contacts: label e-mail, helper safe name; then « Listes » options: label = list name, helper « {n} membres ») — version mode replaces the radio by the fact « Destinataire : {e-mail} »; six fields: « Titre » (`Field`), « Objectif », « Contexte », « Décisions », « Contraintes », « Questions ouvertes » (`TextAreaField` as it is, 8 rows: its `input--area` class is monospace, accepted for a structured text so that no class is added, D153); each field shows the template guidance as its helper; « Actions à suivre (facultatif) » `TextAreaField` helper « Une action par ligne, 10 au plus. Votre contact pourra les cocher. »; checkbox « Lecture unique : le texte sera effacé après la première lecture » (helper « Impossible avec des actions à suivre. »; absent in version mode); primary button « Vérifier avant l'envoi ». Errors: error summary + field error with the rule sentence; every typed value kept. No contact and no list: empty state « Vous n'avez pas encore de contact confirmé. » + link « Ajouter un contact ». Entries: `/envois` header link « Écrire un brief »; `/envois/:id` button « Envoyer une nouvelle version » (secondary) when eligible. | F10, G22. | Rich editor (rejected). |
| D165 | **Sender detail `/envois/:id` deltas**: facts « Modèle », « Version » → « {n} » + link « Version précédente » (to the earlier message's `/envois/:id`), « Envoyé via une liste » (no list name); read-once: info Alert « Brief à lecture unique : son texte n'est pas affiché, ni avant ni après sa lecture. » and no text section, no download; state after the read « Lu le {jour} à {heure}, texte effacé ». Actions section h2 « Actions à suivre »: no consent → « {e-mail} n'a pas choisi de partager l'avancement. »; consent → « {k} sur {n} faites (mise à jour le {jour} à {heure}) » + `ol` « {i}. {texte} : faite | à faire » (text through `UntrustedInline`? no: the sender's own text, shown as in the content block; once erased: « Action {i} : faite | à faire »). Earlier version erased by an accepted newer one: Tag « Remplacée » + sentence « Texte effacé le {jour} : votre contact a accepté la version {n}. ». **Amendment (quick 2026-12-03-phase10-review-fixes, F1/F2):** an accepted version offers no recall (only a delivered one does); a recalled, expired or replaced brief with actions shows « Ce brief est fermé : son avancement n'est plus affiché. » in place of the consent sentence, and nothing of the progress. | G21, G25. | — |
| D166 | **`/envois-en-attente`** row of a held list: title « Liste ({n} membres) » (no list name), Tag « Liste »; held version: Tag « Version {n} ». | G25. | — |
| D167 | **Model-facing text** (see table below): every new sentence is server-authored; a list name, a member address, a template heading written by a sender, an action text never appear outside the markers of `open_message`. | I2, I3. | — |
| D168 | **Step / count rule** (D149 extended): every number announced in a heading or a button (« Envoyer à {n} personnes », « {k} sur {n} faites ») is computed from the rendered items. | Honest counts. | — |

## Design System

Unchanged (phase-7 tokens, Geist and Geist Mono, teal 195, dark first). Registry: none. No new token, no new icon, **no new CSS class** (D153).

### Components added / changed

| Component | Change | Accessibility |
|-----------|--------|---------------|
| `SkillDiff` | reused for briefs with a brief label (no markup change) | unchanged (sign visible and spoken) |
| `ChecklistField` (new, composition only) | `<fieldset class="choices"><legend>{legend}</legend>` + one `ChoiceField type="checkbox"` per item, names `{prefix}-{i}` | native checkboxes, legend names the group |
| `OptionFacts` (new, composition only) | `DefinitionList` rows « Modèle », « Actions à suivre », « Version » + the read-once `Alert` | — |

## Route and page inventory (deltas)

| ID | Route | Change |
|----|-------|--------|
| P85 | `GET /listes`, `POST /listes` | new (D160); POST creates, 303 `/listes/:id?msg=creee`; 422 name rule or cap |
| P86 | `GET /listes/:id`, `POST /listes/:id/membres`, `POST /listes/:id/renommer` | new (D160); owner only, else the 404 page; 303 back with `?msg=` |
| P87 | `GET /listes/:id/supprimer`, `POST /listes/:id/supprimer` | new (D160); 303 `/listes?msg=supprimee` |
| P88 | `GET /briefs/nouveau`, `POST /briefs/nouveau` | new (D164); 303 `/confirmer/:id`; 422 refusal re-render; 413 too large; 409 held-request cap (phase-4 wording) |
| P89 | `GET /messages/:id` (brief, delivered) | D154; version D155; superseded D156 |
| P90 | `GET /messages/:id` (brief, accepted) | D157, D158; read-once D159 (no text) |
| P91 | `POST /messages/:id/lire` | new: read-once consumption (D159); 200 reading page, `no-store`; already read → 303 `/messages/:id` |
| P92 | `POST /messages/:id/actions`, `POST /messages/:id/avancement` | new (D158): 303 `/messages/:id?msg=…#actions` |
| P93 | `GET /messages/:id/original.md` | 404 page for a read-once message (both people) |
| P94 | `GET /confirmer/:id` | variants D161 (list), D162 (version), notices D163 |
| P95 | `POST /confirmer/:id/envoyer` | list fan-out (G17), version commit; result page D161 |
| P96 | `GET /envois`, `GET /envois/:id` | D152 tags, D165; header link « Écrire un brief » |
| P97 | `GET /envois-en-attente` | D166 |
| P98 | `GET /contacts` | header link « Listes d'envoi » |

Log route templates added (G27): `/listes`, `/listes/:id`, `/listes/:id/:action`, `/briefs/nouveau`. Sign-in `next` allow-list gains `/listes`, `/listes/ls_…`, `/briefs/nouveau`.

## Copywriting Contract

### Web (French, `fr()` applied)
All strings of D154-D166 above are the contract. Additional refusal sentences (page prefix « Brief refusé : » in the error summary, the same sentence in the field error):

| Rule | Sentence |
|------|----------|
| template heading missing | « le modèle {label} attend la rubrique « {rubrique} » au début d'une ligne du champ {champ}. » |
| action empty / too long / multiline / control / unicode | « l'action {i} est vide. » / « l'action {i} dépasse 300 caractères. » / « l'action {i} doit tenir sur une ligne. » / « l'action {i} contient un caractère de contrôle. » / « l'action {i} contient un caractère Unicode invalide. » |
| too many actions | « 10 actions au plus. » |
| read-once with actions | « un brief à lecture unique ne peut pas avoir d'actions à suivre. » |
| read-once too large (10-05, B6) | « un brief à lecture unique doit tenir dans une seule page de lecture pour Claude, et celui-ci est trop volumineux. » |
| version identical | « cette version est identique à la précédente. » |
| version unavailable | « ce brief ne peut plus recevoir de nouvelle version (rappelé, refusé, expiré, à lecture unique, ou une version plus récente existe). » |
| too many versions | « ce brief a déjà 20 versions. Envoyez plutôt un nouveau brief. » |
| list name | « le nom d'une liste tient sur une ligne, entre 1 et 60 caractères. » / « vous avez déjà une liste de ce nom. » |
| no destination | « choisissez un destinataire ou une liste. » |
| `/confirmer` version, previous text gone (10-06) | « Le texte de la version précédente n'est plus disponible : aucune comparaison n'est possible. » (in place of the diff) |
| `/confirmer` version, lead when the previous message cannot be read as the sender's own (10-06) | « Elle remplacera la version {n−1} de ce brief, envoyée à {e-mail}. » |
| `/confirmer` version closed in between (10-06, 409 page) | h1 « Ce brief ne peut plus partir » · body « Le brief que cette version remplace n'est plus disponible pour une nouvelle version (rappelé, refusé, expiré, ou remplacé par une version plus récente), ou ce destinataire n'est plus l'un de vos contacts. Rien n'est parti. » · link « Voir mes envois » (`/envois`) |
| `send_brief_version` held answer (10-06) | the phase-4 lines (first, duplicate, reason of the cause, recipient with size) then « Nouvelle version {n} d'un brief envoyé le {AAAA-MM-JJ}. », the confirmation line and the validity line |
| `send_brief_version` too many versions, log (10-06) | the refusal is logged as `refused_version_unavailable` (no dedicated log value; the sentence tells the cause) |

### Model-facing text (phase-4 contract: no markdown, no imperative, no tool name in answers, plain URLs, ASCII spaces)

| Where | Text |
|-------|------|
| `get_brief_template` title / description | « Lire la structure d'un modèle de brief » / « Renvoie la structure d'un modèle de brief proposé par le service (passation de dossier, brief freelance, intégration) : pour chaque champ, les rubriques attendues. Un brief envoyé avec ce modèle doit commencer une ligne de chaque champ par ses rubriques. » |
| `get_brief_template` answer | first line « Modèle {label} : rubriques attendues par champ. »; then per field « {Champ} : {guidance} Rubriques : {rubrique 1} ; {rubrique 2}. » (or « Aucune rubrique imposée. »); last line « Le service vérifie la présence de ces rubriques au début d'une ligne de chaque champ. » |
| `send_message` new input descriptions | `template`: « Identifiant d'un modèle de brief : passation, freelance ou integration. Les rubriques du modèle doivent ouvrir une ligne de chaque champ. »; `read_once`: « Brief à lecture unique : son texte est effacé après la première lecture par le destinataire, sur le site ou par son Claude. L'expéditeur ne peut pas le relire. »; `actions`: « Actions à suivre, une par élément, 10 au plus, 300 caractères chacune. Le destinataire peut les cocher sur le site et choisit seul s'il partage l'avancement. » |
| `send_message` option refusal (invitation) | « Brief refusé : le modèle, la lecture unique et les actions s'appliquent seulement à un contact confirmé. Rien n'a été envoyé. » |
| `send_message` receipt additions | « Lecture unique : le texte sera effacé après la première lecture. » ; « Modèle : {label}. » ; « Actions à suivre : {n}. » |
| `send_brief_version` title / description | « Envoyer une nouvelle version d'un brief » / « Envoie une nouvelle version d'un brief que l'utilisateur a déjà envoyé, au même destinataire et dans le même fil. Le destinataire voit ce qui change avant de l'accepter ; ensuite son Claude ne lit plus que la dernière version. Après la lecture d'un message reçu, l'envoi est mis en attente jusqu'à confirmation de l'utilisateur sur une page web. » |
| `send_brief_version` receipt / refusals | « Version {n} envoyée à {e-mail} — identifiant {id}, {taille} caractères, empreinte SHA-256 {sha}. Elle remplace la version envoyée le {jour}. Envois effectués : {k}. » ; « Version refusée : ce brief ne peut plus recevoir de nouvelle version. Rien n'a été envoyé. » ; « Version refusée : le texte est identique à la version précédente. Rien n'a été envoyé. » ; « Version refusée : ce brief a déjà 20 versions. Rien n'a été envoyé. » |
| `send_to_list` title / description | « Envoyer un brief à une liste » / « Envoie un brief à chacun des membres d'une liste d'envoi de l'utilisateur, désignée par son nom : un message séparé par membre. Chaque envoi à une liste attend la confirmation de l'utilisateur sur une page web, qui montre les destinataires. » |
| `send_to_list` held answer | « Envoi à une liste de {n} membres en attente de confirmation. Rien n'est parti. Confirmation sur la page {url} avant {HH:MM} UTC. » (+ « Une demande identique était déjà ouverte. » when existing) |
| `send_to_list` refusals | « Aucune liste de ce nom n'est utilisable : rien n'a été envoyé. Les listes se gèrent sur la page {base}/listes. » (unknown and empty share one sentence) |
| URL allow-list (10-09, B4) | The refusal above is the only model-facing text that carries `{base}/listes` (the whole page of the send lists: no query, no list id). The server-authored URL allow-list of `test/helpers/compromised-model.ts` gains exactly that form, with a comment citing this row; nothing broader. The held answer of `send_to_list` adds one reason line (« Raison : chaque envoi à une liste est confirmé par l'utilisateur sur une page web avant de partir. », or the read / skill reason after a taint) between the duplicate line and the confirmation line: fixed text, no member data. |
| `list_inbox` row sentences | « Lecture unique : le texte sera effacé après la première lecture. » ; « Version {n} : remplace la version reçue le {jour}. » ; « Modèle : {label}. » ; « Contient {n} actions à suivre. » |
| `open_message` header lines | read-once: « Brief à lecture unique : son texte vient d'être effacé du service ; il ne pourra plus être rouvert, ni ici ni sur le site. » ; version: « Version {n} de ce brief ; elle remplace la version reçue le {jour}. » ; superseded refusal: « Une version plus récente de ce message existe : {base}/messages/{id} » ; already read once: the uniform not-found text |
| `open_message` read-once too large (10-05, B6) | « Ce brief à lecture unique est trop volumineux pour tenir dans une seule réponse : il n'a pas été ouvert et son texte est conservé. Il se lit sur {base}/messages/{id}. » |
| `list_sent` row sentences | « Version {n}. » ; « Lecture unique. » / « Lecture unique, lu : texte effacé. » ; « Envoyé via une liste. » ; « Remplacée par une version acceptée. » ; under consent only: « Avancement partagé : {k} sur {n} actions faites. » |

## Interaction and motion
No script beyond the phase-8 copy script (copy buttons where D127-D132 apply, never on `/confirmer`, allowed on the read-once reading answer). Every form is a same-origin POST with the phase-2 origin check. No motion added.

## Accessibility (WCAG 2.1 AA delta)
- Diffs: sign visible and spoken (D140 unchanged); the label says which versions are compared.
- Checklists: native checkboxes in a `fieldset` with a `legend`; each label carries the action number.
- Read-once: the irreversible button is primary and its consequence is stated in the warn Alert immediately before it (no hidden consequence); the POST answer starts with the info Alert announcing the erasure.
- List confirmation: the count in the button equals the number of `li` (D168).
- 320 px: no table added; long e-mails wrap (`EmailAddress`).

## UI Considerations
- The list name is the owner's own text: shown as plain escaped text on the owner's pages only; never on a recipient's page, an e-mail, a log line or a tool answer.
- Template guidance appears as field helpers only; it is server text.
- Read-once pages must never be cached or prefetched into the text: the GET carries no text.

## Post-build review gate
`/gsd-ui-review` after 10-12: the six pillars on `/listes`, `/listes/:id`, `/briefs/nouveau`, `/confirmer` (list and version), `/messages/:id` (version decision, read-once, actions), `/envois/:id` (progress, read-once).

## Checker Sign-Off
- [x] Dimension 1 Copywriting: every new visible string is in this contract; no promise beyond the server's acts (« effacé de {produit} »).
- [x] Dimension 2 Visuals: one primary per page; safe option first on every decision page (refuse before accept, cancel before send, keep before delete).
- [x] Dimension 3 Color: no new colour; diff colours only reinforce signs.
- [x] Dimension 4 Typography: phase-7 scale; `fr()` on web strings; ASCII spaces in model text.
- [x] Dimension 5 Spacing: existing flow classes only; no new class (D153).
- [x] Dimension 6 Registry safety: no registry, no new dependency.

**Approval:** approved 2026-12-02 (planning delegate, inline UI check: 6/6 dimensions pass; one fix applied during the check — the composer's six fields keep `TextAreaField` (monospace) rather than introducing a new non-monospace class, to honour D153).
