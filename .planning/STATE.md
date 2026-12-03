---
gsd_state_version: "1.0"
milestone: v2.0
milestone_name: Jalon 2
current_phase: 11
current_phase_name: Autres IA
status: verifying
stopped_at: Completed 11-07-PLAN.md
last_updated: "2026-12-03T08:20:54.822Z"
last_activity: 2026-12-03
last_activity_desc: Phase 11 execution started
state_head: 02e52055a43218f04ff9df4fb62c91773b4cd87c
progress:
  total_phases: 11
  completed_phases: 0
  total_plans: 37
  completed_plans: 37
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-02)

**Core value:** Un brief envoyé par le Claude de A arrive, intact et lisible, dans le Claude de B en moins d'une minute et sans aucune manipulation technique — sans jamais devenir un vecteur d'attaque contre le Claude de B.
**Current focus:** Phase 11 — Autres IA

## Current Position

Phase: 11 (Autres IA) — EXECUTING
Plan: 7 of 7
Status: Phase complete — ready for verification
Last activity: 2026-12-03 — Phase 11 execution started

Progress: [░░░░░░░░░░] 0%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: -
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: -
- Trend: -

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 08 P01 | 14 min | 2 tasks | 10 files |
| Phase 8 P02 | 32min | 2 tasks | 11 files |
| Phase 8 P03 | 70min | 2 tasks | 16 files |
| Phase 08 P04 | 30min | 2 tasks | 16 files |
| Phase 8 P05 | 25 min | 2 tasks | 8 files |
| Phase 8 P06 | 22min | 2 tasks | 11 files |
| Phase 8 P07 | 14 min | 2 tasks | 21 files |
| Phase 8 P08 | 18 min | 2 tasks | 2 files |
| Phase 9 P01 | 14 min | 2 tasks | 6 files |
| Phase 09 P02 | 23 min | 2 tasks | 17 files |
| Phase 9 P03 | 21min | 2 tasks | 12 files |
| Phase 9 P04 | 20min | 2 tasks | 23 files |
| Phase 9 P05 | 25min | 2 tasks | 15 files |
| Phase 09 P06 | 50min | 2 tasks | 12 files |
| Phase 9 P07 | 45min | 2 tasks | 20 files |
| Phase 9 P08 | 70min | 2 tasks | 21 files |
| Phase 9 P09 | 40min | 2 tasks | 22 files |
| Phase 09 P10 | 27 min | 2 tasks | 6 files |
| Phase 10 P01 | 10 min | 2 tasks | 10 files |
| Phase 10 P02 | 20min | 2 tasks | 9 files |
| Phase 10 P03 | 15min | 2 tasks | 12 files |
| Phase 10 P04 | 26 min | 2 tasks | 21 files |
| Phase 10 P05 | 22min | 2 tasks | 17 files |
| Phase 10 P06 | 21min | 2 tasks | 23 files |
| Phase 10 P07 | 21 min | 2 tasks | 14 files |
| Phase 10 P08 | 14 min | 2 tasks | 9 files |
| Phase 10 P09 | 23min | 2 tasks | 28 files |
| Phase 10 P10 | 25min | 2 tasks | 9 files |
| Phase 10 P11 | 15min | 2 tasks | 9 files |
| Phase 10 P12 | 21min | 2 tasks | 11 files |
| Phase 11 P01 | 12min | 2 tasks | 7 files |
| Phase 11 P02 | 21min | 2 tasks | 7 files |
| Phase 11 P03 | 22 min | 2 tasks | 19 files |
| Phase 11 P04 | 13 min | 2 tasks | 11 files |
| Phase 11 P05 | 29 min | 2 tasks | 10 files |
| Phase 11 P06 | 33 min | 2 tasks | 7 files |
| Phase 11 P07 | 33min | 2 tasks | 10 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table. The full v1.0 decision log (170 entries) and plan metrics are archived in `milestones/v1.0-DECISIONS.md`.
Recent decisions affecting current work:

- [Owner 2026-11-30, standing]: « finis tout » — recommended options are the decisions; never pause for owner questions; package-legitimacy gate still checked on npm, stop only on a red flag.
- [v1.0 seams to reuse]: `registerRelayTool` is the only tool registration path (declared effect, egress gate, `tool_outcome` log); `limits.ts` holds every cap; the Vault is the only module that encrypts or decrypts; `openInClaudePhrase` (« Lis mes messages HopBrief. ») is the only magic phrase; `tools/list` is pinned by a golden file.
- [Owner 2026-12-01]: TEAM-05 — the admin of a team space never sees brief content (no page, export or tool).
- [Owner 2026-12-02]: hopbrief.com published under `SITE_LEGAL_WAIVER` until the four `LEGAL_*` values are filled; `INVITATIONS_ENABLED` stays false until legal review.
- [Milestone v2.0 start 2026-12-02]: phases 8-18 in the orchestrator's order (briefs comfort before other AIs and team); COPY-01 added to phase 8; SKILL-01 = tranche A with « confirm every send while a received skill is installed » (research option recommended); FILE-03 and skill tranches B/C kept as future requirements; TEAM-01 counts seats in phase 12, Stripe seat billing lands with PAY-03 in phase 16; milestone-level parallel research skipped (scope already validated, each phase keeps its own research flag; MULTI research is the first deliverable of phase 11); roadmap written inline by the orchestrator delegate (no subagent spawn available).
- [Phase 8 planning 2026-12-02, orchestrator D1-D5 + delegate C1-C15, see phases/08-*/08-CONTEXT.md]: reply = new egress tool `reply_to_message` (message_id + free text 1-8000 code points, no recipient input; send_message byte-identical); canonical v2 `# Réponse au message <id>` binds the parent into the SHA-256; migration 0015 adds nullable message.reply_to_id / thread_id and pending_send.reply_to_id (no FK); eligibility: caller is the parent's recipient, parent accepted or read and open, both contact rows active; one uniform refusal except « pas encore accepté »; replies to replies allowed (thread id = root); same caps and credit row; notifications unchanged; held reply text adds « Ouvrir dans le navigateur pour confirmer : <URL> »; /confirmer reply variant with an exfiltration warning, safe option first, one click.
- [Phase 8 planning 2026-12-02, COPY-01]: copy button server-rendered hidden, revealed by `/assets/copier.js` only with the Clipboard API, no text and no HTML sink in the script, no execCommand; the CSP follows the content (`renderPage` serves CSP_COPY + one deferred script exactly when a copy button is rendered); /confirmer keeps the milestone-1 policy (no copy button); script source is a TS string constant because `wrangler.jsonc` lists the push scripts by exact path and stays untouched; route-by-route test enumerates `app.routes`.
- [Phase 8 planning 2026-12-02, process]: no Agent tool in this session: research, UI-SPEC, UI check, planning and plan check were done inline by the planning delegate (precedent: v2.0 roadmap); plan-structure checker green on all 8 plans after fixing two criteria findings (R1 exact grep count, R4 piped git).
- [Phase 08]: 08-01: keep CHECK clauses on the three ADD COLUMN of migration 0015 (local D1 accepts them); validateReply refusal is reason-only; sealedPayloadOf(brief) reuses the v1 seal expression byte for byte
- [Phase 8]: 08-02: readAccepted/openPending fail closed unless the sealed replyTo equals the stored reply_to_id (canon_v checked); the invitation pending view keeps brief
- [Phase 8]: 08-03: reply answers use ASCII spaces (model-facing typography rule); reply_to_message reuses the send_message output schema plus inReplyTo
- [Phase 08]: 08-04: ThreadList lives in src/ui/thread-list.tsx (page.tsx imports components.tsx: no cycle); the page passes the heading; the heading follows reply_to_id, not the list shape
- [Phase 08]: 08-04: an original that is no longer a message of the viewer reads « n'est plus disponible » on every surface, one wording; thread state words are the sender's for sent messages, the recipient's for received ones
- [Phase 8]: 08-05: a message id is a server fact removed before the word and tool-name rules of the assume-breach harness (a random id can spell PAY); the not-accepted reply refusal stays outside the byte-identical refusal matrix
- [Phase 8]: 08-06: the copy script finds buttons by tag name and data attribute and is served from a TS constant; renderPage picks CSP_COPY and the script tag from the rendered markup
- [Phase 8]: 08-07: copy stays opt-in per call site (slug id + copy), /confirmer passes copy={false}; policy proven route by route over app.routes
- [Phase 8]: 08-08: smoke reply-delivered matches the thread sentence plus the sender, never the sender alone; /messages may carry the page or the copy policy only
- [Phase 8]: Quick M1 (2026-12-02): every reply_to_message call is held for the web confirmation (/confirmer/:id), read or not. Declared at the egress layer: each egress tool declares holdPolicy (no default), reply_to_message = always, send_message = after-read (unchanged); the reply tool's commit step fails closed. Copy-page CSP gains worker-src 'none'. Consequence: replies count against the held-request caps (5 per hour, 3 open).
- [Phase 8]: Phase 8 déployée (commit 78157be, version cd2e32d7) : migration distante 0015 appliquée, reply_to_message en production avec retenue systématique (correctif M1), boutons Copier avec CSP_COPY incluant worker-src 'none' ; SMOKE PUBLIC OK, hopbrief.com 200. — Vérification human_needed sans écart ; revue de sécurité indépendante : aucun CRITICAL/HIGH, M1 corrigé avant déploiement.
- [Phase 9]: Phase 9 planning 2026-12-02 (orchestrator E1-E12 + delegate S1-S24, see phases/09-*/09-CONTEXT.md): new egress tool share_skill (holdPolicy always, commit fails closed) + web deposit /skills/envoyer, both ending on /confirmer/:id with exact raw text, flags and SHA-256; skill = third content kind (canon_v 3, canonical = normalised SKILL.md, sealed {v:3,text}); strict frontmatter subset parser in packages/shared (power fields and non-standard fields refused with named rule, 100 000 bytes, reserved names, load-time commands); install = web decision only (generic /accepter closed to canon_v 3) writing skill_install with a Vault-sealed copy kept until marked removed/replaced (rewrap covered); .zip written by a dependency-free stored writer (no npm library, so no legitimacy check needed); hold rule = readTaint second source (cause skill: any active install), lifted only by « marquer comme retirée » (checkbox) or replacement, never by sender withdrawal; versions diffed with a shared Myers line diff (reused by BRIEF-01); withdrawal = skill-only recall + skill_withdrawn e-mail (notification table rebuilt in 0016); no new nav item.
- [Phase 9]: Phase 9 process: no Agent tool in this session; research addendum, UI-SPEC (D133-D150, P71-P84), UI check, 10 plans and plan check done inline by the planning delegate; plan-structure checker green on all 10 plans after one R1 fix; command-path and failure-direction checks ok; anchor re-set to a1e19a9 after the concurrent phase-8 copy fix ae354ae (/confirmer why body per variant, integrated in D143/D144).
- [Phase 9]: 09-01: canonical skill text is a fixed point (one leading U+FEFF removed, one final LF added only when missing; a second leading mark is refused as encodage)
- [Phase 9]: 09-01: skill header read by a strict line-based subset parser; refusals are { rule, line?, field? } with field from the fixed power-field list, never submitted text
- [Phase 9]: 09-01: log skillRule enum is built from the validator's SKILL_RULES plus the web-only pas_skill_md
- [Phase 09]: 09-02: diffLines answers { ok, ops, edits } and splitLines (one final LF dropped) is the shared line list for flags and pages; a multi-line HTML comment flags every line from opener to closer
- [Phase 09]: 09-02: skill_install has no foreign key on message_id (install outlives the message); notification rebuild for skill_withdrawn proved on a populated scratch copy; remote 0016 apply is owner-pending in WINDOWS.md
- [Phase 9]: 09-03: prepareSkill also checks the reverse directed contact row, so a contact who removed or blocked the sender is not_contact at preparation; one not_contact answer covers every kind of non-contact
- [Phase 9]: 09-03: a content kind is decided from the stored (canon_v, reply link) pair before any payload is parsed; open_message fails closed on a skill until the install of 09-08/09-09
- [Phase 9]: 09-04: share_skill has no minimum length on skill_md; the model-facing load-time command sentence spells its forms without backticks (phase-4 text contract); SkillSource uses the untrusted-label band; fr() lives in ui/typography.ts
- [Phase 9]: 09-05: the web deposit of a skill bounds the body itself (declared length, then bytes counted while reading) and only looks up a ct_ contact id; /skills/envoyer joins the sign-in next allow-list
- [Phase 09]: 09-06: the install batch inserts the skill_install row first and accepts the message second; the installed copy is sealed under skl_<install id> (installSubject) and re-hashed at every opening
- [Phase 09]: 09-06: markTransmitted requires an active install for a skill (B3), so any reading path is gated in one place
- [Phase 09]: 09-06: the archive is stamped from installed_at only (I2) and built from the installed copy, never from the message; replaced_at must equal the successor's installed_at (09-09)
- [Phase 9]: 09-07: generic recall excludes canon_v 3 in SQL and on the page; /skills lists up to 50 installs, name opened from the sealed copy; open_message on a skill goes through the B3 gate
- [Phase 9]: 09-08: the hold of an installed skill is a second source of readTaint (cause skill, no time limit); only the person's removal or a replacement ends it; marking removed erases the original skill message and its wraps in the same batch (B3)
- [Phase 9]: 09-09: a version replaces the previous install only inside the person's own install batch (copy purged, original message erased); the sender's withdrawal writes only withdrawn_at and never lifts the hold
- [Phase 9]: 09-09: skill_withdrawn notification keyed by message id, written only by the batch that set withdrawn_at at that instant; e-mail carries sender address, send date and the install link only
- [Phase 09]: 09-10: /securite says « ne prouve rien » (never « garantit ») and never « bout en bout »; the hold ends only when every received skill is marked removed; tool-name check (not answers) for install/activ/enable/apply
- [Phase 9]: Quick 2026-12-02-skill-bang-fence (revue sécurité HIGH) : la règle commande_au_chargement refuse toute ligne contenant ```! ou !`, ou 3 accents graves/tildes suivis (espaces Unicode/format éventuels) d'un !, partout sur la ligne et sur sa forme NFKC — sur-ensemble des deux motifs d'extraction de Claude Code, prouvé par un test de propriété. scanSkill signale ces lignes (execution). installSkill revalide le texte ouvert et refuse (422, rien d'écrit, refus par POST conservé) une skill livrée sous l'ancienne règle. /securite : règle sans limite de durée, chaque demande confirmable fmtDuration(PENDING_TTL_MS).
- [Phase 9]: Quick 2026-12-02-skill-bang-fence passe 2 : commande_au_chargement refuse toute ligne qui contient un jeton de substitution de Claude Code ($ARGUMENTS, $ARGUMENTS[n], $ et un chiffre, ${ ouvert ou fermé) avec un accent grave, un tilde ou un point d'exclamation (brut et NFKC), et refait le test de commande sur la ligne privée de ses jetons ; scanSkill signale execution sur les mêmes lignes ; $ARGUMENTS reste permis sur une ligne sans ces caractères ; phrase de la règle étendue à la variable d'arguments, même code
- [Phase 9]: Quick 2026-12-02-skill-bang-fence passe 3 (sécurité d'abord, tranche A) : une skill partagée par HopBrief n'utilise aucune substitution de Claude Code. Nouvelle règle fermée substitution (SKILL_RULES, phrases web et modèle, enum de journal skillRule) : toute occurrence de $ARGUMENTS (avec ou sans [n]), de $ suivi d'un chiffre ou de ${, n'importe où (en-tête ou corps, brut et NFKC), est refusée avec le numéro de ligne, après commande_au_chargement (dont les contrôles de la passe 2 restent). scanSkill signale ces lignes execution ; installSkill refuse une skill semée qui en contient. Ferme le risque résiduel de la passe 2 (ouvreur fourni par l'appelant).
- [Phase 9]: Passe 4 (quick 2026-12-02-skill-bang-fence, HIGH du relecteur) : règle fermée mention — validateSkill refuse partout (en-tête compris, brut et NFKC, avec la ligne) tout @ en début de ligne ou après un blanc et suivi d'un non-blanc (/(^|\s)@\S/u), car Claude Code 2.1.42 transforme @fichier, @"…", @serveur:uri et @agent-… du texte d'une skill invoquée en lecture Read, ls Bash, lecture de ressource MCP ou mention d'agent sans accord ; e-mails acceptés ; scanSkill signale execution ; aucune autre construction déclenchant un outil trouvée dans getPromptForCommand → iQ4 → MG1/oQY
- [Phase 9]: Passe 5 (quick 2026-12-02-skill-bang-fence) : Claude Code 2.1.42 ferme l'en-tête au premier « --- », même en milieu de ligne (bj). Correction structurelle : aucune ligne d'en-tête d'une skill partagée ne contient « --- » (brut ou NFKC, entete_non_supporte avec la ligne) ; les règles commande_au_chargement, substitution et mention s'appliquent aussi à la vue de Claude Code (copie linéaire de bj + ligne Base directory, échec fermé) ; la mention couvre « ---@ » ; scanSkill signale ces lignes.
- [Phase 9]: Phase 9 déployée (commit ada8330, version ec8a8125) : migration distante 0016 appliquée (base sans message réel ; bookmark time-travel 00000089-00000000-00005135-2576927bb3f9c3b443279fafce623b3e pris avant), partage de skills en production avec règles commande_au_chargement, substitution, mention et alignement de la coupure d'en-tête ; SMOKE PUBLIC OK. — Revue de sécurité indépendante : 1 HIGH initial puis 3 contournements successifs, tous corrigés (passes 1 à 5), contre-vérification finale sans contournement sur 300 000 textes ; vérification human_needed 5/5.

- [Phase 10 planning 2026-12-02, orchestrator F1-F14 + delegate G1-G36, see phases/10-*/10-CONTEXT.md]: versions = new messages in the same thread through a new egress tool `send_brief_version` (after-read, fixed recipient, previous re-checked in the INSERT), recipient sees a line diff (SkillDiff reused) before deciding, only the latest open version reaches Claude (one `latestOpenClause` in markTransmitted, accept, list_inbox, open_message, AWAITING_DECISION), earlier texts erased in the batch that accepts a newer version; lists = `send_list` / `send_list_member` (confirmed contacts, 20 lists, 10 members), never shown to Claude or members, new egress tool `send_to_list` holdPolicy always, `/confirmer` list variant shows every member's verified address with a members digest re-checked at POST, capacity pre-check, claim then one `admitAndCommit` per member (`message.list_send_id`); actions = content (canonical v4 « brief avec actions », 10 × 300 code points) + bitmask columns, progress and consent web-only, sender sees progress only under consent; read-once = column, consumed by one conditional UPDATE that erases ciphertext and wraps (`read_at IS NULL`), web read by POST only (no-store), sender never re-reads, recall/expiry/reminders unchanged, forbidden with actions, versions, replies, skills, invitations; templates = three server-defined heading sets checked at the start of lines, `send_message` optional `template` / `read_once` / `actions`, read-only tool `get_brief_template`; web composer `/briefs/nouveau` always ends on `/confirmer`; migration 0017 rebuilds pending_send (canon_v 4, list rows); no nav item, no notification kind, no CSS class, no npm dependency.
- [Phase 10 planning 2026-12-02, process]: no Agent tool in this session; research (light), UI-SPEC (D151-D168, P85-P98) with inline UI check, 12 plans and plan check done inline by the planning delegate; plan-structure checker green on all 12 plans after two R1 fixes (an exact count, a « = 4 » inside a grep pattern) and one planner-discipline allow marker; command-path and failure-direction checks ok; every plan lists the existing tests it turns red (tools, migrations, schema DDL, hold-policy maps, LIMITS, copy-csp rows, log samples, /securite sequence, goldens) with a grep-before-RED rule (lesson of phases 8 and 9).
- [Phase 10]: 10-01: canonical v4 appends « ## Actions à suivre » and numbered lines to the v1 text (v1 byte-identical without actions); template headings are line-anchored (leading spaces, one « - », any case after NFC, space/U+00A0/U+202F/none before the colon, typographic apostrophe tolerated); list names stored trimmed and keyed by NFC lower-case collapsed form; log seam closed for versions, lists, read-once and progress
- [Phase 10]: 10-02: pending_send.list_id and supersedes_id carry no foreign key; send_list_member.contact_id cascades with the contact row and is indexed
- [Phase 10]: 10-03: an open held request with other read_once/template options is refused (options_differ), never merged; hold refusals are logged through logHoldRefusal
- [Phase 10]: 10-04: option refusal on the invitation path sits in addressStep before the taint gate; goldens regenerated through UPDATE_GOLDEN console dump; open_message idempotentHint left to 10-05
- [Phase 10]: 10-05: a read-once text is read through consumeReadOnce only: open and prove in memory, render before erasing, one batch erases text, keys and marks the read; refused at send time (read_once_size) and never consumed when one answer would truncate it
- [Phase 10]: 10-06: a version takes the highest number of its chain plus one; replay of a version already sent is answered from its stored receipt before eligibility
- [Phase 10]: 10-06: held version never merged with a held plain brief of the same text (sameOptions compares supersedes_id)
- [Phase 10]: 10-06: version id carries the previous version id (W2) and sameSend compares the chain root
- [Phase 10]: 10-07: latestOpenClause lives in core/version-clause.ts (import-free) and is re-exported by version.ts, because AWAITING_DECISION is built from it at module load
- [Phase 10]: 10-07: acceptance of a version is one batch (accept then erasure of earlier versions, conditioned on accepted_at = now); recall of an erased earlier version is refused
- [Phase 10]: 10-08: saving the members of a send list replaces the set with the ticked boxes (an ended member is shown under Ne recevront rien and dropped on save); eligibility is both directed contact rows active, computed at each use
- [Phase 10]: 10-09: the refusal of send_to_list cites {base}/listes (B4 allow-list form); migration 0017 (local) gains sent_count / not_sent_count on pending_send for the reloaded list result (W4); the held answer of send_to_list carries one fixed reason line per cause
- [Phase 10]: 10-10: progress and consent are web-only recipient writes; the sender reads progress only through progressForSender (consent in the WHERE)
- [Phase 10]: 10-11: composer body bound is 12 x the brief limits + 4096 = 281536 bytes (I4), not 200000; version mode shows no template links; forged read_once ignored for a version
- [Phase 10]: 10-12: rewrapHeldRequests added to rewrap.ts (Rule 2): a request waiting for its web confirmation keeps its wrap on pending_send, which no loop read; G29 said rewrap.ts unchanged but its own truth required the fix
- [Phase 10]: 10-12: /securite section Versions, listes, actions et lecture unique claims only what the pages do (decision page shows version, actions, read-once; consent withdrawn on the message page while the brief is open; sender tracking page never shows a read-once text); local D1 drift from an earlier 0017 draft is reset by deleting .wrangler/state/v3/d1
- [Phase 10]: Quick 2026-12-03-phase10-review-fixes (F1, MEDIUM) : une version (version_no non nul) n'est rappelable que tant qu'elle est « delivered » ; son acceptation (qui efface les versions précédentes) est le point de non-retour. WHERE de recallMessage et isRecallable/toSentRow alignés, issue too_late, /securite le dit.
- [Phase 10]: Quick 2026-12-03-phase10-review-fixes (F2, LOW) : le retrait du partage d'avancement (share=false) est toujours possible pour le destinataire (id, recipient_id, canon_v 4, action_count > 0), et les pages fermées/remplacées gardent « Ne plus partager » ; rappel, acceptation d'une version et purge horaire effacent consentement + coches dans leur lot ; progressForSender exige un brief ouvert (accepted/read, valide, non remplacé).
- [Phase 10]: Quick 2026-12-03-phase10-review-fixes (F3, LOW) : la lecture unique web construit le fil et le HTML dans le render hook (désormais asynchrone et attendu) de consumeReadOnce, avant le lot qui efface ; un échec de construction n'efface rien.
- [Phase 10]: Quick 2026-12-03-phase10-review-fixes (F4) : validateBrief refuse dans un champ de corps une ligne exactement égale à « ## Actions à suivre » (raison reserved_heading, erreur de champ) : aucune forme canonique v1 ne peut égaler une v4 ; formes canoniques inchangées, hachages et ids existants intacts.
- [Phase 10]: Phase 10 déployée (commit c5b4cfa, version 5fbcdab4) : migration distante 0017 appliquée sur une base sans demande retenue ni message (bookmark time-travel 00000095-00000000-00005136-04c0d168a9e61ed376c1abc951237eec pris avant) ; versions, listes, actions, lecture unique, modèles et composeur web en production ; SMOKE PUBLIC OK. — Vérification human_needed 5/5 ; revue de sécurité indépendante : 1 MEDIUM et 2 LOW corrigés avant déploiement, contre-vérification sans nouveau défaut.
- [Phase 11]: Recherche MULTI-01 faite (`phases/11-autres-ia/MULTI-RESEARCH.md`, sources officielles du 2026-12-03) : surfaces retenues ChatGPT (Business, Enterprise, Edu ; web) et Le Chat (Mistral Vibe Work) ; non retenues Copilot (aucun chemin en libre-service : administrateur de locataire ou créateur Copilot Studio, licences) et Gemini (applications personnalisées réservées aux États-Unis et à l'anglais ; Enterprise = client statique par administrateur). ChatGPT Pro exclu (connecteurs en lecture seule ; open_message est une écriture), Plus non documenté. — Options recommandées retenues (consigne « finis tout »).
- [Phase 11]: Planifiée en 7 plans séquentiels : conformité Claude (oauth-conformance.test.ts) et goldens d'outils octet pour octet inchangés ; aucune liste blanche d'URI de redirection à étendre (CIMD/DCR déclarent les leurs), wrangler.jsonc inchangé, aucune migration ; type d'assistant déduit de l'hôte de redirection vérifié (jamais du nom déclaré), simple libellé jamais lu par la politique ; portée par défaut mcp:tools pour une demande sans portée ; « Claudes connectés » devient « Assistants connectés » ; guides /assistants/chatgpt et /assistants/le-chat ; garde de sortie et confirmation web inchangées quel que soit l'assistant.
- [Phase 11]: [11-01] assistantOf: loopback first, then exact claude.ai or claude.com, exact chatgpt.com, mistral.ai or *.mistral.ai, else other; the stored kind never says legacy
- [Phase 11]: [11-01] Today a token with an empty scope is served in full at /mcp (observed, pinned): 11-02 must edit that pin and decide on refusing empty-scope tokens
- [Phase 11]: 11-02: scope-less requests get mcp:tools (listed on the page); /mcp keeps serving old empty-scope tokens; grant props always carry the assistant kind, metadata omits it for claude (tracer pins metadata keys), absent reads as claude
- [Phase 11]: 11-03: RequestMeta.assistant is optional (absent = legacy = Claude words); /mcp fills it from props and buildMcpServer normalises it; the read-once size rule takes the kind with a legacy default so the web composer keeps its Claude words
- [Phase 11]: 11-04: hosted grant without stored kind reads as claude, local without kind keeps the legacy line; unverified-name line added for other rows; ConnectedClaude type name kept
- [Phase 11]: 11-05: D176 section sits between the organisation disclosure and « Être prévenu » (B2); guide step labels are the contract sentences with [À CONFIRMER] on unverified labels; D177 words live once in assistants.tsx
- [Phase 11]: 11-06: no production change; chatgpt and lechat replay the whole corpus, other a deterministic subset (every 4th, markdown-exfil, worm, acceptance-tool entries); policy-blind source proof and Origin pinned for every kind
- [Phase 11]: /mcp allows exactly https://claude.ai, https://claude.com, https://chatgpt.com and https://chat.mistral.ai as extra browser Origins (exact strings, nothing broader); every other Origin keeps the 403. /mcp is bearer-token only (no cookies), so an Origin check adds no CSRF protection there, while a wrong 403 would silently cut a supported assistant; web pages same-origin POST checks untouched; owner check row in WINDOWS.md
- [Phase 11]: 11-07: G12 vocabulary sentence stays on the hub and guides, not repeated on /securite (D178 gives four paragraphs and the link)
- [Phase 11]: Quick p11r F1: le type d'assistant vient de l'URI de redirection complète — Claude = exactement https://claude.ai/api/mcp/auth_callback ou https://claude.com/api/mcp/auth_callback ; ChatGPT = exactement https://chatgpt.com/connector_platform_oauth_redirect ou ^https://chatgpt\.com/connector/oauth/[A-Za-z0-9_-]+$ ; loopback = local ; le reste = other (rappel d'action GPT compris). Mention « Nom déclaré par l'application, non vérifié » sur chaque ligne DCR quel que soit le type.
- [Phase 11]: Quick p11r F2: Le Chat seulement pour l'hôte exact chat.mistral.ai (tout chemin https, sans identifiants, port ni fragment) ; la règle de suffixe *.mistral.ai est retirée ; chemin réel = vérification du propriétaire G29.
- [Phase 11]: Quick p11r F3: tout accès stocke désormais assistant dans ses métadonnées, Claude compris (tracer.flow.test.ts admet la clé). Accès hébergé sans type : Claude seulement si le domaine stocké est exactement claude.ai ou claude.com, sinon « Accès antérieur, destination non vérifiée » ; les mots vus par le modèle restent ceux de Claude.
- [Phase 11]: Quick p11r F4: le rafraîchissement lit authorizedAt avec un schéma tolérant (GrantAgeSchema) ; révocation seulement sur preuve d'âge ; props illisibles = 503 temporarily_unavailable sans révocation (issue refused_unreadable_props). Ne jamais revenir sous 994be2d (WINDOWS #124).
- [Phase quick]: Quick no-transform : toute réponse text/html des deux hôtes (app et apex) porte no-transform dans Cache-Control (« no-store, no-transform », « no-cache, no-transform »), ajouté une seule fois à la sortie du Worker (src/no-transform.ts, appelé par src/index.ts) pour empêcher le bord Cloudflare d'injecter la balise Web Analytics tierce (rum=off, source non identifiée). L'orchestrateur a aussi désactivé le réglage email_obfuscation de la zone (il réécrirait les adresses e-mail en un script bloqué). JSON, assets, MCP, OAuth, .zip et .md inchangés. Le smoke public exige no-transform sur une page app et sur l'apex.
- [Phase quick]: Correctif no-transform déployé en production (version d96cff16, commit 02e5205, sans migration) : balise Cloudflare Insights absente des pages app et apex, smoke public OK.

### Pending Todos

None yet.

### Blockers/Concerns

- [Carried from v1.0]: Réponse écrite d'Anthropic sur les clauses 1.G, 2.F (skills) et 4.C à obtenir avant la phase 18 (annuaire) ; rien des phases 8 à 17 ne doit en dépendre.
- [Carried from v1.0 — known gap PLAT-01]: Mesures sur vrais comptes (surfaces, 24 h, étapes d'installation, juridiction dans le tableau de bord) en attente du porteur : voir `milestones/v1.0-phases/01-spike-de-plateforme-et-choix-fondateurs/SPIKE-LOG.md` et WINDOWS.md. Non bloquant pour la phase 8.
- [Carried from v1.0]: passer SPIKE_TOOLS à off et redéployer après les mesures du porteur, puis vérifier que tools/list ne contient ni markdown_image_probe ni measure_text.
- [Carried from v1.0]: 49 entrées ouvertes dans WINDOWS.md (contrôles porteur et décisions de détail visuel) ; les chemins `.planning/phases/...` qu'elles citent sont sous `.planning/milestones/v1.0-phases/`.

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| quick_tasks | ouvrir-dans-claude | unknown (livré, SUMMARY sans statut) | 2026-12-02 | v1.0 |
| verification_gaps | 06/06-VERIFICATION.md | human_needed | 2026-12-02 | v1.0 |
| verification_gaps | 07/07-VERIFICATION.md | human_needed | 2026-12-02 | v1.0 |
| known_gap | PLAT-01 mesures sur vrais comptes (porteur, WINDOWS.md) | pending owner | 2026-12-02 | v1.0 |

### Quick Tasks Completed

| # | Description | Date | Commit | Directory |
|---|-------------|------|--------|-----------|
| 2026-12-02-reply-always-held | M1 : toute réponse reply_to_message retenue pour confirmation web (politique holdPolicy au niveau egress) + worker-src 'none' dans CSP_COPY | 2026-12-02 | 9e04689 | [2026-12-02-reply-always-held](./quick/2026-12-02-reply-always-held/) |
| 2026-12-02-skill-bang-fence | HIGH : commande_au_chargement refusée n'importe où sur la ligne (```!, !`, fence + espaces Unicode + !, forme NFKC), scanSkill la signale, installSkill revalide (422, rien d'écrit) ; LOW : /securite exact sur la durée d'une demande retenue ; passe 2 : jeton de substitution à côté de `, ~ ou ! refusé ; passe 3 : règle substitution, aucun jeton ($ARGUMENTS, $N, ${) dans une skill partagée | 2026-12-02 | c7bc25e | [2026-12-02-skill-bang-fence](./quick/2026-12-02-skill-bang-fence/) |
| 2026-12-03-phase10-review-fixes | Revue sécurité phase 10 : MEDIUM version rappelable seulement « delivered » ; LOW retrait du partage d'avancement toujours possible + effacement du consentement à la fermeture (rappel, version acceptée, purge) ; LOW lecture unique web construite avant l'effacement ; mineur ligne « ## Actions à suivre » refusée dans un champ (reserved_heading) | 2026-12-03 | d920e03 | [2026-12-03-phase10-review-fixes](./quick/2026-12-03-phase10-review-fixes/) |

## Session Continuity

Last session: 2026-12-03T07:21:50.312Z
Stopped at: Completed 11-07-PLAN.md
Resume file: None

## Operator Next Steps

- Execute phase 10 with /gsd-execute-phase 10 (12 plans, strictly sequential waves 1-12, main tree, sonnet executor, TDD; no deploy, no remote command, wrangler.jsonc untouched; anchor 528e646)
- Owner, at the next deploy after phase 10: apply migration 0017 remotely after a time-travel bookmark (pending_send rebuild), then the public smoke
