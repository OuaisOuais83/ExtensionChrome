---
phase: "6"
slug: "invitation-par-lien-magique"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-01"
---

# Phase 6 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Sources: 06-RESEARCH.md « Validation Architecture » and 06-UI-SPEC.md « Post-build review gate » and « UI Considerations », mapped onto plans 06-01 to 06-12. Phase 6 builds on phases 3, 4 and 5 as built: 06-01 Task 1 refuses to start until every 03, 04 and 05 SUMMARY exists.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd; D1 and KV shared between the tests of one file, isolated between files; unique e-mails and IPs per test) |
| **Config file** | `apps/server/vitest.config.ts` (06-01 adds `INVITATION_SECRET`, `INVITATIONS_ENABLED` "true", `LEGAL_RESPONSABLE`, `LEGAL_CONTACT_RGPD`); migrations 0012 and 0013 applied by `test/apply-migrations.ts` |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Migrations command** | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` |
| **Configuration check** | `node apps/server/scripts/check-invitation-config.ts` (production vars: flag must be « false » or legal values filled; run by smoke-local.sh) |
| **Real HTTP command** | `bash apps/server/scripts/smoke-local.sh` (invitations on through `.dev.vars`; 06-12 adds the steps invite, landing, proof, claim, confirm, read-invite, share) |
| **Time travel** | `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` (rolling 24 h cap, young account, per-minute IP bucket, read-time expiry between `expires_at` and the hourly run, purge at 21 days, reports at 90 days) |
| **Flag variants** | direct handler or render calls with `{ ...env, INVITATIONS_ENABLED: "false" }` and with empty legal values; two golden tool surfaces (off = phase-5 file unchanged, on = `tool-surface.invitations.golden.json`) |
| **Races** | `Promise.all` rounds (claim, creation under the cap, confirmation of a held send, every phase-6 POST in 06-12) |
| **Privacy scan** | `scanAllTables(needles)` in `test/helpers/phase6.ts`: instr over every TEXT and BLOB column of every table for the address, token, code and brief canary |
| **Scheduled run** | the Worker's scheduled export through the phase-4/5 harness |
| **Estimated runtime** | ~240 seconds full suite (phase 5 ~180 s plus about 18 new files), 4–25 s per file, ~120 s for the local smoke |

---

## Sampling Rate

- **After every task commit:** the quick command on the test files the task touched (listed in each task's `<verify>`)
- **After every plan wave:** the full suite command, plus `bash apps/server/scripts/smoke-local.sh` (every plan runs it in its last task)
- **Before `/gsd-verify-work`:** full suite and local smoke green; configuration check prints « invitation config OK (flag false) »; CI green on the pushed head; the 06-12 human check answered; deploy-time and legal items recorded or carried
- **Max feedback latency:** 240 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 06-01-01 | 01 | 1 | INV-01, INV-02, INV-04 (Wave 0 for all) | T-06-SC-01 | phase-3/4/5 seams proven; pending_send DDL and inbound keys recorded | integration | `pnpm --filter @relay/server exec vitest run test/phase5-interfaces.test.ts test/phase4-interfaces.test.ts test/phase3-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 06-01-02 | 01 | 1 | INV-04, INV-02 | T-06-01, T-06-02, T-06-03 | flag off in production, fail-closed on unresolved legal values; no clear address, token or code column | integration + script | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` then `node apps/server/scripts/check-invitation-config.ts` then `pnpm --filter @relay/server exec vitest run test/invitation-config.test.ts test/phase5-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 06-02-01 | 02 | 2 | INV-01, INV-02 | T-06-SC-02, T-06-06 | derived token and code, HMAC and hint, message id, share builders; no encryption outside the Vault | unit (TDD) | `pnpm --filter @relay/server exec vitest run test/invite-crypto.test.ts test/invitation-config.test.ts` | ❌ W0 | ⬜ pending |
| 06-02-02 | 02 | 2 | INV-01, INV-02 | T-06-04, T-06-05 | log templates and enum-only events; anchored next allow-list | unit (TDD) | `pnpm --filter @relay/server exec vitest run test/log.test.ts test/next-url.test.ts test/log-guard.test.ts test/auth-signin.test.ts` | ✅ extend | ⬜ pending |
| 06-03-01 | 03 | 3 | INV-01, INV-02, INV-03 | T-06-SC-03, T-06-07, T-06-09, T-06-10, T-06-11, T-06-13, T-06-14 | tracer: sealed row, no mail to invitee, bound proof, guarded claim, release batch, same SHA-256; tainted → no link | integration (tracer) | `pnpm --filter @relay/server exec vitest run test/invite-tracer.test.ts test/contacts-confirm.test.ts test/contacts-flow.test.ts test/message-send.test.ts test/tool-surface.test.ts` | ❌ W0 | ⬜ pending |
| 06-03-02 | 03 | 3 | INV-02 | T-06-08, T-06-12 | GET/HEAD never write; generic title; no preview tags; no-store, no-referrer, noindex, DENY | integration | `pnpm --filter @relay/server exec vitest run test/invite-scanner.test.ts test/invite-tracer.test.ts test/ui-pages.test.ts` | ❌ W0 | ⬜ pending |
| 06-04-01 | 04 | 4 | INV-02 | T-06-SC-04, T-06-15, T-06-18, T-06-19 | five-fact landing, own-address carve-out, uniform neutral page, P41 before any read | integration | `pnpm --filter @relay/server exec vitest run test/invite-landing.test.ts test/invite-scanner.test.ts test/invite-tracer.test.ts test/ui-contract.test.ts` | ❌ W0 | ⬜ pending |
| 06-04-02 | 04 | 4 | INV-02 | T-06-16, T-06-17, T-06-20 | uniform proof request, per-IP limit before lookup, 5 OTP per invitation, no address in URLs | integration | `pnpm --filter @relay/server exec vitest run test/invite-proof.test.ts test/invite-landing.test.ts test/auth-signin.test.ts test/next-url.test.ts test/invite-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 06-05-01 | 05 | 5 | INV-02, INV-03 | T-06-SC-05, T-06-21, T-06-22, T-06-23, T-06-25 | claim bound to verified HMAC; one winner; blocks both directions invisible to the blocked; name confined | integration (race) | `pnpm --filter @relay/server exec vitest run test/invite-claim.test.ts test/invite-tracer.test.ts test/contacts-flow.test.ts test/contacts-confirm.test.ts test/contact-end.test.ts test/recontact.test.ts` | ❌ W0 | ⬜ pending |
| 06-05-02 | 05 | 5 | INV-02 | T-06-24 | backup code: normalisation, uniform 400, 429 per IP, class set | integration | `pnpm --filter @relay/server exec vitest run test/invite-code.test.ts test/phase5-interfaces.test.ts test/ui-contract.test.ts test/invite-landing.test.ts` | ❌ W0 | ⬜ pending |
| 06-06-01 | 06 | 6 | INV-02, INV-04 | T-06-SC-06, T-06-26, T-06-27, T-06-28, T-06-29 | refuse and report without account; erasure in batch; opt-out only proven and ticked; one report per invitation | integration | `pnpm --filter @relay/server exec vitest run test/invite-decline.test.ts test/phase5-interfaces.test.ts test/ui-contract.test.ts test/invite-landing.test.ts test/invite-claim.test.ts` | ❌ W0 | ⬜ pending |
| 06-06-02 | 06 | 6 | INV-02 | T-06-30 | notice only when open, legal values from configuration | integration | `pnpm --filter @relay/server exec vitest run test/securite.test.ts test/invite-landing.test.ts` | ✅ extend | ⬜ pending |
| 06-07-01 | 07 | 7 | INV-01 | T-06-SC-07, T-06-32, T-06-33, T-06-35 | D75 order; existing accounts = strangers; flag-off surface byte-identical | integration + golden | `pnpm --filter @relay/server exec vitest run test/invite-create.test.ts test/tool-surface.test.ts test/invite-tracer.test.ts test/message-send.test.ts test/send-tracer.test.ts` then `git diff --exit-code -- apps/server/test/tool-surface.golden.json` | ❌ W0 / ✅ extend | ⬜ pending |
| 06-07-02 | 07 | 7 | INV-04 | T-06-31, T-06-32 | caps inside the INSERT; concurrency; inert rows; service limit identical for suspension and breaker | integration (race) | `pnpm --filter @relay/server exec vitest run test/invite-caps.test.ts test/invite-create.test.ts test/limits.test.ts test/credits-ledger.test.ts` | ❌ W0 | ⬜ pending |
| 06-07-03 | 07 | 7 | INV-01 | T-06-34 | URL allow-list and distinct-URL bounds; must-never-appear set | unit | `pnpm --filter @relay/server exec vitest run test/model-text.test.ts test/invite-create.test.ts test/assume-breach.test.ts` | ✅ extend | ⬜ pending |
| 06-08-01 | 08 | 8 | INV-01 | T-06-SC-08, T-06-36, T-06-37, T-06-38, T-06-39, T-06-40 | share page IDOR-safe; D74 words; retire erases in batch | integration | `pnpm --filter @relay/server exec vitest run test/invite-share.test.ts test/invite-tracer.test.ts test/invite-create.test.ts` | ❌ W0 | ⬜ pending |
| 06-08-02 | 08 | 8 | INV-04, INV-01 | T-06-37 | /contacts section, counter against applicable cap, service-limit sentence identical | integration | `pnpm --filter @relay/server exec vitest run test/invite-contacts.test.ts test/invite-share.test.ts test/contacts-flow.test.ts test/contacts-confirm.test.ts test/invite-claim.test.ts` | ❌ W0 | ⬜ pending |
| 06-09-01 | 09 | 9 | INV-01 | T-06-SC-09, T-06-41, T-06-42, T-06-43 | taint first; held invitation send with sealed address; pending_send rebuild preserves rows | integration + migration | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` then `pnpm --filter @relay/server exec vitest run test/invite-egress.test.ts test/egress-gate.test.ts test/confirm-page.test.ts test/invite-create.test.ts test/phase5-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 06-09-02 | 09 | 9 | INV-01 | T-06-44, T-06-45 | exact address shown before confirmation; creation and pending closure in one batch | integration (race) | `pnpm --filter @relay/server exec vitest run test/invite-confirmer.test.ts test/invite-egress.test.ts test/confirm-page.test.ts test/pending-list.test.ts test/invite-share.test.ts` | ❌ W0 | ⬜ pending |
| 06-10-01 | 10 | 10 | INV-03 | T-06-SC-10, T-06-46, T-06-47, T-06-50 | verified address before release; refusal erases; expired claim cannot be decided | integration | `pnpm --filter @relay/server exec vitest run test/invite-confirm.test.ts test/contacts-confirm.test.ts test/invite-tracer.test.ts test/invite-share.test.ts` | ❌ W0 | ⬜ pending |
| 06-10-02 | 10 | 10 | INV-03 | T-06-48 | two e-mail variants, one link, no content; nothing to an address that did not ask | integration | `pnpm --filter @relay/server exec vitest run test/invite-mail.test.ts test/message-notify.test.ts test/invite-confirm.test.ts test/no-plaintext.test.ts` | ❌ W0 | ⬜ pending |
| 06-10-03 | 10 | 10 | INV-03 | T-06-49 | guide variants; web read and Claude read with the same hash | integration | `pnpm --filter @relay/server exec vitest run test/invite-guide.test.ts test/invite-confirm.test.ts test/installer.test.ts test/list-inbox.test.ts test/open-message.test.ts` | ❌ W0 | ⬜ pending |
| 06-11-01 | 11 | 11 | INV-01 | T-06-SC-11, T-06-54 | invitations in /envois and list_sent, no link in Claude's list | integration | `pnpm --filter @relay/server exec vitest run test/invite-sent.test.ts test/list-sent.test.ts test/envois-pages.test.ts test/recall-tracer.test.ts test/tool-surface.test.ts` | ❌ W0 | ⬜ pending |
| 06-11-02 | 11 | 11 | INV-03 | T-06-51, T-06-52, T-06-53, T-06-55 | hourly expiry, erasure, purge, report retention; rewrap of held briefs | integration (scheduled) | `pnpm --filter @relay/server exec vitest run test/invite-retention.test.ts test/retention.test.ts test/vault.test.ts test/egress-gate.test.ts` | ❌ W0 | ⬜ pending |
| 06-11-03 | 11 | 11 | INV-01, INV-03 | T-06-51 | gate 9b read-time expiry on every surface; erasure on every closing path | integration (time travel) | `pnpm --filter @relay/server exec vitest run test/invite-expiry.test.ts test/invite-retention.test.ts test/invite-share.test.ts test/invite-contacts.test.ts test/invite-confirm.test.ts` | ❌ W0 | ⬜ pending |
| 06-12-01 | 12 | 12 | INV-01 → INV-04 | T-06-SC-12, T-06-59 | two-sided journey over real HTTP, nothing sensitive printed | smoke | `bash apps/server/scripts/smoke-local.sh` | ✅ extend | ⬜ pending |
| 06-12-02 | 12 | 12 | INV-01 → INV-04 | T-06-56, T-06-57, T-06-58, T-06-60 | page contract, confinement, uniformity, wording, double submit, privacy scan, log canary, review gate | integration + review | `pnpm --filter @relay/server exec vitest run test/ui-pages.test.ts test/trust-confinement.test.ts test/phase6-guards.test.ts test/phase6-log-canary.test.ts test/ui-contract.test.ts test/phase5-interfaces.test.ts` then `node apps/server/scripts/check-invitation-config.ts` | ❌ W0 / ✅ extend | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] Precondition: 03-01..03-10, 04-01..04-12 and 05-01..05-09 SUMMARY files exist (06-01 Task 1 stops otherwise)
- [ ] `apps/server/test/phase5-interfaces.test.ts` and the « Interface reconciliation » table of 06-01-SUMMARY.md — phase-3/4/5 seams proven before use; pending_send DDL and its inbound keys recorded (06-01 Task 1)
- [ ] Migration `0012_invitations.sql` (renumbered after the highest existing one if needed) applied on an empty base in every test file through the existing setup file (06-01 Task 2)
- [ ] Bindings `INVITATION_SECRET`, `INVITATIONS_ENABLED`, `LEGAL_RESPONSABLE`, `LEGAL_CONTACT_RGPD` in `vitest.config.ts`, `.dev.vars.example`, regenerated `worker-configuration.d.ts`; `scripts/check-invitation-config.ts` run by smoke-local.sh (06-01 Task 2)
- [ ] `apps/server/test/invite-crypto.test.ts` (06-02 Task 1, RED first) and the phase-6 log and next cases (06-02 Task 2, RED first)
- [ ] `apps/server/test/helpers/phase6.ts`: inviteByTool, proveMailbox, acceptInvitation, invitationRow, scanAllTables (06-03 Task 1)
- [ ] Golden `apps/server/test/tool-surface.invitations.golden.json` generated and reviewed; `tool-surface.golden.json` unchanged (06-07 Task 1)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Link sent through WhatsApp and opened in its in-app browser; code read from a mail app on the same phone; split session copy on /premiers-pas | INV-02, INV-03 | Real devices and apps (research A5, Pitfall 7) | 06-12 human check « Après le déploiement » |
| WhatsApp and iMessage preview cards show the generic title and no image | INV-02 | Real messaging apps (research A4) | 06-12 human check « Après le déploiement » |
| Free account whose custom-connector slot is taken, Team non-Owner: wording of the no-install path | INV-03 | Real Claude accounts (inherits phase-2 [À CONFIRMER]) | 06-12 human check « Après le déploiement » |
| « Lis mes messages HopBrief » in a Claude connected to the invitee's new account on web, Desktop and mobile | INV-03 | Real Claude surfaces on the deployed host (Claude Code works locally) | 06-12 human check item 3 locally, the rest after plan 01-07 |
| Widths 320/375/414/768, 200 % zoom, keyboard only, VoiceOver or TalkBack on P33, P35, P38, P44, dark, forced-colors, throttled double submit on every POST | INV-01 → INV-04 (UI backstops) | Visual and assistive-technology checks | 06-12 human check item 5; Critique, Hallmark and accessibility review recorded in 06-12-SUMMARY.md |
| Legal review of the landing notice and /securite#invitations, then LEGAL_RESPONSABLE, LEGAL_CONTACT_RGPD and INVITATIONS_ENABLED set in production | INV-01 (owner decision) | Lawyer and owner action; the flag stays « false » until then | 06-12 human check « Après le déploiement et la relecture juridique »; the configuration check refuses true with unresolved values |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 240s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
