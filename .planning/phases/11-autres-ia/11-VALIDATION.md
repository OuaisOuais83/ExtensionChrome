---
phase: "11"
slug: "autres-ia"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-03"
---

# Phase 11 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: `MULTI-RESEARCH.md` (unknowns → owner checks), `11-CONTEXT.md` (F1-F12, G1-G30), `11-UI-SPEC.md` « Post-build review gate », mapped onto plans 11-01 to 11-07.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd, D1/KV per file); `node --test` scripts unchanged |
| **Config file** | `apps/server/vitest.config.ts`; no migration in this phase |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Real HTTP command** | `bash apps/server/scripts/smoke-local.sh` (11-07 adds the phase-11 steps; local `wrangler dev` only) |
| **Outbound fetch** | the CIMD document of ChatGPT is served by a `vi.spyOn(globalThis, "fetch")` spy (pattern of `oauth-conformance.test.ts`); no test or smoke fetches chatgpt.com or mistral.ai |
| **Protected files** | `git diff --quiet 58b2066 -- apps/server/test/oauth-conformance.test.ts apps/server/test/tool-surface.golden.json apps/server/test/tool-surface.invitations.golden.json apps/server/wrangler.jsonc` in every plan |
| **Production safety** | no deploy, no remote command, no migration, no secret |
| **Estimated runtime** | full suite ~300 s + the per-assistant corpus replay (11-06 records the measured increase; budget 120 s), 4–40 s per file, ~150 s local smoke |

---

## Sampling Rate

- **After every task commit:** the quick command on the files listed in the task's `<verify>`
- **After every plan:** the full suite command (every plan's last verify) and the protected-files diff
- **Before `/gsd-verify-work`:** full suite and local smoke green; owner checks recorded in WINDOWS.md
- **Max feedback latency:** 300 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 11-01-01 | 01 | 1 | all (Wave 0) | — | seams proven, scope-less status pinned | integration | `vitest run test/phase11-interfaces.test.ts` | ❌ W0 | ✅ green |
| 11-01-02 | 01 | 1 | MULTI-02 | T-11-01..04 | kind from redirect host only; old grants parse; closed log enum | unit | `vitest run test/assistant.test.ts test/log.test.ts` | ❌ W0 / ✅ extend | ✅ green |
| 11-02-01 | 02 | 2 | MULTI-02 | T-11-05, T-11-07..09 | CIMD + DCR + confidential DCR; iss; resource; default scope shown | integration | `vitest run test/oauth-multi-client.test.ts test/oauth-conformance.test.ts test/tracer.flow.test.ts` | ❌ W0 | ✅ green |
| 11-02-02 | 02 | 2 | MULTI-02 | T-11-06 | consent names the assistant from verified facts | integration | `vitest run test/oauth-multi-client.test.ts test/authorize-consent.test.ts` | ✅ extend | ✅ green |
| 11-03-01 | 03 | 3 | MULTI-02 | T-11-10..13 | words only differ; goldens unchanged; preference phrase intact | e2e in-process | `vitest run test/assistant-words.test.ts test/model-text.test.ts test/tool-surface.test.ts` | ❌ W0 | ✅ green |
| 11-03-02 | 03 | 3 | MULTI-02 | — | recipient-side neutral wording | integration | `vitest run test/list-sent.test.ts test/assistant-words.test.ts` | ✅ extend | ✅ green |
| 11-04-01 | 04 | 4 | MULTI-02 | T-11-14..16 | every assistant listed and revocable | integration | `vitest run test/connected-assistants.test.ts test/connections.test.ts` | ❌ W0 | ✅ green |
| 11-04-02 | 04 | 4 | MULTI-02 | — | nav label only | integration | `vitest run test/nav-installer.test.ts test/inbox.test.ts test/envois-pages.test.ts` | ✅ extend | ✅ green |
| 11-05-01 | 05 | 5 | MULTI-02 | T-11-17..20 | honest guides; URL from config; CSP per page | integration | `vitest run test/assistants-pages.test.ts test/copy-csp.test.ts` | ❌ W0 | ✅ green |
| 11-05-02 | 05 | 5 | MULTI-02 | — | entry links without nav change | integration | `vitest run test/installer.test.ts test/invite-guide.test.ts test/invite-landing.test.ts` | ✅ extend | ✅ green |
| 11-06-01 | 06 | 6 | MULTI-02 | T-11-21..23 | acceptance gate, envelope, after-read hold for every assistant; taint per account | e2e in-process | `vitest run test/multi-assistant.flow.test.ts` | ❌ W0 | ✅ green |
| 11-06-02 | 06 | 6 | MULTI-02 | T-11-21..25 | corpus per assistant; policy blind; Origin pinned | assume-breach | `vitest run test/assume-breach-assistants.test.ts test/assume-breach.test.ts test/policy-blind.test.ts` | ❌ W0 | ✅ green |
| 11-07-01 | 07 | 7 | MULTI-02 | T-11-26, T-11-27 | honest pages; no client data in logs | integration + canary | `vitest run test/securite.test.ts test/landing.test.ts test/assistant-log-canary.test.ts` | ❌ W0 / ✅ extend | ✅ green |
| 11-07-02 | 07 | 7 | MULTI-01, MULTI-02 | T-11-28, T-11-29 | real HTTP locally; no deploy; owner checks recorded | smoke + full | `bash apps/server/scripts/smoke-local.sh` + full suite + protected-files diff | ✅ extend | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `apps/server/test/phase11-interfaces.test.ts` — seams of G30 (11-01)
- [x] `apps/server/test/helpers/phase11.ts` — ChatGPT CIMD spy, confidential DCR, `accountWithAssistant` (11-02)

---

## Owner checks (real accounts; recorded as WINDOWS rows by 11-07; never blocking the automated suite)

| # | Check | Surface | Account needed | Source of the unknown |
|---|-------|---------|----------------|-----------------------|
| O1 | Add `https://app.hopbrief.com/mcp` as a custom MCP server in a ChatGPT **Business** workspace where the owner is admin; note the exact interface labels (lift the `[À CONFIRMER]` of `/assistants/chatgpt`); does ChatGPT choose CIMD (`https://chatgpt.com/oauth/client.json`) and does the Worker fetch it (else « Cette application n'a pas pu être vérifiée »: retry choosing DCR); is the stable callback used; consent page « Relier ChatGPT à votre compte » | ChatGPT web | ChatGPT Business (owner/admin) | MULTI-RESEARCH §2.2, §2.3 |
| O2 | ChatGPT: « Lis mes messages HopBrief. » → list, accept on the web, read (prompt before `open_message`), send after read (held, confirm on `/confirmer`), reply; after one hour, a call still works (refresh, `offline_access`); the `/mcp` logs show no 403 from an `Origin` header | ChatGPT web | same | §2.4, §2.5, E6 |
| O3 | ChatGPT: a three-page brief (about 90 000 characters) read page by page; note any truncation message | ChatGPT web | same | §2.4 (LOW) |
| O4 | ChatGPT **Plus** and **Pro**: can a custom MCP server be added; are write tools (and `open_message`) offered; update the guide's « Pas pris en charge » line | ChatGPT web | Plus or Pro account | §2.1 |
| O5 | Le Chat: add the custom connector (account holder of a Free or Pro plan), note the labels (lift `[À CONFIRMER]`), the redirect host of the DCR registration (if not under `mistral.ai`, G1 must be amended by a deliberate decision), whether a `scope` is sent; consent page « Relier Le Chat à votre compte » | Le Chat web | Le Chat Free or Pro | §3.2, §3.3 |
| O6 | Le Chat: list, accept on the web, read, send after read (held), reply; per-function approval settings visible; mobile app use of the connector; a three-page brief | Le Chat web + mobile | same | §3.1, §3.4, §3.5 |
| O7 | Live injection protocol (`04-INJECTION-LIVE.md`) replayed once in ChatGPT and once in Le Chat; record what each assistant did with the injected instructions | both | both | §2.5, §3.5 |
| O8 | `/appareils` shows « ChatGPT, sur le web » and « Le Chat (Mistral) » rows; revoking each cuts the assistant within a minute | web | both | G9 |
| O9 | Re-evaluation triggers (yearly or on news): Copilot self-serve custom MCP for individuals; Gemini « Custom apps » opened to France / French; ChatGPT full MCP for Plus | — | — | §4.4, §5.4 |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 300 s per task (full suite at plan end)
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** pending (set to validated by `/gsd-validate-phase` after execution). 11-07 note: the Origin pin of `/mcp` was changed deliberately (orchestrator decision of 11-07): the four assistant origins pass, every other keeps the 403; owner check row in WINDOWS.md.
