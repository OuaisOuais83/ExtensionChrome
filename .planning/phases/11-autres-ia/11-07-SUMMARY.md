---
phase: 11-autres-ia
plan: 07
subsystem: closure-multi-assistant
tags: [securite, landing, log-canary, smoke, origin, owner-checks, windows, requirements]

requires:
  - phase: 11-autres-ia
    provides: assistant kinds, multi-client OAuth, assistant-aware words, connected assistants page, guides, cross-assistant proof (11-01 to 11-06)
provides:
  - "/securite and /security: section « Avec ChatGPT ou Le Chat » (id autres-assistants) with the D178 paragraphs and the link /assistants, between the comfort section and « Où sont vos données »"
  - "landing FAQ item « Mon contact utilise ChatGPT ou Le Chat : ça marche ? » (D179) after the subscription question, link built from the configured app base"
  - "test/assistant-log-canary.test.ts: the I5 canary over the CIMD flow, a DCR flow per kind, one tracer journey on a non-Claude grant and the guide pages"
  - "/mcp accepts exactly four extra browser origins (claude.ai, claude.com, chatgpt.com, chat.mistral.ai); every other Origin keeps the 403 (orchestrator decision, G17)"
  - "smoke.ts: phase-11 steps in full and public modes"
  - "WINDOWS.md: eleven open owner-check rows and one deferred-wording row"
affects: []

requirements-completed: [MULTI-01, MULTI-02]

actuals:
  tokens: 11500
  tasks: 2
  commits: 5

tech-stack:
  added: []
  patterns:
    - "Exact-string allow-list in front of the SDK Origin check: the SDK compares hostnames only (scheme and port ignored), so the four assistant origins are matched as whole header strings and the SDK check still runs for everything else"
    - "A section with a link renders the link as its own last paragraph through an optional Section.link, so the paragraph tests keep their exact count"

key-files:
  created:
    - apps/server/test/assistant-log-canary.test.ts
  modified:
    - apps/server/src/pages/securite.tsx
    - apps/server/src/site/landing.tsx
    - apps/server/src/mcp/handler.ts
    - apps/server/test/securite.test.ts
    - apps/server/test/landing.test.ts
    - apps/server/test/policy-blind.test.ts
    - apps/server/scripts/smoke.ts
    - .planning/WINDOWS.md
    - .planning/REQUIREMENTS.md
    - .planning/phases/11-autres-ia/11-VALIDATION.md

key-decisions:
  - "ORCHESTRATOR DECISION (recorded with state.add-decision): /mcp allows exactly https://claude.ai, https://claude.com, https://chatgpt.com and https://chat.mistral.ai as extra Origins, nothing broader; every other Origin keeps the 403. /mcp is authenticated by a bearer token, never by cookies, so a browser Origin check adds no CSRF protection there, while a wrong 403 would silently cut a supported assistant. The web pages' same-origin POST checks are untouched"
  - "The extra origins are matched as exact header strings, not as hostnames: the SDK validator ignores scheme and port, so http://chatgpt.com or https://claude.ai:8443 would otherwise pass"
  - "The vocabulary sentence of G12 is not repeated on /securite: D178 (the UI-SPEC contract, four paragraphs) does not carry it and the plan's must-have fixes four paragraphs plus the link; the hub and the guides carry it"
  - "MULTI-01 and MULTI-02 are both marked Complete: every plan of the phase declaring them now has a SUMMARY (orchestrator instruction), which supersedes the plan's note that MULTI-02 waits for /gsd-verify-work"
  - "The canary test passed on its first run (a proof over code already delivered by 11-01 to 11-06), so its RED commit carries a test that is green from the start; the positive controls (events, route templates and assistant values that must appear) are what make it able to fail"

patterns-established:
  - "An assistant joins the log canary by adding one flow to the single test"

coverage:
  - id: D1
    description: "/securite and /security carry the section « Avec ChatGPT ou Le Chat » (id autres-assistants) with the four D178 paragraphs then the link « Guides des autres assistants » to /assistants, after « Versions, listes, actions et lecture unique » and before « Où sont vos données »; the phase-4 snapshot is untouched"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/securite.test.ts#the other-assistants section on /securite and /security"
        status: pass
    human_judgment: false
  - id: D2
    description: "The landing carries the D179 FAQ item after the subscription question; its link is the configured app base plus /assistants (checked with a second base); four variants, outline counts and allowed links extended, never loosened"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/landing.test.ts#the questions (D110, UI-SPEC P55 § 6)"
        status: pass
    human_judgment: false
  - id: D3
    description: "With canaries in the client name, the redirect path and the callback id, over the CIMD flow, a DCR flow per kind, a tracer journey and the guide pages, no log line carries a client name, redirect host or path, client id, CIMD URL or callback id; assistant appears only as one of the six enum values"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/assistant-log-canary.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "/mcp passes without Origin and with the four assistant origins for every kind of grant, and answers 403 as a JSON-RPC error to fourteen other origins including near misses; a foreign Origin on a web page POST still gets 403"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/policy-blind.test.ts#the Origin of /mcp: four assistant origins pass, every other is refused (G17)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The local smoke passes with the phase-11 steps (AS metadata iss flag, three assistant pages with their exact policy, DCR with chatgpt.com and chat.mistral.ai redirects, /appareils label) in full mode and the flag plus pages in public mode"
    requirement: MULTI-02
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK, SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Every unknown of the research is an open owner-check row in WINDOWS.md (real ChatGPT Business flow, ChatGPT journey and refresh, long briefs, Plus and Pro, real Le Chat flow, Le Chat journey and mobile, the [À CONFIRMER] labels, live injection protocol per assistant, connected-assistants rows, Origin, re-evaluation triggers)"
    verification: []
    human_judgment: true
    rationale: "These need real ChatGPT Business, Plus, Pro and Le Chat accounts; recorded as owner-pending, never waited for"

duration: 33min
completed: 2026-12-03
status: complete
plan_head_before: 9155b517e998194393b28776aa896c5fff89be59
plan_head_after: 349c2e89fe591b3e4782f50cb47845c91a1a6413
---

# Phase 11 Plan 07: Honest naming, log canary, smoke and owner checks Summary

**The security page and the landing now say which assistants work and which do not, a canary proves no client data reaches a log, /mcp admits the browser origins of the four supported assistants and no others, the local smoke covers the new surface, and every unknown of the research is an open owner check.**

## Performance

- **Duration:** about 33 min
- **Tasks:** 2 (plus one orchestrator-directed change, the Origin allow-list, with its own RED and GREEN commits)
- **Files modified:** 10 (1 created)
- **Suite:** 4560 vitest in 166 files and 92 node tests, all green (full run 380 s); typecheck clean; Biome clean (4 pre-existing infos); local smoke `SMOKE OK` then `SMOKE PUBLIC OK` on the first run (no 429)

## Accomplishments

- **/securite and /security.** New section `autres-assistants` built by `otherAssistantsSection`, the four D178 paragraphs through `fr()`, then one paragraph holding the link « Guides des autres assistants » to `/assistants` (optional `Section.link`). The header comment of the source gains the phase-11 tense statement. The phase-4 snapshot test sets (both `added` sets) and the comfort boundary were extended, never regenerated; `securite-phase4.snapshot.json` is byte-identical to 58b2066.
- **Landing.** One `FaqItem` after « Quel abonnement Claude faut-il ? », the D179 answer, link `${publicBaseUrl}/assistants`.
- **Log canary.** CIMD document served by a local spy with a canary name and a canary callback path; DCR flows for chatgpt (public), lechat (confidential, HTTP Basic) and other; one tracer on the chatgpt grant (list, web acceptance, read inside the markers, held send, web confirmation); the three guides and `/appareils`. Needles: the client name, both canary paths, `chatgpt.com`, `mistral.ai`, `assistant.example`, `oauth/client.json`, every client id; every line parses under `LogEventSchema`; assistant values are checked against the five kinds plus `legacy`; the capture must contain lines for claude, chatgpt, lechat and other, the events `authorize_decision`, `mcp_request`, `http_request`, and the three guide route templates.
- **Origin decision.** `src/mcp/handler.ts` matches the Origin header against four exact strings before the SDK check; the Host check always runs. `policy-blind.test.ts` pin rewritten deliberately: all four kinds of grant, no Origin and the four origins give 200 with `pong`; fourteen others (other scheme, port, sub-domain, look-alike host, trailing slash, `null`, `https://chat.openai.com`) give 403 as a JSON-RPC error; a foreign Origin on `/appareils/:id/retirer` still gives 403.
- **Smoke.** Full mode: metadata `authorization_response_iss_parameter_supported`, `assistant-guides` (hub under the page policy and no script, guides under the copy policy `script-src 'self'; worker-src 'none'` and the copy script), `assistant-registrations` (201 and a client id for the ChatGPT and Le Chat redirect URIs), `assistants-nav-label` (`/appareils` carries « Assistants connectés »). Public mode: the metadata flag and the three pages. Nothing fetches chatgpt.com or mistral.ai.
- **Owner checks.** WINDOWS rows 112 to 122 (prefix `11-07 OWNER CHECK PENDING`: O1 to O9, the labels, the Origin) and row 123 (`todo`, the deferred wording pass G12 and G16).

## Task Commits

1. RED: `f0007f8` test(11-07): RED security section, landing FAQ, assistant log canary
2. GREEN: `a7dbdb5` feat(11-07): /securite and the landing name the supported assistants and their limits
3. RED: `875a23c` test(11-07): RED /mcp accepts the four assistant origins and refuses every other
4. GREEN: `bc5ae15` feat(11-07): /mcp accepts the browser origins of the four supported assistants
5. Task 2: `349c2e8` chore(11-07): smoke steps, owner checks and validation bookkeeping

Plan metadata commit (SUMMARY, STATE, ROADMAP, REQUIREMENTS): `docs(11-07): complete the closing plan of the phase`.

## Commands run (no deploy, no remote)

`pnpm --filter @relay/server exec vitest run …` (targeted files), `pnpm exec biome check`, `pnpm --filter @relay/server run typecheck`, `pnpm -r run test`, `pnpm -r run typecheck`, `pnpm exec biome check .`, `bash apps/server/scripts/smoke-local.sh` (once; local `wrangler dev` started and stopped by the script, migrations applied to the local D1 only), `gsd_run windows append …` (12 times), `gsd_run query …` for state, roadmap and requirements, `git` (diff, add, commit, push). No `wrangler deploy`, no `--remote`, no `wrangler secret`, no `wrangler.jsonc` edit.

## Decisions Made

See `key-decisions` above. The Origin decision was recorded with `state.add-decision`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Enumerations of the landing test that the plan table did not list**
- **Found during:** Task 1 (the plan said to grep for missed enumerations)
- **Issue:** besides the FAQ question list, the landing test counts the outline (thirteen h3 and nineteen headings), indexes FAQ items by position (account question at 1, lifetime at 4, price at 5), and keeps an allowed-href set (W5). `securite.test.ts` had one more consumer of `H2_SEQUENCE` (« leaves every other text node of the page equal to the open page minus the notice »), which follows the constant.
- **Fix:** outline counts 13 to 14 and 19 to 20; item indexes shifted by one; `${BASE}/assistants` added to the allowed set; the four-variants expectation gains the new item. Extended, never loosened. No other file under `test/` enumerates the FAQ or the h2 sequence (`site-sweep`, `legal-seo`, `site-tracer`, `log-guard` pass unchanged).
- **Files modified:** apps/server/test/landing.test.ts, apps/server/test/securite.test.ts
- **Commit:** f0007f8

### Orchestrator-directed change

**2. [Orchestrator decision] /mcp Origin allow-list** (see key-decisions). Not in the plan; implemented with its own RED and GREEN commits (875a23c, bc5ae15). The SDK helper `originValidationResponse` matches hostnames only, so the four origins are compared as exact strings in a small allow-list placed in front of it, to honour « nothing broader ».

### Notes

- The G12 vocabulary sentence is on the hub and the guides but not on `/securite` (D178 gives four paragraphs and the plan's must-have says so). If the owner wants it on `/securite` too, it is one more paragraph and one more line in the test.
- The `phase4 snapshot` scope: the new section sits outside it, so no regeneration was needed or done.

## Known Stubs

None. The two `[À CONFIRMER]` markers of the guides are intentional (owner checks O1 and O5) and are rendered literally as the UI-SPEC says.

## Threat Flags

None beyond the plan's register. T-11-26 mitigated by the canary, T-11-27 by the D178 wording (server protections separated from the assistant's), T-11-28 by the local-only smoke, T-11-29 transferred to the owner checks. The Origin widening is a deliberate, narrow relaxation of an unauthenticated-browser check on a bearer-token endpoint; its owner check is row 121.

## Owner-pending items

All recorded in `.planning/WINDOWS.md` rows 112 to 123 (kind `unrun-verify`, plus one `todo`); none was waited for. The next deploy is the orchestrator's: nothing in this phase needs a migration, a configuration value or a secret.

## Self-Check: PASSED

- Files: assistant-log-canary.test.ts, securite.tsx, landing.tsx, handler.ts, smoke.ts, WINDOWS.md, 11-VALIDATION.md found.
- Commits f0007f8, a7dbdb5, 875a23c, bc5ae15, 349c2e8 are ancestors of HEAD.
- `git diff --quiet 58b2066` on oauth-conformance.test.ts, both tool goldens, securite-phase4.snapshot.json and wrangler.jsonc: no difference.
