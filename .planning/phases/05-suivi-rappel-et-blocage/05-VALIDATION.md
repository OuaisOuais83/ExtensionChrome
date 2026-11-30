---
phase: "5"
slug: "suivi-rappel-et-blocage"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-11-30"
---

# Phase 5 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: 05-UI-SPEC.md « Post-build review gate » and « UI Considerations » (no phase-5 RESEARCH.md by design), mapped onto plans 05-01 to 05-09. Phase 5 builds on phases 3 and 4 as built: 05-01 Task 1 refuses to start until every 03 and 04 SUMMARY exists.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd; D1 and KV shared between the tests of one file, isolated between files; unique e-mails per test) |
| **Config file** | `apps/server/vitest.config.ts`; migrations (0011 added by 05-01) applied by `test/apply-migrations.ts` |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Migrations command** | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` |
| **Real HTTP command** | `bash apps/server/scripts/smoke-local.sh` (wrangler dev; 05-09 adds the steps sent, envois, recall, resend, block, unblock; more than 3 runs a minute hit the Better Auth rate limit) |
| **Time travel** | `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` (expiry between `expires_at` and the hourly run, UTC day of the recall generation, claim expiry, stuck-notification age) |
| **Static SQL guards** | secondary to the runtime row comparisons: `rg -U --pcre2 --count-matches '<pattern>' <file>` summed with awk (multi-line aware), inside `<automated>` checks of 05-01, 05-03, 05-05, 05-06 and 05-07 |
| **Races** | `Promise.all` rounds and a `Proxy` over `env.DB` that runs the rival statement just before a given prepare (recall vs first read; end of contact between resolution and commit) |
| **Scheduled run** | the Worker's scheduled export through the harness of `egress-gate.test.ts` (phase 4) |
| **Estimated runtime** | ~180 seconds full suite (phase 4 ~150 s plus about 12 new files), 4–20 s per file, ~90 s for the local smoke |

---

## Sampling Rate

- **After every task commit:** the quick command on the test files the task touched (listed in each task's `<verify>`)
- **After every plan wave:** the full suite command, plus `bash apps/server/scripts/smoke-local.sh` when the wave touched an HTTP path (05-01, 05-08, 05-09 run it in their verify)
- **Before `/gsd-verify-work`:** full suite and local smoke green; CI green on the pushed head; the 05-09 human check answered; the deploy-time items recorded or carried
- **Max feedback latency:** 180 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 05-01-01 | 01 | 1 | SEND-04 (Wave 0 for all) | T-05-06 | phase-3/4 seams proven; 0011 schema; phase-5 routes as templates, enum and integer fields only | integration + unit | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` then `pnpm --filter @relay/server exec vitest run test/phase4-interfaces.test.ts test/log.test.ts test/phase3-interfaces.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 05-01-02 | 01 | 1 | SEND-04 | T-05-SC-01, T-05-01, T-05-02, T-05-03, T-05-04, T-05-05 | recall by same-origin POST only; sender in every WHERE; uniform 404; content and wraps erased in the batch; read recalled → refused; taint and held sends untouched | integration (tracer) | `pnpm --filter @relay/server exec vitest run test/recall-tracer.test.ts test/phase4-interfaces.test.ts test/read-tracer.test.ts test/log.test.ts` | ❌ W0 | ⬜ pending |
| 05-02-01 | 02 | 2 | SEND-04 | T-05-SC-02 | icon paths vendored only after npm metadata and SHA-256 match | unit + provenance | `npm view lucide-static@1.84.0 license repository.url dist.integrity scripts --json` then `pnpm --filter @relay/server exec vitest run test/ui-contract.test.ts test/phase3-interfaces.test.ts` | ✅ extend | ⬜ pending |
| 05-02-02 | 02 | 2 | SEND-04 | T-05-07, T-05-08 | sent text only in the self-claude Untrusted block after a hash match; names only for active contacts; GET writes nothing | integration | `pnpm --filter @relay/server exec vitest run test/envois-pages.test.ts test/recall-tracer.test.ts test/egress-gate.test.ts` | ❌ W0 | ⬜ pending |
| 05-02-03 | 02 | 2 | SEND-04 | T-05-09, T-05-10 | recall confirmation restates the recipient, safe option first; next allow-list anchored | integration + unit | `pnpm --filter @relay/server exec vitest run test/envois-pages.test.ts test/next-url.test.ts test/auth-signin.test.ts test/ui-pages.test.ts test/recall-tracer.test.ts` | ✅ extend | ⬜ pending |
| 05-03-01 | 03 | 3 | SEND-04 | T-05-11 | resend after recall is a new message; genuine duplicates and concurrent resends create one; generation-0 ids unchanged | integration | `pnpm --filter @relay/server exec vitest run test/recall-semantics.test.ts test/message-send.test.ts test/send-tracer.test.ts test/egress-gate.test.ts test/limits.test.ts` | ❌ W0 | ⬜ pending |
| 05-03-02 | 03 | 3 | SEND-04 | T-05-12, T-05-13, T-05-15 | exactly one of recall and first read wins; no content without the read mark; taint first; no e-mail for a closed message, re-checked right before the provider call (seam test on a row already in sending) | integration (race) | `pnpm --filter @relay/server exec vitest run test/recall-semantics.test.ts test/open-message.test.ts test/read-tracer.test.ts test/message-notify.test.ts test/recall-tracer.test.ts` | ✅ extend | ⬜ pending |
| 05-03-03 | 03 | 3 | SEND-04, RECV-07 | T-05-14 | recalled and expired variants only for the recipient; transparency, expiry and recall lines | integration | `pnpm --filter @relay/server exec vitest run test/message-page.test.ts test/inbox.test.ts test/recall-semantics.test.ts test/open-message.test.ts test/recall-tracer.test.ts` | ✅ extend | ⬜ pending |
| 05-04-01 | 04 | 4 | SEND-04 | T-05-16, T-05-18 | list_sent metadata only, names filtered and labelled, ex-contacts unnamed, no write, no taint | integration | `pnpm --filter @relay/server exec vitest run test/list-sent.test.ts test/list-inbox.test.ts` | ❌ W0 | ⬜ pending |
| 05-04-02 | 04 | 4 | SEND-04 | T-05-17, T-05-19 | golden surface with list_sent; no recall, delete or block tool; one URL form; corpus sweep clean | integration | `pnpm --filter @relay/server exec vitest run test/tool-surface.test.ts test/recv03-guard.test.ts test/model-text.test.ts test/assume-breach.test.ts test/list-sent.test.ts` | ✅ extend | ⬜ pending |
| 05-05-01 | 05 | 5 | CONT-02 | T-05-22, T-05-23, T-05-24 | one endContact batch; other person's data identical for delete and block; taint and held sends untouched; sends refused like an unknown name | integration | `pnpm --filter @relay/server exec vitest run test/contact-end.test.ts test/contacts-flow.test.ts test/contacts-confirm.test.ts test/resolve-contact.test.ts` | ❌ W0 | ⬜ pending |
| 05-05-02 | 05 | 5 | CONT-02 | T-05-20, T-05-21, T-05-25 | same-origin POSTs; owner in every WHERE; uniform 404; safe option first; enum-only logs | integration | `pnpm --filter @relay/server exec vitest run test/contact-pages.test.ts test/contact-end.test.ts test/contacts-flow.test.ts test/contacts-confirm.test.ts test/log.test.ts` | ❌ W0 | ⬜ pending |
| 05-06-01 | 06 | 6 | CONT-02 | T-05-26, T-05-30 | blocked person's link cannot be accepted; silenced claims never shown, e-mailed or confirmable; claims expire at expires_at | integration | `pnpm --filter @relay/server exec vitest run test/block-rules.test.ts test/contacts-flow.test.ts test/contacts-confirm.test.ts test/contact-pages.test.ts test/message-notify.test.ts` | ❌ W0 | ⬜ pending |
| 05-06-02 | 06 | 6 | CONT-02 | T-05-28, T-05-29 | removed rows reactivated by a new confirmation, blocked rows never; no message between non-contacts (commit guard, held send 409) | integration (race) | `pnpm --filter @relay/server exec vitest run test/recontact.test.ts test/contacts-confirm.test.ts test/message-send.test.ts test/limits.test.ts test/confirm-page.test.ts test/recall-semantics.test.ts` | ❌ W0 | ⬜ pending |
| 05-06-03 | 06 | 6 | CONT-02 | T-05-27, T-05-31 | indistinguishability, re-contact route (a), send order with caps and taint, erasure parity, pre-block messages | integration | `pnpm --filter @relay/server exec vitest run test/block-oracle.test.ts test/block-rules.test.ts test/recontact.test.ts test/contact-end.test.ts` | ❌ W0 | ⬜ pending |
| 05-07-01 | 07 | 7 | RECV-07 | T-05-33, T-05-34, T-05-35, T-05-36, T-05-37 | hourly erasure and alignment bounded and isolated; claims expired; stuck e-mails retried safely; counts-only logs | integration (scheduled) | `pnpm --filter @relay/server exec vitest run test/retention.test.ts test/egress-gate.test.ts test/message-notify.test.ts test/vault.test.ts` | ❌ W0 | ⬜ pending |
| 05-07-02 | 07 | 7 | RECV-07 | T-05-32 | unreadable everywhere from expires_at, before and after the run; identical rendering | integration | `pnpm --filter @relay/server exec vitest run test/expiry-everywhere.test.ts test/retention.test.ts test/envois-pages.test.ts test/message-page.test.ts` | ❌ W0 | ⬜ pending |
| 05-08-01 | 08 | 8 | SEND-04 | T-05-39, T-05-40 | « Installer » hidden only for connected users; fail visible; replacement link | integration | `pnpm --filter @relay/server exec vitest run test/nav-installer.test.ts test/connections.test.ts test/pending-list.test.ts test/ui-pages.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 05-08-02 | 08 | 8 | RECV-07, CONT-02, SEND-04 | T-05-38 | exact public wording, present tense, no forbidden wording, single constant | integration + e2e | `pnpm --filter @relay/server exec vitest run test/securite.test.ts test/ui-contract.test.ts test/ui-pages.test.ts` then `bash apps/server/scripts/smoke-local.sh` | ✅ extend | ⬜ pending |
| 05-09-01 | 09 | 9 | CONT-02, SEND-04, RECV-07 | T-05-43 | full phase-5 journey over real HTTP; smoke prints nothing sensitive | e2e (local) | `bash apps/server/scripts/smoke-local.sh` | ✅ extend | ⬜ pending |
| 05-09-02 | 09 | 9 | CONT-02, SEND-04, RECV-07 | T-05-41, T-05-42, T-05-44 | page contract on every phase-5 page; text and names confined; no side effect on GET; read gate untouched by every action; logs clean | integration | `pnpm --filter @relay/server exec vitest run test/ui-pages.test.ts test/trust-confinement.test.ts test/phase5-log-canary.test.ts test/phase5-guards.test.ts test/ui-contract.test.ts test/phase4-interfaces.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

Sampling continuity: every task of every plan has at least one automated command; no three consecutive tasks lack one.

---

## Wave 0 Requirements

Phase 5 builds each test with its task (tests committed before implementation), so Wave 0 is the shared scaffolding the first tasks create:

- [ ] Precondition: 03-01..03-10 and 04-01..04-12 SUMMARY files exist (05-01 Task 1 stops otherwise)
- [ ] `apps/server/test/phase4-interfaces.test.ts` and the « Interface reconciliation » table of 05-01-SUMMARY.md — phase-3/4 seams proven before use; `PHASE3_CSS_CLASSES` still pins the stylesheet class set (05-01 Task 1)
- [ ] Migration `0011_lifecycle.sql` (renumbered after the highest existing one if needed) applied on an empty base in every test file through the existing setup file (05-01 Task 1)
- [ ] Phase-5 log seam (route templates, events, fields) with sample paths in `test/log.test.ts` (05-01 Task 1)
- [ ] `apps/server/test/helpers/phase5.ts`: send, recall, row readers (05-01 Task 2); contact ids, web contact actions, normalised comparison (05-05 Task 1); other-person view and invitation helpers (05-06)
- [ ] Golden `apps/server/test/tool-surface.golden.json` updated with `list_sent` as a reviewed change (05-04 Task 2)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| « Où en sont mes envois ? » on claude.ai web, Desktop and the mobile app, and how each surface relays the /envois link and the unverified-name label | SEND-04 | Needs real Claude surfaces on the deployed host (Claude Code works locally) | 05-09 human check item 1 locally, « Après le déploiement » for the other surfaces |
| Widths 320/375/414/768, 200 % zoom, keyboard only, VoiceOver or TalkBack on P24, P26, P27, dark, forced-colors and grayscale, reduced motion, throttled double submit on every POST, nav rows at 320 px for a connected user with a held send | SEND-04, CONT-02 (UI backstops) | Visual and assistive-technology checks | 05-09 human check item 4; Critique, Hallmark and accessibility review recorded in 05-09-SUMMARY.md |
| Hourly run observed in production logs (purge event, counts only) | RECV-07 | Needs the deployed cron | 05-09 human check, after plan 01-07 |
| Recall and block from a phone | SEND-04, CONT-02 | Real mobile browser | 05-09 human check, after plan 01-07 |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 180s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
