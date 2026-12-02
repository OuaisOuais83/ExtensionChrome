---
phase: 9
slug: partage-de-skills-tranche-a
status: approved
shadcn_initialized: false
preset: none
created: 2026-12-02
reviewed_at: 2026-12-02
---

# Phase 9 — UI Design Contract (skills of one file: send, examine, install, withdraw)

Inherits every rule of the phase 2-8 contracts (`.planning/milestones/v1.0-phases/0[2-7]-*/0[2-7]-UI-SPEC.md`, `.planning/phases/08-*/08-UI-SPEC.md`): tokens, shells (`app`, `focus`), components, the Untrusted invariants D100, French typography (`fr()`, U+00A0), Paris dates (`fmtDay`, `fmtTime`), app titles `{Page} — HopBrief`, one primary button per page, safe option first on decision pages (D27, D34, D35), the model-facing text contract of phase 4 (`assertServerAuthoredText`), the copy mechanism of phase 8 (D127-D132: `CopyButton` inside `CopyField` / `CommandBlock`, CSP follows content, none on `/confirmer`). Only the deltas below are new. Inputs: `09-CONTEXT.md` (E1-E12, S1-S24), `09-RESEARCH.md`.

## Binding inputs and defaults

### Owner / orchestrator decisions applied as written
E1-E12 of `09-CONTEXT.md`. Owner standing instruction « finis tout »: the defaults below are decided, not proposed.

### Defaults (decided under the standing instruction; changeable later without touching a DOM contract)

| ID | Decision | Rationale | Alternative kept for later |
|----|----------|-----------|----------------------------|
| D133 | **Vocabulary.** « une skill » (feminine); the sender « envoie » and « retire »; the recipient « examine », « installe », « refuse », « marque comme retirée de son Claude ». The format is named once, on `/skills/envoyer`: « au format Agent Skills ». Never « Claude Skills », « skills Claude », « sûre », « vérifiée », « sécurisée » about a skill's content. « Empreinte » for the SHA-256, « signalements » for the heuristic flags. | One word per concept; no promise about content; brand rule (research §5). | — |
| D134 | **Skill tag.** Rows of `/messages`, `/envois`, `/envois-en-attente` and `/skills` that are skills carry a plain `Tag` « Skill » after the status tag (D120 pattern). No icon. | The kind is secondary to the state. | — |
| D135 | **`SkillSource`**: the raw text in an ordered list, one `<li class="skill-line" id="L{n}">` per line, line number visible in a gutter (CSS counter, `aria-hidden` not needed: the number is part of the list semantics), monospace, `white-space: pre-wrap; overflow-wrap: anywhere`, invisible characters through `markInvisible`, no Markdown, no link, no HTML. Wrapped in the Untrusted frame semantics: a group labelled « Texte brut de SKILL.md, écrit par {e-mail}, non vérifié » (recipient) or « Texte brut de SKILL.md, contenu non vérifié » (sender's own confirmation, D28 self variant wording). A flagged line carries after its number a `<span class="marker">signalée</span>`. | M3, E7; flags point to lines without colour alone (WCAG 1.4.1). | Syntax colouring (rejected: rendering). |
| D136 | **`SkillFlags`**: heading « Signalements ({n}) » (h2), fixed lead « Cette analyse cherche quelques motifs connus. Elle ne garantit rien : une skill sans signalement peut quand même être dangereuse. », list items « Ligne {n} : {libellé} » each a link to `#L{n}` (link text carries the line). With zero flags: heading « Signalements (0) » and the sentence « Aucun motif connu trouvé. Cette analyse ne garantit rien. ». At most 200 items listed, then « … et {k} autres signalements ». Never a badge, a check icon, the success tone or the words « sûr », « sans danger », « OK ». The list uses the info tone (no Alert colour). | M11, P10. | — |
| D137 | **Manifest** (`DefinitionList`): « Fichier » → `SKILL.md`; « Taille » → `{n} octets`; « Empreinte SHA-256 » → `CommandBlock` (copy button except on `/confirmer`, C13); « Calculée par » → « {produit}, au moment de l'envoi. Elle n'est pas signée par l'expéditeur. » | E6, M8. | Signature line with SEAL-01. |
| D138 | **Recipient preview** (`/messages/:id`, skill not yet decided, focus shell): h1 « Examiner cette skill avant de l'installer »; identity card caption « Skill envoyée par » + verified e-mail + « contact depuis le {jour} »; facts « Nom » (`UntrustedInline`), « Reçue le » {jour} à {heure}; **warn Alert** (M12) lead « Une skill donne des consignes que votre Claude suivra dans toutes vos conversations, sans vous redemander. » body « Installez-la seulement si vous faites confiance à {e-mail} et si vous avez lu tout ce qu'elle contient. Elle peut aussi demander à votre Claude d'agir avec vos autres connecteurs (e-mail, documents) : {produit} ne contrôle que ses propres envois. »; **info Alert** « Tant qu'une skill reçue est installée, chaque envoi {produit} depuis votre Claude vous sera demandé en confirmation sur le web. »; version section (D140) when it applies; `UntrustedBlock` part « Description »; `SkillFlags`; manifest; `SkillSource`; decision line « Vous décidez pour cette skill ({taille}) de {e-mail}. »; helper under the forms « L'installation se termine dans Claude : la page suivante donne le fichier et les étapes. »; forms « Refuser cette skill » (secondary, first, existing `/refuser`) · « Installer cette skill » (primary, `/installer`). | M2, M3, M12, I2 (web only). | — |
| D139 | **Installed skill page** `/skills/:id` (app shell, `activeNav` none): h1 « Skill installée »; facts « Nom » (`UntrustedInline`), « Envoyée par » {e-mail vérifié}, « Installée le » {jour}; section « Importer la skill dans Claude, en {n} étapes » (`Steps`, n computed from the list, D149) with the primary button « Télécharger la skill (.zip) » (`download` icon) inside step 1; note « Sur un téléphone : ouvrez cette page sur un ordinateur pour importer la skill. »; `Details` « Si l'import est refusé » (« Exécution de code et création de fichiers » in Paramètres > Fonctionnalités; Team or Enterprise: ask the owner of the organisation); sentence « Dans Claude Code connecté au même compte claude.ai, la skill arrive d'elle-même. »; section « Tant qu'elle est installée » (hold explanation); section « Vous l'avez retirée de votre Claude ? » (checkbox « J'ai supprimé ou désactivé cette skill dans Claude », button « Marquer comme retirée de mon Claude », secondary, helper « {produit} ne peut pas le vérifier. Après ce clic, vos envois ne demanderont plus de confirmation à cause de cette skill, et {produit} efface sa copie. »); manifest; `Details` « Revoir le texte de la skill » (`SkillSource`). States: **withdrawn** (warn Alert lead « Retirée par {e-mail} le {jour}. » body « Désactivez-la dans Claude : Personnaliser > Skills, puis le bouton de sa ligne. {produit} ne peut pas retirer une skill de votre Claude : elle y reste tant que vous ne la désactivez pas. »; download hidden; mark-removed section kept); **marked removed** (info: « Marquée retirée de votre Claude le {jour}. {produit} n'en garde plus de copie. », no download, no source); **replaced** (info « Remplacée par la version installée le {jour}. » + link « Voir la nouvelle version »). | E9, E11, S12, S20. | Screenshots in the steps (owner check). |
| D140 | **Version section** (preview, D138): heading « Nouvelle version d'une skill installée »; lead « {e-mail} vous a déjà envoyé une skill de ce nom, installée le {jour}. Rien ne se met à jour tout seul : si vous installez cette version, elle remplace l'ancienne sur {produit}, puis vous l'importez à nouveau dans Claude. »; `SkillDiff`: ordered list of lines, each prefixed by a visible sign `+` (added), `−` (removed) or nothing, with a hidden suffix « ajoutée » / « retirée »; unchanged runs show two lines of context and fold the rest into « … {n} lignes inchangées »; above 2 000 changes: « Trop de différences pour un affichage ligne à ligne : relisez le texte complet ci-dessous. » Colour only reinforces the sign (diff-add uses `--color-ok`, diff-del `--color-danger`, text colour only, no fill). | M9, S14. | Side-by-side view. |
| D141 | **`/skills`** (app shell): h1 « Vos skills reçues »; lead « Les skills que vous avez installées depuis {produit}. Une skill installée reste dans votre Claude jusqu'à ce que vous la désactiviez. »; hold banner (info Alert) when at least one is active: « Une skill reçue est installée : chaque envoi depuis votre Claude passe par une confirmation sur le web. »; list of `ListRow`: title = sender's verified e-mail, tags (status: « Installée », « Retirée par l'expéditeur », « Marquée retirée », « Remplacée »; then D134 « Skill » omitted here as redundant), meta « Nom : {UntrustedInline} · installée le {jour} », link « Voir » (hidden suffix « la skill de {e-mail} installée le {jour} »); empty state « Aucune skill reçue. » + link « Envoyer une skill ». | S19. | — |
| D142 | **Deposit** `/skills/envoyer` (app shell): h1 « Envoyer une skill à un contact »; lead « Une skill d'un seul fichier, SKILL.md, au format Agent Skills. Avant qu'elle parte, vous vérifierez sur la page suivante le texte exact et son empreinte. »; `ChoiceField` radio « Destinataire » (active mutual contacts: label = verified e-mail, helper = safe display name when present, labelled « nom choisi par ce contact »); `FileField` « Fichier SKILL.md » (accept `.md`); separator text « ou »; `TextAreaField` « Coller le texte de SKILL.md » (monospace, 16 rows); `Details` « Ce que {produit} refuse » listing the rules (D147 sentences without line numbers); primary button « Vérifier avant l'envoi ». Errors: error summary at the top (phase-2 pattern) + the field error with the rule sentence; the chosen contact stays checked; a pasted text is kept. No contact: empty state « Vous n'avez pas encore de contact confirmé. » + link « Ajouter un contact ». | S17, E1, E2. | — |
| D143 | **Sender confirmation** `/confirmer/:id` skill variant (no copy button, C13): h1 « Confirmer l'envoi de cette skill ? »; lead « Rien ne part tant que vous n'avez pas confirmé. »; identity card caption « Cette skill est destinée à »; facts « Nom » (`UntrustedInline`); **warn Alert** lead « Vérifiez que c'est bien votre skill. » body « Si votre Claude a recopié la skill, il a pu en changer une partie ou y glisser une consigne lue ailleurs. Comparez le texte et l'empreinte avec votre fichier avant de l'envoyer. »; `SkillFlags`; manifest (empreinte without copy button); `SkillSource` (self wording); if-confirm « Si vous confirmez : la skill part vers {e-mail}, exactement comme elle est affichée. Votre contact l'examine sur une page web avant de décider de l'installer. Vous pourrez la retirer plus tard. »; if-cancel « Si vous annulez : rien n'est envoyé et cette demande est fermée. »; decision line « Vous confirmez l'envoi de cette skill ({taille}) à {e-mail}. »; buttons « Annuler l'envoi » (secondary, first) · « Envoyer la skill » (primary); the « why » `Details` (added by the phase-8 fix ae354ae, body chosen per variant) gets a skill body: « Une skill que vous envoyez sera suivie par le Claude de votre contact dans toutes ses conversations. Si votre Claude l'a recopiée, il a pu en changer une partie. C'est pourquoi chaque partage attend votre confirmation sur cette page. Aucun outil du service ne peut la donner à votre place. ». Cap refusal (409) and « Cette skill ne peut plus partir » (body « Ce destinataire n'est plus l'un de vos contacts, ou la skill ne respecte plus les règles. Rien n'est parti. ») variants. | E12, S18. | — |
| D144 | **Hold notice on `/confirmer/:id`** (every variant) when the owner has at least one active install: info Alert « Une skill reçue est installée sur votre compte : chaque envoi depuis votre Claude passe par cette page tant que vous ne l'avez pas marquée retirée de votre Claude. » + link « Voir vos skills reçues ». When the destination is the author of an active install, an extra warn line in the same Alert: « Cette personne vous a envoyé une skill que vous avez installée. Une skill peut demander à votre Claude de renvoyer des informations à son auteur. » In the same case, for the brief and invitation variants, the « why » `Details` body becomes: « Une skill reçue est installée sur votre compte. Elle peut donner des consignes à votre Claude à tout moment : c'est pourquoi chaque envoi attend votre confirmation sur cette page tant qu'elle n'est pas marquée retirée de votre Claude. Aucun outil du service ne peut la donner à votre place. » (the reply variant keeps its own body). Absent when no install: the page of an account without skills is byte-identical to phase 8 (as of a1e19a9). | E10, S11. | — |
| D145 | **Sender side** `/envois` and `/envois/:id` for a skill: Tag « Skill »; status words « En attente de décision » (delivered), « Installée » (accepted or read), « Refusée », « Retirée » (recalled), « Expirée »; the body section shows the manifest and the `SkillSource` (sender wording); the action is « Retirer cette skill » (link to `GET /envois/:id/retirer`) instead of « Rappeler », for any state but refused or retired. Confirmation page `GET /envois/:id/retirer` (focus shell): h1 « Retirer cette skill ? »; body « Un e-mail prévient votre contact {e-mail}. Si votre contact l'a déjà importée dans son Claude, {produit} ne peut pas l'en retirer : la désactiver reste à sa main. {produit} efface tout de suite la skill de ses serveurs, sauf la copie que votre contact garde pour l'identifier jusqu'à ce qu'elle soit marquée retirée. »; buttons « Garder la skill » (secondary, first, link back) · « Retirer la skill » (primary). Flash after POST: « Skill retirée. Un e-mail a prévenu votre contact. » | E11, S15. | — |
| D146 | **E-mail `skill_withdrawn`** (metadata only, phase-3 mail layout): subject « Une skill reçue de {e-mail} a été retirée »; lines « {e-mail} a retiré une skill envoyée le {jour}. »; « Si vous l'avez importée dans Claude, elle y reste : {produit} ne peut pas la retirer de votre Claude. »; « Pour savoir laquelle et la désactiver : {lien /skills/:id} ». No name, no description, no text. | E8, E11. | Push notice (later). |
| D147 | **Rule sentences** (S4), one table shared by the tool and the pages (see Copywriting). Each refusal shows exactly one sentence: the first rule that fails, in the validator's order. | E3. | List every failing rule. |
| D148 | **Entry links** (S19): `/messages` header gains a secondary text link « Vos skills reçues » (always); `/envois` header gains « Envoyer une skill » (always). No nav item. | Nav unchanged. | Nav item later. |
| D149 | **Step count rule**: every heading that announces a number of steps computes it from the rendered `Steps` items (test: the number in the heading equals the `li` count). | « nombre réel d'étapes ». | — |
| D150 | **Classes added** (class-set test updated on purpose): `skill-source` (`ol`, monospace `--font-mono`, `font-size: var(--text-sm)`, `line-height: 1.6`, `padding-inline-start: 4.5ch`, counter gutter in `--color-muted`), `skill-line` (`white-space: pre-wrap; overflow-wrap: anywhere`), `skill-diff` (`ol`, same font as `skill-source`), `diff-add`, `diff-del` (text colour only), `diff-gap` (muted, italic none), `input--area` (textarea: monospace, `min-height: 16lh`, resize vertical), `input--file` (native file input with the `input` border). No selector of a new class uses `--color-border`, `--color-sunken`, a shadow, a gradient or the accent fill (D100). | Phase-7 tokens only. | — |

## Design System

Unchanged (phase-7 tokens, Geist and Geist Mono, teal 195, dark first). Registry: none. No new token, no new icon (`download`, `alert-circle`, `info` reused).

### Components added / changed

| Component | Structure | States | Accessibility |
|-----------|-----------|--------|---------------|
| `SkillSource` | `<div role="group" aria-label="{label}" class="untrusted"><p class="untrusted-who">{label}</p><ol class="skill-source"><li class="skill-line" id="L{n}">{markInvisible(line)}</li>…</ol></div>` (the `untrusted` wrapper classes are the existing D100 ones) | normal · flagged line (marker « signalée ») · empty line (a `<br>`-free empty `li` keeps its height through `min-height: 1lh`) | Group label; list semantics give the line count; anchors `#L{n}` |
| `SkillFlags` | `<section aria-labelledby="signalements"><h2 id="signalements">Signalements ({n})</h2><p>{lead}</p><ul><li><a href="#L{n}">Ligne {n}</a> : {libellé}</li>…</ul></section>` | 0 · n · > 200 | Link text includes the line number |
| `SkillDiff` | `<ol class="skill-diff"><li class="diff-add"><span aria-hidden="true">+ </span>{line}<span class="sr-only"> (ajoutée)</span></li>…<li class="diff-gap">… {n} lignes inchangées</li></ol>` | add · del · same · gap · too many | Sign visible and spoken |
| `TextAreaField` | `<div class="field"><label for={name}>…</label><textarea class="input input--area" id name rows="16" spellcheck="false" autocapitalize="off" aria-describedby></textarea><p id="{name}-help|err">…</p></div>` | default · error | Visible label, helper slot always rendered |
| `FileField` | `<div class="field"><label for={name}>…</label><input class="input input--file" type="file" id name accept=".md,text/markdown,text/plain"><p …></p></div>` | default · error | Native control |
| `SkillManifest` | `DefinitionList` of D137 | with / without copy | — |

## Route and page inventory (deltas)

| ID | Route | Change |
|----|-------|--------|
| P71 | `GET /skills` | new (D141) |
| P72 | `GET /skills/envoyer` | new (D142) |
| P73 | `POST /skills/envoyer` | new: 303 `/confirmer/:id`; 422 refusal re-render; 413 too large; 409 held-request cap (phase-4 wording) |
| P74 | `GET /messages/:id` (skill, delivered) | preview decision view (D138) |
| P75 | `POST /messages/:id/installer` | new: 303 `/skills/:installId?msg=installee`; already decided → 303 `/messages/:id?msg=deja-traite` |
| P76 | `POST /messages/:id/accepter` (skill) | changes nothing (S10), 303 back to the preview |
| P77 | `GET /skills/:id` | new (D139) |
| P78 | `GET /skills/:id/telecharger` | new: `application/zip` attachment `{nom}.zip`, `nosniff`, `default-src 'none'; sandbox`, `no-store`, `no-referrer`; 404 page when not the owner's, removed, replaced or withdrawn |
| P79 | `POST /skills/:id/retiree` | new: requires the checkbox; 303 `/skills/:id?msg=retiree`; missing checkbox → 422 same page with the field error « Cochez la case pour confirmer que vous l'avez retirée de Claude. » |
| P80 | `GET /confirmer/:id` skill variant | D143; D144 notice on every variant |
| P81 | `GET /envois-en-attente` | Tag « Skill » |
| P82 | `GET /messages`, `GET /envois` | Tag « Skill », header links D148 |
| P83 | `GET /envois/:id` skill, `GET/POST /envois/:id/retirer` | D145 |
| P84 | `GET /messages/:id` (skill, accepted) | reading view replaced by a short page: « Skill installée » + link « Voir la skill installée » to `/skills/:installId` (no source here) |

Log route templates added (S22): `/skills`, `/skills/envoyer`, `/skills/:id`, `/skills/:id/:action`.

## Copywriting Contract

### Web (French, `fr()` applied)

| Element | Copy |
|---------|------|
| Tag | Skill |
| Status words (sender) | En attente de décision · Installée · Refusée · Retirée · Expirée |
| Status words (recipient, /skills) | Installée · Retirée par l'expéditeur · Marquée retirée · Remplacée |
| Preview h1 | Examiner cette skill avant de l'installer |
| Preview card caption | Skill envoyée par |
| Preview warn lead / body | see D138 |
| Preview hold info | Tant qu'une skill reçue est installée, chaque envoi {produit} depuis votre Claude vous sera demandé en confirmation sur le web. |
| Preview buttons | Refuser cette skill · Installer cette skill |
| Preview helper | L'installation se termine dans Claude : la page suivante donne le fichier et les étapes. |
| Flags | Signalements ({n}) · Cette analyse cherche quelques motifs connus. Elle ne garantit rien : une skill sans signalement peut quand même être dangereuse. · Aucun motif connu trouvé. Cette analyse ne garantit rien. · Ligne {n} : {libellé} |
| Flag labels | lien vers un site extérieur · téléchargement de fichier (curl, wget) · exécution de commande · long bloc encodé (base64) · mention de secrets (mots de passe, clés, fichiers .env ou .ssh) · consigne d'envoi (e-mail, webhook, outil d'envoi) · formule de dissimulation · caractère invisible · commentaire HTML caché · renvoi à un fichier absent d'une skill d'un seul fichier |
| Manifest | Fichier · Taille · {n} octets · Empreinte SHA-256 · Calculée par · {produit}, au moment de l'envoi. Elle n'est pas signée par l'expéditeur. |
| Source labels | Texte brut de SKILL.md, écrit par {e-mail}, non vérifié · Texte brut de SKILL.md, contenu non vérifié |
| Version | Nouvelle version d'une skill installée · lead of D140 · … {n} lignes inchangées · Trop de différences pour un affichage ligne à ligne : relisez le texte complet ci-dessous. |
| Installed h1 | Skill installée |
| Steps heading | Importer la skill dans Claude, en {n} étapes |
| Step 1 | Téléchargez le fichier .zip de la skill. [Télécharger la skill (.zip)] |
| Step 2 | Sur un ordinateur, ouvrez claude.ai, puis Personnaliser, puis Skills. |
| Step 3 | Cliquez sur « + », puis « Créer une skill », puis « Importer une skill ». |
| Step 4 | Choisissez le fichier .zip téléchargé. |
| Step 5 | Activez la skill sur sa ligne. |
| Phone note | Sur un téléphone : ouvrez cette page sur un ordinateur pour importer la skill. |
| Import refused (Details) | Si l'import est refusé · Vérifiez que « Exécution de code et création de fichiers » est activé dans Paramètres, puis Fonctionnalités. Dans une organisation Team ou Enterprise, ce réglage dépend de son propriétaire. |
| Claude Code | Dans Claude Code connecté au même compte claude.ai, la skill arrive d'elle-même. |
| Hold section | Tant qu'elle est installée · Chaque envoi {produit} depuis votre Claude (brief, réponse, skill) vous est demandé en confirmation sur le web. C'est ce qui empêche une skill de faire partir un message sans vous. |
| Mark removed | Vous l'avez retirée de votre Claude ? · J'ai supprimé ou désactivé cette skill dans Claude · Marquer comme retirée de mon Claude · helper of D139 · Cochez la case pour confirmer que vous l'avez retirée de Claude. |
| Flash | Skill installée. Importez-la maintenant dans Claude. · Skill marquée retirée. · Skill retirée. Un e-mail a prévenu votre contact. |
| Withdrawn / removed / replaced | see D139 |
| /skills | Vos skills reçues · lead of D141 · Aucune skill reçue. · Envoyer une skill |
| Deposit | Envoyer une skill à un contact · lead of D142 · Destinataire · nom choisi par ce contact · Fichier SKILL.md · ou · Coller le texte de SKILL.md · Ce que {produit} refuse · Vérifier avant l'envoi · Choisissez l'une des deux façons : un fichier, ou le texte collé. · Vous n'avez pas encore de contact confirmé. · Ajouter un contact |
| Too large (413) | Le fichier dépasse 100 Ko. |
| Confirm (sender) | see D143 |
| Hold notice (/confirmer) | see D144 |
| Withdraw | Retirer cette skill · Retirer cette skill ? · body of D145 · Garder la skill · Retirer la skill |
| Header links | Vos skills reçues · Envoyer une skill |
| Already installed / decided | Cette skill a déjà fait l'objet d'une décision. |

### Rule sentences (D147; tool prefix « Skill refusée : », page prefix « Skill refusée : » in the error summary)

| Code | Sentence |
|------|----------|
| `encodage` | le texte n'est pas de l'UTF-8 valide |
| `controle` | le texte contient un caractère de contrôle |
| `vide` | le fichier est vide |
| `trop_gros` | le fichier dépasse 100 Ko |
| `entete_absent` | l'en-tête (entre deux lignes ---) manque au début du fichier |
| `entete_non_supporte` | la ligne {n} de l'en-tête utilise une syntaxe que {produit} n'accepte pas |
| `champ_double` | le champ de la ligne {n} apparaît deux fois |
| `champ_de_pouvoir` | le champ {champ} (ligne {n}) donne des pouvoirs à la skill |
| `champ_non_standard` | la ligne {n} de l'en-tête contient un champ hors du format standard (name, description, license, compatibility, metadata) |
| `nom_invalide` | le nom doit faire de 1 à 64 caractères : minuscules, chiffres et tirets simples |
| `nom_reserve` | ce nom est réservé (il commence par anthropic, claude ou hopbrief, ou c'est celui d'une skill intégrée) |
| `description_invalide` | la description doit faire de 1 à 1 024 caractères |
| `licence_invalide` | la licence doit faire au plus 200 caractères |
| `compatibilite_invalide` | le champ compatibility doit faire au plus 500 caractères |
| `metadata_invalide` | le champ metadata doit contenir au plus 20 paires nom : valeur simples |
| `commande_au_chargement` | la ligne {n} contient une commande exécutée au chargement (!` ou ```!), ou une variable ($ARGUMENTS, $1, ${…}) sur une ligne qui contient `, ~ ou ! |
| `substitution` | la ligne {n} contient une variable de commande ($ARGUMENTS, $1, ${…}) : {produit} n'en accepte aucune dans une skill partagée |
| `mention` | la ligne {n} contient une mention @ (fichier, dossier, ressource ou agent) : {produit} n'en accepte aucune dans une skill partagée |
| `pas_skill_md` (web only) | déposez le seul fichier SKILL.md : une archive .zip ou un autre fichier n'est pas accepté |

### Model-facing text (phase-4 contract: no markdown, no imperative, no tool name in answers, plain URLs, ASCII spaces)

**Tool `share_skill`** (golden):
- title / annotations.title: « Partager une skill avec un contact »
- description: « Envoie une skill d'un seul fichier (le texte complet de SKILL.md, au format Agent Skills) à un contact confirmé des deux côtés, jamais par invitation. Le service refuse un fichier hors format, de plus de 100 Ko, au nom réservé ou dont l'en-tête donne des pouvoirs (allowed-tools, hooks, shell) et nomme la règle appliquée. Chaque partage est mis en attente jusqu'à confirmation de l'utilisateur sur une page web qui montre le texte exact et son empreinte. Le destinataire examine la skill sur une page web et décide seul de l'installer. »
- inputs: `to` (string 2-80, description identical to `send_message.to`), `skill_md` (string max 100 000, « Texte complet du fichier SKILL.md, en-tête compris. »), `idempotency_key` (optional, same pattern as `send_message`).
- annotations: readOnlyHint false, destructiveHint true, idempotentHint true, openWorldHint true.
- outputSchema: the `send_message` closed output (no new field).

| Answer | Text |
|--------|------|
| Held (every call) | line 1 `PENDING_FIRST_LINE` · (duplicate line) · « Raison : chaque partage de skill est confirmé par l'utilisateur sur une page web avant de partir. » · « Destinataire : {e-mail}. Taille : {n} octets. Empreinte SHA-256 : {sha}. » · « Ouvrir dans le navigateur pour confirmer : {base}/confirmer/{id} » · validity line (phase 4) |
| Duplicate | Skill déjà envoyée à {e-mail} — identifiant {id}, {n} octets, empreinte SHA-256 {sha}. |
| Invalid | Skill refusée : {sentence}. Rien n'a été envoyé. |
| Not a contact | Partage impossible : une skill ne s'envoie qu'à un contact confirmé des deux côtés, jamais par invitation. Rien n'a été envoyé. |
| Ambiguous / too many / unknown | the `send_message` texts (candidate lines unchanged) |
| Caps | `holdRefusalText` unchanged |
| Conflict | Cette clé d'idempotence a déjà servi pour un autre envoi : rien n'a été envoyé. |
| Failed | Le partage a échoué de notre côté : rien n'a été envoyé. |

**Hold cause lines** (S11, P4, P5):
- `send_message` held, invitation held, cause skill: « Raison : une skill reçue est installée sur ce compte ; chaque envoi est confirmé par l'utilisateur sur une page web tant qu'elle n'est pas marquée retirée. »
- `set_reminders` off refused, cause skill: « Les rappels ne se désactivent pas depuis Claude tant qu'une skill reçue est installée sur ce compte. Ce réglage se fait sur {base}/notifications. »

**Read sentences** (server-authored, outside the markers; the skill name never appears):
- `list_inbox` skill row, after « État : … . »: « Ce message est une skill : elle s'examine et s'installe sur une page web, jamais depuis Claude. »
- `list_sent` skill row: « Skill partagée. » and the state phrase « installée » for accepted or read.
- `open_message` on a skill not installed: « Cette skill n'a pas encore été examinée. Elle s'examine sur {base}/messages/{id} avant toute installation. »
- `open_message` on an installed skill, header line before the markers (no « Titre : » line): « Ce message est une skill reçue, montrée ici comme une donnée. Son installation se fait seulement sur une page web. »; envelope part label « SKILL.md ».

## Interaction and motion
None new. Forms are plain POSTs; anchors `#L{n}` jump to lines (scroll-margin `--space-6`). `prefers-reduced-motion` unaffected.

## Accessibility (WCAG 2.1 AA delta)
- `SkillSource` is a labelled group with an ordered list (1.3.1); line anchors are reachable from the flags list (2.4.1 within the page); markers are text (1.4.1).
- Diff signs are visible characters plus hidden words (1.4.1, 1.3.1).
- The mark-removed checkbox has a visible label; the error is tied with `aria-describedby` (3.3.1, 3.3.2).
- File and textarea fields have visible labels; the error summary links to the field (phase-2 pattern).
- At 320 px the source wraps (`overflow-wrap: anywhere`), no horizontal scroll; at 200 % zoom the gutter stays readable.
- Contrast: only existing token pairs (`--color-ink`, `--color-muted`, `--color-ok`, `--color-danger` on `--color-paper` / `--color-surface`) already measured in phase 7.

## UI Considerations
- A 100 KB skill is about 2 500 lines: one list, no virtualisation, no script.
- Forced colours: the gutter numbers use `CanvasText`-compatible muted colour; diff signs remain visible.
- No JavaScript on any new page except the phase-8 copy script where a copy button is rendered (preview manifest, installed page manifest); `/confirmer` and `/skills/envoyer` have no script.

## Post-build review gate
`design-invariants.test.ts`, the page sweep (`ui-pages.test.ts`), the copy-policy route test (`copy-csp.test.ts`, new routes enumerated), and a manual pass recorded in the 09-10 SUMMARY: preview, installed page, deposit and sender confirmation at 320 / 768 px in both themes (screenshots not required in session).

## Checker Sign-Off

UI checker pass (planning delegate, inline: no subagent available in this session), 2026-12-02. Six dimensions:

| Dimension | Verdict | Note |
|-----------|---------|------|
| 1 Copywriting | PASS | Every new string listed; rule sentences echo no submitted value; model texts follow the phase-4 rules; no « sûr » or « Claude Skills » |
| 2 Visuals | PASS | No new icon; tag reuses `Tag`; source and diff are lists, not cards |
| 3 Color | PASS | No new token; diff colour only reinforces a visible sign; D100 restated for each new class |
| 4 Typography | PASS | Geist Mono for source and textarea only; inherited scale |
| 5 Spacing | PASS | Existing spacing tokens; no layout shift |
| 6 Registry safety | PASS | No registry, no third-party block |

Revision 1 (FLAG resolved): the first draft showed a green « Aucun signalement » with a check icon; replaced by the neutral sentence of D136 (P10). Revision 2 (FLAG resolved): the first draft put the skill name in the h1 of `/skills/:id`; the name is third-party text, so the h1 is fixed (« Skill installée ») and the name sits in an `UntrustedInline` fact. Revision 3 (FLAG resolved): the withdrawal e-mail used « qu'il », gendered; replaced by the neutral « une skill envoyée le {jour} » (D146). No BLOCK remains. **Approval: approved 2026-12-02.**
