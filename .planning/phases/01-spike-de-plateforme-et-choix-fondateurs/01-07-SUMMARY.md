---
phase: 01-spike-de-plateforme-et-choix-fondateurs
plan: 07
subsystem: deployment
tags: [cloudflare-workers, d1, eu-jurisdiction, custom-domain, resend, smoke-test, founding-decisions]

requires:
  - phase: 01-spike-de-plateforme-et-choix-fondateurs
    provides: "plans 01-06: Worker skeleton, OAuth, spike tools, public smoke mode, /securite page, SPIKE-LOG.md and e-mail draft"
provides:
  - "Worker `relay` live on https://app.hopbrief.com (single custom-domain host, no workers.dev twin, logs not persisted)"
  - "EU D1 relay-db with migrations 0001-0007 applied remotely, credit-ledger triggers accepted (A8)"
  - "OAUTH_KV namespace, secrets BETTER_AUTH_SECRET / VAULT_KEYRING / RESEND_API_KEY, hourly cron 17 * * * *"
  - "Founding decisions recorded: name HopBrief, domain hopbrief.com, connector URL https://app.hopbrief.com/mcp, « journaux non persistés » reading validated"
  - "SPIKE-LOG.md header, decision journal, deployment section and pending owner checklist"
affects: [phase-2-verification, phase-3-verification, phase-4-planning, files-milestone]

status: complete
actuals:
  tokens: 21000
  tasks: 3
  commits: 6   # measured by `(01-07)` subject: the branch also carries concurrent phase-4 and phase-6 commits, so rev-list over the whole range (13) is not this plan's count

plan_head_before: 0b35b733e1f668a26a3ce3b77ca949b178f3e42d
plan_head_after: 0a2e7c436581c7055d95bdbc95608cbcfc3ec92d

tech-stack:
  added: []
  patterns:
    - "Static files bundled into the Worker as Data/Text modules (src/static-assets.ts) instead of the Workers Static Assets binding"
    - "wrangler.jsonc `dev` block pins local origin so a production custom-domain route does not rewrite Host/Origin in `wrangler dev`"
    - "Secrets created with `wrangler versions secret put` when the latest Worker version is not deployed yet"

key-files:
  created:
    - apps/server/src/static-assets.ts
    - apps/server/test/static-assets.test.ts
    - .planning/phases/01-spike-de-plateforme-et-choix-fondateurs/01-07-SUMMARY.md
  modified:
    - apps/server/wrangler.jsonc
    - apps/server/worker-configuration.d.ts
    - apps/server/.dev.vars.example
    - apps/server/vitest.config.ts
    - .planning/phases/01-spike-de-plateforme-et-choix-fondateurs/SPIKE-LOG.md
    - .planning/phases/01-spike-de-plateforme-et-choix-fondateurs/ANTHROPIC-EMAIL-DRAFT.md
    - .planning/REQUIREMENTS.md
    - .planning/ROADMAP.md

key-decisions:
  - "Owner 2026-12-01: option app-host, name HopBrief, domain hopbrief.com, connector https://app.hopbrief.com/mcp; « journaux non persistés » validated for the beginning (logs may be enabled later)"
  - "R2 deferred to the files milestone (owner, 2026-12-01): no v1 code uses it; binding removed, rebinding with jurisdiction eu then. All v1 data lives in the EU D1, so PLAT-04 holds"
  - "VAULT_KEYRING has no owner backup copy (owner decision): messages expire after 30 days, so loss only makes in-flight messages unreadable"
  - "Google sign-in skipped: GOOGLE_CLIENT_ID empty, no GOOGLE_CLIENT_SECRET"

requirements-completed: [PLAT-02, PLAT-03, PLAT-04]

coverage:
  - id: D1
    description: "Name, domain and definitive connector URL fixed and recorded, none containing Claude or Anthropic"
    requirement: PLAT-02
    verification:
      - kind: other
        ref: "printf 'HopBrief hopbrief.com' | grep -ciE 'claude|anthropic|claud|klod|clode' -> 0; SPIKE-LOG.md decision journal"
        status: pass
    human_judgment: false
  - id: D2
    description: "Worker answers on https://app.hopbrief.com only; public smoke prints SMOKE PUBLIC OK"
    requirement: PLAT-02
    verification:
      - kind: e2e
        ref: "node apps/server/scripts/smoke.ts --public https://app.hopbrief.com -> SMOKE PUBLIC OK https://app.hopbrief.com (2026-12-01)"
        status: pass
    human_judgment: false
  - id: D3
    description: "/securite on the production domain shows CONFIDENTIALITY_STATEMENT_FR verbatim and never says « bout en bout »"
    requirement: PLAT-03
    verification:
      - kind: e2e
        ref: "fetch https://app.hopbrief.com/securite compared with CONFIDENTIALITY_STATEMENT_FR: true; bout en bout: false"
        status: pass
    human_judgment: false
  - id: D4
    description: "D1 created in the EU jurisdiction with machine proof; migrations applied remotely; ledger triggers accepted; logs not persisted; no personal datum in OAUTH_KV; no R2 in v1"
    requirement: PLAT-04
    verification:
      - kind: other
        ref: "SPIKE-LOG.md « Preuve D1 : jurisdiction=eu — source : API »; d1 migrations list --remote: No migrations to apply; sqlite_master triggers credit_ledger_no_delete, credit_ledger_no_update"
        status: pass
      - kind: integration
        ref: "apps/server/test/tracer.flow.test.ts#keeps every personal datum out of OAUTH_KV"
        status: pass
    human_judgment: true
    rationale: "Dashboard confirmation of the D1 jurisdiction and the owner's pseudonymous-id reading of OAUTH_KV remain end-of-phase owner items"
  - id: D5
    description: "Measurements on real Claude accounts (surfaces, argument fidelity, prefill, images, session, phase-2 checks, 24 h durability) and the e-mail to Anthropic"
    requirement: PLAT-01
    verification: []
    human_judgment: true
    rationale: "Only the owner has the claude.ai accounts and devices; listed as pending in SPIKE-LOG.md, PLAT-01 stays open"
---

# Phase 1 Plan 07: Production deploy Summary

**HopBrief's Worker is live on https://app.hopbrief.com (single custom-domain host, no workers.dev twin) with an EU D1 database, migrations 0001-0007 applied, secrets set, logs not persisted, and the public smoke printing SMOKE PUBLIC OK.**

## Performance

- **Duration:** about 2 h wall clock, including two blockers raised to the coordinator and the deploy done by the orchestrator
- **Started:** 2026-12-01 (session start)
- **Completed:** 2026-12-01
- **Tasks:** 3 of 3 (two checkpoints answered in advance by the owner, one automated deploy)
- **Files:** 12 modified or created across code, config and planning

## Accomplishments

- Task 1 (owner decision, answered 2026-12-01): option app-host, name HopBrief, domain hopbrief.com (Cloudflare Registrar, zone `54eee0226370eccc9c978493493f1822`), connector URL https://app.hopbrief.com/mcp, « journaux non persistés : validé ». Brand guard prints 0. Recorded in SPIKE-LOG.md, STATE.md decisions, PLAT-04 in REQUIREMENTS.md and criterion 5 in ROADMAP.md (both with the validation date 2026-12-01).
- Task 2 (adapted): Cloudflare through the owner's global key injected by the session proxy, no API token anywhere. Resend domain hopbrief.com Verified (eu-west-1), `RESEND_API_KEY` already a Worker secret. Bot Fight Mode read through the API: `fight_mode: False`, AI/content/crawler protections `disabled`, no custom WAF rule, so nothing to change. Google skipped.
- Task 3: D1 `relay-db` created with `--jurisdiction=eu`, proof (a) from the API (`result.jurisdiction = eu`) written to SPIKE-LOG.md before the migrations; KV `OAUTH_KV` created; real ids in `wrangler.jsonc`; migrations 0001-0007 applied remotely; A8 resolved (production D1 accepts the ledger triggers); secrets set with names-only listing; Worker deployed by the orchestrator (version `cc993852-d472-4fc2-8197-1287ed1aebcc`, 3708.53 KiB, startup 350 ms, triggers custom domain plus cron `17 * * * *`); public smoke green; `/securite` carries the statement verbatim.
- SPIKE-LOG.md header, decision journal, deployment section and pending owner checklist written; ANTHROPIC-EMAIL-DRAFT.md names HopBrief and the connector URL.

Order of the evidence: D1 proof source (a, API) recorded before the migration and deploy steps; migration apply, then secrets, then deploy, then smoke.

## Task Commits

1. `3cf578b` chore(01-07): production config on app.hopbrief.com with EU D1 and OAuth KV ids
2. `aee3897` docs(01-07): owner decisions, EU D1 proof, remote migrations and secrets
3. `5558847` chore(01-07): defer the R2 binding to the files milestone (orchestrator)
4. `48f8d75` docs(01-07): R2 deferral and the asset-upload deploy blocker
5. `ef41b99` fix(01-07): serve static assets from the Worker bundle instead of the assets binding (orchestrator)
6. `0a2e7c4` fix(01-07): keep local wrangler dev on its own origin (orchestrator)

## Deviations from Plan

### Owner-resolved and auto-fixed

**1. [Rule 4 - Architectural, owner decision] R2 deferred to the files milestone**
- **Found during:** Task 3, step 3
- **Issue:** R2 is not enabled on the account (API error 10042, dashboard-only, needs a payment method) and no v1 code reads or writes it.
- **Fix:** owner decision 2026-12-01: binding removed from `wrangler.jsonc` and `worker-configuration.d.ts` (`5558847`), rebinding with `jurisdiction: eu` at the files milestone. The owner enabled R2 on the account afterwards anyway: no bucket, no binding, no cost.
- **Effect on gates:** the grep gate expecting two `Preuve (D1|R2)` lines is deliberately not met (one line, D1); the R2 paragraph says « sans objet en v1 ». The `r2 bucket list --jurisdiction=eu | grep -c relay-content` check does not apply. PLAT-04 holds because all v1 data lives in the EU D1.

**2. [Rule 3 - Blocking] Static assets cannot be uploaded from this session**
- **Found during:** Task 3, step 5 (`wrangler deploy`)
- **Issue:** `POST /workers/assets/upload` answered 401. The endpoint needs a JWT in the `Authorization` header, which the session's network proxy does not forward (it forces the global key in `X-Auth-Key`). Diagnosed with curl: a bogus Bearer is treated as absent.
- **Fix:** static files bundled into the Worker as Data/Text modules (`src/static-assets.ts`, rules in `wrangler.jsonc`, `assets` binding removed), commit `ef41b99`, with `static-assets.test.ts`.
- **Verification:** deploy succeeded; smoke steps `securite` (stylesheet fetched) and `installer` pass on production.

**3. [Rule 1 - Bug] Production route broke local and CI smoke**
- **Found during:** orchestrator's smoke run after `3cf578b`
- **Issue:** the custom-domain route made `wrangler dev` rewrite Host and Origin to https://app.hopbrief.com, so every same-origin POST answered 403 locally and in CI. My own `pnpm -r run test` (vitest, loopback bindings) did not exercise `wrangler dev`, so it stayed green.
- **Fix:** `wrangler.jsonc` `dev` block (port 8787, host `localhost:8787`, `upstream_protocol` http), commit `0a2e7c4`; `smoke-local.sh` prints `SMOKE OK` then `SMOKE PUBLIC OK` again.
- **Gate impact:** `grep -cE 'workers\.dev|localhost' apps/server/wrangler.jsonc` is 2 instead of 0, because of the `dev` block (a comment and `"host": "localhost:8787"`). Neither is a deployed value: `PUBLIC_BASE_URL` is `https://app.hopbrief.com`, `workers_dev` is false, the production workers.dev address answers 404.

**4. [Rule 3 - Blocking] `wrangler secret put` refused before the first deploy**
- **Issue:** « the latest version of your Worker isn't currently deployed ».
- **Fix:** `wrangler versions secret put` for `BETTER_AUTH_SECRET` and `VAULT_KEYRING`; the deploy carried the secrets, and `wrangler secret list` shows the three names.

**5. [Rule 2 - Missing] Local dev environment after switching the transport**
- **Issue:** `EMAIL_TRANSPORT` "resend" in `wrangler.jsonc` would have broken local sign-in through the dev mailbox.
- **Fix:** `EMAIL_TRANSPORT=dev-mailbox` and a `.invalid` `EMAIL_FROM` added to `.dev.vars.example` and the ignored local `.dev.vars`.

**Other differences, no impact:**
- Task 2 done differently (global key through the proxy, no `CLOUDFLARE_API_TOKEN`); Bot Fight Mode was already off.
- Public smoke run as `smoke.ts --public https://app.hopbrief.com` (same checks as `--from-config`, which reads the same base) by the executor on 2026-12-01, after the orchestrator's deploy; the container reaches the host, so no owner-side run was needed.
- `VAULT_KEYRING` needs no backup copy by owner decision (runbook section 1 step 1 not followed on purpose).

**Total deviations:** 5 (1 owner decision, 2 blocking fixes, 1 bug, 1 missing piece). **Impact:** the deployed result matches the plan's intent, with R2 absent by decision and static files served from the Worker bundle.

## Authentication Gates

None blocking. Cloudflare authentication is the owner's global key injected by the session proxy; the assets endpoint's JWT incompatibility is recorded as deviation 2.

## Verification

- `pnpm -r run test`: 743 passed, 35 files (run after the configuration change, before deviations 2 and 3; later runs belong to the orchestrator and the phase-4 executor).
- `pnpm exec biome check .`: clean.
- Production smoke: `SMOKE PUBLIC OK https://app.hopbrief.com` (securite 451 ms, discovery 40 ms, registration 170 ms, all under the 10 000 ms budget).
- Acceptance greps on `wrangler.jsonc`: `custom_domain` 1, `workers_dev: false` 1, `PUBLIC_BASE_URL` https host 1, no placeholder ids, observability `enabled: false` 1, `EMAIL_TRANSPORT` "resend" 1, `relay.invalid` 0, `GOOGLE_CLIENT_ID` present. SPIKE-LOG.md: `connectorUrl=https%3A%2F%2F` 1, `Preuve D1` 1, validation date line 1. REQUIREMENTS.md PLAT-04 wording 1, ROADMAP.md criterion 5 wording 1.

## Pending owner items (end-of-phase human checks, not done)

Written in SPIKE-LOG.md (« Contrôles humains de fin de phase en attente ») and in its « Phase 2 : compte et connecteur » table:

1. Surfaces and install steps on real accounts (Free new, paid, mobile, Desktop, Claude Code), tables 1-2.
2. Argument fidelity at 5 000 / 20 000 / 50 000 characters, table 3.
3. `claude.ai/new?q=` prefill and mobile sync, tables 4-5.
4. Markdown images and session at 1 h and after restart, tables 6-7.
5. Phase 2 on real accounts: consent page names the account, `whoami`, 24 h durability, revocation on `/appareils`, real install steps against `INSTALL_STEPS` and its [À CONFIRMER] strings (WINDOWS #1), CIMD confidential document (A7), refresh race (Pitfall 8); owner decisions on connection durations, the pseudonymous-id reading, Resend paid plan.
6. Send the e-mail to mcp-review@anthropic.com (date in table 9) and read the D1 jurisdiction in the Cloudflare dashboard (« juridiction : EU (tableau de bord) »).
7. Phase 3 deploy checks (WINDOWS #4): a test brief between two accounts, opened from a phone, `vault_rewrap` line at minute 17 in `wrangler tail` (`rewrapped`, `remaining`, `orphaned` at 0).
8. Spike tools `measure_text` and `markdown_image_probe` stay enabled for the owner's measurement window; plan 04-04 gates them later.

PLAT-01 stays open until items 1-4 are filled.

## Known Stubs

None introduced by this plan.

## Threat Flags

None. The deployed surface (host, routes, OAuth endpoints) is the one already in the plan's threat model. T-01-28 (provisional host) held: no workers.dev deployment, `PUBLIC_BASE_URL` only ever received https://app.hopbrief.com. T-01-20: secrets only piped into `wrangler`, names only listed, no credential or e-mail written to the repository.

## Next Phase Readiness

Plan 01-07 closes phase 1's executable work; phase 1 verification waits for the owner's real-account measurements. No external user should be invited before the owner confirms the pseudonymous-id reading and the install-step reconciliation.

## Self-Check: PASSED

- Commits `3cf578b`, `aee3897`, `5558847`, `48f8d75`, `ef41b99`, `0a2e7c4` present on the branch.
- `apps/server/wrangler.jsonc`, `SPIKE-LOG.md`, `ANTHROPIC-EMAIL-DRAFT.md` exist; public smoke reproduced by the executor on 2026-12-01.
