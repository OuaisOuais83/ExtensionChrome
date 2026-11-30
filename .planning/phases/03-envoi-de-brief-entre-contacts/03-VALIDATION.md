---
phase: "3"
slug: "envoi-de-brief-entre-contacts"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-11-30"
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: 03-RESEARCH.md § Validation Architecture, mapped onto plans 03-01 to 03-10.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd; D1 and KV shared between the tests of one file, isolated between files) |
| **Config file** | `apps/server/vitest.config.ts` (03-01 adds the test-only `VAULT_KEYRING` binding; migrations applied by `test/apply-migrations.ts`) |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Real HTTP command** | `bash apps/server/scripts/smoke-local.sh` (wrangler dev; 03-10 adds the steps contacts, send, notify, read) |
| **Estimated runtime** | ~90 seconds (full suite), 4–10 s per file, ~60 s for the local smoke |

---

## Sampling Rate

- **After every task commit:** the quick command on the test files the task touched (listed in each task's `<verify>`)
- **After every plan wave:** the full suite command, plus `bash apps/server/scripts/smoke-local.sh`
- **Before `/gsd-verify-work`:** full suite and local smoke green; CI (GitHub Actions) green on the pushed head; the 03-10 human check answered
- **Max feedback latency:** 90 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 03-01-01 | 01 | 1 | SEND-01 (Wave 0 for all) | T-03-05 | phase-2 seams proven; keyring declared as a secret, never a var | integration | `pnpm --filter @relay/server exec vitest run test/phase2-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 03-01-02 | 01 | 1 | SEND-01, RECV-02, RECV-06, SEC-01 | T-03-01, T-03-02, T-03-03, T-03-04, T-03-06, T-03-07, T-03-08 | ciphertext only at rest; recipient-only page with uniform 404; same-origin POST; GET never writes; broken keyring fails closed | integration (tracer) | `pnpm --filter @relay/server exec vitest run test/send-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 03-02-01 | 02 | 2 | SEC-01 | T-03-10 | tokens, tickets and ids collapsed into route templates | unit | `pnpm --filter @relay/server exec vitest run test/log.test.ts` | ✅ extend | ⬜ pending |
| 03-02-02 | 02 | 2 | SEC-01 | T-03-09, T-03-12, T-03-13 | only logEvent output reaches the platform; canary absent with positive control | integration | `pnpm --filter @relay/server exec vitest run test/log-guard.test.ts test/log.test.ts test/send-tracer.test.ts test/auth-schema.test.ts test/tracer.flow.test.ts` | ❌ W0 | ⬜ pending |
| 03-03-01 | 03 | 3 | SEND-02 | T-03-17, T-03-18, T-03-19 | malformed briefs refused, nothing echoed, nothing written | unit + integration | `pnpm --filter @relay/server exec vitest run test/brief.test.ts test/message-send.test.ts test/send-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 03-03-02 | 03 | 3 | SEND-03, CRED-01 | T-03-14, T-03-15, T-03-16 | one gesture = one message = one ledger row; conflict refused; atomic batch; append-only ledger | integration | `pnpm --filter @relay/server exec vitest run test/message-send.test.ts test/credits-ledger.test.ts test/send-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 03-04-01 | 04 | 4 | CONT-03 | T-03-21, T-03-22, T-03-24 | at most 5 safe candidates, caller's active contacts only | integration | `pnpm --filter @relay/server exec vitest run test/resolve-contact.test.ts` | ❌ W0 | ⬜ pending |
| 03-04-02 | 04 | 4 | CONT-03, SEND-01 | T-03-20, T-03-23 | ambiguity refused with candidates; tool surface allow-listed | integration | `pnpm --filter @relay/server exec vitest run test/resolve-contact.test.ts test/tool-surface.test.ts test/message-send.test.ts test/send-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 03-05-01 | 05 | 5 | RECV-01 | T-03-25, T-03-26, T-03-28, T-03-29, T-03-30 | one factual single-link e-mail, throttled, idempotent, never blocking the send | integration | `pnpm --filter @relay/server exec vitest run test/message-notify.test.ts test/message-send.test.ts test/send-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 03-05-02 | 05 | 5 | RECV-01 (return path) | T-03-27 | next allow-list extended with exact identifier formats only | unit + integration | `pnpm --filter @relay/server exec vitest run test/next-url.test.ts test/auth-signin.test.ts` | ✅ extend | ⬜ pending |
| 03-06-01 | 06 | 6 | CONT-01 | T-03-SC, T-03-32, T-03-34, T-03-36, T-03-37 | link displayed once; token hashed; ticket sealed and bound; caps; icons vendored after npm and hash check | integration | `npm view lucide-static@1.84.0 license repository.url dist.integrity scripts --json` then `pnpm --filter @relay/server exec vitest run test/contacts-flow.test.ts test/ui-contract.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 03-06-02 | 06 | 6 | CONT-01 | T-03-31, T-03-33, T-03-35, T-03-38 | POST-only single-use acceptance creating no contact; uniform 404; name only in the untrusted inline box | integration | `pnpm --filter @relay/server exec vitest run test/contacts-flow.test.ts test/ui-contract.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 03-07-01 | 07 | 7 | CONT-01 | T-03-39, T-03-40, T-03-41 | inviter-only confirmation; both rows in one batch or none | integration | `pnpm --filter @relay/server exec vitest run test/contacts-confirm.test.ts test/contacts-flow.test.ts` | ❌ W0 | ⬜ pending |
| 03-07-02 | 07 | 7 | CONT-01 | T-03-42, T-03-43 | contact e-mails carry the verified address only, written with the state they report | integration | `pnpm --filter @relay/server exec vitest run test/contacts-confirm.test.ts test/message-notify.test.ts` | ❌ W0 | ⬜ pending |
| 03-08-01 | 08 | 8 | RECV-02 | T-03-51 | metadata-only decision; conditional UPDATE; honest closed states | integration | `pnpm --filter @relay/server exec vitest run test/message-page.test.ts test/send-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 03-08-02 | 08 | 8 | RECV-06 | T-03-44, T-03-45, T-03-46, T-03-47, T-03-48, T-03-49 | escaped untrusted box, no link or image, invisible-character markers, byte-identical copy and download, hash compared before rendering | integration | `pnpm --filter @relay/server exec vitest run test/message-page.test.ts test/ui-contract.test.ts test/send-tracer.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 03-08-03 | 08 | 8 | CRED-01, RECV-02 | T-03-50 | inbox rows metadata only; counter = distinct sends | integration | `pnpm --filter @relay/server exec vitest run test/inbox.test.ts test/message-page.test.ts test/contacts-flow.test.ts` | ❌ W0 | ⬜ pending |
| 03-09-01 | 09 | 9 | SEC-01 | T-03-52, T-03-53, T-03-54, T-03-55, T-03-57 | rotation by rewrap without touching content; resumable; generator prints to stdout only | integration + CLI | `pnpm --filter @relay/server exec vitest run test/vault.test.ts test/send-tracer.test.ts` and the gen-keyring round trip printing `KEYRING OK` | ❌ W0 | ⬜ pending |
| 03-09-02 | 09 | 9 | SEC-01 | T-03-56 | canary absent from every table, BLOB, log line, e-mail and KV record; present on the recipient's page | integration (end to end) | `pnpm --filter @relay/server exec vitest run test/no-plaintext.test.ts test/log-guard.test.ts` | ❌ W0 | ⬜ pending |
| 03-10-01 | 10 | 10 | SEC-01 | T-03-58 | public promise in the tense of what is delivered; no Claude-reading or deletion claim | integration | `pnpm --filter @relay/server exec vitest run test/securite.test.ts test/installer.test.ts` | ✅ extend | ⬜ pending |
| 03-10-02 | 10 | 10 | CONT-01, SEND-01, RECV-01, RECV-02, RECV-06 | T-03-59 | full journey over real HTTP; smoke prints no secret or content | e2e (local) | `bash apps/server/scripts/smoke-local.sh` | ✅ extend | ⬜ pending |
| 03-10-03 | 10 | 10 | SEC-01, RECV-02 | T-03-60, T-03-61, T-03-62 | page contract sweep, D13 confinement, D17 typography, GET without side effect | integration | `pnpm --filter @relay/server exec vitest run test/ui-pages.test.ts test/trust-confinement.test.ts test/ui-contract.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

Sampling continuity: every task of every plan has at least one automated command; no three consecutive tasks lack one.

---

## Wave 0 Requirements

Phase 3 builds each test with its task (tdd), so Wave 0 is the shared scaffolding the first tasks create:

- [ ] `apps/server/test/phase2-interfaces.test.ts` and the « Interface reconciliation » table of 03-01-SUMMARY.md — phase-2 seams proven before use (03-01 Task 1)
- [ ] Test-only `VAULT_KEYRING` binding, `.dev.vars.example` line, regenerated `worker-configuration.d.ts` (03-01 Task 1)
- [ ] Injectable console sink and `captureConsole()` rewritten to read it (03-02 Task 2, research Pitfall 9)
- [ ] Sample paths for every phase-3 route template in `test/log.test.ts` (03-02 Task 1, research Pitfall 11)
- [ ] `apps/server/test/helpers/phase3.ts`: accounts with a connected Claude, contact pairs, tool calls, sample briefs, SHA-256, row counts (03-03 Task 1)
- [ ] `packages/shared/src/brief.ts` serialisation tests (CRLF, first character, Unicode kept) in `apps/server/test/brief.test.ts` (03-03 Task 1)
- [ ] Migrations 0004 to 0006 applied on an empty base in every test file through the existing setup file (03-01, 03-03)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| « Envoie ce brief à Paul » from claude.ai web, the mobile app, Desktop and Claude Code | SEND-01, CONT-03 | Needs real Claude surfaces (Claude Code works locally; the others need the deployed host) | 03-10 human check items 2 and « après le déploiement » |
| E-mail link opened from a phone's mail app without a session, back to the message after sign-in | RECV-01, RECV-02 | Real mail client and in-app browser | 03-10 human check, after plan 01-07 |
| Copy-and-compare of the SHA-256 on a phone and with `shasum` / `certutil` | RECV-06 | Real devices and OS tools | 03-10 human check item 3 |
| Extra approval prompt caused by `destructiveHint: true` on send_message | SEND-01 (A3) | Depends on Claude's client behaviour | 03-10 human check item 2; observation recorded in the SUMMARY (A3 already decided: the annotation stays) |
| Widths 320/375/414/768, 200 % zoom, keyboard only, screen reader on the decision pages, dark, forced-colors, throttled double submit, nav height at 320 px | RECV-02, CONT-01 (UI) | Visual and assistive-technology checks | 03-10 human check item 4; post-build Critique and accessibility review recorded in 03-10-SUMMARY.md |
| Production `VAULT_KEYRING` generated, backed up and set; remote migrations with triggers accepted | SEC-01, CRED-01 | Deploy-time owner action | 03-VAULT-RUNBOOK.md, user_setup of 03-09, plan 01-07 |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 90s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
