---
phase: "2"
slug: "compte-et-connecteur"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-11-30"
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: 02-RESEARCH.md § Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd; storage shared between tests of one file) |
| **Config file** | `apps/server/vitest.config.ts` (add `BETTER_AUTH_SECRET`, `EMAIL_TRANSPORT: "test"`, fake `GOOGLE_CLIENT_ID/SECRET`; remove `SPIKE_*`) |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Estimated runtime** | ~60 seconds (full suite), 4–7 s per file |

---

## Sampling Rate

- **After every task commit:** Run the quick command on the test file(s) the task touched
- **After every plan wave:** Run the full suite command, plus `bash apps/server/scripts/smoke-local.sh`
- **Before `/gsd-verify-work`:** Full suite and local smoke must be green; CI (GitHub Actions) green on the pushed head
- **Max feedback latency:** 90 seconds

---

## Per-Task Verification Map

Filled by the planner (2026-11-30). Every task has an automated command; no three consecutive tasks lack one.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure behavior | Automated command | Status |
|---------|------|------|-------------|------------|-----------------|-------------------|--------|
| 02-01-T1 | 01 | 1 | AUTH-01 | T-02-SC | owner vets better-auth, kysely, geist before install | checkpoint (blocking-human) | ⬜ pending |
| 02-01-T2 | 01 | 1 | AUTH-01 | T-02-03, T-02-04, T-02-05, T-02-06 | OTP hashed, schema contract, no schema-validation cost, secret fail-closed | `pnpm --filter @relay/server exec vitest run test/auth-schema.test.ts` | ⬜ pending |
| 02-01-T3 | 01 | 1 | AUTH-01 | T-02-01 | Better Auth logger prints level only | `pnpm --filter @relay/server exec vitest run test/log.test.ts test/auth-schema.test.ts` | ⬜ pending |
| 02-02-T1 | 02 | 2 | AUTH-02, AUTH-03 | T-02-07, T-02-08, T-02-09 | exact CSP, no inline style/script, same-origin assets | `pnpm --filter @relay/server exec vitest run test/ui-contract.test.ts test/securite.test.ts` + `bash apps/server/scripts/smoke-local.sh` | ⬜ pending |
| 02-02-T2 | 02 | 2 | AUTH-02, AUTH-03 | T-02-SC, T-02-10 | font integrity, contrast, French error pages without echo | `pnpm --filter @relay/server exec vitest run test/ui-contract.test.ts test/log.test.ts test/securite.test.ts` | ⬜ pending |
| 02-03-T1 | 03 | 3 | AUTH-01 | T-02-11, T-02-13, T-02-14, T-02-15, T-02-16, T-02-17 | same-origin posts, rate limit via handler, no enumeration, fail-closed transports, no PII in logs | `pnpm --filter @relay/server exec vitest run test/auth-signin.test.ts` + smoke | ⬜ pending |
| 02-03-T2 | 03 | 3 | AUTH-01 | T-02-12, T-02-18 | next allow-list, sign-out clears session | `pnpm --filter @relay/server exec vitest run test/next-url.test.ts test/auth-signin.test.ts test/securite.test.ts test/ui-contract.test.ts` + smoke | ⬜ pending |
| 02-04-T1 | 04 | 4 | AUTH-03 | T-02-19, T-02-22, T-02-24 | consent names account, account proof, no PII in KV, whoami from D1 | `pnpm --filter @relay/server exec vitest run test/tracer.flow.test.ts test/oauth-conformance.test.ts` + smoke | ⬜ pending |
| 02-04-T2 | 04 | 4 | AUTH-03 | T-02-20, T-02-21, T-02-23 | foreign origin refused without consuming the handle, XSS-safe names, no library text | `pnpm --filter @relay/server exec vitest run test/authorize-consent.test.ts test/whoami.test.ts` | ⬜ pending |
| 02-05-T1 | 05 | 5 | AUTH-02 | T-02-25, T-02-26, T-02-27 | prefill link equals resource, computed step count, honest copy | `pnpm --filter @relay/server exec vitest run test/installer.test.ts test/securite.test.ts test/log.test.ts` + smoke | ⬜ pending |
| 02-05-T2 | 05 | 5 | AUTH-02 | T-02-28 | figure only with file and alt | `pnpm --filter @relay/server exec vitest run test/installer.test.ts` | ⬜ pending |
| 02-06-T1 | 06 | 6 | AUTH-01 | T-02-29, T-02-30, T-02-33, T-02-34, T-02-35 | verified Google e-mail only, no Google tokens, /api/auth allow-list | `pnpm --filter @relay/server exec vitest run test/auth-google.test.ts` | ⬜ pending |
| 02-06-T2 | 06 | 6 | AUTH-01 | T-02-31, T-02-32 | lockout, expiry, 429, no provider text | `pnpm --filter @relay/server exec vitest run test/auth-signin.test.ts` | ⬜ pending |
| 02-07-T1 | 07 | 7 | AUTH-04 | T-02-36, T-02-39, T-02-40, T-02-41 | +25 h refresh without web session, idle/absolute caps, D1 revocation guard, outage → 503 | `pnpm --filter @relay/server exec vitest run test/durability.test.ts` + smoke | ⬜ pending |
| 02-07-T2 | 07 | 7 | AUTH-05 | T-02-37, T-02-38, T-02-42 | list/revoke own grants only, POST same-origin, sibling grant intact | `pnpm --filter @relay/server exec vitest run test/connections.test.ts test/installer.test.ts` + smoke | ⬜ pending |
| 02-08-T1 | 08 | 8 | all | T-02-43, T-02-44, T-02-45, T-02-46 | public smoke mode, no spike mechanism left, 01-07 deploys the phase-2 mechanism | `bash apps/server/scripts/smoke-local.sh` + `node .claude/gsd-core/bin/gsd-tools.cjs query verify.plan-structure .planning/phases/01-spike-de-plateforme-et-choix-fondateurs/01-07-PLAN.md` | ⬜ pending |
| 02-08-T2 | 08 | 8 | all | T-02-47 | every page under the UI contract; review gate recorded | `pnpm --filter @relay/server exec vitest run test/ui-pages.test.ts test/image-probe.test.ts test/ui-contract.test.ts` + human check | ⬜ pending |

File-name mapping from the research table: `kv-no-pii.test.ts` is covered inside `test/tracer.flow.test.ts` (02-04, KV scan for e-mail and display name, metadata keys); `whoami.test.ts` and `authorize-consent.test.ts` are 02-04; `connections.test.ts` and `durability.test.ts` are 02-07; the UI row is `ui-contract.test.ts` (02-02) and `ui-pages.test.ts` (02-08).

Requirement → test map from research:

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| AUTH-01 | OTP sign-in, lockout after 3 wrong codes, 429 on 4th send, Google callback (fetch spy) same user, unverified Google e-mail refused, no Google tokens stored | integration | `vitest run test/auth-signin.test.ts` | ❌ W0 | ⬜ pending |
| AUTH-01 | schema contract with `validateSchema: true` on migrated DB | integration | `vitest run test/auth-schema.test.ts` | ❌ W0 | ⬜ pending |
| AUTH-01 | no e-mail / OTP / secret in captured console output (canary) | integration | `vitest run test/log.test.ts` | ✅ extend | ⬜ pending |
| AUTH-02 | prefill link format, `connectorUrl` = metadata `resource`, computed step count, screenshot only when asset exists | unit + integration | `vitest run test/installer.test.ts` | ❌ W0 | ⬜ pending |
| AUTH-03 | `/authorize` session redirect, consent names account + client, HMAC proof, foreign Origin refused, `whoami` from D1 | integration | `vitest run test/authorize-consent.test.ts test/whoami.test.ts` | ❌ W0 | ⬜ pending |
| AUTH-03 | `next` open-redirect corpus rejected | unit | `vitest run test/next-url.test.ts` | ❌ W0 | ⬜ pending |
| AUTH-04 | +25 h: access 401 → refresh 200 → tool 200 without web session; refresh expiry under chosen TTLs | integration | `vitest run test/durability.test.ts` | ❌ W0 | ⬜ pending |
| AUTH-05 | list, revoke (access 401, refresh invalid_grant, sibling 200), cross-user revoke refused, same-origin POST | integration | `vitest run test/connections.test.ts` | ❌ W0 | ⬜ pending |
| all | props strictly `{ userId, authorizedAt }`, KV scan contains no e-mail/name | integration | `vitest run test/kv-no-pii.test.ts` | ❌ W0 | ⬜ pending |
| smoke | sign-in + OAuth + `whoami` against `wrangler dev` | e2e local | `bash apps/server/scripts/smoke-local.sh` | ✅ update | ⬜ pending |
| UI | no inline style, token contrast, no color literal outside `:root` (per 02-UI-SPEC.md) | unit | per UI-SPEC test list | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `apps/server/test/helpers/oauth-flow.ts` rewrite (`signInTestUser`, session-aware helpers) — every Phase 1 suite depends on it
- [ ] `apps/server/src/email/test-outbox.ts` — in-memory outbox readable from tests
- [ ] vitest bindings and `.dev.vars.example` for the new variables; regenerate types
- [ ] Test hygiene: unique e-mail and `CF-Connecting-IP` per test, or cleanup of `rateLimit`/`verification` in `beforeEach`
- [ ] `better-auth` install behind a package-legitimacy human checkpoint

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Connector survives 24 h and restarts on real Claude surfaces | AUTH-04 | Needs real claude.ai / mobile / Claude Code and a deployed host | After deploy: connect, wait ≥ 24 h, restart app/browser, call `whoami` |
| Real install step count and warning wording | AUTH-02 | Depends on claude.ai UI | Reconcile `[À CONFIRMER]` strings with SPIKE-LOG measurements |
| Revoke propagation on a real Claude | AUTH-05 | KV propagation across locations | Revoke on `/appareils`, then call a tool from that Claude |
| Loading state, reduced motion, 200 % zoom, forced colours | UI | No-JS native indicators, visual | Checklist in 02-UI-SPEC.md, post-build Critique gate |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 90s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
