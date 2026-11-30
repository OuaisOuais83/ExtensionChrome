---
phase: 03-envoi-de-brief-entre-contacts
plan: 09
subsystem: security
tags: [vault, key-rotation, rewrap, cron, scheduled, keyring, no-plaintext, canary, SEC-01]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: Vault envelope encryption with one key per message (03-01), log seam with the vault_rewrap event (03-02), full contact, send, notification and reading journey (03-03 to 03-08)
provides:
  - "rewrapKey: a data key wrapped again under the current master key, bound to the message id and the new key reference, content never decrypted"
  - "rewrapPending(db, ring, limit) and runVaultMaintenance(env): idempotent, resumable rotation job returning { rewrapped, orphaned, remaining }, logged as one vault_rewrap line of counts"
  - "Worker scheduled handler and hourly cron 17 * * * * (phase 5 adds message expiry to the same handler)"
  - "gen-keyring.ts: keyring generator, --rotate and --remove, standard output only"
  - "03-VAULT-RUNBOOK.md: first deployment, rotation, removal rule, compromise and loss, with the honest limit"
  - "no-plaintext.test.ts: end-to-end canary over every D1 table (text and BLOB), logs, e-mails and KV, each scan with a positive control"
affects: [03-10, phase-4-reading, phase-5-expiry, deploy-01-07]

actuals:
  tokens: 13600
  tasks: 2
  commits: 3
plan_head_before: 1fc24c9b71a427f391f6ea90615bc9fe1c19ca33
plan_head_after: bec7be31bf8244c85c80db6edf788439658c3a47
commits: 3

tech-stack:
  added: []
  patterns:
    - "Rewrap batch: INSERT OR IGNORE of the new wrap guarded by EXISTS (message), then DELETE of the old wrap only if the new one exists: a message never loses its last wrap, whatever fails"
    - "Orphans (wraps under a kid absent from the ring) are excluded from the selection and counted separately, so they cannot starve rotatable wraps"
    - "Run-time table enumeration (sqlite_master + PRAGMA table_info) for the no-plaintext scan: tables added later are covered without an edit"
    - "Node scripts read a piped stdin as a stream (a synchronous read of an empty pipe fails with EAGAIN)"

key-files:
  created:
    - apps/server/src/vault/rewrap.ts
    - apps/server/scripts/gen-keyring.ts
    - apps/server/test/vault.test.ts
    - apps/server/test/no-plaintext.test.ts
    - .planning/phases/03-envoi-de-brief-entre-contacts/03-VAULT-RUNBOOK.md
  modified:
    - apps/server/src/vault/vault.ts
    - apps/server/src/index.ts
    - apps/server/wrangler.jsonc
    - .planning/phases/03-envoi-de-brief-entre-contacts/03-USER-SETUP.md

key-decisions:
  - "A failing D1 batch stops the run (the store is failing, the next hourly run resumes); a wrap that does not open is skipped and stays in remaining; neither is ever half written"
  - "Orphans are selected out by key_ref IN (known kids) and counted by key_ref NOT IN (all kids), so a pile of orphans cannot block rotation"
  - "A broken keyring or unavailable database ends the job as a vault_rewrap line with rewrapped 0 and no other count: no echo of the secret, and the missing remaining is the signal"
  - "The remote verifications (A8 triggers, remote migrations, production secret) are deploy-time checks recorded in 03-USER-SETUP.md and the broken-windows ledger, not done here: nothing is deployed in this session"

patterns-established:
  - "Secrets leave scripts on standard output only; the runbook names the pipe, never a file"
  - "Every negative scan in a security test is paired with a positive control that proves the scan can see"

requirements-completed: [SEC-01]

coverage:
  - id: D1
    description: "Several wraps per message and key rotation: after adding a key and making it current every message opens; the hourly job rewraps in resumable batches without touching a ciphertext; once no wrap uses the old key it can be removed and every message still opens"
    requirement: SEC-01
    verification:
      - kind: integration
        ref: "apps/server/test/vault.test.ts#rotates in resumable batches, never touching a ciphertext, and the old key can then go"
        status: pass
      - kind: unit
        ref: "apps/server/test/vault.test.ts#wraps the data key again under the current key, bound to the id and the new key"
        status: pass
      - kind: integration
        ref: "apps/server/test/vault.test.ts#runs from the scheduled handler and logs integer counts only"
        status: pass
    human_judgment: false
  - id: D2
    description: "A key removed too early is detectable: its messages fail closed (vault_no_usable_wrap), the job counts them as orphaned and changes nothing; a failing batch never leaves a message without a wrap"
    requirement: SEC-01
    verification:
      - kind: integration
        ref: "apps/server/test/vault.test.ts#counts the wraps of a removed key as orphaned, changes nothing and fails closed"
        status: pass
      - kind: integration
        ref: "apps/server/test/vault.test.ts#is resumable: a failing batch leaves the old wrap readable and the next run finishes"
        status: pass
      - kind: integration
        ref: "apps/server/test/vault.test.ts#does not let orphans starve the wraps it can rotate"
        status: pass
    human_judgment: false
  - id: D3
    description: "The owner can generate and rotate the keyring from standard output only, with a runbook for backup, rotation, removal and loss"
    requirement: SEC-01
    verification:
      - kind: other
        ref: "node apps/server/scripts/gen-keyring.ts | node apps/server/scripts/gen-keyring.ts --rotate | (validator) prints KEYRING OK"
        status: pass
    human_judgment: true
    rationale: "The runbook is prose for the owner; only a person following it at the first deployment can judge it is clear enough"
  - id: D4
    description: "A canary in every field of a brief that goes through the whole journey appears in no D1 table (text columns and BLOBs), no log line, no e-mail and no KV record, while it appears on the recipient's reading page and in the download; the raw invitation token exists only in the link shown once"
    requirement: SEC-01
    verification:
      - kind: e2e
        ref: "apps/server/test/no-plaintext.test.ts#finds neither the canary nor the raw invitation token in any table or BLOB"
        status: pass
      - kind: e2e
        ref: "apps/server/test/no-plaintext.test.ts#has no log line with the canary, the token, the display ticket, an identifier, an address or a name"
        status: pass
      - kind: e2e
        ref: "apps/server/test/no-plaintext.test.ts#has no e-mail with the canary or a display name, while the recipient's arrival e-mail exists"
        status: pass
      - kind: e2e
        ref: "apps/server/test/no-plaintext.test.ts#has no KV key or value with the canary, an address or a display name"
        status: pass
      - kind: e2e
        ref: "apps/server/test/no-plaintext.test.ts#shows the canary on the recipient's reading page and in the download (positive control)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Production behaviour: D1 accepts the ledger triggers of migration 0006 (A8), remote migrations apply, the hourly trigger exists, VAULT_KEYRING is set"
    verification: []
    human_judgment: true
    rationale: "Remote-only: nothing is deployed in this session (no Cloudflare credentials); recorded as deploy-time checks in 03-USER-SETUP.md"

duration: 9min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 09: Vault key rotation and the no-plaintext proof Summary

**The Vault master key now rotates without touching any ciphertext (rewrap of each data key by an idempotent hourly job, a generator that prints to standard output only, and a runbook), and a canary sent through the whole journey is proven absent from every D1 table and BLOB, every log line, every e-mail and KV, while present on the recipient's page.**

## Performance

- **Duration:** ~9 min
- **Started:** 2026-11-30T17:06:20Z
- **Completed:** 2026-11-30T17:15:00Z
- **Tasks:** 2 (task 1 in RED then GREEN, task 2 test-only)
- **Files modified:** 9 (5 created, 4 modified)

## Accomplishments

- `rewrapKey` unwraps a data key with the key its wrap names and wraps it again under the current key, with AAD binding the message id and the new key reference: the new wrap opens only for its own message and cannot be relabelled as the old key. The content is never decrypted; a wrap whose key is gone throws `vault_no_usable_wrap`.
- `rewrapPending` selects wraps by `key_ref IN (known kids except current)` (index kind, key_ref), so orphans never starve rotatable wraps; each message is one D1 batch (INSERT OR IGNORE of the new wrap guarded by the message existing, then DELETE of the old wrap only if the new one exists). Result `{ rewrapped, orphaned, remaining }`; the three-message scenario gives (2,0,1), (1,0,0), (0,0,0), every ciphertext byte-identical, and ring `{k2}` alone then opens everything. With only `k2` before any rewrap, open fails closed and the job reports (0,3,3) and changes nothing. A batch failing on the second message leaves the first rewrapped and the rest readable; the next run finishes.
- `runVaultMaintenance` logs one `vault_rewrap` line of integer counts (no `msg_`), never throws; the Worker gets a `scheduled` handler and `triggers.crons ["17 * * * *"]`.
- `gen-keyring.ts` (no argument, `--rotate`, `--remove <kid>`): standard output only, validates the keyring, refuses to remove the current kid, answers « Trousseau invalide. » without echoing input.
- `03-VAULT-RUNBOOK.md`: the honest limit (server holds the key, not end-to-end), first deployment, rotation with the `GROUP BY key_ref` check, the rule never to remove a key while its count is above zero, compromise, loss.
- `no-plaintext.test.ts`: real routes and tools only (sign-in, invitation link read once, acceptance, confirmation, `send_message`, e-mail, decision, reading, download). Tables enumerated from `sqlite_master` at run time; BLOB columns searched with `instr(column, CAST(needle AS BLOB))`; positive controls for page, download, a clear scratch table (text and BLOB), a KV scratch key, and the presence of `http_request`, `mcp_request` and `notification` log events. The scan found nothing on the first run: the product already held the property.
- Suite 689 passing (673 before), typecheck, Biome and the local smoke (SMOKE OK then SMOKE PUBLIC OK) clean.

## Task Commits

1. **Task 1 RED: rotation, rewrap job, failure injection, scheduled handler tests** - `0433acf` (test)
2. **Task 1 GREEN: rewrapKey, rewrap job, scheduled handler and cron, generator, runbook** - `63345ec` (feat)
3. **Task 2: end-to-end no-plaintext canary** - `bec7be3` (test)

**Plan metadata:** committed after this summary (docs: complete plan).

## Files Created/Modified

- `apps/server/src/vault/vault.ts` - `rewrapKey`
- `apps/server/src/vault/rewrap.ts` - `rewrapPending`, `runVaultMaintenance`
- `apps/server/src/index.ts` - `scheduled` handler (guard import still first)
- `apps/server/wrangler.jsonc` - `triggers.crons`
- `apps/server/scripts/gen-keyring.ts` - generator and rotation helper
- `apps/server/test/vault.test.ts` - 8 tests
- `apps/server/test/no-plaintext.test.ts` - 8 tests
- `.planning/phases/03-envoi-de-brief-entre-contacts/03-VAULT-RUNBOOK.md` - owner procedures
- `.planning/phases/03-envoi-de-brief-entre-contacts/03-USER-SETUP.md` - VAULT_KEYRING, remote migrations, trigger, A8 check

## Decisions Made

- A failing D1 batch stops the run and the next hourly run resumes; an unreadable wrap is skipped and stays counted in `remaining`. The residual limit: 200 permanently unreadable wraps would fill a run; unrealistic, and visible as a non-zero `remaining`.
- A broken keyring ends as `vault_rewrap` with `rewrapped: 0` and no `remaining`: nothing of the secret is echoed and the missing field is the signal in `wrangler tail`.
- The no-plaintext log check also forbids both e-mail addresses, both display names and the message id (the plan listed canary, token, ticket and `msg_`): stricter, same spirit, and it passes.

## Deviations from Plan

None - plan executed exactly as written. Two details that are not deviations: the confirmation POST answers 303 (not 302), which the test asserts; and Task 2 produced no product change (the property already held), so it is a single test-only commit without a RED phase.

## Issues Encountered

- The first generator draft read standard input synchronously and failed with « Trousseau invalide. » when piped from another process still starting (EAGAIN on an empty pipe). Fixed by reading stdin as a stream; the documented pipe `gen | gen --rotate` now works every time (6 of 6 runs).

## Known Stubs

None.

## Threat Flags

None: the new surface (scheduled handler, key_ref rewrite) is the plan's own (T-03-52 to T-03-57, all mitigated and tested; T-03-54 by the orphan count and fail-closed open, T-03-55 by the failure-injection test, T-03-56 by the canary scan with positive controls, T-03-57 by the generator never writing a file and the runbook).

## User Setup Required

**External services require manual configuration.** See [03-USER-SETUP.md](./03-USER-SETUP.md) for:
- `VAULT_KEYRING`: generated at deployment (plan 01-07) and backed up (procedure in `03-VAULT-RUNBOOK.md`)
- Remote migrations 0004 to 0006 and the hourly trigger

**Deploy-time checks (remote only, not run: nothing is deployed in this session):**
- A8: the production D1 accepts the two triggers of migration 0006 (query in `03-USER-SETUP.md`); if refused, delete `0006_credit_ledger_guard.sql` (recorded in `.planning/WINDOWS.md` as an unrun verification)
- After deployment, the hourly `vault_rewrap` line shows `remaining` and `orphaned` at 0

## Next Phase Readiness

- 03-10 can word the public promise as encryption at rest with a key per message, not end-to-end, matching the runbook.
- Phase 5 adds message expiry to the same `scheduled` handler.
- Plan 01-07 (deploy) must generate and back up `VAULT_KEYRING` before the first send (the send fails closed without it).

## Self-Check: PASSED

- Files verified present: `rewrap.ts`, `gen-keyring.ts`, `vault.test.ts`, `no-plaintext.test.ts`, `03-VAULT-RUNBOOK.md`.
- Commits `0433acf`, `63345ec`, `bec7be3` verified ancestors of HEAD.
- Acceptance criteria re-run: rewrapKey 1, rewrapPending 1, crons 1, scheduled at least 1, writeFile 0, GROUP BY key_ref in the runbook 1, sqlite_master, instr( and OAUTH_KV present in the no-plaintext test.
- Verification: vault, send-tracer, no-plaintext and log-guard suites green; generator round trip prints KEYRING OK; full suite 689 passed, typecheck and Biome clean; smoke-local SMOKE OK then SMOKE PUBLIC OK.

---
*Phase: 03-envoi-de-brief-entre-contacts*
*Completed: 2026-11-30*
