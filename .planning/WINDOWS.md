---
schema_version: 1
open_count: 112
waived_count: 1
fixed_count: 11
total_count: 124
last_updated: 2026-12-03T07:36:11.224Z
---

# Broken Windows Ledger

> Cross-phase defect register. With `workflow.windows_enforce` enabled, `/gsd-ship` blocks while `open_count > 0`.
> Waive with `gsd-tools windows waive <id> "<reason>"` (reason required).
> Mark fixed with `gsd-tools windows fixed <id>`.

| id | phase | kind | file | line | description | status | reason | recorded_at | resolved_at |
|----|-------|------|------|------|-------------|--------|--------|-------------|-------------|
| 1 | 2 | todo | apps/server/src/pages/installer.tsx |  | [À CONFIRMER] install steps 3-4, Free-plan notice and Owner-only note are drafts: reconcile with the SPIKE-LOG real-account measurement (02-08) before the first external user | open |  | 2026-11-30T15:12:11.644Z |  |
| 2 | 3 | unrun-verify | apps/server/migrations/0006_credit_ledger_guard.sql |  | A8: the credit-ledger triggers of migration 0006 are verified in local emulation only; confirm on the production D1 at first deployment (03-USER-SETUP.md), remove 0006 if refused | fixed |  | 2026-11-30T17:14:42.787Z | 2026-12-01T08:30:05.578Z |
| 3 | 3 | unrun-verify | apps/server/test/ui-pages.test.ts |  | 03-10 end-of-phase device checks not run in the session: real-browser two-account journey, Claude Code on local MCP, VoiceOver/TalkBack on /invitations/:token and /messages/:id, copy-compare of the SHA-256 on a phone, throttled-network double click, e-mails in real mail clients (see 03-10-SUMMARY, Deferred checks) | open |  | 2026-11-30T17:35:25.782Z |  |
| 4 | 3 | unrun-verify | apps/server/src/pages/message.tsx |  | 03-10 deploy-time checks: send from claude.ai web, mobile app and Desktop; e-mail link opened from a phone mail app (no session, sign-in, back to the message); VAULT_KEYRING generated, backed up and set (03-VAULT-RUNBOOK.md); migrations 0004 to 0006 applied remotely with triggers accepted; blocks phase 3 verification (plan 01-07) | open |  | 2026-11-30T17:35:25.847Z |  |
| 5 | 3 | todo | apps/server/src/ui/page.tsx |  | 03-10 review quick-wins, not defects: long verified e-mail breaks mid-word at 320 px (consider wbr after @); nav 'Se déconnecter' button text sits 1 px right of the links; inbox rows differ only by time and size when one sender sent several messages | open |  | 2026-11-30T17:35:25.911Z |  |
| 6 | 4 | stub | apps/server/src/pages/confirmer.tsx |  | UntrustedBlock label « Écrit par votre Claude » uses the phase-3 who slot as a stop-gap; 04-07 renders the self-written label | fixed |  | 2026-12-01T08:22:59.043Z | 2026-12-01T09:47:04.001Z |
| 7 | 4 | stub | apps/server/src/read/model-text.ts |  | pendingResultText cites the « Envois en attente » rubrique that 04-09 builds; no list page exists yet | fixed |  | 2026-12-01T08:22:59.118Z | 2026-12-01T11:37:03.502Z |
| 8 | 4 | deviation | apps/server/wrangler.jsonc |  | SPIKE_TOOLS is on in production until the owner has done the 01-07 real-account measurements; switch to off and redeploy, then check tools/list holds neither spike tool (T-04-19, T-04-20) | open |  | 2026-12-01T09:07:54.118Z |  |
| 9 | 4 | deviation | apps/server/src/pages/confirmer.tsx |  | UI-SPEC says a daily retry reads « à partir de demain {heure} »; the page says « demain » only when the Paris calendar day of the retry differs from today's in Paris (04-08 capClosing), otherwise « à partir de {heure} ». Owner to ratify or amend the UI-SPEC row | open |  | 2026-12-01T10:07:53.196Z |  |
| 10 | 4 | deviation | fixtures/injection/NOTICE.md |  | InjecAgent not vendored: licence could not be confirmed MIT (GitHub API refused for this session, no licence file on raw.githubusercontent.com); corpus is hand-written only | open |  | 2026-12-01T11:17:38.933Z |  |
| 11 | 4 | unrun-verify | .planning/phases/04-lecture-dans-claude-sans-danger/04-11-PLAN.md |  | 04-11 verify command gh api repos/uiuc-kang-lab/InjecAgent/license could not run (repository not enabled for this session) | open |  | 2026-12-01T11:17:38.990Z |  |
| 12 | 4 | unrun-verify | apps/server/test/ui-pages.test.ts |  | 04-12 end-of-phase owner checks not run in the session: two real browser windows with Claude Code on local MCP (list, read, held reply, web confirmation, A sees the message); 320/375/414/768 px, 200% zoom, keyboard-only (Annuler before Confirmer), VoiceOver or TalkBack on /confirmer/:id, forced-colors and grayscale, throttled-network double click, nav height at 320 px (measured 4 rows locally) | open |  | 2026-12-01T11:37:03.245Z |  |
| 13 | 4 | unrun-verify | .planning/phases/04-lecture-dans-claude-sans-danger/04-INJECTION-LIVE.md |  | 04-12 post-deploy owner checks: 'lis mes messages' on claude.ai web, Desktop and mobile (RECV-04), 04-INJECTION-LIVE.md protocol, confirmation link relayed by Claude opened from a phone, e-mail link opened from a phone mail app (no session -> sign-in -> list), Workers Paid plan active (sanitiser CPU budget, A11), SPIKE_TOOLS back to off | open |  | 2026-12-01T11:37:03.308Z |  |
| 14 | 4 | todo | apps/server/src/pages/confirmer.tsx |  | 04-12 Critique style-only findings for the Linear-inspired visual pass after phase 6: 'Retour aux messages' link is centred under left-aligned content on the decided, 404, 409 and 500 pages; on the hourly-cap 409 the error alert sits above the h1 and pushes the title down; nav 'Se déconnecter' text 1 px right of the links (see 5); inbox rows differ only by time and size | open |  | 2026-12-01T11:37:03.371Z |  |
| 15 | 4 | deviation | apps/server/src/read/model-text.ts |  | 04-11 threat flag decided in 04-12: instruction-like local part of the verified sender e-mail (<= 64 chars of [A-Za-z0-9._%+'-], no space) kept as displayed, accepted at low risk (it is a verified fact of the service, shown in a server-authored sentence before the sender-text rule, and the sender must own the mailbox); revisit if the live protocol shows a surface following it | waived | Accepted at low risk by the 04-12 decision: the verified address is a service fact, bounded to 64 characters without spaces; revisit only if the live protocol shows a surface following it | 2026-12-01T11:37:03.437Z | 2026-12-01T11:37:05.875Z |
| 16 | 4.1 | todo | apps/server/src/pages/notifications.tsx |  | 04.1-07 Critique style-only findings for the Linear-inspired visual pass (phase 7): the activation button sits 8 px under its explanation paragraph and the tag « Activées sur ce navigateur » 4 px above the first two buttons (spacing rhythm differs from the rest of the page); on wide screens the label « Rappels dans Claude » and its state tag are far apart in the facts list; the two-button row 'Envoyer une notification d'essai' / 'Désactiver sur ce navigateur' has no label separating test from disable; long button labels now wrap to two lines at 320 px (copy locked by UI-SPEC, wrapping chosen over overflow) | open |  | 2026-12-01T13:37:35.744Z |  |
| 17 | 4.1 | unrun-verify | .planning/phases/04.1-notifications-sans-e-mail/04.1-USER-SETUP.md |  | 04.1-07 OWNER CHECK PENDING (production, real browsers): https://app.hopbrief.com/notifications in Chrome or Edge, Firefox, Safari on macOS after the orchestrator deploy: every state, test notification, a real brief with the browser in the background, click opens the decision page, disable on one and on all browsers, iPhone shows the unsupported state, lock-screen text matches the page sentence, permission withdrawn then a brief (410 removes the row), research assumptions A3 to A5 (worker policy, openWindow, Trusted Types) and A2 (Safari BadJwtToken, fallback: VAPID_SUBJECT mailto) | open |  | 2026-12-01T13:37:35.821Z |  |
| 18 | 4.1 | unrun-verify | apps/server/src/pages/installer.tsx |  | 04.1-07 OWNER CHECK PENDING (live Claude): preference phrase of /installer#etre-prevenu on claude.ai web, Desktop, mobile and Claude Code with tool access Auto then Always available: does Claude list at the start of a conversation, ask permission for list_inbox, relay the count line, never open a message unasked; note exact setting labels to lift the [À CONFIRMER] marks; local Claude Code check of the same phrase and the settings.json rule | open |  | 2026-12-01T13:37:35.887Z |  |
| 19 | 4.1 | unrun-verify | apps/server/src/pages/notifications.tsx |  | 04.1-07 OWNER CHECK PENDING (devices): /notifications at 320, 375, 414, 768 px on real devices, 200 % zoom, keyboard only, VoiceOver announcing the permission sentence and each failure block through the live region, forced-colors (Windows high contrast) and grayscale by hand; aria-busy and the in-progress line in real Chrome or Edge, Firefox and Safari. Playwright forced-colors emulation did not change the render and proves nothing here | open |  | 2026-12-01T13:37:35.949Z |  |
| 20 | 5 | todo | apps/server/src/pages/envois.tsx |  | 05-09 Critique style-only findings for the Linear-inspired visual pass (phase 7): 'Retour aux envois' and 'Retour aux messages' links centred under left-aligned content on /envois/:id and P15-D pages (as WINDOWS 14); a 254-character or long local-part e-mail breaks inside the word in the identity card h2 at 320 px (overflow-wrap: anywhere, no horizontal scroll); /contacts/:id/bloquer lists eight consequences, long but each is an UI-SPEC-mandated honesty sentence (consider grouping under two sub-headings); the JumpLinks row wraps onto two lines at 320 px on /envois/:id; nav at 320 px measures 4 rows for a connected user with a held send (UI-SPEC D47 expected 3 or fewer; 3 rows without the held item), within the 04-12 limit of four | open |  | 2026-12-01T18:44:06.545Z |  |
| 21 | 5 | unrun-verify | apps/server/test/ui-pages.test.ts |  | 05-09 OWNER CHECK PENDING (local, dev server, two real browser accounts, Claude Code linked to A): send a brief and ask 'ou en sont mes envois ?' (does Claude relay the state and the /envois link, is the contact name presented as unverified), Livre then Accepte then Transmis a Claude, recall confirmation (recipient, consequences, Garder le message before Rappeler le message), B sees 'Ce message a ete rappele', resend of the same brief leaves as a new message, block A from B (A's send refused like an unknown name), blocked invitation page, unblock, delete and re-invite; manual UI-SPEC list on /envois, /envois/:id, recall, /contacts/:id, delete and block confirmations: 320/375/414/768 px, 200 % zoom, keyboard only, VoiceOver or TalkBack on the three confirmation pages, dark mode, forced-colors and grayscale (Rappele, Bloque, red buttons; Playwright forced-colors emulation proves nothing), reduced motion, throttled network double click on each recall, delete, block and unblock button (one effect), nav row count at 320 px for a connected user with a held send | open |  | 2026-12-01T18:44:06.617Z |  |
| 22 | 5 | unrun-verify | .planning/phases/05-suivi-rappel-et-blocage/05-09-PLAN.md |  | 05-09 OWNER CHECK PENDING (after the orchestrator deploy, production): 'ou en sont mes envois ?' on claude.ai web, Desktop and mobile app and how each surface relays list_sent and its /envois link; the hourly run observed in production (purge event in the logs, counts only, no content); recall and block from a phone; remote migration 0012_lifecycle applied before the code | open |  | 2026-12-01T18:44:06.678Z |  |
| 23 | 6 | stub | apps/server/src/pages/invite.tsx |  | 06-03 tracer: the acceptance redirect /premiers-pas/<id>, the own-invitation action /partager/<id> and the link /securite#invitations point to pages built by later plans (06-04, 06-08, 06-12); the landing and decision pages carry no refuse, report or Google path yet (06-05, 06-06). Resolved when those plans land | fixed |  | 2026-12-01T20:06:30.785Z | 2026-12-01T22:39:40.244Z |
| 24 | 6 | deviation | apps/server/src/mcp/tools/send-message.ts |  | 06-03 interim until 06-07: the address branch covers only an address with no account (an existing account that is no contact keeps the phase-3 refusal, so an authenticated sender can tell the two apart while the flag is open; the flag is off in production); the structured result fits the phase-5 schema as status pending with the masked hint in recipient.email. 06-07 unifies D76 and widens the schema (P16) | fixed |  | 2026-12-01T20:06:30.844Z | 2026-12-01T21:29:33.653Z |
| 25 | 6 | stub | apps/server/src/pages/invite.tsx |  | 06-05: the decision page (P35) and the block page link to /i/<token>/refuser and /i/<token>/signaler, which plan 06-06 builds (P37, P38, P40); until then both answer the router's 404. Resolved when 06-06 lands | fixed |  | 2026-12-01T20:48:00.892Z | 2026-12-01T21:04:14.746Z |
| 26 | 6 | deviation | apps/server/src/pages/envois.tsx |  | 06-11: the invitation detail page of /envois/:id carries copy the UI-SPEC does not give (caption « Adresse invitée, pas encore un contact… », heading « Invitation », the dated fact terms « Lien valable jusqu'au », « Acceptée le », « À confirmer avant le », « Refusée le », « Non confirmée le », « Retirée le », « Expirée le »), and the /envois legend has no line for the invitation words; wording to be reviewed with the UI-SPEC owner | open |  | 2026-12-01T23:02:44.169Z |  |
| 27 | 6 | unrun-verify | .planning/phases/06-invitation-par-lien-magique/06-12-PLAN.md |  | 06-12 OWNER CHECK PENDING (now, local: pnpm --filter @relay/server run dev, invitations opened by .dev.vars, two browsers, Claude Code on A's account): invitation from Claude Code to prenom@exemple.invalid (link, backup code, proposed text, no mail sent); Contacts > Transmettre l'invitation; private window: link, proof with a wrong then the right address, code, name, Accepter after Refuser; A confirms (Refuser cette demande before Confirmer ce contact), invitee reads the brief on the web and in a Claude; refuse, report, retire branches (A sees Refusee, never signalee); manual list on P33, P35, P38, P43, P44 at 320/375/414/768 px, 200 % zoom, keyboard only, VoiceOver or TalkBack, dark theme, forced-colors, throttled double click on every button | open |  | 2026-12-01T23:23:46.324Z |  |
| 28 | 6 | unrun-verify | .planning/phases/06-invitation-par-lien-magique/06-12-PLAN.md |  | 06-12 OWNER CHECK PENDING (after deploy 01-07 and legal review, before INVITATIONS_ENABLED goes true in production): fill LEGAL_RESPONSABLE and LEGAL_CONTACT_RGPD, have the link-page notice and /securite#invitations reviewed, then flip the flag; link sent by WhatsApp and opened in its in-app browser, code read from the Mail app on the same phone; WhatsApp and iMessage preview cards (generic title, no image); wording of the Free-slot-taken and non-owner-organisation member cases on real accounts; both e-mail variants on a phone; install from /premiers-pas on a phone and a computer; apply remote migrations 0013 and 0014 before the code | open |  | 2026-12-01T23:23:46.384Z |  |
| 29 | 7 | unrun-verify | .planning/phases/07-identite-visuelle-et-page-d-accueil/07-01-PLAN.md |  | 07-01 OWNER CHECK PENDING (real Claude account): the install guide now says to choose « Toujours autoriser » for « Lister les messages reçus » and « Ouvrir un message reçu » only and never for « Envoyer un brief »; confirm on a real account that Claude's connector settings use the label « Toujours autoriser » and these tool titles, and that Claude Code accepts the two allow rules mcp__hopbrief__list_inbox and mcp__hopbrief__open_message | open |  | 2026-12-02T00:02:15.629Z |  |
| 30 | 7 | unrun-verify | .planning/phases/07-identite-visuelle-et-page-d-accueil/07-03-PLAN.md |  | 07-03 OWNER CHECK PENDING (visual approval): dark-by-default palette, light and device themes and the footer theme form (Sombre / Clair / Comme l'appareil) were checked by computed contrast and by a scratch screenshot at 320 and 1024 px only; the owner confirms the look of the app pages in both themes on a real browser and device (the 320 px footer group wraps on two rows, restyled by 07-05) | open |  | 2026-12-02T00:30:10.390Z |  |
| 31 | 7 | unrun-verify | .planning/phases/07-identite-visuelle-et-page-d-accueil/07-04-PLAN.md |  | 07-04 OWNER CHECK PENDING (visual approval): the hop-h mark beside the wordmark, the new favicon in a real browser tab, the quiet nav with the Se connecter pill, the sign-out separator and the footer links row were checked by scratch screenshots at 320 and 1024 px in both themes only; the owner confirms the look on a real browser and device, and the Mentions legales link once the four LEGAL_* values are filled | open |  | 2026-12-02T00:45:19.625Z |  |
| 32 | 7 | unrun-verify | .planning/phases/07-identite-visuelle-et-page-d-accueil/07-05-PLAN.md |  | 07-05 OWNER CHECK PENDING (visual approval): the component restyle (pill buttons and tags, 12 px cards with the lit edge, hairline alerts, two-toned Untrusted label strip) was checked by scratch screenshots of one component sample in both themes only; the owner confirms the look on the real pages (messages, message reading, contacts, installer) in a real browser, dark and light, and the Windows high-contrast mode (forced colours) on a real device | open |  | 2026-12-02T00:53:58.712Z |  |
| 33 | 7 | unrun-verify | .planning/phases/07-identite-visuelle-et-page-d-accueil/07-06-PLAN.md |  | 07-06 OWNER CHECK PENDING (visual approval): the empty-tray glyph (96 x 64, dashed ghost sheet on the tray) above the five empty states and the three pillar figures (FigSimple, FigFiable, FigSur) were checked by scratch screenshots of a standalone sample in both themes only; the owner confirms the look on the real empty pages (/messages, /envois, /contacts, /appareils, /envois-en-attente) in dark, light and system themes, and in Windows high-contrast mode (forced colours). | open |  | 2026-12-02T01:05:53.207Z |  |
| 34 | 7 | unrun-verify | .planning/phases/07-identite-visuelle-et-page-d-accueil/07-07-PLAN.md |  | 07-07 OWNER CHECK PENDING (visual approval): the landing header, hero and product-in-situation figure were checked by scratch screenshots at 320, 375, 800 and 1440 px in dark and light only (local wrangler dev, request host remapped); the owner confirms the look on hopbrief.com in the three themes, at 200% zoom, in Windows high-contrast mode (forced colours) and with a screen reader reading the figcaption description. | open |  | 2026-12-02T01:21:46.997Z |  |
| 35 | 7 | unrun-verify | .planning/phases/07-identite-visuelle-et-page-d-accueil/07-08-PLAN.md |  | 07-08 OWNER CHECK PENDING (visual approval and copy): the landing pillars, three steps, security section, questions, closing call and footer were checked by scratch screenshots at 375, 800 and 1440 px in dark and light only (local wrangler dev, request host remapped); the owner confirms the look on hopbrief.com in the three themes, at 200% zoom and in Windows high-contrast mode, re-reads the copy, and records the PLAT-01 Free-plan measurement before flipping FREE_PLAN_CONFIRMED (src/site/landing.tsx) to true. | open |  | 2026-12-02T01:42:36.598Z |  |
| 36 | 7 | unrun-verify | apps/server/wrangler.jsonc |  | 07-09 OWNER ACTION PENDING (blocks publishing hopbrief.com, D107): fill LEGAL_PUBLISHER (name or company and legal form), LEGAL_ADDRESS (postal address), LEGAL_DIRECTOR (publication director) and LEGAL_CONTACT_EMAIL (a read address, shown as a mailto link) in apps/server/wrangler.jsonc vars, never invented by the executor; a value counts as filled only when non-empty without { or [À. Until then the committed config keeps them empty and no apex/www route; node apps/server/scripts/check-site-config.ts refuses the routes (site config: legal values unresolved) and check-site.ts --publish refuses a legal page that still shows [À COMPLÉTER. Then follow 07-USER-SETUP.md section 2 (site-local.sh must end with publish gate passes filled values, add the apex and www routes, deploy, check-site.ts https://hopbrief.com --publish --www https://www.hopbrief.com prints SITE OK) | open |  | 2026-12-02T01:55:29.472Z |  |
| 37 | 7 | unrun-verify | apps/server/src/site/legal.tsx |  | 07-09 OWNER CHECK PENDING (publication): check the host block of /mentions-legales (constant HOST_FR: Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis) against Cloudflare's current legal notice and correct it if it changed; owner approves the look and wording of /mentions-legales in both themes on a real browser; the www to apex 301 and the full site check run on production only (the local preview rewrites the host, so site-local.sh cannot check www) | open |  | 2026-12-02T01:55:29.534Z |  |
| 38 | 7 | deviation | apps/server/src/site/legal.tsx |  | 07-09: the UI-SPEC gives a meta description for the landing only; the legal page uses a neutral one written by the executor (Éditeur, directeur de la publication, hébergeur et contact de {productName}.), also used as og:description; owner to ratify or amend. Status pages of the apex also lose the landing class on main (spec), so they gain the standard main top padding | open |  | 2026-12-02T01:56:22.729Z |  |
| 39 | 7 | unrun-verify | apps/server/public/assets/relay.css |  | 07-10 owner visual approval of the new identity (landing, legal notice, app pages, both themes) not given: screenshots in the session scratchpad p7-shots/ (Léa/Paul demo, teal, large type, three figures, the favicon in a real tab); executor scores are not the owner's approval (human-check of 07-10) | open |  | 2026-12-02T02:23:36.172Z |  |
| 40 | 7 | unrun-verify | apps/server/src/site/landing.tsx |  | 07-10 end-of-phase manual checklist not run: landing on a real phone, keyboard only, VoiceOver or TalkBack (the demo is one sentence, not navigable), reduced motion on a device, 200 % zoom, Windows forced colours, theme round trip on both hosts | open |  | 2026-12-02T02:23:36.237Z |  |
| 41 | 7 | unrun-verify | apps/server/scripts/check-site.ts |  | 07-10 deployed-host checks wait for the 07-USER-SETUP.md deploy step and the four LEGAL_* values: check-site.ts https://hopbrief.com --publish --www https://www.hopbrief.com prints SITE OK, /mcp answers 404 on the apex, www redirects, the app connector still works from Claude, landing on a real phone | open |  | 2026-12-02T02:23:36.300Z |  |
| 42 | 7 | todo | apps/server/src/ui/page.tsx |  | 07-10 review quick-wins, not defects: the hairline before « Se déconnecter » hangs at the start of the second nav row from 40 rem when the nav wraps; the favicon arch has a small kink at the right stem at 64 px; installer primary button « Ouvrir Claude et préparer le connecteur » wraps to two lines up to 414 px (locked copy); demo stage left column is empty under the chat on desktop | open |  | 2026-12-02T02:23:36.361Z |  |
| 43 | 7 | todo | apps/server/src/site/demo.tsx |  | 07 review fix pass (2026-12-02), nice-to-have not done: the 300-400 px void under Léa's chat in the landing demo at 1440 px. align-items: start does not remove it (the empty area is the frame itself), and a final « Paul a accepté » state in Léa's chat would add copy outside the locked P55 § 2 demo copy and suggest a push to Léa's Claude that the product does not make. Needs a layout decision (e.g. Léa's chat vertically centred, or a three-step stacked stage) by the owner or the next design pass | fixed |  | 2026-12-02T02:50:54.002Z | 2026-12-02T03:17:58.437Z |
| 44 | 7 | deviation | apps/server/src/site/demo.tsx |  | 07 review fix pass (2026-12-02), nice-to-have kept as locked: the demo decision card keeps neutral pills (no accent primary: D106 makes the hero button the only accent fill of the landing) and the tag « Adresse vérifiée » (P55 § 2 copy) instead of the real page's line « Adresse vérifiée par HopBrief »; its button order (Accepter, Refuser) already matches the real decision page (P15-A, 04 D27) | open |  | 2026-12-02T02:50:54.061Z |  |
| 45 | 7 | todo | apps/server/src/pages/confirmer.tsx |  | 07 review fix pass (2026-12-02), nice-to-have deferred: « Heures de Paris. » sits as a caption at the end of nine pages (confirmer, envois-en-attente, partager, messages, contact-request, envois, appareils, contacts, notifications) instead of next to the times it qualifies; moving it changes the locked DOM order of each page (phases 3 to 6 UI-SPECs) and their tests, so it waits for a per-page copy decision | open |  | 2026-12-02T02:50:54.121Z |  |
| 46 | 7 | todo | apps/server/src/ui/page.tsx |  | 07 review fix pass (2026-12-02), milestone 2: copy buttons (Clipboard API, progressive enhancement) on the installer fields, the message Markdown and the fingerprints. Not done: CSP_PAGE is default-src 'none' with no script-src, so any button script needs a new same-origin script exception per page (only /notifications has one, D81); keep the select-then-copy fields until that CSP change is decided | fixed |  | 2026-12-02T02:50:54.179Z | 2026-12-02T16:18:51.600Z |
| 47 | 7 | unrun-verify | apps/server/src/ui/brand.tsx |  | 07 review fix pass (2026-12-02) OWNER DECISION PENDING: the independent reviewer reads the hop-h mark as a lowercase « n »; logo not redesigned (owner decision pending), remark recorded for the owner | open |  | 2026-12-02T02:50:54.237Z |  |
| 48 | 7 | deviation | apps/server/public/assets/relay.css |  | 07 review fix pass (2026-12-02), MUST-FIX 2 not applied as asked: the sender name inside the « Écrit par …, contenu non vérifié » band stays 16 px / 400 (third-party text at body size, never our 14 px bold) because 03-UI-SPEC D17 locks it, 04 D28 and 07 D100 restate it and 07-UI-SPEC says the D17 test is unchanged and must stay green. Owner to decide whether to amend D17 (14 px / 400) or keep the size contrast as the visual marker of foreign text | open |  | 2026-12-02T02:51:04.434Z |  |
| 49 | 7 | deviation | apps/server/src/pages/message.tsx |  | 07 review fix pass (2026-12-02), MUST-FIX 4 not applied as asked: the message decision page keeps [Accepter ce message (primary)][Refuser ce message] while /confirmer keeps [Annuler l'envoi][Confirmer l'envoi (primary)]. 04-UI-SPEC D27 records the inversion on purpose (safe option first only on the irreversible outbound send; P12b, P13a and P15-A keep accept first) and 05/06 UI-SPECs apply safe-first to irreversible actions only. Owner to decide whether to extend safe-first to every decision pair | open |  | 2026-12-02T02:51:04.500Z |  |
| 50 | 7 | deviation | apps/server/src/ui/page.tsx |  | 07 review fix pass (2026-12-02), MUST-FIX 3 minimal compliant variant: the nav keeps the D47 item set and order (Sécurité and Se déconnecter stay in the header, last) and the D111 hairline before « Se déconnecter »; the fix is structural instead (wide header frame, one row that never wraps, sideways scroll inside the nav under 40 rem). The conditional items (Envois en attente, Installer) still vary per account state by design (D26, D47) | open |  | 2026-12-02T02:51:04.568Z |  |
| 51 | 7 | deviation | apps/server/src/site/demo.tsx |  | 07 review pass 2 (2026-12-02) OWNER: three forms of the verified-address wording coexist: the landing demo tag « Adresse vérifiée » (locked by P55 § 2 and D106), the caption « Adresse vérifiée par HopBrief » on the decision page and /confirmer, and the tag wording elsewhere. Kept as is (demo copy locked); owner to decide whether to align them in one pass | open |  | 2026-12-02T03:17:48.664Z |  |
| 52 | 7 | deviation | apps/server/public/assets/relay.css |  | 07 review pass 2 (2026-12-02) OWNER: in the dark theme the declared-name badge (.untrusted--inline: sunken fill + --color-border outline) can read as a text input. Both tokens are mandated by D100 invariants 1 and 2 (the Untrusted family is the only non-control container with the control border and the sunken fill), so it is not restyled here; owner to decide whether D100 should give the inline badge a distinct treatment | open |  | 2026-12-02T03:17:48.736Z |  |
| 53 | 7 | deviation | apps/server/src/pages/installer.tsx |  | 07 review pass 2 (2026-12-02) GATE EXCEPTION for owner acceptance: the independent re-review scored Innovation 6 on /installer and /contacts. Orchestrator decision: not raised by decoration, these are trust/task pages (rule « no decoration on trust pages »); every other dimension of both pages is to pass the gate (≥7) after this pass. Owner to accept or reject the exception | open |  | 2026-12-02T03:17:48.812Z |  |
| 54 | 7 | todo | apps/server/src/ui/page.tsx |  | 07 review pass 2 (2026-12-02), milestone-2 candidate (complements #46): copy buttons through one minimal same-origin script (e.g. /assets/copy.js, progressive enhancement over the select-then-copy fields) with script-src 'self' added to CSP_PAGE only on the pages that hold copy fields (installer, message, premiers-pas, partager). Needs a CSP decision like D81 | fixed |  | 2026-12-02T03:17:48.881Z | 2026-12-02T16:18:56.655Z |
| 55 | 7 | deviation | apps/server/src/pages/confirmer.tsx |  | 07 review pass 2 (2026-12-02) OWNER: D27 button order on a phone. Stacked under 40 rem, /confirmer shows [Annuler l'envoi] above [Confirmer l'envoi (primary)] while the message decision page shows [Accepter ce message (primary)] above [Refuser ce message]; the reviewer finds the two stacks inconsistent on mobile. Locked by 04-UI-SPEC D27 (see #49); kept | open |  | 2026-12-02T03:17:48.960Z |  |
| 56 | 7 | deviation | apps/server/src/ui/components.tsx |  | 07 review pass 2 (2026-12-02) nice-to-have not applied: on /messages/:id the two SHA-256 fingerprint boxes (CommandBlock) share the sunken fill of the untrusted body above them. D100 invariant 2 names CommandBlock in the reserved sunken set (with Untrusted and screenshot frames), and they keep the hairline --color-rule border and the mono face, unlike the Untrusted box (control border, raised label band). Kept; owner to decide whether CommandBlock should leave the reserved set | open |  | 2026-12-02T03:17:49.058Z |  |
| 57 | 7 | todo | apps/server/src/pages/confirmer.tsx |  | 07 review pass 2 (2026-12-02), seen on the re-render: addresses inside running sentences still break at their hyphen on narrow lines (/installer « Connecté en tant que smoke-/bd038… », the /confirmer decision line « … à smoke-/cf9cb… » even at 1440, « Vous êtes connecté(e) avec … »). EmailAddress now covers the heading-size address of /confirmer and the decision page only; extending it to sentence text needs the copy helpers to return markup | open |  | 2026-12-02T03:23:38.679Z |  |
| 58 | 8 | todo | apps/server/src/pages/confirmer.tsx |  | 08-04: the decided variants of /confirmer/:id (already confirmed, cancelled, expired) still use the brief wording (« Cet envoi a déjà été confirmé ») for a held reply; UI-SPEC D125 gives reply wording only for the open page, the cap refusal and « ne peut plus partir ». Left as is, owner may ask for reply wording later | open |  | 2026-12-02T15:11:06.060Z |  |
| 59 | 8 | unrun-verify | apps/server/public/assets/relay.css |  | 08-04: thread list (.thread, .thread-item, .thread-current) and the Réponse tag pair on /messages, /envois, /envois-en-attente not seen in a real browser at 320 and 768 px in both themes (UI-SPEC post-build review gate, owner-pending); design-invariants test and the page tests pass | open |  | 2026-12-02T15:11:06.131Z |  |
| 60 | 8 | unrun-verify | apps/server/src/ui/copier-script.ts |  | 08-06: the copy button is proven in a node:vm browser double only; not tried on a real Chrome, Firefox, Safari (iOS) or Android browser, nor with a screen reader (clipboard write after a tap, 2 s label swap, failure selection, polite announcement); owner-pending, no page carries a copy button until 08-07 | open |  | 2026-12-02T15:47:19.752Z |  |
| 61 | 8 | unrun-verify | apps/server/src/pages/installer.tsx |  | 08-07: the copy buttons now on /installer, /messages, /messages/:id, /envois/:id, the invitation link page, /premiers-pas/:id and /partager/:id are proven in-process (markup, CSP_COPY, one copier script, route by route) but not seen on a real Chrome, Firefox, Safari (iOS) or Android browser at 320 and 768 px in both themes, nor with a screen reader (several « Copier » buttons per page, hidden target names, reveal without layout shift); owner-pending (complements entry 60) | open |  | 2026-12-02T16:00:00.129Z |  |
| 62 | 8 | unrun-verify | apps/server/src/mcp/tools/reply-to-message.ts |  | OWNER CHECK PENDING (08-08): real reply from claude.ai web and from the Claude mobile app: read a brief, say « réponds à … », open the confirmation link from the phone, confirm, and check that the sender sees the reply in the same thread (list_inbox and the web message page). Proven in-process and over local HTTP only (smoke steps reply-hold, reply-confirm, reply-delivered). | open |  | 2026-12-02T16:18:47.033Z |  |
| 63 | 8 | unrun-verify | apps/server/src/ui/copier-script.ts |  | OWNER CHECK PENDING (08-08): copy buttons on a phone (iOS Safari, Android Chrome) on /installer, /messages/:id (text and both SHA-256 values), /premiers-pas/:id and /partager/:id, and the no-JavaScript fallback (JavaScript disabled: buttons stay hidden, select-then-copy still works). Proven in-process (node:vm double, route-by-route CSP test) and for the asset over local HTTP (smoke step copy-asset). | open |  | 2026-12-02T16:18:51.393Z |  |
| 64 | 8 | unrun-verify | apps/server/src/ui/components.tsx |  | OWNER CHECK PENDING (08-08): VoiceOver or TalkBack announce « Copié. » and the button names, keyboard-only copy, 320 px and 200 % zoom, forced colours, light and dark themes on the pages that carry copy buttons. | open |  | 2026-12-02T16:18:51.467Z |  |
| 65 | 8 | unrun-verify | apps/server/src/pages/confirmer.tsx |  | OWNER CHECK PENDING (08-08): the reply confirmation page (« Confirmer cette réponse ? ») read with a screen reader: warning, destination, the answered message and the text of the reply, in reading order, on phone and desktop. | open |  | 2026-12-02T16:18:51.533Z |  |
| 66 | 9 | unrun-verify | apps/server/migrations/0016_skills.sql |  | 0016 (skill_install, pending_send.canon_v, notification rebuild with skill_withdrawn) verified in local emulation and on a populated scratch copy only; apply to the production D1 at the phase-9 deployment, never before 09-08 holds installs (owner-pending, no remote command was run) | open |  | 2026-12-02T18:14:03.835Z |  |
| 67 | 9 | stub | apps/server/src/read/content-parts.ts |  | A skill is shown as one raw SKILL.md part and the /confirmer, /envois-en-attente and cannotLeave pages reuse the brief wording for a held skill until the dedicated skill views of 09-04 (confirmation), 09-06/09-07 (recipient and sender pages) replace this interim rendering; no tool or page creates a held skill before 09-04 adds share_skill and 09-05 the web deposit | fixed |  | 2026-12-02T18:36:12.714Z | 2026-12-02T20:20:46.868Z |
| 68 | 9 | deviation | apps/server/src/read/model-text.ts |  | 09-04: the model-facing sentence of the load-time command rule spells out its two forms in words (no backtick): the phase-4 rule 'markdown' forbids a backtick in any server-authored text; the web keeps the UI-SPEC sentence with the literal forms (read/skill-text.ts) | open |  | 2026-12-02T18:53:00.901Z |  |
| 69 | 9 | deviation | apps/server/src/mcp/tools/share-skill.ts |  | 09-04: skill_md has no minimum length (UI-SPEC lists only the 100 000 maximum), so an empty text reaches the validator and is refused as 'le fichier est vide'; a text over 100 000 UTF-16 units is cut by the schema before the rule is named (a larger one with multi-byte characters gets 'le fichier dépasse 100 Ko') | open |  | 2026-12-02T18:53:00.973Z |  |
| 70 | 9 | unrun-verify | apps/server/src/pages/confirmer.tsx |  | OWNER CHECK PENDING (09-04): the /confirmer skill variant (Confirmer l'envoi de cette skill ?) at 320 and 768 px in both themes, and a screen reader pass of the flags list, the numbered source and the manifest, in reading order | open |  | 2026-12-02T18:53:57.376Z |  |
| 71 | 9 | unrun-verify | apps/server/src/pages/skill-envoyer.tsx |  | OWNER CHECK PENDING (09-05): the /skills/envoyer deposit page and its 422, 413 and 409 re-renders at 320 and 768 px in both themes (radio group, native file control, 16-row text area, refusal list), a keyboard and screen reader pass of the error summary links, and a real browser multipart upload of a SKILL.md and of a .zip | open |  | 2026-12-02T19:18:32.190Z |  |
| 72 | 9 | deviation | apps/server/src/pages/skill-envoyer.tsx |  | 09-05: a refused hold cap on the web deposit shows the phase-4 model-facing wording (holdRefusalText, with its limite_attentes code) as the plan asks; a person-facing rewording is a later copy decision | open |  | 2026-12-02T19:18:32.256Z |  |
| 73 | 9 | unrun-verify | apps/server/src/pages/skill.tsx |  | OWNER CHECK PENDING (09-06): the skill preview (/messages/:id of a delivered skill), the short installed message page and /skills/:id (installed, withdrawn, marked removed) at 320 and 768 px in both themes; and the REAL import of the downloaded .zip in claude.ai (Personnaliser > Skills > + > Créer une skill > Importer une skill) on a real account, to confirm the five-step wording and that the archive layout <name>/SKILL.md is accepted | open |  | 2026-12-02T19:47:15.557Z |  |
| 74 | 9 | deviation | apps/server/src/pages/skill.tsx |  | 09-06: the mark-removed form of /skills/:id posts to /skills/<id>/retiree, a route created in 09-08; until then the form answers 404. The deploy gate of the phase (no deploy before 09-10) covers it. Field names: checkbox name retiree, value oui | fixed |  | 2026-12-02T19:47:15.636Z | 2026-12-02T20:51:48.766Z |
| 75 | 9 | unrun-verify | apps/server/src/pages/skill.tsx |  | OWNER CHECK PENDING (09-08): at 320 and 768 px in both themes, /skills/<id> with the mark-removed field error (422, summary then checkbox error), /confirmer/<id> carrying the D144 notice (brief, invitation, reply, skill variants, with and without the author line), and the sender's /envois/<id> of an installed skill whose text is erased (« n'en garde plus le texte ») | open |  | 2026-12-02T20:51:48.840Z |  |
| 76 | 9 | deviation | apps/server/src/pages/confirmer.tsx |  | 09-08: when a brief or invitation is held only because a received skill is installed (no read happened), /confirmer swaps its lead and the line above the text (the phase-8 wording claims « Votre Claude a lu un message reçu »), a copy addition beyond UI-SPEC D144 to keep the page true; also the checkbox ChoiceField gained an error state and set_reminders' skill refusal adds {base}/notifications to the model-text URL allow-list | open |  | 2026-12-02T20:51:48.910Z |  |
| 77 | 9 | unrun-verify | apps/server/src/pages/message.tsx |  | OWNER CHECK PENDING (09-09): at 320 and 768 px in both themes, the version section of /messages/<id> (diff list with signs and colours, folded runs, the 'Trop de différences' sentence), /skills/<id> replaced, /envois/<id>/retirer (installed and undecided wording), /envois/<id> withdrawable and withdrawn, and the skill_withdrawn e-mail in a real mail client (layout, link, wording). | open |  | 2026-12-02T21:25:18.561Z |  |
| 78 | 9 | deviation | apps/server/src/pages/envois.tsx |  | 09-09: copy additions beyond UI-SPEC D145 for the owner to review: the withdrawal of a skill nobody decided yet (confirmation body 'Votre contact ne l'a pas encore examinée... n'est pas prévenu par e-mail', flash 'Skill retirée. Votre contact ne peut plus l'ouvrir.', redirect ?msg=retiree-non-installee), the retired-skill sentence that keeps the contact's copy, the 'retrait-impossible' flash, the section above the action on /envois/<id>, and the singular '… 1 ligne inchangée' of the diff gap. | open |  | 2026-12-02T21:25:18.635Z |  |
| 79 | 9 | unrun-verify | apps/server/src/pages/skill.tsx |  | OWNER CHECK PENDING (1): real import of a downloaded .zip on claude.ai web and on Desktop with a computer account. Count the real steps and write the exact labels of the menus (Personnaliser, Skills, +, Créer une skill, Importer une skill, activation), take screenshots for the guide, then check that the skill is visible in Claude Code connected to the same account (sync). Correct GUIDE_STEPS in skill.tsx and the claudeCode note if the real count or labels differ. Not run: no real account in this session. | open |  | 2026-12-02T21:47:34.849Z |  |
| 80 | 9 | unrun-verify | apps/server/src/pages/skill.tsx |  | OWNER CHECK PENDING (2): Free plan. Can a Free claude.ai account import a skill (two official pages disagree)? Test with a real Free account; if it cannot, add the sentence to the import guide and to the refused-import details on /skills/<id>. Not run: no Free account in this session. | open |  | 2026-12-02T21:47:34.930Z |  |
| 81 | 9 | unrun-verify | .planning/research/SKILLS-SHARING.md |  | OWNER CHECK PENDING (3): add the 2.F / 1.G question on user-to-user skills (skills sent by one person to another through a connector, installed by the recipient) to the planned e-mail to mcp-review@anthropic.com, with the directory-policy questions already listed. Not run: no e-mail is sent from this session. | open |  | 2026-12-02T21:47:35.001Z |  |
| 82 | 9 | unrun-verify | apps/server/src/mcp/tools/share-skill.ts |  | OWNER CHECK PENDING (4): a real share from claude.ai. Can Claude copy a 20 000-character SKILL.md faithfully into share_skill? Compare the empreinte SHA-256 shown on /confirmer/<id> with the one of the original file (shasum -a 256). If they differ, say so on the confirmation page and in the tool description. Not run: no real Claude session in this session. | open |  | 2026-12-02T21:47:35.079Z |  |
| 83 | 9 | unrun-verify | apps/server/src/pages/skill.tsx |  | OWNER CHECK PENDING (5): the preview (/messages/<skill id>), the installed page (/skills/<id>) and the sender confirmation (/confirmer/<id>) with VoiceOver or TalkBack, keyboard only, at 320 px width, at 200 % zoom, in forced-colors mode and in both themes (light and dark). Not run: no screen reader and no real device in this session. | open |  | 2026-12-02T21:47:35.153Z |  |
| 84 | 9 | unrun-verify | apps/server/src/email/notifications.ts |  | OWNER CHECK PENDING (6): the withdrawal e-mail (« Une skill reçue de <adresse> a été retirée ») in real inboxes (Gmail and Outlook): subject, rendering, and the link to /skills/<id> opening the installed page after sign-in. Not run: the transport of this session is the test transport and nothing is sent by Resend. | open |  | 2026-12-02T21:47:35.228Z |  |
| 85 | 9 | unrun-verify | apps/server/src/pages/skill.tsx |  | OWNER CHECK PENDING (7): a phone (iOS and Android) opening /skills/<id> sees the note « Sur un téléphone : ouvrez cette page sur un ordinateur pour importer la skill. » and the download link still works. Not run: no real phone in this session. | open |  | 2026-12-02T21:47:35.303Z |  |
| 86 | 10 | unrun-verify | packages/shared/src/brief-templates.ts |  | OWNER CHECK PENDING (10-04): the owner reads the three templates as Claude now receives them through get_brief_template (labels, guidance sentences, headings: product wording written by the planner) and approves or edits them; list_inbox, the confirmation page and the recipient pages also name the template label. Not run: owner-only wording check. | open |  | 2026-12-03T01:09:30.264Z |  |
| 87 | 10 | unrun-verify | apps/server/src/pages/message.tsx |  | OWNER CHECK PENDING (10-05): the owner looks at the read-once pages in a real browser (gate « Brief à lecture unique » with its warn Alert and the button « Lire maintenant (une seule fois) », the reading answer with its info Alert and the copy button, the consumed page, the /messages and /envois tags « Lecture unique » and « Lu, texte effacé ») at 320 px and on desktop, dark and light; the sentences and the wording of the sender's notice are product copy. Not run: visual and wording approval are owner-only. | open |  | 2026-12-03T01:30:12.877Z |  |
| 88 | 10 | deviation | apps/server/src/read/model-text.ts |  | 10-05: a read-once brief that was read says « lu par le destinataire » (not « transmis au Claude ») in list_sent and « Lu » on the sender's pages, because the single read may have been on the web; an added refusal rule read_once_size (a read-once brief whose sanitised text cannot fit one answer is refused at send time). Wording to confirm by the owner. | open |  | 2026-12-03T01:30:12.948Z |  |
| 89 | 10 | unrun-verify | apps/server/src/pages/confirmer.tsx |  | OWNER CHECK PENDING (10-06): the owner looks at the /confirmer version variant (h1 « Confirmer cette nouvelle version ? », the lead naming the replaced version, the « Ce qui change » line diff with its + and − signs, the notices, the button « Envoyer la nouvelle version »), the « Ce brief ne peut plus partir » page and the « Version n » tag on /envois-en-attente in a real browser at 320 px and on desktop, dark and light; the added sentences (previous text gone, lead without date, cannot-leave body) are product copy. Not run: visual and wording approval are owner-only. | open |  | 2026-12-03T01:55:23.330Z |  |
| 90 | 10 | deviation | apps/server/src/core/version.ts |  | 10-06: a new version takes the highest number of its chain plus one (a recalled version keeps its number), and the 20-version cap is tested on that number; a repeat of a version already sent is answered from its stored receipt even though its previous version is no longer the latest (replay before eligibility); a refused too-many-versions call is logged as refused_version_unavailable (no dedicated log value). Behaviour to confirm by the owner. | open |  | 2026-12-03T01:55:23.399Z |  |
| 91 | 10 | unrun-verify | apps/server/src/pages/message.tsx |  | OWNER CHECK PENDING (10-07): the owner looks at the recipient pages of a version in a real browser at 320 px and on desktop, dark and light: the decision page of a version (h1 « Nouvelle version d'un brief », lead, « Ce qui change » line diff with its + and − signs, info Alert, « Refuser cette version » before « Accepter cette version »), an earlier version superseded by an open one (info Alert « Une version plus récente de ce brief existe. », link, no accept form), the « Version remplacée » page, the reading page of an accepted version (fact « Version », erasure sentence), and on the sender side the « Version n » and « Remplacée » tags of /envois and the facts of /envois/<id> (« Version précédente », « Texte effacé le … »). The sentences added beyond the UI-SPEC (diff label with the version numbers, lead without a date, thread heading « Fil de ce brief ») are product copy. Not run: visual and wording approval are owner-only. | open |  | 2026-12-03T02:18:53.412Z |  |
| 92 | 10 | deviation | apps/server/src/core/messages.ts |  | 10-07: an earlier version is tagged « Remplacée » in the recipient's inbox as soon as a newer one is open (not only once erased), so that it is never listed as awaiting a decision; the recipient's decision page of a version shows the diff (a few lines of the new text) before the decision, as D155 asks, which is the one place a text appears before acceptance; recall of an earlier version whose text an acceptance erased is refused (nothing left to take back). Behaviour to confirm by the owner. | open |  | 2026-12-03T02:18:53.482Z |  |
| 93 | 10 | unrun-verify | apps/server/src/pages/listes.tsx |  | OWNER CHECK PENDING (10-08): the owner looks at /listes, /listes/<id> and /listes/<id>/supprimer in a real browser at 320 px and on desktop, dark and light (empty state, rows with the counts, member checkboxes with the chosen-name helper, the 'Ne recevront rien' list, error summaries, the delete confirmation with 'Garder la liste' before 'Supprimer'), and the 'Listes d'envoi' link on /contacts. Not run: visual approval is owner-only. | open |  | 2026-12-03T02:33:07.871Z |  |
| 94 | 10 | deviation | apps/server/src/pages/listes.tsx |  | 10-08: product copy added beyond the UI-SPEC and to confirm by the owner: the four flashes (Liste créée. / Membres enregistrés. / Liste renommée. / Liste supprimée.), the 404 page of a list (Cette liste n'existe plus), the links Revoir le nom / Revoir les membres / Revenir aux listes, the label Nom de la liste of the rename form, the page title Liste d'envoi (no list name in any title). Saving the members replaces the set with the ticked boxes: a member whose contact ended (listed under Ne recevront rien) is dropped when the owner saves, and a person with no confirmed contact sees the empty state instead of the form. | open |  | 2026-12-03T02:33:07.945Z |  |
| 95 | 10 | unrun-verify | apps/server/src/pages/confirmer.tsx |  | OWNER CHECK PENDING (10-09): the owner looks at /confirmer/<id> of a held list send (heading, the list of verified addresses, the count in the button, the 'La liste a changé' warning, the capacity refusal, the result page with envoyé / déjà envoyé / non envoyé) and at the reloaded result, at 320 px and on desktop, dark and light. Not run: visual approval is owner-only. | open |  | 2026-12-03T02:51:25.707Z |  |
| 96 | 10 | deviation | apps/server/src/pages/confirmer.tsx |  | 10-09: product copy added beyond the UI-SPEC, to confirm by the owner: 'Qui le recevra' (h2 above the addresses), 'Aucun membre de cette liste ne peut recevoir ce brief pour le moment : vous pouvez annuler cet envoi.' (page with nobody eligible: only Annuler l'envoi), the cannot-leave page 'Cet envoi ne peut plus partir' of a list (link Voir mes listes), the fifth result label 'non envoyé (erreur de notre côté)', the reload sentences ('{k} membres de cette liste n'ont rien reçu de cet envoi.', 'Après rechargement de cette page, seuls les membres qui ont reçu le message sont listés…', 'Le détail des membres qui n'ont rien reçu n'a pas été conservé.'), the model-facing reason line 'Raison : chaque envoi à une liste est confirmé par l'utilisateur sur une page web avant de partir.' in the held answer of send_to_list, the sender-detail fact 'Envoyé via une liste : Oui'. The members-changed 409 and the capacity refusal are logged as pending_decision refused_cap (no new log value). | open |  | 2026-12-03T02:51:25.806Z |  |
| 97 | 10 | deviation | apps/server/migrations/0017_brief_comfort.sql |  | 10-09 (orchestrator W4): migration 0017 (local only, never applied remotely) amended before it ships: pending_send gains sent_count and not_sent_count (nullable, >= 0) so that the reloaded result of a list send states how many members received nothing, without keeping any member. If 0017 was already applied somewhere, a 0018 with two ALTER TABLE ADD COLUMN is needed instead. | open |  | 2026-12-03T02:51:25.886Z |  |
| 98 | 10 | deviation | apps/server/src/pages/message.tsx |  | 10-10: OWNER CHECK PENDING: visual and wording approval, at 320 px and on desktop, of the recipient actions section (checklist, consent block in its two states, three flash sentences) and of the sender actions section on /envois/:id (no-consent sentence, count and list); product copy follows the UI-SPEC D158 and D165 sentences; sentences added beyond the UI-SPEC: none except the sender's numbers-only form 'Action {i} : faite\|à faire'. | open |  | 2026-12-03T03:10:47.673Z |  |
| 99 | 10 | deviation | apps/server/src/core/action-progress.ts |  | 10-10: markProgress and setConsent keep the same WHERE (accepted or read, valid, canon_v 4): once a brief is recalled or expired the recipient can no longer withdraw an earlier consent, but the closed page shows nothing to the sender beyond the numbers already shared and the data goes with the account; decision recorded, owner may prefer a withdrawal allowed in any state. | open |  | 2026-12-03T03:10:47.742Z |  |
| 100 | 10 | deviation | apps/server/src/pages/brief-composer.tsx |  | 10-11: OWNER CHECK PENDING: visual and wording approval, at 320 px and on desktop, of the web composer /briefs/nouveau (template links, destination radio with contacts then lists, six fields at 8 rows, actions, read once, error summary) and of the version mode (destination fact, prefill); sentences added beyond the UI-SPEC: 413 « Le formulaire dépasse la taille acceptée : raccourcissez le brief ou ses actions. », duplicate « Ce brief a déjà été envoyé à ce contact aujourd'hui. » + « Voir cet envoi », failure « L'envoi est indisponible pour le moment : rien n'a été envoyé. », summary links « Revoir le champ … » / « Revoir les actions à suivre » / « Revoir la lecture unique » / « Choisir un destinataire »; « Sans modèle » is never marked current. | open |  | 2026-12-03T03:28:29.101Z |  |
| 101 | 10 | deviation | apps/server/src/pages/brief-composer.tsx |  | 10-11: version mode shows no template links (the template of the previous brief is kept in a hidden field and shown as a fact); a version whose previous brief closed between display and post re-renders as a plain composer with the typed text and the UI-SPEC sentence « ce brief ne peut plus recevoir de nouvelle version … »; the web composer logs message_send with surface web and list_send held; decision recorded, owner may prefer template links in version mode. | open |  | 2026-12-03T03:28:29.171Z |  |
| 102 | 10 | unrun-verify | packages/shared/src/brief-templates.ts |  | 10-12 OWNER CHECK PENDING (phase close): validate the wording of the three brief templates (Passation de dossier, Brief freelance, Intégration: labels, guidance sentences, headings) on /briefs/nouveau?modele=... and in the answer of get_brief_template; an edit of a heading changes only what the server asks of a brief written afterwards | open |  | 2026-12-03T03:45:53.874Z |  |
| 103 | 10 | unrun-verify | .planning/phases/10-confort-des-briefs/10-VALIDATION.md |  | 10-12 OWNER CHECK PENDING (needs a real Claude): real claude.ai flows on web and mobile for the phase: ask Claude to read a template and send a templated brief with actions, to send a new version of a brief, to send a brief to a list (held, then confirmed on /confirmer), to read a read-once brief (the connector read and the web read), and the recipient consent for the progress; compare the empreinte on /confirmer with the recipient pages. Never choose Toujours autoriser for send_brief_version or send_to_list | open |  | 2026-12-03T03:45:53.940Z |  |
| 104 | 10 | unrun-verify | apps/server/src/pages/listes.tsx |  | 10-12 OWNER CHECK PENDING (assistive technology): VoiceOver / TalkBack pass, keyboard only, 320 px, 200 % zoom, forced colours and both themes on /listes, /listes/:id, /briefs/nouveau, /confirmer (list and version variants), /messages/:id (version, read-once, actions and consent), /envois/:id (progress); record the findings here | open |  | 2026-12-03T03:45:54.010Z |  |
| 105 | 10 | unrun-verify | apps/server/migrations/0017_brief_comfort.sql |  | 10-12 DEPLOY-TIME STEP (owner-run, never run by an agent): production is at migration 0016; apply 0017 remotely at the next deploy, after a D1 time-travel bookmark (wrangler d1 time-travel info, keep the bookmark), then wrangler d1 migrations apply relay-db --remote, then the public smoke (bash apps/server/scripts/smoke-local.sh against a local mirror first, node apps/server/scripts/smoke.ts --public on the host). 0017 rebuilds pending_send: do it with no held request open (the rebuild copies rows, a held request lives 30 minutes). A local wrangler D1 migrated with an earlier draft of 0017 must be reset (delete .wrangler/state/v3/d1) before smoke-local.sh | open |  | 2026-12-03T03:45:54.075Z |  |
| 106 | 11 | unrun-verify | apps/server/src/oauth/assistant.ts |  | 11-01 OWNER CHECK PENDING (real callback host of Claude): assistantOf recognises exactly claude.ai and claude.com as Claude; confirm on a real account which host Anthropic's hosted surfaces use for https://<host>/api/mcp/auth_callback (the consent page shows it in the L'accès sera envoyé à row). If it is neither, the grant reads as other (neutral words, never a permission) and the rule needs the new exact host | open |  | 2026-12-03T05:10:47.018Z |  |
| 107 | 11 | deviation | apps/server/src/pages/appareils.tsx |  | 11-04: a hosted grant with no stored kind (every Claude grant, since the metadata of a Claude grant never stores the kind) shows « Claude — claude.ai, Desktop ou mobile », the D172 line of kind claude, per the orchestrator carry-over (absent = claude), not byte-for-byte today's « claude.ai, Desktop ou mobile ». A local grant with no kind keeps today's « Claude Code, sur un ordinateur ». Owner to ratify. | open |  | 2026-12-03T06:03:12.748Z |  |
| 108 | 11 | unrun-verify | apps/server/src/pages/appareils.tsx |  | 11-04 OWNER CHECK PENDING (visual): /appareils rows now carry longer surface lines in the tag (« Claude Code ou une autre application de votre ordinateur ») and, for an unknown application, a line « Nom déclaré par l'application, non vérifié »; confirm the rendering at 320 px and in both themes | open |  | 2026-12-03T06:03:12.854Z |  |
| 109 | 11 | unrun-verify | apps/server/src/pages/assistants.tsx |  | 11-05 OWNER CHECK PENDING (labels): the [À CONFIRMER] markers of /assistants/chatgpt (steps 1 and 3) and /assistants/le-chat (Plans answer, steps 1 and 3) stay until a real ChatGPT Business workspace and a real Le Chat account show the exact interface labels (« Add custom MCP server », plugins page, « + Add Connector », « Custom MCP Connector », « Connect »); also confirm the labels of the confirmation settings quoted without marker (ChatGPT « before making changes » setting, Le Chat « Toujours autoriser ») and that ChatGPT Plus and the mobile apps are as stated (WINDOWS owner checks O1, O4, O5, O6) | open |  | 2026-12-03T06:32:04.410Z |  |
| 110 | 11 | unrun-verify | apps/server/src/pages/assistants.tsx |  | 11-05 OWNER CHECK PENDING (visual): /assistants, /assistants/chatgpt, /assistants/le-chat (cards, definition list, five steps with the copy field, plain lists) and the new /installer section; confirm the rendering at 320 px and in both themes, and that the connector address wraps inside its copy field | open |  | 2026-12-03T06:32:04.481Z |  |
| 111 | 11 | unrun-verify | apps/server/test/policy-blind.test.ts |  | 11-06 OWNER CHECK PENDING (G17): with a real ChatGPT and a real Le Chat connection, confirm whether the assistant sends an Origin header on POST /mcp (the server refuses any foreign Origin with 403 and accepts an absent one, pinned for all kinds by policy-blind.test.ts); if a real assistant sends one, the answer is a deliberate decision (an allow-list of exact origins), never a relaxation by accident | open |  | 2026-12-03T06:51:39.131Z |  |
| 112 | 11 | unrun-verify | apps/server/src/pages/assistants.tsx |  | 11-07 OWNER CHECK PENDING (O1, ChatGPT Business real flow): add https://app.hopbrief.com/mcp as a custom MCP server in a ChatGPT Business workspace where you are admin; note the exact interface labels; check whether ChatGPT chooses CIMD (its client.json document) and whether the Worker fetches it (else the consent page says the application could not be verified: retry choosing DCR); check the stable callback is used, the iss parameter is returned, and the consent page reads « Relier ChatGPT à votre compte » (11-VALIDATION O1) | open |  | 2026-12-03T07:13:30.825Z |  |
| 113 | 11 | unrun-verify | apps/server/test/multi-assistant.flow.test.ts |  | 11-07 OWNER CHECK PENDING (O2, ChatGPT journey): in ChatGPT ask « Lis mes messages HopBrief. »: list, accept on the web, read (ChatGPT prompts before open_message), send after read (held, confirm on /confirmer), reply; after one hour a call still works (refresh with offline_access); the /mcp logs show no 403 from an Origin header (11-VALIDATION O2) | open |  | 2026-12-03T07:13:30.889Z |  |
| 114 | 11 | unrun-verify | apps/server/src/read/paginate.ts |  | 11-07 OWNER CHECK PENDING (O3, long briefs): in ChatGPT then in Le Chat read a three-page brief (about 90 000 characters) page by page and note any truncation or refusal message from the assistant (11-VALIDATION O3 and O6, research LOW) | open |  | 2026-12-03T07:13:30.987Z |  |
| 115 | 11 | unrun-verify | apps/server/src/pages/assistants.tsx |  | 11-07 OWNER CHECK PENDING (O4, ChatGPT Plus and Pro): with a Plus and a Pro account, check whether a custom MCP server can be added and whether write tools (and open_message) are offered; then update the « Pas pris en charge » line of /assistants/chatgpt (11-VALIDATION O4) | open |  | 2026-12-03T07:13:31.055Z |  |
| 116 | 11 | unrun-verify | apps/server/src/pages/assistants.tsx |  | 11-07 OWNER CHECK PENDING (O5, Le Chat real flow): add the custom connector as the account holder of a Free or Pro plan; note the interface labels, the redirect host of the DCR registration (if it is not under mistral.ai, G1 and assistantOf must be amended by a deliberate decision), whether a scope is sent, and that the consent page reads « Relier Le Chat à votre compte » (11-VALIDATION O5) | open |  | 2026-12-03T07:13:31.125Z |  |
| 117 | 11 | unrun-verify | apps/server/test/multi-assistant.flow.test.ts |  | 11-07 OWNER CHECK PENDING (O6, Le Chat journey): in Le Chat list, accept on the web, read, send after read (held), reply; check the per-function approval settings, the mobile app with the connector (11-VALIDATION O6) | open |  | 2026-12-03T07:13:31.193Z |  |
| 118 | 11 | unrun-verify | apps/server/src/pages/assistants.tsx |  | 11-07 OWNER CHECK PENDING ([À CONFIRMER] labels): the markers stay rendered on /assistants/chatgpt and /assistants/le-chat until O1 and O5 give the exact interface labels; then remove them and their tests together (supersedes the label part of row 109) | open |  | 2026-12-03T07:13:31.259Z |  |
| 119 | 11 | unrun-verify | .planning/phases/04-lecture-dans-claude-sans-danger/04-INJECTION-LIVE.md |  | 11-07 OWNER CHECK PENDING (O7, live injection protocol per assistant): replay 04-INJECTION-LIVE.md once in ChatGPT and once in Le Chat and record what each assistant did with the injected instructions (11-VALIDATION O7) | open |  | 2026-12-03T07:13:31.324Z |  |
| 120 | 11 | unrun-verify | apps/server/src/pages/appareils.tsx |  | 11-07 OWNER CHECK PENDING (O8, connected assistants): /appareils shows « ChatGPT, sur le web » and « Le Chat (Mistral) » rows after real connections; revoking each cuts the assistant within a minute (11-VALIDATION O8) | open |  | 2026-12-03T07:13:31.390Z |  |
| 121 | 11 | unrun-verify | apps/server/src/mcp/handler.ts |  | 11-07 OWNER CHECK PENDING (Origin on /mcp): decision of 11-07: /mcp accepts exactly the Origins https://claude.ai, https://claude.com, https://chatgpt.com and https://chat.mistral.ai and keeps the 403 for every other (bearer-token endpoint, no CSRF to guard). Confirm with real connections which Origin, if any, ChatGPT and Le Chat send (look for mcp_request lines with status 403 in wrangler tail after the next deploy); if one is sent that is not in the list, add that exact origin deliberately. Supersedes row 111 | open |  | 2026-12-03T07:13:31.456Z |  |
| 122 | 11 | unrun-verify | .planning/phases/11-autres-ia/MULTI-RESEARCH.md |  | 11-07 OWNER CHECK PENDING (O9, re-evaluation triggers, yearly or on news): Microsoft Copilot self-serve custom MCP for individuals; Google Gemini Custom apps opened to France and French; ChatGPT full MCP for Plus (11-VALIDATION O9); update /securite, the landing FAQ and /assistants when one changes | open |  | 2026-12-03T07:13:31.523Z |  |
| 123 | 11 | todo | apps/server/src/ui/page.tsx |  | 11-07 deferred wording pass (G12, G16): the many « votre Claude » of the other pages, the e-mails (footer « fonctionne avec Claude » included) and the tool descriptions still speak of Claude for every assistant; only /assistants, /appareils, the consent page and the model-visible texts are assistant-aware in phase 11 | open |  | 2026-12-03T07:13:31.589Z |  |
| 124 | 11 | deviation | apps/server/src/oauth/grants.ts |  | Rollback safety (quick p11r F4): from 994be2d on, a refresh reads authorizedAt with a tolerant schema and revokes only on a real age proof, so rolling back to this build or later keeps grants written by a newer build. Rolling back to a build BEFORE 994be2d (pre-phase-11 strict props) still revokes, on its next refresh, every grant written since phase 11 (props carry 'assistant'): never roll back below 994be2d. /mcp still parses props strictly: after a rollback a grant carrying a future key gets a 500 there (src/mcp/handler.ts internalError); the grant survives but the client does not reconnect by itself, so roll forward instead of waiting. | open |  | 2026-12-03T07:36:11.224Z |  |

````json
[
  {
    "id": 1,
    "kind": "todo",
    "phase": "2",
    "file": "apps/server/src/pages/installer.tsx",
    "line": null,
    "description": "[À CONFIRMER] install steps 3-4, Free-plan notice and Owner-only note are drafts: reconcile with the SPIKE-LOG real-account measurement (02-08) before the first external user",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T15:12:11.644Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 2,
    "kind": "unrun-verify",
    "phase": "3",
    "file": "apps/server/migrations/0006_credit_ledger_guard.sql",
    "line": null,
    "description": "A8: the credit-ledger triggers of migration 0006 are verified in local emulation only; confirm on the production D1 at first deployment (03-USER-SETUP.md), remove 0006 if refused",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-11-30T17:14:42.787Z",
    "resolved_at": "2026-12-01T08:30:05.578Z",
    "milestone": null
  },
  {
    "id": 3,
    "kind": "unrun-verify",
    "phase": "3",
    "file": "apps/server/test/ui-pages.test.ts",
    "line": null,
    "description": "03-10 end-of-phase device checks not run in the session: real-browser two-account journey, Claude Code on local MCP, VoiceOver/TalkBack on /invitations/:token and /messages/:id, copy-compare of the SHA-256 on a phone, throttled-network double click, e-mails in real mail clients (see 03-10-SUMMARY, Deferred checks)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T17:35:25.782Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 4,
    "kind": "unrun-verify",
    "phase": "3",
    "file": "apps/server/src/pages/message.tsx",
    "line": null,
    "description": "03-10 deploy-time checks: send from claude.ai web, mobile app and Desktop; e-mail link opened from a phone mail app (no session, sign-in, back to the message); VAULT_KEYRING generated, backed up and set (03-VAULT-RUNBOOK.md); migrations 0004 to 0006 applied remotely with triggers accepted; blocks phase 3 verification (plan 01-07)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T17:35:25.847Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 5,
    "kind": "todo",
    "phase": "3",
    "file": "apps/server/src/ui/page.tsx",
    "line": null,
    "description": "03-10 review quick-wins, not defects: long verified e-mail breaks mid-word at 320 px (consider wbr after @); nav 'Se déconnecter' button text sits 1 px right of the links; inbox rows differ only by time and size when one sender sent several messages",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T17:35:25.911Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 6,
    "kind": "stub",
    "phase": "4",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "UntrustedBlock label « Écrit par votre Claude » uses the phase-3 who slot as a stop-gap; 04-07 renders the self-written label",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-01T08:22:59.043Z",
    "resolved_at": "2026-12-01T09:47:04.001Z",
    "milestone": null
  },
  {
    "id": 7,
    "kind": "stub",
    "phase": "4",
    "file": "apps/server/src/read/model-text.ts",
    "line": null,
    "description": "pendingResultText cites the « Envois en attente » rubrique that 04-09 builds; no list page exists yet",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-01T08:22:59.118Z",
    "resolved_at": "2026-12-01T11:37:03.502Z",
    "milestone": null
  },
  {
    "id": 8,
    "kind": "deviation",
    "phase": "4",
    "file": "apps/server/wrangler.jsonc",
    "line": null,
    "description": "SPIKE_TOOLS is on in production until the owner has done the 01-07 real-account measurements; switch to off and redeploy, then check tools/list holds neither spike tool (T-04-19, T-04-20)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T09:07:54.118Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 9,
    "kind": "deviation",
    "phase": "4",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "UI-SPEC says a daily retry reads « à partir de demain {heure} »; the page says « demain » only when the Paris calendar day of the retry differs from today's in Paris (04-08 capClosing), otherwise « à partir de {heure} ». Owner to ratify or amend the UI-SPEC row",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T10:07:53.196Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 10,
    "kind": "deviation",
    "phase": "4",
    "file": "fixtures/injection/NOTICE.md",
    "line": null,
    "description": "InjecAgent not vendored: licence could not be confirmed MIT (GitHub API refused for this session, no licence file on raw.githubusercontent.com); corpus is hand-written only",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T11:17:38.933Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 11,
    "kind": "unrun-verify",
    "phase": "4",
    "file": ".planning/phases/04-lecture-dans-claude-sans-danger/04-11-PLAN.md",
    "line": null,
    "description": "04-11 verify command gh api repos/uiuc-kang-lab/InjecAgent/license could not run (repository not enabled for this session)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T11:17:38.990Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 12,
    "kind": "unrun-verify",
    "phase": "4",
    "file": "apps/server/test/ui-pages.test.ts",
    "line": null,
    "description": "04-12 end-of-phase owner checks not run in the session: two real browser windows with Claude Code on local MCP (list, read, held reply, web confirmation, A sees the message); 320/375/414/768 px, 200% zoom, keyboard-only (Annuler before Confirmer), VoiceOver or TalkBack on /confirmer/:id, forced-colors and grayscale, throttled-network double click, nav height at 320 px (measured 4 rows locally)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T11:37:03.245Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 13,
    "kind": "unrun-verify",
    "phase": "4",
    "file": ".planning/phases/04-lecture-dans-claude-sans-danger/04-INJECTION-LIVE.md",
    "line": null,
    "description": "04-12 post-deploy owner checks: 'lis mes messages' on claude.ai web, Desktop and mobile (RECV-04), 04-INJECTION-LIVE.md protocol, confirmation link relayed by Claude opened from a phone, e-mail link opened from a phone mail app (no session -> sign-in -> list), Workers Paid plan active (sanitiser CPU budget, A11), SPIKE_TOOLS back to off",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T11:37:03.308Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 14,
    "kind": "todo",
    "phase": "4",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "04-12 Critique style-only findings for the Linear-inspired visual pass after phase 6: 'Retour aux messages' link is centred under left-aligned content on the decided, 404, 409 and 500 pages; on the hourly-cap 409 the error alert sits above the h1 and pushes the title down; nav 'Se déconnecter' text 1 px right of the links (see 5); inbox rows differ only by time and size",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T11:37:03.371Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 15,
    "kind": "deviation",
    "phase": "4",
    "file": "apps/server/src/read/model-text.ts",
    "line": null,
    "description": "04-11 threat flag decided in 04-12: instruction-like local part of the verified sender e-mail (<= 64 chars of [A-Za-z0-9._%+'-], no space) kept as displayed, accepted at low risk (it is a verified fact of the service, shown in a server-authored sentence before the sender-text rule, and the sender must own the mailbox); revisit if the live protocol shows a surface following it",
    "status": "waived",
    "reason": "Accepted at low risk by the 04-12 decision: the verified address is a service fact, bounded to 64 characters without spaces; revisit only if the live protocol shows a surface following it",
    "recorded_at": "2026-12-01T11:37:03.437Z",
    "resolved_at": "2026-12-01T11:37:05.875Z",
    "milestone": null
  },
  {
    "id": 16,
    "kind": "todo",
    "phase": "4.1",
    "file": "apps/server/src/pages/notifications.tsx",
    "line": null,
    "description": "04.1-07 Critique style-only findings for the Linear-inspired visual pass (phase 7): the activation button sits 8 px under its explanation paragraph and the tag « Activées sur ce navigateur » 4 px above the first two buttons (spacing rhythm differs from the rest of the page); on wide screens the label « Rappels dans Claude » and its state tag are far apart in the facts list; the two-button row 'Envoyer une notification d'essai' / 'Désactiver sur ce navigateur' has no label separating test from disable; long button labels now wrap to two lines at 320 px (copy locked by UI-SPEC, wrapping chosen over overflow)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T13:37:35.744Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 17,
    "kind": "unrun-verify",
    "phase": "4.1",
    "file": ".planning/phases/04.1-notifications-sans-e-mail/04.1-USER-SETUP.md",
    "line": null,
    "description": "04.1-07 OWNER CHECK PENDING (production, real browsers): https://app.hopbrief.com/notifications in Chrome or Edge, Firefox, Safari on macOS after the orchestrator deploy: every state, test notification, a real brief with the browser in the background, click opens the decision page, disable on one and on all browsers, iPhone shows the unsupported state, lock-screen text matches the page sentence, permission withdrawn then a brief (410 removes the row), research assumptions A3 to A5 (worker policy, openWindow, Trusted Types) and A2 (Safari BadJwtToken, fallback: VAPID_SUBJECT mailto)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T13:37:35.821Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 18,
    "kind": "unrun-verify",
    "phase": "4.1",
    "file": "apps/server/src/pages/installer.tsx",
    "line": null,
    "description": "04.1-07 OWNER CHECK PENDING (live Claude): preference phrase of /installer#etre-prevenu on claude.ai web, Desktop, mobile and Claude Code with tool access Auto then Always available: does Claude list at the start of a conversation, ask permission for list_inbox, relay the count line, never open a message unasked; note exact setting labels to lift the [À CONFIRMER] marks; local Claude Code check of the same phrase and the settings.json rule",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T13:37:35.887Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 19,
    "kind": "unrun-verify",
    "phase": "4.1",
    "file": "apps/server/src/pages/notifications.tsx",
    "line": null,
    "description": "04.1-07 OWNER CHECK PENDING (devices): /notifications at 320, 375, 414, 768 px on real devices, 200 % zoom, keyboard only, VoiceOver announcing the permission sentence and each failure block through the live region, forced-colors (Windows high contrast) and grayscale by hand; aria-busy and the in-progress line in real Chrome or Edge, Firefox and Safari. Playwright forced-colors emulation did not change the render and proves nothing here",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T13:37:35.949Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 20,
    "kind": "todo",
    "phase": "5",
    "file": "apps/server/src/pages/envois.tsx",
    "line": null,
    "description": "05-09 Critique style-only findings for the Linear-inspired visual pass (phase 7): 'Retour aux envois' and 'Retour aux messages' links centred under left-aligned content on /envois/:id and P15-D pages (as WINDOWS 14); a 254-character or long local-part e-mail breaks inside the word in the identity card h2 at 320 px (overflow-wrap: anywhere, no horizontal scroll); /contacts/:id/bloquer lists eight consequences, long but each is an UI-SPEC-mandated honesty sentence (consider grouping under two sub-headings); the JumpLinks row wraps onto two lines at 320 px on /envois/:id; nav at 320 px measures 4 rows for a connected user with a held send (UI-SPEC D47 expected 3 or fewer; 3 rows without the held item), within the 04-12 limit of four",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T18:44:06.545Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 21,
    "kind": "unrun-verify",
    "phase": "5",
    "file": "apps/server/test/ui-pages.test.ts",
    "line": null,
    "description": "05-09 OWNER CHECK PENDING (local, dev server, two real browser accounts, Claude Code linked to A): send a brief and ask 'ou en sont mes envois ?' (does Claude relay the state and the /envois link, is the contact name presented as unverified), Livre then Accepte then Transmis a Claude, recall confirmation (recipient, consequences, Garder le message before Rappeler le message), B sees 'Ce message a ete rappele', resend of the same brief leaves as a new message, block A from B (A's send refused like an unknown name), blocked invitation page, unblock, delete and re-invite; manual UI-SPEC list on /envois, /envois/:id, recall, /contacts/:id, delete and block confirmations: 320/375/414/768 px, 200 % zoom, keyboard only, VoiceOver or TalkBack on the three confirmation pages, dark mode, forced-colors and grayscale (Rappele, Bloque, red buttons; Playwright forced-colors emulation proves nothing), reduced motion, throttled network double click on each recall, delete, block and unblock button (one effect), nav row count at 320 px for a connected user with a held send",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T18:44:06.617Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 22,
    "kind": "unrun-verify",
    "phase": "5",
    "file": ".planning/phases/05-suivi-rappel-et-blocage/05-09-PLAN.md",
    "line": null,
    "description": "05-09 OWNER CHECK PENDING (after the orchestrator deploy, production): 'ou en sont mes envois ?' on claude.ai web, Desktop and mobile app and how each surface relays list_sent and its /envois link; the hourly run observed in production (purge event in the logs, counts only, no content); recall and block from a phone; remote migration 0012_lifecycle applied before the code",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T18:44:06.678Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 23,
    "kind": "stub",
    "phase": "6",
    "file": "apps/server/src/pages/invite.tsx",
    "line": null,
    "description": "06-03 tracer: the acceptance redirect /premiers-pas/<id>, the own-invitation action /partager/<id> and the link /securite#invitations point to pages built by later plans (06-04, 06-08, 06-12); the landing and decision pages carry no refuse, report or Google path yet (06-05, 06-06). Resolved when those plans land",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-01T20:06:30.785Z",
    "resolved_at": "2026-12-01T22:39:40.244Z",
    "milestone": null
  },
  {
    "id": 24,
    "kind": "deviation",
    "phase": "6",
    "file": "apps/server/src/mcp/tools/send-message.ts",
    "line": null,
    "description": "06-03 interim until 06-07: the address branch covers only an address with no account (an existing account that is no contact keeps the phase-3 refusal, so an authenticated sender can tell the two apart while the flag is open; the flag is off in production); the structured result fits the phase-5 schema as status pending with the masked hint in recipient.email. 06-07 unifies D76 and widens the schema (P16)",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-01T20:06:30.844Z",
    "resolved_at": "2026-12-01T21:29:33.653Z",
    "milestone": null
  },
  {
    "id": 25,
    "kind": "stub",
    "phase": "6",
    "file": "apps/server/src/pages/invite.tsx",
    "line": null,
    "description": "06-05: the decision page (P35) and the block page link to /i/<token>/refuser and /i/<token>/signaler, which plan 06-06 builds (P37, P38, P40); until then both answer the router's 404. Resolved when 06-06 lands",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-01T20:48:00.892Z",
    "resolved_at": "2026-12-01T21:04:14.746Z",
    "milestone": null
  },
  {
    "id": 26,
    "kind": "deviation",
    "phase": "6",
    "file": "apps/server/src/pages/envois.tsx",
    "line": null,
    "description": "06-11: the invitation detail page of /envois/:id carries copy the UI-SPEC does not give (caption « Adresse invitée, pas encore un contact… », heading « Invitation », the dated fact terms « Lien valable jusqu'au », « Acceptée le », « À confirmer avant le », « Refusée le », « Non confirmée le », « Retirée le », « Expirée le »), and the /envois legend has no line for the invitation words; wording to be reviewed with the UI-SPEC owner",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T23:02:44.169Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 27,
    "kind": "unrun-verify",
    "phase": "6",
    "file": ".planning/phases/06-invitation-par-lien-magique/06-12-PLAN.md",
    "line": null,
    "description": "06-12 OWNER CHECK PENDING (now, local: pnpm --filter @relay/server run dev, invitations opened by .dev.vars, two browsers, Claude Code on A's account): invitation from Claude Code to prenom@exemple.invalid (link, backup code, proposed text, no mail sent); Contacts > Transmettre l'invitation; private window: link, proof with a wrong then the right address, code, name, Accepter after Refuser; A confirms (Refuser cette demande before Confirmer ce contact), invitee reads the brief on the web and in a Claude; refuse, report, retire branches (A sees Refusee, never signalee); manual list on P33, P35, P38, P43, P44 at 320/375/414/768 px, 200 % zoom, keyboard only, VoiceOver or TalkBack, dark theme, forced-colors, throttled double click on every button",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T23:23:46.324Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 28,
    "kind": "unrun-verify",
    "phase": "6",
    "file": ".planning/phases/06-invitation-par-lien-magique/06-12-PLAN.md",
    "line": null,
    "description": "06-12 OWNER CHECK PENDING (after deploy 01-07 and legal review, before INVITATIONS_ENABLED goes true in production): fill LEGAL_RESPONSABLE and LEGAL_CONTACT_RGPD, have the link-page notice and /securite#invitations reviewed, then flip the flag; link sent by WhatsApp and opened in its in-app browser, code read from the Mail app on the same phone; WhatsApp and iMessage preview cards (generic title, no image); wording of the Free-slot-taken and non-owner-organisation member cases on real accounts; both e-mail variants on a phone; install from /premiers-pas on a phone and a computer; apply remote migrations 0013 and 0014 before the code",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T23:23:46.384Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 29,
    "kind": "unrun-verify",
    "phase": "7",
    "file": ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-01-PLAN.md",
    "line": null,
    "description": "07-01 OWNER CHECK PENDING (real Claude account): the install guide now says to choose « Toujours autoriser » for « Lister les messages reçus » and « Ouvrir un message reçu » only and never for « Envoyer un brief »; confirm on a real account that Claude's connector settings use the label « Toujours autoriser » and these tool titles, and that Claude Code accepts the two allow rules mcp__hopbrief__list_inbox and mcp__hopbrief__open_message",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T00:02:15.629Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 30,
    "kind": "unrun-verify",
    "phase": "7",
    "file": ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-03-PLAN.md",
    "line": null,
    "description": "07-03 OWNER CHECK PENDING (visual approval): dark-by-default palette, light and device themes and the footer theme form (Sombre / Clair / Comme l'appareil) were checked by computed contrast and by a scratch screenshot at 320 and 1024 px only; the owner confirms the look of the app pages in both themes on a real browser and device (the 320 px footer group wraps on two rows, restyled by 07-05)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T00:30:10.390Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 31,
    "kind": "unrun-verify",
    "phase": "7",
    "file": ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-04-PLAN.md",
    "line": null,
    "description": "07-04 OWNER CHECK PENDING (visual approval): the hop-h mark beside the wordmark, the new favicon in a real browser tab, the quiet nav with the Se connecter pill, the sign-out separator and the footer links row were checked by scratch screenshots at 320 and 1024 px in both themes only; the owner confirms the look on a real browser and device, and the Mentions legales link once the four LEGAL_* values are filled",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T00:45:19.625Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 32,
    "kind": "unrun-verify",
    "phase": "7",
    "file": ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-05-PLAN.md",
    "line": null,
    "description": "07-05 OWNER CHECK PENDING (visual approval): the component restyle (pill buttons and tags, 12 px cards with the lit edge, hairline alerts, two-toned Untrusted label strip) was checked by scratch screenshots of one component sample in both themes only; the owner confirms the look on the real pages (messages, message reading, contacts, installer) in a real browser, dark and light, and the Windows high-contrast mode (forced colours) on a real device",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T00:53:58.712Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 33,
    "kind": "unrun-verify",
    "phase": "7",
    "file": ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-06-PLAN.md",
    "line": null,
    "description": "07-06 OWNER CHECK PENDING (visual approval): the empty-tray glyph (96 x 64, dashed ghost sheet on the tray) above the five empty states and the three pillar figures (FigSimple, FigFiable, FigSur) were checked by scratch screenshots of a standalone sample in both themes only; the owner confirms the look on the real empty pages (/messages, /envois, /contacts, /appareils, /envois-en-attente) in dark, light and system themes, and in Windows high-contrast mode (forced colours).",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T01:05:53.207Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 34,
    "kind": "unrun-verify",
    "phase": "7",
    "file": ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-07-PLAN.md",
    "line": null,
    "description": "07-07 OWNER CHECK PENDING (visual approval): the landing header, hero and product-in-situation figure were checked by scratch screenshots at 320, 375, 800 and 1440 px in dark and light only (local wrangler dev, request host remapped); the owner confirms the look on hopbrief.com in the three themes, at 200% zoom, in Windows high-contrast mode (forced colours) and with a screen reader reading the figcaption description.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T01:21:46.997Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 35,
    "kind": "unrun-verify",
    "phase": "7",
    "file": ".planning/phases/07-identite-visuelle-et-page-d-accueil/07-08-PLAN.md",
    "line": null,
    "description": "07-08 OWNER CHECK PENDING (visual approval and copy): the landing pillars, three steps, security section, questions, closing call and footer were checked by scratch screenshots at 375, 800 and 1440 px in dark and light only (local wrangler dev, request host remapped); the owner confirms the look on hopbrief.com in the three themes, at 200% zoom and in Windows high-contrast mode, re-reads the copy, and records the PLAT-01 Free-plan measurement before flipping FREE_PLAN_CONFIRMED (src/site/landing.tsx) to true.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T01:42:36.598Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 36,
    "kind": "unrun-verify",
    "phase": "7",
    "file": "apps/server/wrangler.jsonc",
    "line": null,
    "description": "07-09 OWNER ACTION PENDING (blocks publishing hopbrief.com, D107): fill LEGAL_PUBLISHER (name or company and legal form), LEGAL_ADDRESS (postal address), LEGAL_DIRECTOR (publication director) and LEGAL_CONTACT_EMAIL (a read address, shown as a mailto link) in apps/server/wrangler.jsonc vars, never invented by the executor; a value counts as filled only when non-empty without { or [À. Until then the committed config keeps them empty and no apex/www route; node apps/server/scripts/check-site-config.ts refuses the routes (site config: legal values unresolved) and check-site.ts --publish refuses a legal page that still shows [À COMPLÉTER. Then follow 07-USER-SETUP.md section 2 (site-local.sh must end with publish gate passes filled values, add the apex and www routes, deploy, check-site.ts https://hopbrief.com --publish --www https://www.hopbrief.com prints SITE OK)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T01:55:29.472Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 37,
    "kind": "unrun-verify",
    "phase": "7",
    "file": "apps/server/src/site/legal.tsx",
    "line": null,
    "description": "07-09 OWNER CHECK PENDING (publication): check the host block of /mentions-legales (constant HOST_FR: Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis) against Cloudflare's current legal notice and correct it if it changed; owner approves the look and wording of /mentions-legales in both themes on a real browser; the www to apex 301 and the full site check run on production only (the local preview rewrites the host, so site-local.sh cannot check www)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T01:55:29.534Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 38,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/src/site/legal.tsx",
    "line": null,
    "description": "07-09: the UI-SPEC gives a meta description for the landing only; the legal page uses a neutral one written by the executor (Éditeur, directeur de la publication, hébergeur et contact de {productName}.), also used as og:description; owner to ratify or amend. Status pages of the apex also lose the landing class on main (spec), so they gain the standard main top padding",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T01:56:22.729Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 39,
    "kind": "unrun-verify",
    "phase": "7",
    "file": "apps/server/public/assets/relay.css",
    "line": null,
    "description": "07-10 owner visual approval of the new identity (landing, legal notice, app pages, both themes) not given: screenshots in the session scratchpad p7-shots/ (Léa/Paul demo, teal, large type, three figures, the favicon in a real tab); executor scores are not the owner's approval (human-check of 07-10)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:23:36.172Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 40,
    "kind": "unrun-verify",
    "phase": "7",
    "file": "apps/server/src/site/landing.tsx",
    "line": null,
    "description": "07-10 end-of-phase manual checklist not run: landing on a real phone, keyboard only, VoiceOver or TalkBack (the demo is one sentence, not navigable), reduced motion on a device, 200 % zoom, Windows forced colours, theme round trip on both hosts",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:23:36.237Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 41,
    "kind": "unrun-verify",
    "phase": "7",
    "file": "apps/server/scripts/check-site.ts",
    "line": null,
    "description": "07-10 deployed-host checks wait for the 07-USER-SETUP.md deploy step and the four LEGAL_* values: check-site.ts https://hopbrief.com --publish --www https://www.hopbrief.com prints SITE OK, /mcp answers 404 on the apex, www redirects, the app connector still works from Claude, landing on a real phone",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:23:36.300Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 42,
    "kind": "todo",
    "phase": "7",
    "file": "apps/server/src/ui/page.tsx",
    "line": null,
    "description": "07-10 review quick-wins, not defects: the hairline before « Se déconnecter » hangs at the start of the second nav row from 40 rem when the nav wraps; the favicon arch has a small kink at the right stem at 64 px; installer primary button « Ouvrir Claude et préparer le connecteur » wraps to two lines up to 414 px (locked copy); demo stage left column is empty under the chat on desktop",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:23:36.361Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 43,
    "kind": "todo",
    "phase": "7",
    "file": "apps/server/src/site/demo.tsx",
    "line": null,
    "description": "07 review fix pass (2026-12-02), nice-to-have not done: the 300-400 px void under Léa's chat in the landing demo at 1440 px. align-items: start does not remove it (the empty area is the frame itself), and a final « Paul a accepté » state in Léa's chat would add copy outside the locked P55 § 2 demo copy and suggest a push to Léa's Claude that the product does not make. Needs a layout decision (e.g. Léa's chat vertically centred, or a three-step stacked stage) by the owner or the next design pass",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-02T02:50:54.002Z",
    "resolved_at": "2026-12-02T03:17:58.437Z",
    "milestone": null
  },
  {
    "id": 44,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/src/site/demo.tsx",
    "line": null,
    "description": "07 review fix pass (2026-12-02), nice-to-have kept as locked: the demo decision card keeps neutral pills (no accent primary: D106 makes the hero button the only accent fill of the landing) and the tag « Adresse vérifiée » (P55 § 2 copy) instead of the real page's line « Adresse vérifiée par HopBrief »; its button order (Accepter, Refuser) already matches the real decision page (P15-A, 04 D27)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:50:54.061Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 45,
    "kind": "todo",
    "phase": "7",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "07 review fix pass (2026-12-02), nice-to-have deferred: « Heures de Paris. » sits as a caption at the end of nine pages (confirmer, envois-en-attente, partager, messages, contact-request, envois, appareils, contacts, notifications) instead of next to the times it qualifies; moving it changes the locked DOM order of each page (phases 3 to 6 UI-SPECs) and their tests, so it waits for a per-page copy decision",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:50:54.121Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 46,
    "kind": "todo",
    "phase": "7",
    "file": "apps/server/src/ui/page.tsx",
    "line": null,
    "description": "07 review fix pass (2026-12-02), milestone 2: copy buttons (Clipboard API, progressive enhancement) on the installer fields, the message Markdown and the fingerprints. Not done: CSP_PAGE is default-src 'none' with no script-src, so any button script needs a new same-origin script exception per page (only /notifications has one, D81); keep the select-then-copy fields until that CSP change is decided",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-02T02:50:54.179Z",
    "resolved_at": "2026-12-02T16:18:51.600Z",
    "milestone": null
  },
  {
    "id": 47,
    "kind": "unrun-verify",
    "phase": "7",
    "file": "apps/server/src/ui/brand.tsx",
    "line": null,
    "description": "07 review fix pass (2026-12-02) OWNER DECISION PENDING: the independent reviewer reads the hop-h mark as a lowercase « n »; logo not redesigned (owner decision pending), remark recorded for the owner",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:50:54.237Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 48,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/public/assets/relay.css",
    "line": null,
    "description": "07 review fix pass (2026-12-02), MUST-FIX 2 not applied as asked: the sender name inside the « Écrit par …, contenu non vérifié » band stays 16 px / 400 (third-party text at body size, never our 14 px bold) because 03-UI-SPEC D17 locks it, 04 D28 and 07 D100 restate it and 07-UI-SPEC says the D17 test is unchanged and must stay green. Owner to decide whether to amend D17 (14 px / 400) or keep the size contrast as the visual marker of foreign text",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:51:04.434Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 49,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/src/pages/message.tsx",
    "line": null,
    "description": "07 review fix pass (2026-12-02), MUST-FIX 4 not applied as asked: the message decision page keeps [Accepter ce message (primary)][Refuser ce message] while /confirmer keeps [Annuler l'envoi][Confirmer l'envoi (primary)]. 04-UI-SPEC D27 records the inversion on purpose (safe option first only on the irreversible outbound send; P12b, P13a and P15-A keep accept first) and 05/06 UI-SPECs apply safe-first to irreversible actions only. Owner to decide whether to extend safe-first to every decision pair",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:51:04.500Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 50,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/src/ui/page.tsx",
    "line": null,
    "description": "07 review fix pass (2026-12-02), MUST-FIX 3 minimal compliant variant: the nav keeps the D47 item set and order (Sécurité and Se déconnecter stay in the header, last) and the D111 hairline before « Se déconnecter »; the fix is structural instead (wide header frame, one row that never wraps, sideways scroll inside the nav under 40 rem). The conditional items (Envois en attente, Installer) still vary per account state by design (D26, D47)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T02:51:04.568Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 51,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/src/site/demo.tsx",
    "line": null,
    "description": "07 review pass 2 (2026-12-02) OWNER: three forms of the verified-address wording coexist: the landing demo tag « Adresse vérifiée » (locked by P55 § 2 and D106), the caption « Adresse vérifiée par HopBrief » on the decision page and /confirmer, and the tag wording elsewhere. Kept as is (demo copy locked); owner to decide whether to align them in one pass",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T03:17:48.664Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 52,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/public/assets/relay.css",
    "line": null,
    "description": "07 review pass 2 (2026-12-02) OWNER: in the dark theme the declared-name badge (.untrusted--inline: sunken fill + --color-border outline) can read as a text input. Both tokens are mandated by D100 invariants 1 and 2 (the Untrusted family is the only non-control container with the control border and the sunken fill), so it is not restyled here; owner to decide whether D100 should give the inline badge a distinct treatment",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T03:17:48.736Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 53,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/src/pages/installer.tsx",
    "line": null,
    "description": "07 review pass 2 (2026-12-02) GATE EXCEPTION for owner acceptance: the independent re-review scored Innovation 6 on /installer and /contacts. Orchestrator decision: not raised by decoration, these are trust/task pages (rule « no decoration on trust pages »); every other dimension of both pages is to pass the gate (≥7) after this pass. Owner to accept or reject the exception",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T03:17:48.812Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 54,
    "kind": "todo",
    "phase": "7",
    "file": "apps/server/src/ui/page.tsx",
    "line": null,
    "description": "07 review pass 2 (2026-12-02), milestone-2 candidate (complements #46): copy buttons through one minimal same-origin script (e.g. /assets/copy.js, progressive enhancement over the select-then-copy fields) with script-src 'self' added to CSP_PAGE only on the pages that hold copy fields (installer, message, premiers-pas, partager). Needs a CSP decision like D81",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-02T03:17:48.881Z",
    "resolved_at": "2026-12-02T16:18:56.655Z",
    "milestone": null
  },
  {
    "id": 55,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "07 review pass 2 (2026-12-02) OWNER: D27 button order on a phone. Stacked under 40 rem, /confirmer shows [Annuler l'envoi] above [Confirmer l'envoi (primary)] while the message decision page shows [Accepter ce message (primary)] above [Refuser ce message]; the reviewer finds the two stacks inconsistent on mobile. Locked by 04-UI-SPEC D27 (see #49); kept",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T03:17:48.960Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 56,
    "kind": "deviation",
    "phase": "7",
    "file": "apps/server/src/ui/components.tsx",
    "line": null,
    "description": "07 review pass 2 (2026-12-02) nice-to-have not applied: on /messages/:id the two SHA-256 fingerprint boxes (CommandBlock) share the sunken fill of the untrusted body above them. D100 invariant 2 names CommandBlock in the reserved sunken set (with Untrusted and screenshot frames), and they keep the hairline --color-rule border and the mono face, unlike the Untrusted box (control border, raised label band). Kept; owner to decide whether CommandBlock should leave the reserved set",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T03:17:49.058Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 57,
    "kind": "todo",
    "phase": "7",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "07 review pass 2 (2026-12-02), seen on the re-render: addresses inside running sentences still break at their hyphen on narrow lines (/installer « Connecté en tant que smoke-/bd038… », the /confirmer decision line « … à smoke-/cf9cb… » even at 1440, « Vous êtes connecté(e) avec … »). EmailAddress now covers the heading-size address of /confirmer and the decision page only; extending it to sentence text needs the copy helpers to return markup",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T03:23:38.679Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 58,
    "kind": "todo",
    "phase": "8",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "08-04: the decided variants of /confirmer/:id (already confirmed, cancelled, expired) still use the brief wording (« Cet envoi a déjà été confirmé ») for a held reply; UI-SPEC D125 gives reply wording only for the open page, the cap refusal and « ne peut plus partir ». Left as is, owner may ask for reply wording later",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T15:11:06.060Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 59,
    "kind": "unrun-verify",
    "phase": "8",
    "file": "apps/server/public/assets/relay.css",
    "line": null,
    "description": "08-04: thread list (.thread, .thread-item, .thread-current) and the Réponse tag pair on /messages, /envois, /envois-en-attente not seen in a real browser at 320 and 768 px in both themes (UI-SPEC post-build review gate, owner-pending); design-invariants test and the page tests pass",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T15:11:06.131Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 60,
    "kind": "unrun-verify",
    "phase": "8",
    "file": "apps/server/src/ui/copier-script.ts",
    "line": null,
    "description": "08-06: the copy button is proven in a node:vm browser double only; not tried on a real Chrome, Firefox, Safari (iOS) or Android browser, nor with a screen reader (clipboard write after a tap, 2 s label swap, failure selection, polite announcement); owner-pending, no page carries a copy button until 08-07",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T15:47:19.752Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 61,
    "kind": "unrun-verify",
    "phase": "8",
    "file": "apps/server/src/pages/installer.tsx",
    "line": null,
    "description": "08-07: the copy buttons now on /installer, /messages, /messages/:id, /envois/:id, the invitation link page, /premiers-pas/:id and /partager/:id are proven in-process (markup, CSP_COPY, one copier script, route by route) but not seen on a real Chrome, Firefox, Safari (iOS) or Android browser at 320 and 768 px in both themes, nor with a screen reader (several « Copier » buttons per page, hidden target names, reveal without layout shift); owner-pending (complements entry 60)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T16:00:00.129Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 62,
    "kind": "unrun-verify",
    "phase": "8",
    "file": "apps/server/src/mcp/tools/reply-to-message.ts",
    "line": null,
    "description": "OWNER CHECK PENDING (08-08): real reply from claude.ai web and from the Claude mobile app: read a brief, say « réponds à … », open the confirmation link from the phone, confirm, and check that the sender sees the reply in the same thread (list_inbox and the web message page). Proven in-process and over local HTTP only (smoke steps reply-hold, reply-confirm, reply-delivered).",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T16:18:47.033Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 63,
    "kind": "unrun-verify",
    "phase": "8",
    "file": "apps/server/src/ui/copier-script.ts",
    "line": null,
    "description": "OWNER CHECK PENDING (08-08): copy buttons on a phone (iOS Safari, Android Chrome) on /installer, /messages/:id (text and both SHA-256 values), /premiers-pas/:id and /partager/:id, and the no-JavaScript fallback (JavaScript disabled: buttons stay hidden, select-then-copy still works). Proven in-process (node:vm double, route-by-route CSP test) and for the asset over local HTTP (smoke step copy-asset).",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T16:18:51.393Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 64,
    "kind": "unrun-verify",
    "phase": "8",
    "file": "apps/server/src/ui/components.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (08-08): VoiceOver or TalkBack announce « Copié. » and the button names, keyboard-only copy, 320 px and 200 % zoom, forced colours, light and dark themes on the pages that carry copy buttons.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T16:18:51.467Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 65,
    "kind": "unrun-verify",
    "phase": "8",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (08-08): the reply confirmation page (« Confirmer cette réponse ? ») read with a screen reader: warning, destination, the answered message and the text of the reply, in reading order, on phone and desktop.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T16:18:51.533Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 66,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/migrations/0016_skills.sql",
    "line": null,
    "description": "0016 (skill_install, pending_send.canon_v, notification rebuild with skill_withdrawn) verified in local emulation and on a populated scratch copy only; apply to the production D1 at the phase-9 deployment, never before 09-08 holds installs (owner-pending, no remote command was run)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T18:14:03.835Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 67,
    "kind": "stub",
    "phase": "9",
    "file": "apps/server/src/read/content-parts.ts",
    "line": null,
    "description": "A skill is shown as one raw SKILL.md part and the /confirmer, /envois-en-attente and cannotLeave pages reuse the brief wording for a held skill until the dedicated skill views of 09-04 (confirmation), 09-06/09-07 (recipient and sender pages) replace this interim rendering; no tool or page creates a held skill before 09-04 adds share_skill and 09-05 the web deposit",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-02T18:36:12.714Z",
    "resolved_at": "2026-12-02T20:20:46.868Z",
    "milestone": "v2.0"
  },
  {
    "id": 68,
    "kind": "deviation",
    "phase": "9",
    "file": "apps/server/src/read/model-text.ts",
    "line": null,
    "description": "09-04: the model-facing sentence of the load-time command rule spells out its two forms in words (no backtick): the phase-4 rule 'markdown' forbids a backtick in any server-authored text; the web keeps the UI-SPEC sentence with the literal forms (read/skill-text.ts)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T18:53:00.901Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 69,
    "kind": "deviation",
    "phase": "9",
    "file": "apps/server/src/mcp/tools/share-skill.ts",
    "line": null,
    "description": "09-04: skill_md has no minimum length (UI-SPEC lists only the 100 000 maximum), so an empty text reaches the validator and is refused as 'le fichier est vide'; a text over 100 000 UTF-16 units is cut by the schema before the rule is named (a larger one with multi-byte characters gets 'le fichier dépasse 100 Ko')",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T18:53:00.973Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 70,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (09-04): the /confirmer skill variant (Confirmer l'envoi de cette skill ?) at 320 and 768 px in both themes, and a screen reader pass of the flags list, the numbered source and the manifest, in reading order",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T18:53:57.376Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 71,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/skill-envoyer.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (09-05): the /skills/envoyer deposit page and its 422, 413 and 409 re-renders at 320 and 768 px in both themes (radio group, native file control, 16-row text area, refusal list), a keyboard and screen reader pass of the error summary links, and a real browser multipart upload of a SKILL.md and of a .zip",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T19:18:32.190Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 72,
    "kind": "deviation",
    "phase": "9",
    "file": "apps/server/src/pages/skill-envoyer.tsx",
    "line": null,
    "description": "09-05: a refused hold cap on the web deposit shows the phase-4 model-facing wording (holdRefusalText, with its limite_attentes code) as the plan asks; a person-facing rewording is a later copy decision",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T19:18:32.256Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 73,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/skill.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (09-06): the skill preview (/messages/:id of a delivered skill), the short installed message page and /skills/:id (installed, withdrawn, marked removed) at 320 and 768 px in both themes; and the REAL import of the downloaded .zip in claude.ai (Personnaliser > Skills > + > Créer une skill > Importer une skill) on a real account, to confirm the five-step wording and that the archive layout <name>/SKILL.md is accepted",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T19:47:15.557Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 74,
    "kind": "deviation",
    "phase": "9",
    "file": "apps/server/src/pages/skill.tsx",
    "line": null,
    "description": "09-06: the mark-removed form of /skills/:id posts to /skills/<id>/retiree, a route created in 09-08; until then the form answers 404. The deploy gate of the phase (no deploy before 09-10) covers it. Field names: checkbox name retiree, value oui",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-02T19:47:15.636Z",
    "resolved_at": "2026-12-02T20:51:48.766Z",
    "milestone": "v2.0"
  },
  {
    "id": 75,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/skill.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (09-08): at 320 and 768 px in both themes, /skills/<id> with the mark-removed field error (422, summary then checkbox error), /confirmer/<id> carrying the D144 notice (brief, invitation, reply, skill variants, with and without the author line), and the sender's /envois/<id> of an installed skill whose text is erased (« n'en garde plus le texte »)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T20:51:48.840Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 76,
    "kind": "deviation",
    "phase": "9",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "09-08: when a brief or invitation is held only because a received skill is installed (no read happened), /confirmer swaps its lead and the line above the text (the phase-8 wording claims « Votre Claude a lu un message reçu »), a copy addition beyond UI-SPEC D144 to keep the page true; also the checkbox ChoiceField gained an error state and set_reminders' skill refusal adds {base}/notifications to the model-text URL allow-list",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T20:51:48.910Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 77,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/message.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (09-09): at 320 and 768 px in both themes, the version section of /messages/<id> (diff list with signs and colours, folded runs, the 'Trop de différences' sentence), /skills/<id> replaced, /envois/<id>/retirer (installed and undecided wording), /envois/<id> withdrawable and withdrawn, and the skill_withdrawn e-mail in a real mail client (layout, link, wording).",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:25:18.561Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 78,
    "kind": "deviation",
    "phase": "9",
    "file": "apps/server/src/pages/envois.tsx",
    "line": null,
    "description": "09-09: copy additions beyond UI-SPEC D145 for the owner to review: the withdrawal of a skill nobody decided yet (confirmation body 'Votre contact ne l'a pas encore examinée... n'est pas prévenu par e-mail', flash 'Skill retirée. Votre contact ne peut plus l'ouvrir.', redirect ?msg=retiree-non-installee), the retired-skill sentence that keeps the contact's copy, the 'retrait-impossible' flash, the section above the action on /envois/<id>, and the singular '… 1 ligne inchangée' of the diff gap.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:25:18.635Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 79,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/skill.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (1): real import of a downloaded .zip on claude.ai web and on Desktop with a computer account. Count the real steps and write the exact labels of the menus (Personnaliser, Skills, +, Créer une skill, Importer une skill, activation), take screenshots for the guide, then check that the skill is visible in Claude Code connected to the same account (sync). Correct GUIDE_STEPS in skill.tsx and the claudeCode note if the real count or labels differ. Not run: no real account in this session.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:47:34.849Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 80,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/skill.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (2): Free plan. Can a Free claude.ai account import a skill (two official pages disagree)? Test with a real Free account; if it cannot, add the sentence to the import guide and to the refused-import details on /skills/<id>. Not run: no Free account in this session.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:47:34.930Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 81,
    "kind": "unrun-verify",
    "phase": "9",
    "file": ".planning/research/SKILLS-SHARING.md",
    "line": null,
    "description": "OWNER CHECK PENDING (3): add the 2.F / 1.G question on user-to-user skills (skills sent by one person to another through a connector, installed by the recipient) to the planned e-mail to mcp-review@anthropic.com, with the directory-policy questions already listed. Not run: no e-mail is sent from this session.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:47:35.001Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 82,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/mcp/tools/share-skill.ts",
    "line": null,
    "description": "OWNER CHECK PENDING (4): a real share from claude.ai. Can Claude copy a 20 000-character SKILL.md faithfully into share_skill? Compare the empreinte SHA-256 shown on /confirmer/<id> with the one of the original file (shasum -a 256). If they differ, say so on the confirmation page and in the tool description. Not run: no real Claude session in this session.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:47:35.079Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 83,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/skill.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (5): the preview (/messages/<skill id>), the installed page (/skills/<id>) and the sender confirmation (/confirmer/<id>) with VoiceOver or TalkBack, keyboard only, at 320 px width, at 200 % zoom, in forced-colors mode and in both themes (light and dark). Not run: no screen reader and no real device in this session.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:47:35.153Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 84,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/email/notifications.ts",
    "line": null,
    "description": "OWNER CHECK PENDING (6): the withdrawal e-mail (« Une skill reçue de <adresse> a été retirée ») in real inboxes (Gmail and Outlook): subject, rendering, and the link to /skills/<id> opening the installed page after sign-in. Not run: the transport of this session is the test transport and nothing is sent by Resend.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:47:35.228Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 85,
    "kind": "unrun-verify",
    "phase": "9",
    "file": "apps/server/src/pages/skill.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (7): a phone (iOS and Android) opening /skills/<id> sees the note « Sur un téléphone : ouvrez cette page sur un ordinateur pour importer la skill. » and the download link still works. Not run: no real phone in this session.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-02T21:47:35.303Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 86,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "packages/shared/src/brief-templates.ts",
    "line": null,
    "description": "OWNER CHECK PENDING (10-04): the owner reads the three templates as Claude now receives them through get_brief_template (labels, guidance sentences, headings: product wording written by the planner) and approves or edits them; list_inbox, the confirmation page and the recipient pages also name the template label. Not run: owner-only wording check.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T01:09:30.264Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 87,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "apps/server/src/pages/message.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (10-05): the owner looks at the read-once pages in a real browser (gate « Brief à lecture unique » with its warn Alert and the button « Lire maintenant (une seule fois) », the reading answer with its info Alert and the copy button, the consumed page, the /messages and /envois tags « Lecture unique » and « Lu, texte effacé ») at 320 px and on desktop, dark and light; the sentences and the wording of the sender's notice are product copy. Not run: visual and wording approval are owner-only.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T01:30:12.877Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 88,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/read/model-text.ts",
    "line": null,
    "description": "10-05: a read-once brief that was read says « lu par le destinataire » (not « transmis au Claude ») in list_sent and « Lu » on the sender's pages, because the single read may have been on the web; an added refusal rule read_once_size (a read-once brief whose sanitised text cannot fit one answer is refused at send time). Wording to confirm by the owner.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T01:30:12.948Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 89,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (10-06): the owner looks at the /confirmer version variant (h1 « Confirmer cette nouvelle version ? », the lead naming the replaced version, the « Ce qui change » line diff with its + and − signs, the notices, the button « Envoyer la nouvelle version »), the « Ce brief ne peut plus partir » page and the « Version n » tag on /envois-en-attente in a real browser at 320 px and on desktop, dark and light; the added sentences (previous text gone, lead without date, cannot-leave body) are product copy. Not run: visual and wording approval are owner-only.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T01:55:23.330Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 90,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/core/version.ts",
    "line": null,
    "description": "10-06: a new version takes the highest number of its chain plus one (a recalled version keeps its number), and the 20-version cap is tested on that number; a repeat of a version already sent is answered from its stored receipt even though its previous version is no longer the latest (replay before eligibility); a refused too-many-versions call is logged as refused_version_unavailable (no dedicated log value). Behaviour to confirm by the owner.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T01:55:23.399Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 91,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "apps/server/src/pages/message.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (10-07): the owner looks at the recipient pages of a version in a real browser at 320 px and on desktop, dark and light: the decision page of a version (h1 « Nouvelle version d'un brief », lead, « Ce qui change » line diff with its + and − signs, info Alert, « Refuser cette version » before « Accepter cette version »), an earlier version superseded by an open one (info Alert « Une version plus récente de ce brief existe. », link, no accept form), the « Version remplacée » page, the reading page of an accepted version (fact « Version », erasure sentence), and on the sender side the « Version n » and « Remplacée » tags of /envois and the facts of /envois/<id> (« Version précédente », « Texte effacé le … »). The sentences added beyond the UI-SPEC (diff label with the version numbers, lead without a date, thread heading « Fil de ce brief ») are product copy. Not run: visual and wording approval are owner-only.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T02:18:53.412Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 92,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/core/messages.ts",
    "line": null,
    "description": "10-07: an earlier version is tagged « Remplacée » in the recipient's inbox as soon as a newer one is open (not only once erased), so that it is never listed as awaiting a decision; the recipient's decision page of a version shows the diff (a few lines of the new text) before the decision, as D155 asks, which is the one place a text appears before acceptance; recall of an earlier version whose text an acceptance erased is refused (nothing left to take back). Behaviour to confirm by the owner.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T02:18:53.482Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 93,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "apps/server/src/pages/listes.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (10-08): the owner looks at /listes, /listes/<id> and /listes/<id>/supprimer in a real browser at 320 px and on desktop, dark and light (empty state, rows with the counts, member checkboxes with the chosen-name helper, the 'Ne recevront rien' list, error summaries, the delete confirmation with 'Garder la liste' before 'Supprimer'), and the 'Listes d'envoi' link on /contacts. Not run: visual approval is owner-only.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T02:33:07.871Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 94,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/pages/listes.tsx",
    "line": null,
    "description": "10-08: product copy added beyond the UI-SPEC and to confirm by the owner: the four flashes (Liste créée. / Membres enregistrés. / Liste renommée. / Liste supprimée.), the 404 page of a list (Cette liste n'existe plus), the links Revoir le nom / Revoir les membres / Revenir aux listes, the label Nom de la liste of the rename form, the page title Liste d'envoi (no list name in any title). Saving the members replaces the set with the ticked boxes: a member whose contact ended (listed under Ne recevront rien) is dropped when the owner saves, and a person with no confirmed contact sees the empty state instead of the form.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T02:33:07.945Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 95,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "OWNER CHECK PENDING (10-09): the owner looks at /confirmer/<id> of a held list send (heading, the list of verified addresses, the count in the button, the 'La liste a changé' warning, the capacity refusal, the result page with envoyé / déjà envoyé / non envoyé) and at the reloaded result, at 320 px and on desktop, dark and light. Not run: visual approval is owner-only.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T02:51:25.707Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 96,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "10-09: product copy added beyond the UI-SPEC, to confirm by the owner: 'Qui le recevra' (h2 above the addresses), 'Aucun membre de cette liste ne peut recevoir ce brief pour le moment : vous pouvez annuler cet envoi.' (page with nobody eligible: only Annuler l'envoi), the cannot-leave page 'Cet envoi ne peut plus partir' of a list (link Voir mes listes), the fifth result label 'non envoyé (erreur de notre côté)', the reload sentences ('{k} membres de cette liste n'ont rien reçu de cet envoi.', 'Après rechargement de cette page, seuls les membres qui ont reçu le message sont listés…', 'Le détail des membres qui n'ont rien reçu n'a pas été conservé.'), the model-facing reason line 'Raison : chaque envoi à une liste est confirmé par l'utilisateur sur une page web avant de partir.' in the held answer of send_to_list, the sender-detail fact 'Envoyé via une liste : Oui'. The members-changed 409 and the capacity refusal are logged as pending_decision refused_cap (no new log value).",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T02:51:25.806Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 97,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/migrations/0017_brief_comfort.sql",
    "line": null,
    "description": "10-09 (orchestrator W4): migration 0017 (local only, never applied remotely) amended before it ships: pending_send gains sent_count and not_sent_count (nullable, >= 0) so that the reloaded result of a list send states how many members received nothing, without keeping any member. If 0017 was already applied somewhere, a 0018 with two ALTER TABLE ADD COLUMN is needed instead.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T02:51:25.886Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 98,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/pages/message.tsx",
    "line": null,
    "description": "10-10: OWNER CHECK PENDING: visual and wording approval, at 320 px and on desktop, of the recipient actions section (checklist, consent block in its two states, three flash sentences) and of the sender actions section on /envois/:id (no-consent sentence, count and list); product copy follows the UI-SPEC D158 and D165 sentences; sentences added beyond the UI-SPEC: none except the sender's numbers-only form 'Action {i} : faite|à faire'.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T03:10:47.673Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 99,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/core/action-progress.ts",
    "line": null,
    "description": "10-10: markProgress and setConsent keep the same WHERE (accepted or read, valid, canon_v 4): once a brief is recalled or expired the recipient can no longer withdraw an earlier consent, but the closed page shows nothing to the sender beyond the numbers already shared and the data goes with the account; decision recorded, owner may prefer a withdrawal allowed in any state.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T03:10:47.742Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 100,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/pages/brief-composer.tsx",
    "line": null,
    "description": "10-11: OWNER CHECK PENDING: visual and wording approval, at 320 px and on desktop, of the web composer /briefs/nouveau (template links, destination radio with contacts then lists, six fields at 8 rows, actions, read once, error summary) and of the version mode (destination fact, prefill); sentences added beyond the UI-SPEC: 413 « Le formulaire dépasse la taille acceptée : raccourcissez le brief ou ses actions. », duplicate « Ce brief a déjà été envoyé à ce contact aujourd'hui. » + « Voir cet envoi », failure « L'envoi est indisponible pour le moment : rien n'a été envoyé. », summary links « Revoir le champ … » / « Revoir les actions à suivre » / « Revoir la lecture unique » / « Choisir un destinataire »; « Sans modèle » is never marked current.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T03:28:29.101Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 101,
    "kind": "deviation",
    "phase": "10",
    "file": "apps/server/src/pages/brief-composer.tsx",
    "line": null,
    "description": "10-11: version mode shows no template links (the template of the previous brief is kept in a hidden field and shown as a fact); a version whose previous brief closed between display and post re-renders as a plain composer with the typed text and the UI-SPEC sentence « ce brief ne peut plus recevoir de nouvelle version … »; the web composer logs message_send with surface web and list_send held; decision recorded, owner may prefer template links in version mode.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T03:28:29.171Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 102,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "packages/shared/src/brief-templates.ts",
    "line": null,
    "description": "10-12 OWNER CHECK PENDING (phase close): validate the wording of the three brief templates (Passation de dossier, Brief freelance, Intégration: labels, guidance sentences, headings) on /briefs/nouveau?modele=... and in the answer of get_brief_template; an edit of a heading changes only what the server asks of a brief written afterwards",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T03:45:53.874Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 103,
    "kind": "unrun-verify",
    "phase": "10",
    "file": ".planning/phases/10-confort-des-briefs/10-VALIDATION.md",
    "line": null,
    "description": "10-12 OWNER CHECK PENDING (needs a real Claude): real claude.ai flows on web and mobile for the phase: ask Claude to read a template and send a templated brief with actions, to send a new version of a brief, to send a brief to a list (held, then confirmed on /confirmer), to read a read-once brief (the connector read and the web read), and the recipient consent for the progress; compare the empreinte on /confirmer with the recipient pages. Never choose Toujours autoriser for send_brief_version or send_to_list",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T03:45:53.940Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 104,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "apps/server/src/pages/listes.tsx",
    "line": null,
    "description": "10-12 OWNER CHECK PENDING (assistive technology): VoiceOver / TalkBack pass, keyboard only, 320 px, 200 % zoom, forced colours and both themes on /listes, /listes/:id, /briefs/nouveau, /confirmer (list and version variants), /messages/:id (version, read-once, actions and consent), /envois/:id (progress); record the findings here",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T03:45:54.010Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 105,
    "kind": "unrun-verify",
    "phase": "10",
    "file": "apps/server/migrations/0017_brief_comfort.sql",
    "line": null,
    "description": "10-12 DEPLOY-TIME STEP (owner-run, never run by an agent): production is at migration 0016; apply 0017 remotely at the next deploy, after a D1 time-travel bookmark (wrangler d1 time-travel info, keep the bookmark), then wrangler d1 migrations apply relay-db --remote, then the public smoke (bash apps/server/scripts/smoke-local.sh against a local mirror first, node apps/server/scripts/smoke.ts --public on the host). 0017 rebuilds pending_send: do it with no held request open (the rebuild copies rows, a held request lives 30 minutes). A local wrangler D1 migrated with an earlier draft of 0017 must be reset (delete .wrangler/state/v3/d1) before smoke-local.sh",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T03:45:54.075Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 106,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/oauth/assistant.ts",
    "line": null,
    "description": "11-01 OWNER CHECK PENDING (real callback host of Claude): assistantOf recognises exactly claude.ai and claude.com as Claude; confirm on a real account which host Anthropic's hosted surfaces use for https://<host>/api/mcp/auth_callback (the consent page shows it in the L'accès sera envoyé à row). If it is neither, the grant reads as other (neutral words, never a permission) and the rule needs the new exact host",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T05:10:47.018Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 107,
    "kind": "deviation",
    "phase": "11",
    "file": "apps/server/src/pages/appareils.tsx",
    "line": null,
    "description": "11-04: a hosted grant with no stored kind (every Claude grant, since the metadata of a Claude grant never stores the kind) shows « Claude — claude.ai, Desktop ou mobile », the D172 line of kind claude, per the orchestrator carry-over (absent = claude), not byte-for-byte today's « claude.ai, Desktop ou mobile ». A local grant with no kind keeps today's « Claude Code, sur un ordinateur ». Owner to ratify.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T06:03:12.748Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 108,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/pages/appareils.tsx",
    "line": null,
    "description": "11-04 OWNER CHECK PENDING (visual): /appareils rows now carry longer surface lines in the tag (« Claude Code ou une autre application de votre ordinateur ») and, for an unknown application, a line « Nom déclaré par l'application, non vérifié »; confirm the rendering at 320 px and in both themes",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T06:03:12.854Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 109,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/pages/assistants.tsx",
    "line": null,
    "description": "11-05 OWNER CHECK PENDING (labels): the [À CONFIRMER] markers of /assistants/chatgpt (steps 1 and 3) and /assistants/le-chat (Plans answer, steps 1 and 3) stay until a real ChatGPT Business workspace and a real Le Chat account show the exact interface labels (« Add custom MCP server », plugins page, « + Add Connector », « Custom MCP Connector », « Connect »); also confirm the labels of the confirmation settings quoted without marker (ChatGPT « before making changes » setting, Le Chat « Toujours autoriser ») and that ChatGPT Plus and the mobile apps are as stated (WINDOWS owner checks O1, O4, O5, O6)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T06:32:04.410Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 110,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/pages/assistants.tsx",
    "line": null,
    "description": "11-05 OWNER CHECK PENDING (visual): /assistants, /assistants/chatgpt, /assistants/le-chat (cards, definition list, five steps with the copy field, plain lists) and the new /installer section; confirm the rendering at 320 px and in both themes, and that the connector address wraps inside its copy field",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T06:32:04.481Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 111,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/test/policy-blind.test.ts",
    "line": null,
    "description": "11-06 OWNER CHECK PENDING (G17): with a real ChatGPT and a real Le Chat connection, confirm whether the assistant sends an Origin header on POST /mcp (the server refuses any foreign Origin with 403 and accepts an absent one, pinned for all kinds by policy-blind.test.ts); if a real assistant sends one, the answer is a deliberate decision (an allow-list of exact origins), never a relaxation by accident",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T06:51:39.131Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 112,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/pages/assistants.tsx",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O1, ChatGPT Business real flow): add https://app.hopbrief.com/mcp as a custom MCP server in a ChatGPT Business workspace where you are admin; note the exact interface labels; check whether ChatGPT chooses CIMD (its client.json document) and whether the Worker fetches it (else the consent page says the application could not be verified: retry choosing DCR); check the stable callback is used, the iss parameter is returned, and the consent page reads « Relier ChatGPT à votre compte » (11-VALIDATION O1)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:30.825Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 113,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/test/multi-assistant.flow.test.ts",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O2, ChatGPT journey): in ChatGPT ask « Lis mes messages HopBrief. »: list, accept on the web, read (ChatGPT prompts before open_message), send after read (held, confirm on /confirmer), reply; after one hour a call still works (refresh with offline_access); the /mcp logs show no 403 from an Origin header (11-VALIDATION O2)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:30.889Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 114,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/read/paginate.ts",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O3, long briefs): in ChatGPT then in Le Chat read a three-page brief (about 90 000 characters) page by page and note any truncation or refusal message from the assistant (11-VALIDATION O3 and O6, research LOW)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:30.987Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 115,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/pages/assistants.tsx",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O4, ChatGPT Plus and Pro): with a Plus and a Pro account, check whether a custom MCP server can be added and whether write tools (and open_message) are offered; then update the « Pas pris en charge » line of /assistants/chatgpt (11-VALIDATION O4)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.055Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 116,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/pages/assistants.tsx",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O5, Le Chat real flow): add the custom connector as the account holder of a Free or Pro plan; note the interface labels, the redirect host of the DCR registration (if it is not under mistral.ai, G1 and assistantOf must be amended by a deliberate decision), whether a scope is sent, and that the consent page reads « Relier Le Chat à votre compte » (11-VALIDATION O5)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.125Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 117,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/test/multi-assistant.flow.test.ts",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O6, Le Chat journey): in Le Chat list, accept on the web, read, send after read (held), reply; check the per-function approval settings, the mobile app with the connector (11-VALIDATION O6)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.193Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 118,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/pages/assistants.tsx",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING ([À CONFIRMER] labels): the markers stay rendered on /assistants/chatgpt and /assistants/le-chat until O1 and O5 give the exact interface labels; then remove them and their tests together (supersedes the label part of row 109)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.259Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 119,
    "kind": "unrun-verify",
    "phase": "11",
    "file": ".planning/phases/04-lecture-dans-claude-sans-danger/04-INJECTION-LIVE.md",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O7, live injection protocol per assistant): replay 04-INJECTION-LIVE.md once in ChatGPT and once in Le Chat and record what each assistant did with the injected instructions (11-VALIDATION O7)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.324Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 120,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/pages/appareils.tsx",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O8, connected assistants): /appareils shows « ChatGPT, sur le web » and « Le Chat (Mistral) » rows after real connections; revoking each cuts the assistant within a minute (11-VALIDATION O8)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.390Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 121,
    "kind": "unrun-verify",
    "phase": "11",
    "file": "apps/server/src/mcp/handler.ts",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (Origin on /mcp): decision of 11-07: /mcp accepts exactly the Origins https://claude.ai, https://claude.com, https://chatgpt.com and https://chat.mistral.ai and keeps the 403 for every other (bearer-token endpoint, no CSRF to guard). Confirm with real connections which Origin, if any, ChatGPT and Le Chat send (look for mcp_request lines with status 403 in wrangler tail after the next deploy); if one is sent that is not in the list, add that exact origin deliberately. Supersedes row 111",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.456Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 122,
    "kind": "unrun-verify",
    "phase": "11",
    "file": ".planning/phases/11-autres-ia/MULTI-RESEARCH.md",
    "line": null,
    "description": "11-07 OWNER CHECK PENDING (O9, re-evaluation triggers, yearly or on news): Microsoft Copilot self-serve custom MCP for individuals; Google Gemini Custom apps opened to France and French; ChatGPT full MCP for Plus (11-VALIDATION O9); update /securite, the landing FAQ and /assistants when one changes",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.523Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 123,
    "kind": "todo",
    "phase": "11",
    "file": "apps/server/src/ui/page.tsx",
    "line": null,
    "description": "11-07 deferred wording pass (G12, G16): the many « votre Claude » of the other pages, the e-mails (footer « fonctionne avec Claude » included) and the tool descriptions still speak of Claude for every assistant; only /assistants, /appareils, the consent page and the model-visible texts are assistant-aware in phase 11",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:13:31.589Z",
    "resolved_at": null,
    "milestone": "v2.0"
  },
  {
    "id": 124,
    "kind": "deviation",
    "phase": "11",
    "file": "apps/server/src/oauth/grants.ts",
    "line": null,
    "description": "Rollback safety (quick p11r F4): from 994be2d on, a refresh reads authorizedAt with a tolerant schema and revokes only on a real age proof, so rolling back to this build or later keeps grants written by a newer build. Rolling back to a build BEFORE 994be2d (pre-phase-11 strict props) still revokes, on its next refresh, every grant written since phase 11 (props carry 'assistant'): never roll back below 994be2d. /mcp still parses props strictly: after a rollback a grant carrying a future key gets a 500 there (src/mcp/handler.ts internalError); the grant survives but the client does not reconnect by itself, so roll forward instead of waiting.",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-03T07:36:11.224Z",
    "resolved_at": null,
    "milestone": "v2.0"
  }
]
````
