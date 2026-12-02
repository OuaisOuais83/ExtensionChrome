---
phase: 8
slug: reponse-en-retour-et-boutons-copier
status: approved
shadcn_initialized: false
preset: none
created: 2026-12-02
reviewed_at: 2026-12-02
---

# Phase 8 — UI Design Contract (reply in the same thread, copy buttons)

Inherits every rule of the phase 2-7 contracts (`.planning/milestones/v1.0-phases/0[2-7]-*/0[2-7]-UI-SPEC.md`): tokens, shells (`app`, `focus`), components, the Untrusted invariants D100, French typography (`fr()`, U+00A0), Paris dates (`fmtDay`, `fmtTime`), app titles `{Page} — HopBrief`, one primary button per page, safe option first on decision pages (D27, D34, D35), the model-facing text contract of phase 4 (`assertServerAuthoredText`). Only the deltas below are new. Inputs: `08-CONTEXT.md` (D1-D5, C1-C15), `08-RESEARCH.md`.

## Binding inputs and defaults

### Owner / orchestrator decisions applied as written
D1-D5 of `08-CONTEXT.md`. Owner standing instruction « finis tout »: the defaults below are decided, not proposed.

### Defaults (decided under the standing instruction; changeable later without touching a DOM contract)

| ID | Decision | Rationale | Alternative kept for later |
|----|----------|-----------|----------------------------|
| D119 | **Vocabulary.** A reply is « une réponse »; the message it answers is « le message d'origine »; the chain is « le fil ». Never « conversation », « discussion », « chat » (the product does not hold live conversations: PROJECT out of scope). | One word per concept, and no promise of a live exchange. | — |
| D120 | **Reply tag.** Rows of `/messages`, `/envois` and `/envois-en-attente` that are replies carry a plain `Tag` « Réponse » (no icon, no status colour, placed after the status tag). | Status stays the first tag; the kind is secondary. No new icon (phase-7 D115 extended). | Icon `undo-2` is taken by « Rappeler »; none added. |
| D121 | **Reply metadata line** in a row: « En réponse à votre envoi du {jour} » (row of a received reply; the parent is a message the viewer sent) or « En réponse au message reçu le {jour} » (row of a reply the viewer sent). Date only, Paris. No e-mail repeated (the row title already is the other person). | The row stays scannable; the link to the parent lives on the detail page. | Show the parent's time. |
| D122 | **Thread section** « Fil de cette réponse » / « Réponses à ce message » on `/messages/:id` (reading view, refused and closed views excluded) and `/envois/:id`: an ordered list, oldest first, max 50 items, one line each: direction (« Envoyé par vous » / « Reçu de {e-mail vérifié} »), « le {jour} à {heure} », status word of the phase-5 vocabulary, a link « Voir » (to `/envois/<id>` for a sent message, `/messages/<id>` for a received one); the current message is marked « (ce message) » and has no link. Shown only when the thread has at least two messages. | D3 « recipients see the thread »; metadata only. | Collapsible `Details` when long. |
| D123 | **Before acceptance** (decision page `/messages/:id`, focus shell): the identity card gains one fact row « En réponse à » → « votre envoi du {jour} à {heure} » with a text link « Voir votre envoi » to `/envois/<parent>`; when the parent no longer exists or is not the viewer's: « un message qui n'est plus disponible » without link. No text of either message. | I2: metadata only before the decision. | — |
| D124 | **Reply reading view** (`/messages/:id` after acceptance): the Untrusted block has one part labelled « Réponse »; the copy field label becomes « Texte complet de la réponse, au format Markdown »; everything else (empreinte, téléchargement, « Le lire dans Claude ») unchanged. | Same page, one fewer structure. | — |
| D125 | **Held reply page** (`/confirmer/:id`, reply variant): heading « Confirmer cette réponse ? »; the identity card caption « Cette réponse est destinée à »; fact « En réponse à » → « un message reçu de {e-mail vérifié} le {jour} à {heure} »; a **warn Alert** (replaces the phase-4 `sameSender` alert for this variant) — lead « Votre Claude a rédigé cette réponse après avoir lu un message. », body « Un message reçu peut demander à votre Claude d'y joindre des informations confidentielles. Vérifiez que la réponse ne contient rien que vous ne souhaitiez transmettre : mots de passe, codes, données personnelles, documents internes. »; text section heading « Réponse qui serait envoyée »; buttons « Annuler la réponse » (secondary, first) and « Envoyer la réponse » (primary). One click sends; no checkbox, no second step. | D2: smooth but never skipped; the warning names the exfiltration risk in plain words. | — |
| D126 | **Held reply in `/envois-en-attente`**: row title is the verified e-mail (unchanged), `Tag` « Réponse », action label « Vérifier et envoyer » (unchanged). | Consistency with D120. | — |
| D127 | **Copy button** (`CopyButton`, rendered inside `CopyField` and `CommandBlock`, after the hint): secondary button, label « Copier », `type="button"`, `hidden` attribute in the server HTML; revealed by the script only when the Clipboard API exists. After a successful copy the label becomes « Copié » with the `check` icon for 2 s, then returns. The textual hint (« sélectionnez puis copiez ») stays visible in every case. | D4: progressive enhancement; without JS nothing changes. | Icon-only button (rejected: label is clearer for non-technical users). |
| D128 | **Live region**: one `<p class="sr-only" role="status" aria-live="polite">` per copy control, empty at load, server-rendered next to the button; success sentence « Copié. », failure sentence « Copie impossible. Sélectionnez le texte, puis copiez-le. » (the failure path also selects the text). | Announced once per action; exists before it changes (research Pitfall 11). | — |
| D129 | **Accessible name** of each button includes what it copies via a visually hidden suffix: « Copier <span class="sr-only">{label du champ}</span> » (e.g. « Copier l'empreinte du reçu d'envoi »). | Several « Copier » buttons on one page must be distinguishable (WCAG 2.4.6, 4.1.2). | — |
| D130 | **Where copy buttons appear** (C14): every `CopyField` and every `CommandBlock` of `/installer`, `/messages` (« Ouvrir dans Claude » block when shown), `/messages/:id` (decision and reading views), `/envois/:id`, `/contacts/invitations/lien/:ticket`, `/premiers-pas/:id`, `/partager/:id`. **Not** on `/confirmer/:id` (C13: `copy={false}`). The magic phrase field keeps the exact text « Lis mes messages HopBrief. ». | D4 enumeration. | Add `/confirmer` later if users ask. |
| D131 | **Policy follows content** (C12): a page whose HTML holds a copy button gets `CSP_COPY` and exactly one `<script src="/assets/copier.js" defer="">` before `</body>`; any other page keeps its phase-2..7 policy and has no script. | Proven route by route. | — |
| D132 | **No layout shift without JS:** the hidden button takes no space; when revealed it sits on its own line under the hint, left-aligned with the field, gap `--space-2` (8 px) above. | The field and hint keep their phase-3 position. | — |

## Design System

Unchanged (phase-7 tokens, Geist, teal 195, dark first). Registry: none (no shadcn, no third-party block). No new token.

### CSS classes added (class-set test updated on purpose)
`copy-control` (wrapper of button + status, `display:flex; flex-wrap:wrap; align-items:center; gap: var(--space-2); margin-top: var(--space-2)`), `thread` (the thread list: `list-style:none; padding:0; display:grid; gap: var(--space-2)`), `thread-item` (one line, hairline `--color-rule` bottom border, padding-block `--space-2`; **not** a card, not outlined with `--color-border`: D100 invariant 1), `thread-current` (weight 700, no link). No other class. No selector of a new class uses `--color-border`, `--color-sunken`, a shadow, a gradient or the accent fill (D100).

### Components added / changed

| Component | Structure | States | Accessibility |
|-----------|-----------|--------|---------------|
| `CopyButton` (internal to `CopyField` and `CommandBlock`) | `<div class="copy-control"><button type="button" class="btn btn--secondary" data-copier="{targetId}" data-copier-statut="{statusId}" data-copier-ok="Copié." data-copier-echec="Copie impossible. Sélectionnez le texte, puis copiez-le." hidden><span data-etat="repos">Copier<span class="sr-only"> {what}</span></span><span data-etat="fait" hidden><Icon check/>Copié</span></button><p class="sr-only" role="status" aria-live="polite" id="{statusId}"></p></div>` | hidden (no JS / no API) · default · hover · focus-visible ring · pressed scale 0.97 · done (2 s) · failure (text selected + announcement) | Native button; name includes the target (D129); status region polite |
| `CopyField` | gains prop `copy?: boolean` (default true); textarea gets no new attribute except its existing `id` | unchanged + button | unchanged |
| `CommandBlock` | gains props `id` (required when `copy` is true; the `<code>` gets it) and `copy?: boolean` (default true) | unchanged + button | unchanged |
| `ThreadList` | `<ol class="thread">` of `<li class="thread-item">` (D122) | — | Ordered list; the link text « Voir » carries a hidden suffix « le message du {jour} » |
| `ReplyFact` | a `DefinitionList` item « En réponse à » (D123, D125) | parent present / absent | Plain text and link |

Ids: `CommandBlock` ids are derived by the page from a fixed slug (`empreinte-recu`, `empreinte-recalculee`, `identifiant-message`, `lien-invitation`, `nom-connecteur`, `adresse-connecteur`, …), never from user data; status ids are `{targetId}-statut`. Ids are unique per page (sweep rule).

## Route and page inventory (deltas)

| ID | Route | Change |
|----|-------|--------|
| P62 | `GET /messages` | reply rows: Tag « Réponse » + D121 line; « Ouvrir dans Claude » field gets the copy button |
| P63 | `GET /messages/:id` decision view | D123 fact; copy button on the magic-phrase field |
| P64 | `GET /messages/:id` reading view | D124 for a reply; D122 thread section (before « Le lire dans Claude »); copy buttons on text, empreintes, identifiers, phrase |
| P65 | `GET /envois` | reply rows: Tag « Réponse » + D121 line |
| P66 | `GET /envois/:id` | D122 thread section after the identity card; for a reply, the text section shows one part « Réponse »; copy button on the empreinte |
| P67 | `GET /confirmer/:id` reply variant | D125; no copy button (C13); 409 cap refusal and « ne peut plus partir » variants with reply wording |
| P68 | `GET /envois-en-attente` | D126 |
| P69 | `GET /assets/copier.js` | new static file, `text/javascript; charset=utf-8`, `no-cache`, `nosniff`; app host only (404 on apex) |
| P70 | `/installer`, `/contacts/invitations/lien/:ticket`, `/premiers-pas/:id`, `/partager/:id` | copy buttons only (D130) |

No new route other than P69. Log route templates unchanged (`/assets/*` is already folded).

## Copywriting Contract

### Web (French, `fr()` applied)

| Element | Copy |
|---------|------|
| Reply tag | Réponse |
| Row line, received reply | En réponse à votre envoi du {jour} |
| Row line, sent reply | En réponse au message reçu le {jour} |
| Decision fact term | En réponse à |
| Decision fact detail | votre envoi du {jour} à {heure} · link « Voir votre envoi » |
| Decision fact, parent gone | un message qui n'est plus disponible |
| Thread heading (message is a reply) | Fil de cette réponse |
| Thread heading (message has replies) | Réponses à ce message |
| Thread line, sent | Envoyé par vous le {jour} à {heure} · {statut} · Voir |
| Thread line, received | Reçu de {e-mail} le {jour} à {heure} · {statut} · Voir |
| Thread current marker | (ce message) |
| Reply part label | Réponse |
| Reply copy-field label | Texte complet de la réponse, au format Markdown |
| Confirm heading | Confirmer cette réponse ? |
| Confirm lead | Votre Claude a lu un message reçu, puis a préparé cette réponse. Après chaque lecture, {produit} attend votre accord : rien ne part tant que vous n'avez pas confirmé. |
| Confirm card caption | Cette réponse est destinée à |
| Confirm fact « En réponse à » | un message reçu de {e-mail vérifié} le {jour} à {heure} |
| Confirm warn lead | Votre Claude a rédigé cette réponse après avoir lu un message. |
| Confirm warn body | Un message reçu peut demander à votre Claude d'y joindre des informations confidentielles. Vérifiez que la réponse ne contient rien que vous ne souhaitiez transmettre : mots de passe, codes, données personnelles, documents internes. |
| Confirm text heading | Réponse qui serait envoyée |
| Confirm if-confirm | Si vous confirmez : la réponse part vers {e-mail}, exactement comme elle est affichée, rattachée au message d'origine. Elle ne peut plus être modifiée, et votre contact doit l'accepter avant de pouvoir la lire. |
| Confirm if-cancel | Si vous annulez : rien n'est envoyé et cette demande est fermée. |
| Confirm decision line | Vous confirmez l'envoi de cette réponse ({taille}) à {e-mail}. |
| Confirm buttons | Annuler la réponse · Envoyer la réponse |
| Cannot leave (reply) heading / body | Cette réponse ne peut plus partir · Le message d'origine n'est plus disponible pour une réponse, ou ce destinataire n'est plus l'un de vos contacts. Rien n'est parti. |
| Copy button | Copier (+ hidden target name) · Copié |
| Copy status | Copié. · Copie impossible. Sélectionnez le texte, puis copiez-le. |

Hidden target names (D129): « le texte à coller dans Claude », « le texte complet », « l'empreinte du reçu d'envoi », « l'empreinte recalculée », « l'identifiant du message », « le lien d'invitation », « le nom du connecteur », « l'adresse du connecteur », « la commande », and on other blocks the block's own label lower-cased by the page.

### Model-facing text (the phase-4 contract applies; no markdown, no imperative, no tool name, plain URLs)

**Tool `reply_to_message`** (golden):
- title / annotations.title: « Répondre à un message reçu »
- description: « Envoie une réponse en texte libre à l'expéditeur d'un message reçu que l'utilisateur a accepté sur le site. Le destinataire est toujours l'expéditeur du message d'origine, déterminé par le service ; la réponse est rattachée au même fil et le message d'origine n'est pas recopié. Le destinataire l'accepte ou la refuse sur une page web avant de pouvoir la lire. Chaque réponse est mise en attente jusqu'à confirmation de l'utilisateur sur une page web. » (quick task 2026-12-02 M1 : toute réponse est retenue, lecture ou non ; ancienne fin « Après la lecture d'un message reçu, la réponse est mise en attente… »)
- input `message_id`: string 1-64, description « Identifiant du message reçu auquel répondre. »; `text`: string max 16 000 UTF-16 units, description « Texte de la réponse. »; `idempotency_key`: optional, same pattern as `send_message`.
- annotations: readOnlyHint false, destructiveHint true, idempotentHint true, openWorldHint true.
- outputSchema: the `send_message` closed output plus `inReplyTo: string` (required).

| Answer | Text |
|--------|------|
| Sent (no longer produced by the tool since quick task M1: the web confirmation sends) | Réponse envoyée à {e-mail} — identifiant {id}, en réponse au message {parentId}, {n} caractères, empreinte SHA-256 {sha}. Envois effectués : {k}. |
| Duplicate | Réponse déjà envoyée à {e-mail} — identifiant {id}, en réponse au message {parentId}, {n} caractères, empreinte SHA-256 {sha}. Envois effectués : {k}. |
| Held (every reply, quick task M1) | line 1 `PENDING_FIRST_LINE` · (duplicate line) · « Raison : chaque réponse est confirmée par l'utilisateur sur une page web avant de partir. » · « Destinataire : {e-mail}. Taille : {n} caractères. » · « Réponse au message {parentId}. » · « Ouvrir dans le navigateur pour confirmer : {base}/confirmer/{id} » · validity line (phase 4) |
| Invalid | Réponse refusée : le texte {raison}. Rien n'a été envoyé. (raisons of `briefRefusalText`, « dépasse 8 000 caractères ») |
| Not accepted yet | Réponse impossible : ce message n'a pas encore été accepté. Il s'accepte sur {base}/messages/{parentId}. Rien n'a été envoyé. |
| Unavailable (uniform) | Réponse impossible : aucun message reçu accessible avec cet identifiant ne peut recevoir de réponse. Rien n'a été envoyé. |
| Caps | `capText` / `holdRefusalText` unchanged |
| Conflict | Cette clé d'idempotence a déjà servi pour un autre envoi : rien n'a été envoyé. |

**Thread sentences** (server-authored, outside the markers):
- `list_inbox` row, appended after « État : … . »: « Réponse à votre message {parentId} du {ISO}. » (parent absent: « Réponse à un message qui n'est plus disponible. »)
- `list_sent` row: « Réponse au message {parentId}. »
- `open_message` reply header (new line 2, before the « Le texte entre les deux marqueurs… » line): « Ce message est une réponse à votre message {parentId}, envoyé le {ISO}. »; and no « Titre : » line for a reply.

## Interaction and motion
Copy: press scale 0.97 (inherited), label swap without animation, 2 000 ms then back. No other motion. `prefers-reduced-motion` unaffected.

## Accessibility (WCAG 2.1 AA delta)
- Copy button: real `<button type="button">`, reachable by Tab after the field, name includes the target (D129); status region `role="status"` polite (4.1.3); focus stays on the button after copying; failure selects the text so the keyboard user can press Ctrl/Cmd+C immediately.
- Hidden buttons are `hidden` (not in the accessibility tree) when no JS / no API.
- Thread list: `ol`, link text unique through hidden suffix (2.4.4).
- Contrast: only existing token pairs are used (already measured in phase 7).
- Target size: button 48 px hit area (phase-7 rule).

## UI Considerations
- 320 px: `copy-control` wraps under the hint; thread lines wrap; long e-mails break as in phase 3 (`EmailAddress`).
- Forced colours: button keeps its border (control allow-list).
- No JS: identical to milestone 1 (fields, hints, selection).

## Post-build review gate
Run `design-invariants.test.ts`, the page sweep, and a manual pass recorded in the SUMMARY of the copy plan: one page per kind at 320 / 768 px in both themes (screenshots not required in session), keyboard-only copy on `/messages/:id`.

## Checker Sign-Off

UI checker pass (planning delegate, inline: no subagent available in this session), 2026-12-02. Six dimensions:

| Dimension | Verdict | Note |
|-----------|---------|------|
| 1 Copywriting | PASS | Every new string listed; no « conversation » (D119); model texts respect the phase-4 rules (no imperative, no markdown, plain URL) |
| 2 Visuals | PASS | No new icon, tag reuses `Tag`; thread is a list, not cards |
| 3 Color | PASS | No new token; D100 invariants restated for every new class |
| 4 Typography | PASS | Inherited scale; `thread-current` 700 only |
| 5 Spacing | PASS | `--space-2` only; no layout shift without JS (D132) |
| 6 Registry safety | PASS | No registry, no third-party block |

Revision 1 (FLAG resolved): first draft put a copy button on `/confirmer/:id`; changed to C13 (script-free decision page). Revision 2 (FLAG resolved): « conversation » replaced by « fil » (D119). No BLOCK remains. **Approval: approved 2026-12-02.**
