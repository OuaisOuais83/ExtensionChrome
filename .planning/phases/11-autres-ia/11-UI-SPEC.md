---
phase: 11
slug: autres-ia
status: approved
shadcn_initialized: false
preset: none
created: 2026-12-03
reviewed_at: 2026-12-03
---

# Phase 11 — UI Design Contract (other assistants: ChatGPT and Le Chat)

Inherits every rule of the phase 2-10 contracts (`.planning/milestones/v1.0-phases/0[2-7]-*/0[2-7]-UI-SPEC.md`, `.planning/phases/08-*/08-UI-SPEC.md`, `09-*/09-UI-SPEC.md`, `10-*/10-UI-SPEC.md`): tokens, shells (`app`, `focus`), components, the Untrusted invariants D100, French typography (`fr()`, U+00A0), Paris dates, app titles `{Page} — HopBrief`, one primary button per page, safe option first on decision pages, the model-facing text contract of phase 4 (`assertServerAuthoredText`: no markdown, no imperative, no tool name in answers, plain URLs, ASCII spaces only), the copy mechanism of phase 8 (D127-D132: the CSP follows the content, `script-src 'self'` only where a copy field is rendered, none on `/confirmer`). Only the deltas below are new. Inputs: `11-CONTEXT.md` (F1-F12, G1-G30), `MULTI-RESEARCH.md`.

## Binding inputs and defaults

### Owner / orchestrator decisions applied as written
F1-F12 of `11-CONTEXT.md`. Owner standing instruction « finis tout »: the defaults below are decided, not proposed.

### Defaults (decided under the standing instruction; changeable later without touching a DOM contract)

| ID | Decision | Rationale | Alternative kept for later |
|----|----------|-----------|----------------------------|
| D169 | **Vocabulary.** « assistant » is the generic word; « ChatGPT » and « Le Chat » are named nominatively (first mention on a page « Le Chat de Mistral »); « Assistants connectés » replaces « Claudes connectés »; « connecteur », « ajouter le connecteur », « relier ». Never « IA » alone in a heading, never a logo, never a brand colour, never « partenaire », « officiel » or « certifié ». | Nominative use only; honest. | — |
| D170 | **Consent page by assistant** (`/authorize`, focus shell, G5): h1 per kind — `claude` / `local`: « Relier un Claude à votre compte » (unchanged bytes); `chatgpt`: « Relier ChatGPT à votre compte »; `lechat`: « Relier Le Chat à votre compte »; `other`: « Relier un assistant à votre compte ». Scope line of `mcp:tools`: « Utiliser {produit} en votre nom, depuis vos conversations avec {Claude \| ChatGPT \| Le Chat \| cet assistant}. ». Removal line (every kind): « Vous pourrez retirer cet accès à tout moment depuis « Assistants connectés ». ». Everything else unchanged (account card, Application / Éditeur / L'accès sera envoyé à, loopback warning, verify line, buttons « Autoriser l'accès » / « Refuser l'accès »). | The moment of trust names what is linked. | — |
| D171 | **Consent failure pages** (invalid request, expired, unverifiable; no client known): body « Retournez dans votre assistant (Claude, ChatGPT ou Le Chat) et relancez l'ajout du connecteur. » (invalid, expired) and « Retournez dans votre assistant (Claude, ChatGPT ou Le Chat) et réessayez. Si cela continue, prévenez la personne qui vous a invité(e). » (unverifiable). Headings unchanged. | Honest without a client. | — |
| D172 | **`/appareils` « Assistants connectés »** (G9): h1 « Assistants connectés »; lead « Ces assistants peuvent utiliser {produit} avec votre compte. Retirez l'accès de ceux que vous n'utilisez plus. »; row surface line per kind: `claude` « Claude — claude.ai, Desktop ou mobile », `local` « Claude Code ou une autre application de votre ordinateur », `chatgpt` « ChatGPT, sur le web », `lechat` « Le Chat (Mistral) », `other` « Autre assistant » (the declared application name stays shown with the existing unverified mention); legacy rows (no kind stored): today's « claude.ai, Desktop ou mobile » / « Claude Code, sur un ordinateur ». Copy changes (closed list): `retired` « L'accès a été retiré. Cet assistant devra se reconnecter pour utiliser {produit}. »; `another` « Pour relier un autre assistant (Claude sur un autre appareil, Claude Code, ChatGPT ou Le Chat), suivez à nouveau l'installation. » with links « Voir l'installation » (`/installer`) and « Autres assistants » (`/assistants`); `emptyHeading` « Aucun assistant n'est relié à votre compte. »; `emptyBody` « Reliez votre assistant pour qu'il puisse utiliser {produit} en votre nom. »; `emptyAction` « Relier mon assistant »; `consequence` ends « … il faudra autoriser à nouveau depuis cet assistant. »; `missingAction` « Retour aux assistants connectés »; `notificationsLead` unchanged. Nav label `NAV_ITEMS.appareils` « Assistants connectés » (href `/appareils` unchanged). Installer link « Voir les assistants connectés ». | The page lists non-Claude grants. | — |
| D173 | **Hub `/assistants`** (app shell, `activeNav` installer, public): h1 « Utiliser {produit} avec un autre assistant »; lead « {produit} marche aussi avec ChatGPT et avec Le Chat de Mistral. Les protections sont les mêmes : elles sont sur le serveur de {produit}, pas dans l'assistant. »; two `Card`s with h2 « ChatGPT » (body « Plans Business, Enterprise et Edu, sur le web. ») + link « Guide ChatGPT » and h2 « Le Chat » (body « Ajouté par l'administrateur du compte : vous-même sur les plans Free, Pro et Student. ») + link « Guide Le Chat »; section h2 « Pas encore pris en charge » with a plain list: « Microsoft Copilot : l'ajout d'un connecteur passe par l'administrateur d'une organisation Microsoft 365 et des licences Copilot ; pas d'installation possible par une personne seule. » · « Google Gemini : les applications personnalisées de Gemini sont réservées aux États-Unis et à l'anglais. »; vocabulary note (G12) as a `caption` paragraph: « Sur ce site, « votre Claude » désigne aussi ChatGPT ou Le Chat quand c'est l'assistant que vous avez relié. »; link « Vous utilisez Claude ? Voir l'installation » (`/installer`). No copy field on the hub (no script). | F6, F12. | Directory listings later. |
| D174 | **Guide `/assistants/chatgpt`** (app shell, `activeNav` installer, public): h1 « Utiliser {produit} avec ChatGPT »; lead « Ajoutez {produit} comme connecteur dans ChatGPT : votre ChatGPT pourra lire les briefs que vous acceptez et en envoyer à vos contacts. »; section h2 « Avant de commencer » `DefinitionList`: « Plans » → « ChatGPT Business, Enterprise ou Edu, sur le web. », « Qui l'ajoute » → « Sur Business, un administrateur ou le propriétaire de l'espace de travail. Sur Enterprise et Edu, un administrateur ou une personne qu'il autorise. », « Pas pris en charge » → « ChatGPT Pro : ses connecteurs sont en lecture seule, et la lecture d'un brief enregistre sa transmission, ce qui compte comme une écriture. ChatGPT Plus et Free : non documenté par OpenAI. L'application mobile : non vérifiée. »; section h2 « Ajouter le connecteur » with `Steps` (each step label carries `[À CONFIRMER]` until the owner check): 1 « Dans ChatGPT sur le web, ouvrez la page des plugins (ou des connecteurs) et choisissez « Add custom MCP server ». [À CONFIRMER] », 2 « Donnez-lui le nom {produit} et collez l'adresse du serveur : » + `CopyField` with `https://app.hopbrief.com/mcp` (label « Adresse du connecteur »), 3 « Choisissez l'authentification OAuth, lisez l'avertissement de ChatGPT, puis créez et installez le plugin. [À CONFIRMER] », 4 « ChatGPT ouvre la page {produit} « Relier ChatGPT à votre compte » : vérifiez l'adresse e-mail affichée, puis « Autoriser l'accès ». », 5 « Dans une conversation, dites : « Lis mes messages HopBrief. » »; section h2 « Les confirmations de ChatGPT » body « ChatGPT demande votre accord avant chaque lecture d'un brief et avant chaque envoi. Gardez le réglage qui demande avant les modifications, et ne mémorisez pas votre accord pour les outils qui envoient (Envoyer un brief, Répondre, Envoyer une nouvelle version, Envoyer à une liste, Partager une skill). Même si vous le faites, {produit} retient tout envoi demandé après la lecture d'un message reçu jusqu'à votre confirmation sur ce site. »; section h2 « Ce qui est pareil qu'avec Claude » plain list: « Vous acceptez chaque brief sur ce site avant que ChatGPT puisse le lire. » · « ChatGPT reçoit le texte encadré et étiqueté comme contenu non vérifié. » · « Après une lecture, tout envoi attend votre confirmation sur ce site. »; section h2 « Les limites » plain list: « Ce que ChatGPT fait du texte après l'avoir lu (mémoire, autres connecteurs) dépend d'OpenAI, pas de {produit}. » · « Un long brief se lit en plusieurs pages de 40 000 caractères au plus ; la façon dont ChatGPT traite une longue réponse n'est pas documentée. » · « Les skills sont un format de Claude : vous pouvez en examiner une sur ce site, mais le guide d'import ne concerne que Claude. »; G12 note (caption); link « Voir les assistants connectés » (`/appareils`). | F6, G10, G11. | — |
| D175 | **Guide `/assistants/le-chat`** (same shell and structure as D174): h1 « Utiliser {produit} avec Le Chat »; lead « Ajoutez {produit} comme connecteur dans Le Chat de Mistral (mode Work de Mistral Vibe) : votre Le Chat pourra lire les briefs que vous acceptez et en envoyer à vos contacts. »; « Avant de commencer »: « Plans » → « Tous les plans qui proposent les connecteurs personnalisés, y compris Free. [À CONFIRMER] », « Qui l'ajoute » → « L'administrateur du compte : vous-même sur les plans Free, Pro et Student ; l'administrateur de l'organisation sur Team et Enterprise. »; steps: 1 « Ouvrez la page Connecteurs, puis « + Add Connector » et l'onglet « Custom MCP Connector ». [À CONFIRMER] », 2 « Nom {produit}, adresse du serveur : » + `CopyField`, 3 « Choisissez « Connect » : Le Chat détecte la connexion OAuth. [À CONFIRMER] », 4 « Le Chat ouvre la page {produit} « Relier Le Chat à votre compte » : vérifiez l'adresse e-mail affichée, puis « Autoriser l'accès ». », 5 « Dites : « Lis mes messages HopBrief. » »; « Les confirmations de Le Chat » body « Le Chat vous laisse choisir, fonction par fonction, entre une demande à chaque appel et « Toujours autoriser ». Gardez la demande à chaque appel pour les fonctions qui envoient (même liste). Même si vous les autorisez toujours, {produit} retient tout envoi demandé après la lecture d'un message reçu jusqu'à votre confirmation sur ce site. »; « Ce qui est pareil qu'avec Claude » (same three lines with « Le Chat »); « Les limites »: « Ce que Le Chat fait du texte après l'avoir lu dépend de Mistral AI, pas de {produit}. » · the 40 000-character line (« la façon dont Le Chat traite une longue réponse n'est pas documentée ») · the skills line; G12 note; link to `/appareils`. | F6, G10, G11. | — |
| D176 | **Entry on `/installer`** (G13): a section h2 « Vous utilisez ChatGPT ou Le Chat ? » after the install steps and the two disclosures (Claude Code, organisation) and before the section « Être prévenu d'un nouveau message » (correction B2: the approval details live inside that last section, which stays the end of the page), body « {produit} marche aussi avec ChatGPT (Business, Enterprise, Edu) et avec Le Chat de Mistral. » + link « Voir les guides des autres assistants » (`/assistants`). Nothing else of `/installer` changes. | Reachable without a nav item. | — |
| D177 | **Entries on `/premiers-pas/:id` and `/i/:token`** (G13): one paragraph « Votre assistant n'est pas Claude ? {produit} marche aussi avec ChatGPT et Le Chat. » + link « Voir les autres assistants » (`/assistants`), placed after the existing install guidance (premiers-pas) and after the « Comment ça marche » block of the invitation landing (before the refuse / report links). | An invitee on ChatGPT finds the path. | — |
| D178 | **`/securite` section « Avec ChatGPT ou Le Chat »** (id `autres-assistants`, after « Versions, listes, actions et lecture unique », before « Où sont vos données »): paragraphs: « {produit} marche aussi avec ChatGPT (plans Business, Enterprise et Edu) et avec Le Chat de Mistral. Les règles de cette page sont appliquées par le serveur de {produit} et sont les mêmes quel que soit l'assistant : vous acceptez chaque message ici avant qu'il soit lu, l'assistant le reçoit encadré comme contenu non vérifié, et après une lecture tout envoi attend votre confirmation sur ce site. » · « Chaque assistant demande aussi votre accord avant d'utiliser un outil. C'est une protection de plus, que vous pouvez affaiblir dans ses réglages ; celles de {produit} ne dépendent pas de ces réglages. » · « Ce que l'assistant fait d'un brief après l'avoir lu (mémoire, autres connecteurs, conservation) relève d'OpenAI ou de Mistral AI, comme pour Claude il relève d'Anthropic. » · « Microsoft Copilot et Google Gemini ne sont pas pris en charge : le premier n'accepte un connecteur que par l'administrateur d'une organisation Microsoft 365, le second réserve ses applications personnalisées aux États-Unis et à l'anglais. » + link « Guides des autres assistants » (`/assistants`). | F12, G14. | — |
| D179 | **Landing FAQ** (site host, G15): one `FaqItem` after « Quel abonnement Claude faut-il ? »: question « Mon contact utilise ChatGPT ou Le Chat : ça marche ? »; answer « Oui, avec ChatGPT Business, Enterprise ou Edu sur le web, et avec Le Chat de Mistral. Les protections sont les mêmes, car elles sont sur le serveur de {produit}. Copilot et Gemini ne sont pas encore pris en charge. » + link « Voir les guides » (`https://app.hopbrief.com/assistants`, built from the configured app base, never hard-coded). | F12 « l'accueil ». | — |
| D180 | **No new CSS class, no new token, no new icon, no new component file.** The guide pages compose `Card`, `DefinitionList`, `Steps` (`StepItem`), `CopyField`, `Alert`, plain `ul` / `p` / `caption`. `test/helpers/css-classes.ts` is unchanged. | Phase-7 design system. | — |
| D181 | **Model-facing words** (G7): see the table below; Claude bytes unchanged except the two `list_sent` recipient-side sentences. | Honest to the reader. | — |

## Design System

Unchanged (phase-7 tokens, Geist and Geist Mono, teal 195, dark first). Registry: none. No new token, no new icon, **no new CSS class** (D180).

### Components added / changed

| Component | Change | Accessibility |
|-----------|--------|---------------|
| `ConsentPage` | heading and scope line by assistant kind (D170) | h1 names the assistant; unchanged landmarks |
| `/appareils` row | surface line by kind (D172) | unchanged |
| `AssistantGuide` (new, composition only, inside `src/pages/assistants.tsx`) | the D174 / D175 skeleton fed by a per-assistant copy object | one h1, h2 per section, steps as `ol` (`Steps`), copy field labelled |

## Route and page inventory (deltas)

| ID | Route | Change |
|----|-------|--------|
| P99 | `GET /authorize` | D170 heading and scope line by kind; D171 failure pages |
| P100 | `POST /authorize` | default scope `mcp:tools` when none grantable requested (G4); props and metadata carry the kind (G3) |
| P101 | `GET /appareils`, `GET /appareils/:grantId/retirer` | D172 |
| P102 | `GET /assistants` | new hub (D173); public; no copy field |
| P103 | `GET /assistants/chatgpt`, `GET /assistants/le-chat` | new guides (D174, D175); public; copy field → `script-src 'self'` (phase-8 mechanism) |
| P104 | `GET /installer` | D176 section |
| P105 | `GET /premiers-pas/:id`, `GET /i/:token` | D177 paragraph |
| P106 | `GET /securite` (and `/security`) | D178 section |
| P107 | site `GET /` (apex) | D179 FAQ item |
| — | nav (`NAV_ITEMS`) | label of `appareils` only (D172); no item added or removed |

Log route templates added (G22): `/assistants`, `/assistants/chatgpt`, `/assistants/le-chat`. Sign-in `next` allow-list: unchanged (the new pages are public).

## Copywriting Contract

### Web (French, `fr()` applied)
All strings of D170-D179 are the contract. `[À CONFIRMER]` is rendered literally (as on `/installer`) until the owner check lifts it (WINDOWS row of 11-07).

### Model-facing text (phase-4 contract)

| Where | `claude` / `local` / legacy | `chatgpt` / `lechat` / `other` |
|-------|-----------------------------|--------------------------------|
| unknown account (every tool that uses `UNKNOWN_ACCOUNT_TEXT`) | « Compte inconnu : reconnectez ce Claude. » (unchanged) | « Compte inconnu : reconnectez cet assistant. » |
| `whoami` answer | « Ce Claude est relié au compte … » (unchanged) | « Cet assistant est relié au compte … » (same tail) |
| `ping` answer (pong line) | unchanged (it names no assistant) | unchanged |
| `list_inbox` reminders off line | « Rappels dans Claude : désactivés. » (unchanged) | « Rappels dans votre assistant : désactivés. » |
| `set_reminders` answers | « Rappels dans Claude : … » (unchanged) | « Rappels dans votre assistant : … » (same tails) |
| reminders locked by a skill | « … ne se désactivent pas depuis Claude … » (unchanged) | « … ne se désactivent pas depuis votre assistant … » |
| already signalled | « Déjà signalé à Claude le {date}. » (unchanged) | « Déjà signalé à votre assistant le {date}. » |
| skill line in `list_inbox` / `open_message` | « … sur une page web, jamais depuis Claude. » (unchanged) | « … sur une page web, jamais depuis votre assistant. » |
| read-once too large (tool refusal) | « … une seule page de lecture pour Claude, … » (unchanged) | « … une seule page de lecture pour votre assistant, … » |
| `list_sent` states (every caller, deliberate change) | « accepté par le destinataire le {date}, pas encore transmis à son assistant, {jusqu'à} » · « transmis à l'assistant du destinataire le {date}, {jusqu'à} » | same |
| Tool titles and descriptions | unchanged (goldens byte-identical, F2) | same bytes |

The web page « read-once too large » refusal (10-UI-SPEC row « read-once too large ») is a web string: unchanged in this phase (G12).

## Interaction and motion
No script beyond the phase-8 copy script, present only on `/assistants/chatgpt` and `/assistants/le-chat` (and the pages that already had it). No motion added.

## Accessibility (WCAG 2.1 AA delta)
- Guides: steps are an ordered list; the copy field keeps its visible label and its « sélectionner puis copier » fallback without JavaScript; `[À CONFIRMER]` is read as text.
- `/appareils`: the surface line is text, not an icon; the kind is never conveyed by colour.
- Consent page: the h1 names the assistant before any form control.
- 320 px: no table added; the connector URL wraps inside the copy field.

## UI Considerations
- A declared application name stays marked as unverified; the assistant kind comes from the redirect host and is never derived from the declared name (G1).
- No page promises what OpenAI or Mistral do with the text; every limit is sourced in `MULTI-RESEARCH.md`.

## Post-build review gate
`/gsd-ui-review` after 11-07: the six pillars on `/assistants`, `/assistants/chatgpt`, `/assistants/le-chat`, `/appareils` (one row of each kind), `/authorize` (ChatGPT and Le Chat headings), `/installer` (new section), `/securite` (new section).

## Checker Sign-Off
- [x] Dimension 1 Copywriting: every new visible string is in this contract; nothing claims an affiliation; limits sourced.
- [x] Dimension 2 Visuals: one primary per page (the guides have none: links and copy only); consent page keeps its order.
- [x] Dimension 3 Color: no new colour, no brand colour.
- [x] Dimension 4 Typography: phase-7 scale; `fr()` on web strings; ASCII spaces in model text.
- [x] Dimension 5 Spacing: existing flow classes only; no new class (D180).
- [x] Dimension 6 Registry safety: no registry, no new dependency.

**Approval:** approved 2026-12-03 (planning delegate, inline UI check: 6/6 dimensions pass).
