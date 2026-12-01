---
phase: 06-invitation-par-lien-magique
plan: 11
subsystem: invitations-history-retention
tags: [d1, hono-jsx, list-sent, retention, vault-rewrap, read-time-expiry, gate-9b]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 INVITE_LIMITS, migration 0013 and the invitation_maintenance log schema; 06-08 effectiveInvitationState, senderFacingState, SENDER_WORDS and the share page; 06-10 the sender confirmation and the invitee guide
  - phase: 05-suivi-rappel-et-blocage
    provides: listSent, getSentView, the /envois pages, list_sent text, RETENTION_BATCH and the hourly composition point runEgressMaintenance
  - phase: 03-envoi-de-brief-entre-contacts
    provides: rewrapPending, runVaultMaintenance, rewrapKey and the Vault runbook
provides:
  - Unreleased invitations in the sender's history (/envois rows, /envois/:id variant, list_sent lines) with the D74 words and the hint only
  - maintainInvitations (hourly expiry, erasure, purge and report retention) called last by runEgressMaintenance
  - Vault rewrap of held invitation wraps (rewrapPending covers brief_invitation), with the runbook queries
  - Gate 9b test over every invitation surface before and after the hourly run, and the erasure test of every closing path
affects: [06-12]

actuals:
  tokens: 27600
  tasks: 3
  commits: 5
plan_head_before: d0b4efebbbdd50caef3431aab96160bc010466bb
plan_head_after: cf14e1bc25db38df427dcc7d1869f02252511ded

tech-stack:
  added: []
  patterns:
    - "A list that spans two tables is merged in code from two bounded, ordered queries, never by a compound SELECT (D1 compound limit), and never selects a sealed column"
    - "Retention steps are single bounded statements, each in its own try/catch inside the step function; a failure is reported by a closed enum on the log line, never by a message"
    - "A wrap is replaced by one conditional UPDATE keyed on the old wrap_ref: the row holds a usable wrap at every instant"

key-files:
  created:
    - apps/server/src/core/invite/retention.ts
    - apps/server/test/invite-sent.test.ts
    - apps/server/test/invite-retention.test.ts
    - apps/server/test/invite-expiry.test.ts
  modified:
    - apps/server/src/core/sent.ts
    - apps/server/src/pages/envois.tsx
    - apps/server/src/read/model-text.ts
    - apps/server/src/mcp/tools/list-sent.ts
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/vault/rewrap.ts
    - apps/server/test/helpers/phase6.ts
    - .planning/phases/03-envoi-de-brief-entre-contacts/03-VAULT-RUNBOOK.md
    - .planning/WINDOWS.md

key-decisions:
  - "listSent returns entries (messages and unreleased invitations merged, newest first, one cap of 50 over both kinds) and keeps rows as the message rows among them, so every phase-5 caller and test is unchanged"
  - "The id of an unreleased invitation in /envois is the message id its brief will carry: /envois/<id> is the same address before and after the release, and a confirmed invitation is listed only through its message row"
  - "An expired invitation prints the date its validity ended (expires_at) in list_sent and on the pages, never the time the hourly run aligned it, so the render is identical before and after the run"
  - "rewrapPending now covers both stores and sums their counts into the existing rewrapped, orphaned and remaining fields; runVaultMaintenance is unchanged. The invitation step has a budget of its own and, if it throws, reports remaining >= 1 so the old key stays blocked"
  - "maintainInvitations logs its own invitation_maintenance line (four integer counts) and adds purgeOutcome partial only when a step failed"

patterns-established:
  - "Key rotation covers every place a wrap lives: message_key rows and the wrap of a held invitation brief; the runbook lists one query per place"

requirements-completed: []  # INV-01 and INV-03 are also declared by 06-12, which has no SUMMARY yet (shared-ID gate, #2388)

coverage:
  - id: D1
    description: "/envois lists every unreleased invitation with the masked hint as title and the D74 word (inert and silenced as « En attente », a report as « Refusée »), newest first, the released brief as a normal message to the verified address, one cap of 50 over both kinds; no sealed byte is read and nothing is written"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#lists every unreleased invitation with the hint as title and the word of its state, newest first"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#lists the released brief as a normal sent message to the verified address"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#shows the fifty most recent, messages and invitations together, and says there are more"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#writes nothing"
        status: pass
    human_judgment: false
  - id: D2
    description: "/envois/:id of an unreleased invitation says the brief is retained and points to the share page instead of a recall; closed states show « Effacé »; an expired invitation renders the expired page the second it runs out; a stranger gets the uniform 404; the recall page and POST of an invitation change nothing"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#says the brief is retained and points to the invitation instead of offering a recall"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#shows the closed states without the retained-brief line and with « Effacé »"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#renders the expired page, identical to the stored one, the second the time runs out"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#answers the uniform 404 to a stranger, for the invitation and for an unknown id alike"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#never offers the recall of an invitation: the recall page and the recall POST change nothing"
        status: pass
    human_judgment: false
  - id: D3
    description: "list_sent prints one line per unreleased invitation with the exact UI-SPEC phrase of its state, the hint only, no link, no code, no address and no second URL; a report reads as a refusal; the released brief is a phase-5 line; every line passes the server-text gate"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#prints one line per unreleased invitation with the exact phrase of its state"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#carries no link, no code, no address and no token for an invitation, and passes the server-text gate"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-sent.test.ts#renders a report and a refusal alike, and an expired row alike before and after the hourly run"
        status: pass
    human_judgment: false
  - id: D4
    description: "The hourly run expires and erases pending and claimed invitations past their validity, erases leftover bytes of closed rows, deletes rows 7 days after expiry in any state and reports after 90 days, keeps the suppression list, handles at most one batch per statement per run, logs integer counts only, and a failing invitation step stops neither the phase-5 steps nor the Vault maintenance"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-retention.test.ts#expires and erases what ran out, erases leftover bytes of closed rows, purges and keeps the suppression list"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-retention.test.ts#handles at most one batch per statement and run, and the next run continues"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-retention.test.ts#does not stop the phase-5 steps nor the Vault maintenance when an invitation statement fails"
        status: pass
    human_judgment: false
  - id: D5
    description: "A master-key rotation rewraps the wrap of every held invitation brief, skips erased rows and unknown keys without deleting them, never leaves a row without a usable wrap (a failing update keeps the old wrap readable), and the released message opens with the new key alone"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-retention.test.ts#rewraps the wrap of every held brief, skips erased rows and unknown keys, and the released message stays readable under the new key alone"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-retention.test.ts#never leaves a row without a wrap: a failing update keeps the old wrap readable and the next run finishes"
        status: pass
    human_judgment: false
  - id: D6
    description: "Gate 9b: with a fake clock at expires_at and before the hourly run, P42, P43, P44, /contacts, /envois, /envois/:id, list_sent, every /i/:token GET and POST, P39 and P36 say the invitation is over, show no link, code, share or action and write nothing (no code is sent); after the run every render is byte-identical; send_message to the same address creates a new invitation; pages left open land on the neutral or expired page"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#tells the truth on every surface once expires_at has passed, before the hourly run, and writes nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#creates a new invitation for the same address, and ends the old one in the same batch"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#lands the invitee on the neutral page and the sender on the expired share page, writing nothing"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#leads « Lire le message ici » to the phase-5 expired page"
        status: pass
    human_judgment: false
  - id: D7
    description: "Retire, sender refusal, invitee refusal, report and hourly expiry each leave ciphertext, wrap and wrap_ref NULL, no message row and no message_key row for the message id, and no copy of the sealed bytes or of the brief text in any column of any table (positive control before the closing path)"
    requirement: INV-03
    verification:
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#erases the brief when the sender retires the invitation"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#erases the brief when the sender refuses the request"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#erases the brief when the invited person refuses"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#erases the brief when the invited person reports it"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-expiry.test.ts#erases the brief when the hourly run expires the invitation"
        status: pass
    human_judgment: false
  - id: D8
    description: "Wording of the invitation detail page of /envois/:id (captions, heading and dated fact terms) is mine where the UI-SPEC gives only the retained-brief line and the button; the /envois legend has no line for the invitation words"
    requirement: INV-01
    human_judgment: true
    rationale: "Copy not covered by the UI-SPEC; recorded in WINDOWS.md for the copy owner"

duration: 31 min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 11: Invitations in the sender's history, hourly maintenance and Vault rewrap Summary

**Unreleased invitations appear in /envois, /envois/:id and list_sent with the honest D74 words and the hint only; an hourly job expires, erases and purges them (rows at 21 days, reports at 90); the Vault rotation rewraps held invitation briefs so no key removal can strand one; and a fake-clock gate proves every surface tells the truth at the second an invitation runs out, before and after the hourly run.**

## Performance

- **Duration:** 31 min
- **Completed:** 2026-12-01T23:08Z
- **Tasks:** 3
- **Files modified:** 13 (4 created, 9 modified)

## Accomplishments

- `listSent` runs two bounded, ordered queries (messages, and invitations whose state is not `confirmed`, never reading a sealed column) and merges them in code into `entries`, newest first, one cap of 50 over both kinds; `getSentInvitation` answers `/envois/<message id>` for a brief not yet released (the sender is in the WHERE, so a stranger and an unknown id are the same null). The state goes through `senderFacingState`, so an inert row and a silenced claim read as pending, a report as a refusal, and read-time expiry applies on every surface.
- `/envois` rows carry the hint as title and the D74 Tag; `/envois/:id` of an unreleased invitation shows the identity card with the hint, the state and its dated facts, the line « Ce brief est retenu dans une invitation : il n'est remis qu'après votre confirmation du contact. » and a « Voir l'invitation » button to `/partager/<id>`; closed states show « Texte » = « Effacé ». The recall page and POST of an invitation redirect to its detail page and write nothing.
- `list_sent` prints « {rang}. Identifiant : {id}. À : adresse invitée {indice} (pas encore un contact). Envoyé le … État : … » with the exact phrase per state (an expired invitation prints `expires_at`), the hint validated by a strict pattern before it is printed, no link, no code, no invitation id; the header counts messages plus unreleased invitations; the tool surface golden is unchanged.
- `maintainInvitations` (4 bounded statements, each in its own try/catch): expire pending and claimed rows past `expires_at` with `ciphertext`, `wrap`, `wrap_ref` NULL and `erased_at` set; erase leftover bytes of closed rows; delete rows `purgeGraceMs` after `expires_at` in any state; delete reports older than `reportRetentionMs`; the suppression list is never touched. It logs one `invitation_maintenance` line of four integers (plus `purgeOutcome: "partial"` only when a step failed) and is called last by `runEgressMaintenance` in its own try/catch.
- Key rotation (orchestrator carry-over): `rewrapPending` now also walks `brief_invitation` rows that still hold a wrap under a stale key the ring knows, rewraps with the invitation's `message_id` as AAD (the id the release batch uses) and replaces the wrap with one `UPDATE ... WHERE id AND wrap_ref = old AND wrap IS NOT NULL`. Erased rows (wrap NULL) are skipped, unknown-key rows are counted as orphaned and never deleted, and counts are summed into the existing `vault_rewrap` fields. Tested end to end: a claimed invitation sealed under `t1`, a rotation to `t2`, the sender's confirmation, then `readAccepted` with a ring holding `t2` alone opens the message and a ring holding `t1` alone does not.
- Runbook: the step-4 text and the golden rule count invitation wraps (one query on `brief_invitation`) and the phase-4 held sends.
- Gate 9b (`invite-expiry.test.ts`): live positive control, then the clock set at `expires_at` with stored `pending` and `claimed`, 40-odd probes over P42, P43, P44, `/contacts`, `/envois`, `/envois/:id`, `list_sent`, every `/i/:token` GET and POST (landing with and without a session, code, accepter, refuser, signaler), P39 and P36, every table byte-identical around them, no code sent; then the hourly run and the same probes: every answer identical. Plus the new invitation after expiry, the pages left open, the released-then-expired message, and the five closing paths scanned for the sealed bytes and the plain canary in every column of every table.

## Task Commits

1. **Task 1 RED: invitations in /envois, /envois/:id and list_sent** - `3c8d936` (test)
2. **Task 1 GREEN** - `50a511e` (feat)
3. **Task 2 RED: invitation maintenance and Vault rewrap of held briefs** - `a06ae64` (test)
4. **Task 2 GREEN** - `dd6d8c0` (feat)
5. **Task 3: gate 9b and erasure of every closing path** - `cf14e1b` (test)

**Plan metadata:** recorded by the `docs(06-11)` commit that adds this file.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] The rewrap of a failing invitation step must keep the old key blocked**
- **Found during:** Task 2
- **Issue:** the plan says the invitation step must not stop the Vault maintenance; a thrown error would also have hidden the already-completed message wraps from the `vault_rewrap` line, and a silent zero would tell the owner the old key could go.
- **Fix:** `rewrapPending` catches the invitation step and reports `remaining: 1` for it, so `remaining` is never zero while wraps could not be looked at.
- **Files modified:** `apps/server/src/vault/rewrap.ts`
- **Verification:** `invite-retention.test.ts#does not stop the phase-5 steps nor the Vault maintenance when an invitation statement fails`
- **Commit:** `dd6d8c0`

**2. [Rule 2 - Missing critical] A failed maintenance step must be visible**
- **Found during:** Task 2
- **Issue:** « counts only » would log four zeros for an hour in which every statement failed, indistinguishable from an idle hour.
- **Fix:** `invitation_maintenance` carries the existing closed enum `purgeOutcome: "partial"` when a step failed (absent otherwise, so a normal line is the four integers). No message, id or error text is logged.
- **Files modified:** `apps/server/src/core/invite/retention.ts`
- **Commit:** `dd6d8c0`

**3. [Rule 2 - Missing critical] The runbook golden rule missed the phase-4 held sends**
- **Found during:** Task 2
- **Issue:** `pending_send` also keeps a wrap (`wrap_ref`, `wrap`) and no job rewraps it; the rule « never remove a key that still wraps something » was therefore incomplete.
- **Fix:** the runbook adds the `pending_send` query and says these wraps are erased within an hour and a half, so the query must be empty before a key is removed. No code change: held sends live 30 minutes by design.
- **Files modified:** `.planning/phases/03-envoi-de-brief-entre-contacts/03-VAULT-RUNBOOK.md`
- **Commit:** `dd6d8c0`

**4. [Rule 2 - Missing critical] `list_sent` total and the recall URLs for invitations**
- **Found during:** Task 1
- **Issue:** the header `Messages envoyés : N` counted messages only, so it could be smaller than the number of lines; `/envois/<invitation>/rappeler` would have answered a misleading « message introuvable » or a failed-recall flash.
- **Fix:** the total adds the unreleased invitations; the recall GET and POST of an invitation redirect to its detail page with no flash and no write.
- **Files modified:** `apps/server/src/mcp/tools/list-sent.ts`, `apps/server/src/pages/envois.tsx`
- **Commit:** `50a511e`

### Notes (no code deviation)

- **Merge in code instead of UNION ALL.** The plan says « UNION ALL ordered by created_at »; two ordered queries merged in code give the same result and keep `SentRow` and every phase-5 caller unchanged.
- **Task 3 needed no product fix.** Every surface of gate 9b already told the truth (06-03 to 06-10 built the read-time rule everywhere), so the new test passed on its first run and has no RED commit; its positive control (live pages before the clock moves) shows it is not vacuous. `scanAllTables` of the phase-6 test helper now also accepts raw byte needles, so the erasure test searches for the sealed ciphertext and wrap themselves, not only for plaintext that would never appear in an encrypted column.
- **Typecheck at the RED commits.** Both RED commits are green under `tsc --noEmit` (the tests use existing exports only); every commit of the plan leaves typecheck green.
- **Copy not in the UI-SPEC.** The invitation detail page uses captions, a heading and dated fact terms that the UI-SPEC does not give; the `/envois` legend has no line for the invitation words. Recorded in WINDOWS.md (entry 26, kind deviation).
- **Acceptance criteria.** `brief_invitation` in `sent.ts` (1), `adresse invitée` in `model-text.ts` (1), `SELECT … ciphertext` in `sent.ts` (0), `maintainInvitations` exported once and called from `egress.ts`, `brief_invitation` in `rewrap.ts` and in the runbook, `setSystemTime` and `/partager/` in `invite-expiry.test.ts`: all as required.

**Total deviations:** 4 auto-fixed (4 Rule 2). **Impact on plan:** none on scope; each makes a plan requirement true in a failure case.

## Issues Encountered

None. `pnpm -r run test` (2266 vitest, 43 node tests), `pnpm -r run typecheck`, `pnpm exec biome check .` and `smoke-local.sh` (SMOKE OK, SMOKE PUBLIC OK) are green at HEAD. Production configuration is untouched (`INVITATIONS_ENABLED "false"`, empty `LEGAL_*`); nothing was deployed and no remote command was run.

## Known Stubs

None.

## Threat Flags

None: no new endpoint, route or table; the work reads and erases existing rows and adds log fields already in the strict schema.

## Next Phase Readiness

Ready for 06-12 (phase verification and the owner's end-of-phase checks). `INV-01` and `INV-03` stay open in REQUIREMENTS.md until 06-12 has its SUMMARY.

## Self-Check: PASSED

- Created files present: `apps/server/src/core/invite/retention.ts`, `apps/server/test/invite-sent.test.ts`, `apps/server/test/invite-retention.test.ts`, `apps/server/test/invite-expiry.test.ts`.
- Commits present on the branch: `3c8d936`, `50a511e`, `a06ae64`, `dd6d8c0`, `cf14e1b`.
