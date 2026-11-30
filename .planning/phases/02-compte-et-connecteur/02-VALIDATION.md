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

To be filled by the planner per task (Task ID, plan, wave, requirement, threat ref, secure behavior, automated command).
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
