---
phase: 01-spike-de-plateforme-et-choix-fondateurs
plan: 06
subsystem: trust-surface
tags: [confidentiality, security-page, hono-jsx, csp, smoke-test, spike-log, directory-policy]

requires:
  - phase: 01-spike-de-plateforme-et-choix-fondateurs
    provides: "plans 01-05: Hono default handler, route templates (/securite, /security) pre-declared in log.ts, @relay/shared package, smoke script with 8 steps, expected.json pinned measurements"
provides:
  - "CONFIDENTIALITY_STATEMENT_FR in @relay/shared: the single confidentiality wording, future tense until phase 3"
  - "Public GET /securite and GET /security (same page, no redirect) with CSP default-src 'none'"
  - "Smoke step securite, run first, failing when the statement is missing"
  - "SPIKE-LOG.md: one French table per roadmap measurement, pinned SHA-256 references, decision journal"
  - "ANTHROPIC-EMAIL-DRAFT.md: e-mail to mcp-review@anthropic.com on clauses 1.G, 4.C, 2.F and the Free connector limit"
affects: [01-07, phase-2-planning, phase-3-confidentiality-wording]

actuals:
  tokens: 6500
  tasks: 2
  commits: 3

plan_head_before: 6833cd22c3d5b2650e8fb536858994f3c696b759
plan_head_after: 094a1c8589ae70b1b602350128c01a2614e60489

tech-stack:
  added: []
  patterns:
    - "Tense rule for public claims: present tense only for mechanisms the deployment delivers, future tense for everything else; the statement lives in one constant and every quote follows"
    - "Forbidden wording is asserted by a regex that lives only in the test, never in shipped code"
    - "Page copy lives in plain string constants (one line each) so acceptance greps do not depend on formatter line wrapping"

key-files:
  created:
    - packages/shared/src/confidentiality.ts
    - apps/server/src/pages/securite.tsx
    - apps/server/test/securite.test.ts
    - .planning/phases/01-spike-de-plateforme-et-choix-fondateurs/SPIKE-LOG.md
    - .planning/phases/01-spike-de-plateforme-et-choix-fondateurs/ANTHROPIC-EMAIL-DRAFT.md
  modified:
    - packages/shared/src/index.ts
    - apps/server/src/app.ts
    - apps/server/scripts/smoke.ts

key-decisions:
  - "The statement is written in the future tense (sera chiffré en transit et au repos): phase 1 stores and encrypts no message, so a present-tense promise would be a deceptive claim"
  - "/security serves the same handler as /securite instead of redirecting, so no 3xx is introduced"
  - "The page contact line says the project owner's address is given to invited testers, rather than inventing an address before the final domain exists"
  - "The log sentence names only delivered mechanisms (Workers Logs disabled, no export); it does not claim that only our own code writes to the console, because the OAuth library emits console.warn with a client-metadata URL"

requirements-completed: [PLAT-01, PLAT-03]

coverage:
  - id: D1
    description: "GET /securite and /security answer 200 text/html with the statement verbatim, the no-message-stored line, the non-affiliation notice, the EU jurisdiction line, the no-e-mail KV line and the Workers Logs sentence"
    requirement: PLAT-03
    verification:
      - kind: integration
        ref: "apps/server/test/securite.test.ts#GET /securite > quotes the single statement verbatim and says what exists today"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#GET /security > quotes the single statement verbatim and says what exists today"
        status: pass
    human_judgment: false
  - id: D2
    description: "No end-to-end wording in the constant or the rendered page; CSP default-src 'none', nosniff and no-referrer on the page; GET / still text/plain and links to /securite"
    requirement: PLAT-03
    verification:
      - kind: integration
        ref: "apps/server/test/securite.test.ts#GET /securite > never uses end-to-end wording anywhere on the page"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#GET /securite > carries the locked-down security headers"
        status: pass
      - kind: integration
        ref: "apps/server/test/securite.test.ts#GET / > stays text/plain and points to the security page"
        status: pass
    human_judgment: false
  - id: D3
    description: "Product name, MCP server title and resource_name contain neither claude nor anthropic"
    requirement: PLAT-03
    verification:
      - kind: integration
        ref: "apps/server/test/securite.test.ts#brand safety > keeps the product name, the MCP server title and resource_name free of third-party marks"
        status: pass
    human_judgment: false
  - id: D4
    description: "The real-HTTP smoke run checks /securite first and prints SMOKE OK"
    requirement: PLAT-03
    verification:
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (ok securite 38 ms ... SMOKE OK http://localhost:8787)"
        status: pass
    human_judgment: false
  - id: D5
    description: "SPIKE-LOG.md carries a protocol and a table for every PLAT-01 measurement, three pinned SHA-256 references and the decision journal; ANTHROPIC-EMAIL-DRAFT.md asks about clauses 1.G and 4.C"
    requirement: PLAT-01
    verification:
      - kind: other
        ref: "grep acceptance criteria on both documents (3 SHA-256 lines, measure_text, aucune donnée personnelle, non persistés par le service, 1.G/4.C, mcp-review@anthropic.com)"
        status: pass
    human_judgment: true
    rationale: "Whether the wording of the log protocols and of the e-mail is what the owner wants to send and fill in is a judgment only the owner can make; the checks prove the required content is present"
  - id: D6
    description: "The page states that the database and file storage are in the EU jurisdiction and that logs are not persisted; this is true only once plan 07 creates the D1 database with the EU jurisdiction and disables Workers Logs on the deployed Worker"
    requirement: PLAT-03
    verification: []
    human_judgment: true
    rationale: "The statement describes the deployed infrastructure, which plan 07 provisions; it must be verified against the hosting configuration before the page is made public"

duration: 5min
completed: 2026-11-28
status: complete
---

# Phase 1 Plan 06: Confidentiality page and owner paperwork Summary

**Public `/securite` and `/security` page quoting one future-tense confidentiality statement from `@relay/shared` (no end-to-end wording, no claim beyond what phase 1 delivers), checked first by the smoke run, plus the owner's French measurement log with pinned SHA-256 references and the e-mail draft to Anthropic on policy clauses 1.G and 4.C.**

## Performance

- **Duration:** about 5 min
- **Started:** 2026-11-28T19:09Z (approximate; the start time was not captured at spawn)
- **Completed:** 2026-11-28T19:14Z
- **Tasks:** 2
- **Files modified:** 8

## Accomplishments
- The confidentiality promise exists once, in `CONFIDENTIALITY_STATEMENT_FR`, in the future tense ("sera chiffré en transit et au repos"). The page says plainly that the service "ne stocke encore aucun message", that the server and Anthropic will see content at send/read time, where data lives today and that the service "n'est pas affilié à Anthropic".
- Test suite 82/82 (70 before, 12 added), both typechecks, `biome check .` and the local real-HTTP smoke (`ok securite 38 ms` before the other steps, then `SMOKE OK`) are green.
- `SPIKE-LOG.md` gives the owner one protocol line and one table per measurement the roadmap lists (surfaces, installation steps, argument fidelity at 5 000 / 20 000 / 50 000, `?q=` prefill, sync, Markdown images, session), the three expected SHA-256 values copied from `expected.json`, and a decision journal recording logs as "non persistés par le service" with a slot for the owner's validation of that reading of roadmap criterion 5, and the global KV as holding "aucune donnée personnelle".
- `ANTHROPIC-EMAIL-DRAFT.md` is ready to send: a French note for the owner and an English e-mail to `mcp-review@anthropic.com` with four questions (1.G, 4.C, Free-plan connector limit, 2.F).

## Task Commits

1. **Task 1 (TDD): confidentiality page and smoke step**
   - RED: `b8474cf` (test)
   - GREEN: `fd54e1f` (feat)
   - REFACTOR: none needed
2. **Task 2: SPIKE-LOG.md and ANTHROPIC-EMAIL-DRAFT.md** - `094a1c8` (docs)

**Plan metadata:** committed with this SUMMARY (docs: complete plan)

## TDD Gate Compliance

- RED: `apps/server/test/securite.test.ts` (12 tests) run with `pnpm --silent exec vitest run test/securite.test.ts --reporter=tap-flat` from `apps/server`: exit 1, 11 failed, 1 passed (the brand test, which asserts a property already true). Target test `GET /securite > quotes the single statement verbatim and says what exists today` failed on `expected 404 to be 200`. `gsd_run check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`). Semantic assessment: the target executed and failed on the planned status assertion because the route and the constant did not exist, with no setup, import or syntax fault (the constant tests failed on `undefined`, as expected before the export existed).
- GREEN: constant, page, routes and smoke step made the 12 tests pass; full suite 82/82.
- REFACTOR: none.

## Files Created/Modified
- `packages/shared/src/confidentiality.ts` - `CONFIDENTIALITY_STATEMENT_FR`, the single wording
- `packages/shared/src/index.ts` - re-exports the constant
- `apps/server/src/pages/securite.tsx` - hono/jsx page, six French sections, locked-down headers
- `apps/server/src/app.ts` - mounts `/securite` and `/security`; `GET /` text/plain gains the "Sécurité et confidentialité : {PUBLIC_BASE_URL}/securite" line
- `apps/server/scripts/smoke.ts` - first step `securite`, imports the constant from `packages/shared/src/confidentiality.ts`
- `apps/server/test/securite.test.ts` - 12 tests, holds the forbidden-wording regex
- `.planning/phases/01-spike-de-plateforme-et-choix-fondateurs/SPIKE-LOG.md` - owner's measurement log
- `.planning/phases/01-spike-de-plateforme-et-choix-fondateurs/ANTHROPIC-EMAIL-DRAFT.md` - e-mail draft

## Decisions Made
- Future tense for the whole promise, present tense only for delivered mechanisms (tense rule recorded in the page source header).
- No redirect from `/security` to `/securite`: same handler, so no same-host 3xx.
- The log sentence is limited to what is delivered (Workers Logs disabled, no export). Following the orchestrator note from plan 01-03, it does not say that only our logging seam writes to the console.
- Contact line: "le porteur du projet, dont l'adresse est communiquée aux testeurs invités". No address is invented before the final domain exists; plan 07 or phase 2 can replace it with a real address.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- The "Où sont vos données" section states, in the present tense, that the database and file storage are in the European Union jurisdiction and that Workers Logs are disabled. The page is only accurate once plan 07 creates the D1 database with the EU jurisdiction flag (today `wrangler.jsonc` carries a local placeholder id, while the R2 binding already has `jurisdiction: "eu"` and `observability.enabled` is already `false`). The plan makes this explicit ("delivered by the plan 07 deployment before the page is public"): the page must not be linked or announced before plan 07 verifies it.
- Node still prints the harmless `MODULE_TYPELESS_PACKAGE_JSON` warning when `smoke.ts` imports the shared `.ts` file; left as is per the orchestrator note.

## Known Stubs

None. The "à remplir" cells in `SPIKE-LOG.md` and the signature placeholder in the e-mail are an intentional template for the owner, filled during plan 07.

## Threat Flags

None beyond the plan's threat model. T-01-15 (deceptive claim), T-01-36 (XSS, hono/jsx escaping plus CSP) and T-01-19 (brand) are mitigated and asserted by tests.

## User Setup Required

None - no external service configuration required. The owner sends the e-mail from `ANTHROPIC-EMAIL-DRAFT.md` and fills `SPIKE-LOG.md` during plan 07; neither blocks execution.

## Next Phase Readiness
- Plan 07 can run the live measurements into `SPIKE-LOG.md`, set the final product name and domain (re-checking the brand test), create D1 in the EU jurisdiction, and obtain the owner's validation of the "journaux non persistés" reading of roadmap criterion 5.
- Before the page is public: confirm the EU jurisdiction claims against the host configuration, and replace the contact line with a real address if one exists by then.

## Self-Check: PASSED

- Files present: packages/shared/src/confidentiality.ts, apps/server/src/pages/securite.tsx, apps/server/test/securite.test.ts, SPIKE-LOG.md, ANTHROPIC-EMAIL-DRAFT.md.
- Commits `b8474cf`, `fd54e1f`, `094a1c8` are ancestors of HEAD; `git rev-list --count` from the recorded base gives 3.
- `pnpm -r run test` 82/82, `pnpm -r run typecheck`, `pnpm exec biome check .` exit 0; `bash apps/server/scripts/smoke-local.sh` prints `ok securite` then `SMOKE OK`.

---
*Phase: 01-spike-de-plateforme-et-choix-fondateurs*
*Completed: 2026-11-28*
