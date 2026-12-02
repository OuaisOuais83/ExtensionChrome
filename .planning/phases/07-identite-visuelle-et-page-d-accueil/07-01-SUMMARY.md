---
phase: 07-identite-visuelle-et-page-d-accueil
plan: 01
subsystem: identity-wave-0
tags: [interfaces, reconciliation, css-class-set, site-config, deploy-check, install-guide]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 to 06-12 as built (the invitation pages, ChoiceField, PHASE6_CSS_CLASSES, invitationsOpen, phase-6 legal names)
  - phase: 02-authentification-et-comptes
    provides: shared page shell, components, install guide, static assets, route templates (phases 2 to 5 as built)
provides:
  - The « Interface reconciliation » table of phases 2 to 6 as built (pages, pins, facts), read first by 07-02 to 07-10
  - test/phase6-interfaces.test.ts, the typed running proof of the seams phase 7 renders from
  - CURRENT_CSS_CLASSES and PHASE7_CSS_CLASSES, the single class-set definition (UI-SPEC D113, decision B15)
  - FREE_PLAN_SENTENCE export (pages/installer.tsx) and ApprovalDetails (the « Toujours autoriser » disclosure)
  - src/site/config.ts (siteHosts, siteHostKind, publisherValues, unresolvedPublisherFields, publisherResolved, siteDeployProblems, siteRoutesPresent, PLACEHOLDER_FR)
  - Site vars SITE_BASE_URL, SITE_HOSTS and four empty LEGAL_* publisher values; vitest bindings pinned; Env regenerated
  - scripts/check-site-config.ts, the deploy check that refuses an apex or www route while a publisher value is unresolved
affects: [07-02, 07-03, 07-04, 07-05, 07-06, 07-07, 07-08, 07-09, 07-10]

actuals:
  tokens: 9100
  tasks: 2
  commits: 5
plan_head_before: fe0b83422308a3afe6b5aaa9f9c44ed031ed60c8
plan_head_after: f7f2d332e020ebdcd65bae6bcfb9265f8c39d430

tech-stack:
  added: []
  patterns:
    - "One class-set constant for every interface and guard test; a plan that adds a class appends it to PHASE7_CSS_CLASSES in the same commit"
    - "Site configuration read through a pure, import-free, erasable-TypeScript module that both the Worker and a Node check script import"
    - "A connector host listed as a site host is ignored (fail-closed) and reported by the deploy check"

key-files:
  created:
    - apps/server/test/phase6-interfaces.test.ts
    - apps/server/test/site-config.test.ts
    - apps/server/src/site/config.ts
    - apps/server/scripts/check-site-config.ts
  modified:
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/phase3-interfaces.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase41-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/phase5-guards.test.ts
    - apps/server/test/phase6-guards.test.ts
    - apps/server/test/installer.test.ts
    - apps/server/test/invite-guide.test.ts
    - apps/server/src/pages/installer.tsx
    - apps/server/src/pages/premiers-pas.tsx
    - apps/server/wrangler.jsonc
    - apps/server/vitest.config.ts
    - apps/server/worker-configuration.d.ts

key-decisions:
  - "The six tests that compare the stylesheet with a class set (phase3-, phase4-, phase41-, phase5-interfaces, phase5-guards, phase6-guards) all use CURRENT_CSS_CLASSES; the plan named four, the two guard files compared with PHASE6_CSS_CLASSES too and would have failed at the first phase-7 class"
  - "« Toujours autoriser » for the two reading tools only is carried by 07-01 itself (Rule 2): no later phase-7 plan rewrites the installer copy"
  - "siteDeployProblems reports in the order legal_unresolved, app_host_listed, site_base_not_listed; the check script prints the first"

requirements-completed: [BRAND-01, BRAND-02]

coverage:
  - id: D1
    description: "Phases 2 to 6 as built are recorded once (pages, shells, pins, facts) and the seams phase 7 renders from are proven by a typed running test"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/phase6-interfaces.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "The stylesheet class set has exactly one definition and any undeclared class fails the suite"
    requirement: BRAND-01
    verification:
      - kind: unit
        ref: "apps/server/test/phase3-interfaces.test.ts#the stylesheet"
        status: pass
      - kind: unit
        ref: "apps/server/test/phase6-interfaces.test.ts#serves /assets/relay.css with exactly that class set"
        status: pass
    human_judgment: false
  - id: D3
    description: "The site configuration (hosts, publisher values) exists without any route change; the connector host is never a site host"
    requirement: BRAND-02
    verification:
      - kind: unit
        ref: "apps/server/test/site-config.test.ts"
        status: pass
      - kind: other
        ref: "node apps/server/scripts/check-site-config.ts (prints « site config OK (apex routes: no) »)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The deploy check refuses an apex or www route while a publisher value is unresolved, and a connector host listed as a site host"
    requirement: BRAND-02
    verification:
      - kind: other
        ref: "scratch copy of wrangler.jsonc with an apex route: exit 1, « site config: legal values unresolved »"
        status: pass
      - kind: other
        ref: "scratch copy with app.hopbrief.com in SITE_HOSTS: exit 1, « site config: app host listed »"
        status: pass
    human_judgment: false
  - id: D5
    description: "The install guide shows how to set « Toujours autoriser » for list_inbox and open_message only, never send_message, on /installer and on /premiers-pas/:id (owner decision 2026-12-01)"
    verification:
      - kind: unit
        ref: "apps/server/test/installer.test.ts#holds the approval disclosure with the two tool titles and the access setting"
        status: pass
      - kind: unit
        ref: "apps/server/test/invite-guide.test.ts#W1b"
        status: pass
    human_judgment: true
    rationale: "The label « Toujours autoriser » and the tool titles in Claude's own settings are quoted from the tool surface, not read on a real account; the owner confirms them on a real account (WINDOWS.md)"

duration: 15min
completed: 2026-12-02
status: complete
---

# Phase 7 Plan 01: Wave 0 (reconciliation, one class set, site configuration) Summary

**Phases 2 to 6 recorded as built and proven by a typed test, the stylesheet class set reduced to one constant, and the apex and www gated behind a site-configuration seam and a deploy check that exits 1 while the legal notice is incomplete, with « Toujours autoriser » for the two reading tools added to the install guide.**

## Interface reconciliation

One row per interface of the plan's `<interfaces>` block. « Planned » is the name recorded at planning time (HEAD 940fdbe), « actual » is the tree at `fe0b834` (phases 2 to 6 and the « Ouvrir dans Claude » quick task complete). Every row is proven by `apps/server/test/phase6-interfaces.test.ts` (functions are `typeof === "function"`, constants and strings are asserted by value) except the rows marked « type only » (checked by typecheck).

| # | Planned interface | Actual name and path | Status | Note |
|---|---|---|---|---|
| 1 | `src/ui/page.tsx`: CSP_PAGE, CSP_AUTHORIZE, CSP_NOTIFICATIONS, pageHeaders, renderPage, fr, fmtDay, fmtTime, fmtInt, plural, NavKey, NAV_ITEMS, Page, StatusPage, renderStatus | same names, same file | same | `Page({ title, productName, shell, nav, activeNav, script })`; `StatusPage` and `renderStatus` default to the app shell. `NAV_ITEMS` keys are messages, envoyes, contacts, installer, appareils, securite, connexion, deconnexion (the held-sends item `envois` is added by `pendingNavItem`, not in the list). `NavKey` (type only) |
| 2 | THEME_COLOR_LIGHT `#F1F6F6`, THEME_COLOR_DARK `#070C0C` (private) | same, private in page.tsx | same | pinned by `ui-contract.test.ts:105-110` |
| 3 | Page head and footer markup (`<html lang="fr">`, color-scheme, two theme-color metas, `a.wordmark`, footer `<p>` + `/securite` link) | same | same | the footer sentence is `{PRODUCT_NAME} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`; head also carries `meta robots noindex`, the font preload and the favicon link |
| 4 | `src/ui/components.tsx`: IconName (13), Icon, Card, Button, Field, Alert, DefinitionList, Tag, UntrustedInline, UntrustedBlock, CopyField, JumpLinks, ListRow, Steps, CommandBlock, Figure, Details | same names; **adds** ChoiceField, ChoiceOption, countInvisible, markInvisible | same + phase 6 | the 13 icon names are unchanged (info, alert-circle, check-circle, check, external-link, chevron-down, mail, clock, x, download, user, undo-2, ban); phase 6 added no icon. `ChoiceField` is the phase-6 component with the classes `.choices`, `.choice`, `.choice-text` |
| 5 | Phase 6: `.input--invite-code` | `src/ui/components.tsx` Field variant, class in relay.css | same | |
| 6 | `src/ui/open-in-claude.tsx` (quick task « Ouvrir dans Claude », not in the plan) | `OpenInClaude({ productName })` + `src/core/claude-link.ts` (`CLAUDE_NEW_URL`, `openInClaudePhrase`, `openInClaudeUrl`) | **added after planning** | a secondary external-link button + `CopyField`, on `/messages` (only when a message waits) and on the decision page after Accepter/Refuser; no CSS class, no CSP change; sw.js action reads the phrase from the payload. Phase 7 restyles it through existing classes only |
| 7 | `src/ui/nav-context.ts`: navContextMiddleware, currentPendingCount | same, **plus** `currentConnectedCount` | same + 1 | excludes `/mcp`, `/authorize`, `/token`, `/register`, `/.well-known`, `/api/auth`, `/assets` through its `EXCLUDED` patterns |
| 8 | `src/static-assets.ts`: staticAssets.fetch, STATIC_PATHS; wrangler rules Data `**/*.woff2`, Text `**/*.css`, `**/*.svg`, `**/*.txt`, two push scripts | same | same | `public/` holds `assets/` only (relay.css, favicon.svg, fonts, push). No `robots.txt` yet (07-02 adds it under the existing Text rule) |
| 9 | `src/log.ts`: ROUTE_TEMPLATES (ends with "other"), routeTemplate, STATIC_TEMPLATES and PARAMETRISED_TEMPLATES (private), LogEventSchema | same | same + phase 6 | phase-6 templates: `/i/:token`, `/i/:token/:action`, `/invitation`, `/invitation-fermee`, `/premiers-pas/:id`, `/partager/:id`, `/partager/:id/retirer`. 07-02 must add the site templates before `"other"` |
| 10 | `src/index.ts`: console guard first import; fetch → getOAuthProvider(env).fetch → logEvent http_request; scheduled jobs | same | same | `fetch` at line 46, the OAuth provider call at line 58: the site host dispatch of 07-02 goes before it |
| 11 | `src/app.ts`: Hono `app`, onError → renderStatus(500), `app.use("*", navContextMiddleware)`, `GET /` → 302 `/installer`, routes of phases 2 to 5, `app.all("*")` 404 | same; phase 6 routes added; `invitationsGate` middleware on `/i/*`, `/invitation`, `/invitation-fermee` | same + phase 6 | the gate answers the closed page 503 before any handler while `invitationsOpen(env)` is false |
| 12 | `src/auth/internal.ts`: isSameOriginPost(request, env), readSession; `src/auth/next-url.ts`: safeNext(value, fallback = DEFAULT_NEXT "/installer") | same | same | `DEFAULT_NEXT` is exported; D106 CTA target `/installer` proven |
| 13 | `src/pages/installer.tsx`: private `COPY.freePlan` | `COPY.freePlan` now refers to the exported `FREE_PLAN_SENTENCE` | **changed by this plan** | rendered HTML byte-identical |
| 14 | `src/core/policy/egress.ts`: TAINT_TTL_MS, fmtDuration; `src/core/send-message.ts`: MESSAGE_TTL_MS; `@relay/shared`: CONFIDENTIALITY_STATEMENT_FR | same | same | values in « Facts » |
| 15 | Phase 6 (planned): `src/core/invite/config.ts` invitationsOpen(env), legalValues(env), INVITATIONS_ENABLED "false" | same path and names; also exports `INVITE_LIMITS`, `invitationConfigProblems` | same | `legalValues` returns `{ responsable, contactRgpd }` from `LEGAL_RESPONSABLE` and `LEGAL_CONTACT_RGPD` (distinct from the phase-7 publisher values) |
| 16 | `test/phase5-interfaces.test.ts` with PHASE6_CSS_CLASSES (planned in 06-05/06-06) | `PHASE6_CSS_CLASSES` lives in `test/helpers/css-classes.ts` (not in a test file); `phase5-interfaces.test.ts` imports it | **moved** | no re-export needed: every importer already read it from the helper. Now superseded by CURRENT_CSS_CLASSES |
| 17 | Empty states: five `section.empty` | five, unchanged | same | phase 6 added none (see Pages) |
| 18 | `test/helpers/css-classes.ts`: PHASE3_CSS_CLASSES, classSetOf | PHASE3_CSS_CLASSES, PHASE6_CSS_CLASSES, classSetOf **+ PHASE7_CSS_CLASSES, CURRENT_CSS_CLASSES (this plan)** | extended | planning-time « compared with toEqual in 3 files + phase5-interfaces » was in fact six files comparing PHASE6_CSS_CLASSES (see Deviations) |
| 19 | Planned for this plan: « Toujours autoriser » install-guide addition (owner decision 2026-12-01, listed here as required by the dispatch) | `ApprovalDetails({ env })` in `src/pages/installer.tsx`, used by `InstallerPage` and by the install path of `/premiers-pas/:id` (`premiers-pas.tsx` `InstallPath`); Claude Code rules in the « Dans Claude Code » disclosure | **carried by 07-01 (this plan), Rule 2** | no plan 07-02 to 07-10 rewrites the installer copy (07-08 only imports `FREE_PLAN_SENTENCE`), so it is done here: « Toujours autoriser » for « Lister les messages reçus » and « Ouvrir un message reçu » only; « Ne choisissez jamais … pour l'outil « Envoyer un brief » »; Claude Code allow rules `mcp__hopbrief__list_inbox` and `mcp__hopbrief__open_message`, with a warning against `mcp__hopbrief__send_message`. Commits `d4a2aa1` (RED) and `477cd5a` (GREEN). Later plans keep the copy: 07-04/07-05 restyle `Details` and `CommandBlock` only |

### Pages (every GET route of `src/app.ts` as built)

Shell: `app` = header with nav, `focus` = header without nav. « GET effect » = anything a GET writes besides the log line. « Empty » = renders a `section.empty`. « btn--primary » = number of primary buttons the page can show (the sweep `ui-pages.test.ts` allows at most one per page).

| Route | Page function (file) | Shell | GET effect | Empty | btn--primary |
|---|---|---|---|---|---|
| `/` | redirect 302 to `/installer` | n/a | none | n/a | n/a |
| `/installer` | InstallerPage (`pages/installer.tsx`) | app | none | no | 1 (step 2) |
| `/assets/*`, `/installer/*` | staticAssets (not HTML pages) | n/a | none | n/a | n/a |
| `/connexion` | ConnexionPage (`pages/connexion.tsx`) | focus | none | no | 1 |
| `/connexion/code` | CodePage, InviteCodePage variants (`connexion.tsx`) | focus | none | no | 1 |
| `/connexion/google` | redirect to Google (state cookie) | n/a | sets the OAuth state cookie, writes no row | n/a | n/a |
| `/api/auth/callback/google` | redirect to `/bienvenue` or `/connexion?erreur=google` | n/a | library session write (not a page) | n/a | n/a |
| `/bienvenue` | BienvenuePage (`pages/bienvenue.tsx`) | focus | none | no | 1 |
| `/authorize` | ConsentPage (`authorize.tsx`) | focus | none (consent cookie set by the library) | no | 1 |
| `/securite`, `/security` | SecuritePage (`pages/securite.tsx`) | app | none | no | 0 |
| `/appareils` | AppareilsPage (`pages/appareils.tsx`) | app | none | yes (no Claude connected) | 1 in the empty state, else 0 |
| `/appareils/:grantId/retirer` | RetirerPage | focus | none | no | 0 (danger) |
| `/notifications` | NotificationsPage (`pages/notifications.tsx`, the one page with a script) | app | none | no | 0 or 1 (activate button) |
| `/contacts` | ContactsPage (`pages/contacts.tsx`) | app | none | yes | 1 (CreateForm) |
| `/contacts/invitations/lien/:ticket` | LinkPage, AlreadyDisplayedPage (`contacts.tsx`) | app | **consumes a one-time ticket on the first GET** | no | 0 (LinkPage), 1 (AlreadyDisplayedPage) |
| `/contacts/demandes/:id` | RequestPage, InvitationRequestPage (`pages/contact-request.tsx`) | focus | none | no | 1 |
| `/contacts/:id` | ActivePage, BlockedPage (`pages/contact-manage.tsx`) | app | none | no | 0 |
| `/contacts/:id/supprimer`, `/contacts/:id/bloquer` | ConfirmPage (`contact-manage.tsx`) | focus | none | no | 0 (danger) |
| `/invitations/:token` | LandingPage (`pages/invitation.tsx`) | focus | none | no | 1 |
| `/i/:token` (P33, P35, P35-X) | landing, decision, blocked, own, ended, closed, rate-limited pages (`pages/invite.tsx`, `inviteGet`) | focus | none (GET and HEAD never write) | no | 1 (receive the code, or accept) |
| `/i/:token/refuser` (P37) | RefusePage (`pages/invite-decline.tsx`) | focus | none | no | 1 |
| `/i/:token/signaler` (P38) | ReportPage (`invite-decline.tsx`) | focus | none | no | 1 |
| `/invitation-fermee` (P40) | OutcomePage (`invite-decline.tsx`, `closedOutcomeGet`) | focus | none | no | 0 |
| `/invitation` (P39) | CodePage (`pages/invite-code.tsx`) | focus | none | no | 1 |
| 503 closed page (P41) | ClosedPage in `invite.tsx`, `invitationsClosedResponse`, behind `invitationsGate` on `/i/*`, `/invitation`, `/invitation-fermee` | focus | none | no | 0 |
| `/partager/:id` (P42) | PendingPage, ClaimedPage, DecidedPage (`pages/partager.tsx`) | app | none | no | 0 |
| `/partager/:id/retirer` (P43) | RetirePage (`partager.tsx`) | focus | none | no | 0 (danger) |
| `/premiers-pas/:id` (P36) | WaitingPage, ReleasedPage, EndedPage via GuideShell (`pages/premiers-pas.tsx`) | app | none | no | 1 (install path), else 0 |
| `/messages` | messagesGet (`pages/messages.tsx`) | app | none | yes | 1 in the empty state, else 0; `OpenInClaude` is secondary |
| `/messages/:id` | DecisionPage (focus, 1 primary), ReadingPage, RefusedPage, ClosedPage (app, 0) (`pages/message.tsx`) | focus or app | none | no | see left |
| `/messages/:id/original.md` | messageOriginalGet (file download, not HTML) | n/a | none | n/a | n/a |
| `/confirmer/:id` | PendingPage (focus, 1 primary), PlainPage (app) (`pages/confirmer.tsx`) | focus or app | none | no | 1 or 0 |
| `/envois-en-attente` | envoisEnAttenteGet (`pages/envois-en-attente.tsx`) | app | none | yes | 0 |
| `/envois` | ListPage (`pages/envois.tsx`), invitation rows | app | none | yes | 1 in the empty state, else 0 |
| `/envois/:id` | DetailPage, CorruptedPage, InvitationDetailPage (`envois.tsx`) | app | none | no | 0 |
| `/envois/:id/rappeler` | ConfirmPage (`envois.tsx`) | focus | none | no | 0 (danger) |
| catch-all 404, `/api/auth/*` 404, errors | StatusPage via renderStatus (`ui/page.tsx`) | app (default) or focus | none | no | 1 |
| `/p/:file`, `/spike/sonde/:id`, `/spike/corpus/:size` | spike routes, plain 404 unless SPIKE_TOOLS is on (off in production); SondePage (app) | app | none | no | 0 |

**D114 exclusions** (app-shell GET pages whose GET has a one-time effect, where the theme form of D114 must not render): `/contacts/invitations/lien/:ticket` (P12a, LinkPage and AlreadyDisplayedPage). No other app-shell GET page writes anything; the other one-time pages of phase 6 (`/i/:token` family) are focus-shell pages and read-only on GET and HEAD. The theme `retour` of a POST must also never come back to this path.

### Pins (assertions phase 7 changes on purpose, at file:line of `fe0b834`)

The planning-time lines moved (`ui-pages.test.ts:557` is now 566, `confirm-page.test.ts:1357` is unchanged, `auth-signin.test.ts:878` is unchanged). Lines below are the current ones.

| Category | Pin (file:line) |
|---|---|
| html-tag | `ui-contract.test.ts:100`, `ui-pages.test.ts:566`, `image-probe.test.ts:215`, `tracer.flow.test.ts:70` (the exact opening tag `<html lang="fr">`: D95 puts `data-theme` on the root element, so the four assertions change on purpose in 07-03, or the tag keeps `lang="fr"` first and the pins become a prefix match) |
| color-scheme | `ui-contract.test.ts:102-104` (`<meta name="color-scheme" content="light dark"/>`) |
| theme-color | `ui-contract.test.ts:105-110` (two metas, `#F1F6F6` light and `#070C0C` dark, with `media`) |
| wordmark | `ui-contract.test.ts:125-128` (`<a class="wordmark" href="/">{PRODUCT_NAME}</a>`) |
| footer | `ui-contract.test.ts:144-150` (sentence and `<a href="/securite">Sécurité et confidentialité</a>`), `ui-pages.test.ts:575-579` (sentence, every page of the sweep). E-mail footers are not page pins and stay unchanged (D109): `contacts-confirm.test.ts:768`, `invite-mail.test.ts:44`, `message-notify.test.ts:189`, `send-pending-mail.test.ts:88,134` |
| url | `ui-contract.test.ts:158` (no `https?://` in the `/securite` HTML), `confirm-page.test.ts:1357` (no `https?://` other than localhost on the confirm page), `installer.test.ts:212-215` (the only origin of the install page is `https://claude.ai`), `ui-pages.test.ts:615-624` (every asset reference starts with `/` and not `//`) |
| tokens | `ui-contract.test.ts:209-211` (the two accent strings, `@media (prefers-color-scheme: dark)`), `:214` (no colour literal outside token blocks), `:499` (exactly two `:root` blocks), `:537-563` (contrast pairs in both themes), `:592-604` (ratio anchors 16.58, 6.57, 16.51, 10.22), `trust-confinement.test.ts:331-345` (first `:root` value wins in `tokens()`) |
| stamp | `ui-contract.test.ts:203-204` (line 1 starts `/* Hallmark · genre: modern-minimal` and ends `tokens: locked */`), `:393-398` (**line 2 is exactly the phase-3 stamp**: 07-03 must add its stamp line after the phase-6 line, never at line 2), `phase5-guards.test.ts:253-259` (phase-5 line, before `/* Tokens.`), `phase6-guards.test.ts:772-781` (phase-6 line once, phase-5 line untouched), `notifications-page.test.ts:1147-1153` (phase-04.1 line and the `[hidden]` rule at a line start) |
| class-set | six files, all on CURRENT_CSS_CLASSES since this plan: `phase3-interfaces.test.ts:302`, `phase4-interfaces.test.ts:647`, `phase41-interfaces.test.ts:402`, `phase5-interfaces.test.ts:609`, `phase5-guards.test.ts:252`, `phase6-guards.test.ts:770`; plus `phase6-interfaces.test.ts` (new) |
| nav | `ui-contract.test.ts:136-141` (`<nav class="nav" aria-label="Navigation principale">`, `<a href="/securite" aria-current="page">Sécurité</a>`), `auth-signin.test.ts:878` (`<a href="/connexion"[^>]*>Se connecter</a>`: href must come before class, as the plan said), `auth-signin.test.ts:886` and `contacts-flow.test.ts:796` (exact sign-out form with the hidden `next` and a `btn--link` button), `envois-pages.test.ts:839`, `message-page.test.ts:350` and `invite-landing.test.ts:203` (`<form method="post" action="/deconnexion">`), `installer.test.ts:156,234,237`, the `<nav class="nav"` extractions of `connections.test.ts:221`, `inbox.test.ts:149`, `nav-installer.test.ts:25,125`, `pending-list.test.ts:351`, `trust-confinement.test.ts:676,773`, `ui-pages.test.ts:593,994`, `envois-pages.test.ts:1016` |
| forms | no test counts `<form`, `<button` or `method="post"` on an app-shell GET page. Position pins a footer form (after `main`) cannot break but a header form could: `confirm-page.test.ts:470-486` (first button after a form), `envois-pages.test.ts:940-962` and `recall-tracer.test.ts:196-210` (`html.slice(form)` then the first danger button), `phase6-guards.test.ts:520` (the way back comes before the first `<button` of the refuse and report pages: **a theme form must not sit before the page content**), `trust-confinement.test.ts:936-947` (every button and link outside the untrusted boxes is scanned for the canary). `ui-pages.test.ts:582-590`: at most one `btn--primary` per page, so the theme button is never primary; `:593`: `<nav class="nav"` present exactly in the app shell; `:609-613`: no script, no `hidden` attribute outside `/notifications` |
| radius-or-fill | `ui-contract.test.ts:327-329` (`.untrusted` background `var(--color-sunken)`, border `1px solid var(--color-border)`), `:352-356` (`.untrusted-label` `border-bottom: 1px solid var(--color-rule)`), `:377-385` (`.marker` and `.copyfield` border and `var(--color-surface)` background), `:414-419` (`.tag--*` border-color `var(--color-border)` and no background) |
| css-rule (not in the plan's list) | rules pinned by their text: `confirm-page.test.ts:683`, `contact-pages.test.ts:714` and `envois-pages.test.ts:489` (`.row-title {`, `.account-name {`, `.facts dd {` written as `selector {` and containing `overflow-wrap: anywhere`), `invite-landing.test.ts:250` (`min-width: 0` on `.facts > div`, `.facts dd`, `.untrusted--inline`, `.account-email`), `invite-code.test.ts:304` (`.input--invite-code`), `invite-decline.test.ts:648` (`.choice`, `.choices`), `invite-share.test.ts:327` (`.cmd`, `.copyfield`), `trust-confinement.test.ts:301-360` (D17: weight 400, base size and ink colour on `.untrusted-who`, `.untrusted-text`, `.untrusted--inline`, `.copyfield`; `rulesOf` flattens only non-nested rules) |

### Facts

| Fact | Value |
|---|---|
| `CONFIDENTIALITY_STATEMENT_FR` contains U+2014 or U+2013 | **No.** D110 verbatim and D117 (no dash on the landing) agree; 07-08 needs no exact-value exclusion from the dash scan. Asserted in `phase6-interfaces.test.ts` |
| `fmtDuration(TAINT_TTL_MS)` | `2 heures` (`TAINT_TTL_MS` = 2 h) |
| `MESSAGE_TTL_MS` in days | 30 (`30 * 24 * 3600 * 1000`), an integer |
| `PENDING_TTL_MS` (held send) | 30 minutes |
| Actual path of `invitationsOpen` | `apps/server/src/core/invite/config.ts` (true only when `INVITATIONS_ENABLED` is exactly `"true"` and both phase-6 legal values are resolved) |
| Phase-6 legal var names | `LEGAL_RESPONSABLE`, `LEGAL_CONTACT_RGPD` (production: empty, flag `"false"`). The phase-7 names are `LEGAL_PUBLISHER`, `LEGAL_ADDRESS`, `LEGAL_DIRECTOR`, `LEGAL_CONTACT_EMAIL` |
| Empty-state sections added by phase 6 | none: `section.empty` stays in exactly five pages (`envois-en-attente.tsx`, `messages.tsx`, `envois.tsx`, `appareils.tsx`, `contacts.tsx`) |
| Hallmark stamp lines in `relay.css` | 6: line 1 `Hallmark · genre: modern-minimal … tokens: locked`, line 2 phase 3, line 3 phase 4, line 4 phase 04.1, line 5 phase 5, line 6 phase 6 (`phase 6: no new token · no new colour · component added: ChoiceField …`) |
| Free-plan sentence | `FREE_PLAN_SENTENCE`, equal to the sentence of the UI-SPEC FAQ 1 row |
| Test suite | 2332 vitest tests + 46 node tests (was 2304 + 46 at phase-7 start: +28 = 10 interfaces, 17 site-config, 1 guide) |
| Production routes | untouched: only `app.hopbrief.com`; `INVITATIONS_ENABLED` `"false"`, phase-6 and phase-7 legal values empty |

## Performance

- **Duration:** 15 min
- **Started:** 2026-12-01T23:46:00Z
- **Completed:** 2026-12-02T00:00:00Z
- **Tasks:** 2 (plus one Rule 2 addition)
- **Files modified:** 18 (4 created, 14 modified)

## Accomplishments

- Wave-0 proof: `phase6-interfaces.test.ts` imports by actual path every shell, component, duration, switch and constant phase 7 renders from, and compares the served stylesheet with the one class-set constant.
- One class-set definition: `CURRENT_CSS_CLASSES` (union of `PHASE6_CSS_CLASSES` and `PHASE7_CSS_CLASSES`) is the only comparand of six suites; adding or dropping a class without declaring it fails them all.
- `FREE_PLAN_SENTENCE` exported once; the install page HTML is byte-identical.
- Site configuration without any route change: `src/site/config.ts`, six vars, vitest pinned to the unresolved state, regenerated `Env`, and `scripts/check-site-config.ts` (OK line `site config OK (apex routes: no)` today; exit 1 with an apex route while a publisher value is unresolved; exit 1 when the connector host is listed or the site base is not listed; exit 1 when unreadable).
- Owner decision 2026-12-01: the install guide shows « Toujours autoriser » for the two reading tools only, on `/installer` and on the install path of `/premiers-pas/:id`, with the sending tool explicitly excluded, in the web disclosure and in the Claude Code allow rules.

## Task Commits

1. **Task 1: reconciliation, seams, one class set** - `e4dcbd0` (test). The reconciliation table above is the other half of this task.
2. **Rule 2 addition: « Toujours autoriser » for the two reading tools** - `d4a2aa1` (test, RED), `477cd5a` (feat, GREEN)
3. **Task 2 (TDD): site configuration and deploy check** - `ff19bd1` (test, RED), `f7f2d33` (feat, GREEN)

**Plan metadata:** the docs commit that carries this file, STATE.md and ROADMAP.md.

## Files Created/Modified

- `apps/server/test/phase6-interfaces.test.ts` - typed proof of the seams, class-set check
- `apps/server/test/helpers/css-classes.ts` - PHASE7_CSS_CLASSES, CURRENT_CSS_CLASSES
- `apps/server/test/{phase3,phase4,phase41,phase5}-interfaces.test.ts`, `phase5-guards.test.ts`, `phase6-guards.test.ts` - compare with CURRENT_CSS_CLASSES
- `apps/server/src/pages/installer.tsx` - FREE_PLAN_SENTENCE, ApprovalDetails, two-tool approval copy and Claude Code rules
- `apps/server/src/pages/premiers-pas.tsx` - ApprovalDetails on the install path
- `apps/server/test/installer.test.ts`, `invite-guide.test.ts` - pins of the new copy
- `apps/server/src/site/config.ts`, `test/site-config.test.ts`, `scripts/check-site-config.ts` - site configuration seam, tests, deploy check
- `apps/server/wrangler.jsonc`, `vitest.config.ts`, `worker-configuration.d.ts` - six vars, test bindings, regenerated Env (routes untouched)

## Decisions Made

- The reconciliation lives in this SUMMARY only (no new planning file), as the plan says.
- `siteHostKind` also answers null when `SITE_BASE_URL` points at the connector host, not only when `SITE_HOSTS` lists it: a single mistake in either value can never turn `app.hopbrief.com` into the landing.
- `siteRoutesPresent` is exported so the check script can print `apex routes: yes|no` without re-deriving the rule.
- The new « Toujours autoriser » disclosure is one shared component, so `/installer` and `/premiers-pas/:id` can never drift apart.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] « Toujours autoriser » for the two reading tools in the install guide**
- **Found during:** dispatch instructions (owner decision 2026-12-01) and Task 1 reading: no plan 07-02 to 07-10 rewrites the installer copy.
- **Issue:** `/installer` told the person to keep the approval prompt for « Ouvrir un message reçu » and the Claude Code rule only allowed `list_inbox`; `/premiers-pas/:id` showed no approval guidance although its prompt (« Lis mes messages ») makes Claude call `open_message`.
- **Fix:** shared `ApprovalDetails` (web), two Claude Code allow rules, explicit « never for send_message » sentences in both places; pins updated first (RED).
- **Files modified:** `src/pages/installer.tsx`, `src/pages/premiers-pas.tsx`, `test/installer.test.ts`, `test/invite-guide.test.ts`
- **Verification:** `installer.test.ts`, `invite-guide.test.ts`, the page sweep, confinement suite and phase-6 guards green; full suite green.
- **Committed in:** `d4a2aa1`, `477cd5a`

**2. [Rule 3 - Blocking] Two more suites compared the stylesheet with PHASE6_CSS_CLASSES**
- **Found during:** Task 1
- **Issue:** the plan names four interface tests and « PHASE3_CSS_CLASSES »; as built, six suites (the four interface tests plus `phase5-guards.test.ts` and `phase6-guards.test.ts`) compare with `PHASE6_CSS_CLASSES`. Left alone, the first phase-7 class would have failed two suites that « single definition » promises not to involve.
- **Fix:** all six use CURRENT_CSS_CLASSES; the acceptance criterion `toEqual(PHASE3_CSS_CLASSES)` = 0 was already satisfied, so it is checked as `toEqual(PHASE[0-9]*_CSS_CLASSES)` = 0.
- **Files modified:** the six test files above
- **Committed in:** `e4dcbd0`

**3. [Rule 1 - Plan/as-built mismatch] Planned file and name differences**
- `PHASE6_CSS_CLASSES` was planned inside a test file; it already lives in the helper (no move needed). `test/phase6-interfaces.test.ts` did not exist (created). `phase6-interfaces.test.ts` does not assert `PHASE7_CSS_CLASSES` is empty, so the first phase-7 class does not break it.

---

**Total deviations:** 3 (1 Rule 2, 1 Rule 3, 1 plan/as-built reconciliation)
**Impact on plan:** none on scope or order; the Rule 2 item adds user-visible copy on two existing pages by owner decision, with tests.

## Issues Encountered

None.

## Authentication Gates

None.

## User Setup Required

None for this plan. The owner values (four `LEGAL_*` publisher values) and the apex and www deploy steps are in `07-USER-SETUP.md`; this plan only makes the check script that gates them exist. Owner-pending: confirm the « Toujours autoriser » wording on a real Claude account (recorded in `.planning/WINDOWS.md`).

## Known Stubs

None. `PHASE7_CSS_CLASSES` is intentionally empty until the first phase-7 plan that adds a class (declared by design, not a stub).

## Threat Flags

None. `check-site-config.ts` reads one local file and prints one line with no value; `src/site/config.ts` reads configuration only.

## Next Phase Readiness

Ready for 07-02 (tracer): `siteHostKind(env, url)` is the host dispatch input, `SITE_BASE_URL` the canonical base, `publisherResolved` the gate of the footer link (B7). 07-02 must add its site templates to `ROUTE_TEMPLATES` before `"other"` and keep the `/robots.txt` of the app host a 404.

## Self-Check: PASSED

- Files found: `apps/server/test/phase6-interfaces.test.ts`, `apps/server/test/site-config.test.ts`, `apps/server/src/site/config.ts`, `apps/server/scripts/check-site-config.ts`, `apps/server/test/helpers/css-classes.ts`.
- Commits found: `e4dcbd0`, `d4a2aa1`, `477cd5a`, `ff19bd1`, `f7f2d33`.
- Verification: `pnpm -r run test` (2332 vitest + 46 node tests), `pnpm -r run typecheck`, `pnpm exec biome check .` green; `node apps/server/scripts/check-site-config.ts` prints `site config OK (apex routes: no)`; the scratch copy with an apex route exits 1; acceptance greps: `CURRENT_CSS_CLASSES` 1, `toEqual(PHASE*_CSS_CLASSES)` 0, `FREE_PLAN_SENTENCE` 1, `invitationsOpen` in the interfaces test 4, `"SITE_HOSTS"` 1, `"LEGAL_PUBLISHER": ""` 1, apex route pattern 0, `siteHostKind` 1, `^import` in `site/config.ts` 0, `LEGAL_PUBLISHER` in `vitest.config.ts` 1.
