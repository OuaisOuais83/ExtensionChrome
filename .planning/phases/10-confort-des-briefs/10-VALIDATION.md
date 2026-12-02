---
phase: "10"
slug: "confort-des-briefs"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: true
wave_0_complete: false
created: "2026-12-02"
---

# Phase 10 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: 10-RESEARCH.md « Validation Architecture », 10-UI-SPEC.md « Post-build review gate », mapped onto plans 10-01 to 10-12.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd, D1/KV per file); `node --test` scripts unchanged |
| **Config file** | `apps/server/vitest.config.ts`; migrations (0017 added by 10-02) applied by `test/apply-migrations.ts` |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Migrations command** | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` (local only, never `--remote`) |
| **Real HTTP command** | `bash apps/server/scripts/smoke-local.sh` (10-12 adds the phase-10 steps) |
| **Time travel** | `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` (read-once unread past 30 days; previous version expired before the decision; held list request past 30 minutes) |
| **Production safety** | `git diff --quiet 528e646 -- apps/server/wrangler.jsonc` in every plan; no deploy, no remote command |
| **Estimated runtime** | ~300 s full suite (corpus replay grows by the phase-10 describe), 4–40 s per file, ~150 s local smoke |

---

## Sampling Rate

- **After every task commit:** the quick command on the files listed in the task's `<verify>`
- **After every plan:** the full suite command (every plan's last verify)
- **Before `/gsd-verify-work`:** full suite and local smoke green; owner checks recorded in WINDOWS.md
- **Max feedback latency:** 300 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 10-01-01 | 01 | 1 | all (Wave 0) | — | seams proven | integration | `vitest run test/phase10-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 10-01-02 | 01 | 1 | BRIEF-03, 05, 02 | T-10-01..05 | v1 hash unchanged; refusals without echo; closed log enums | unit | `vitest run test/brief-actions.test.ts test/brief-templates.test.ts test/log.test.ts test/brief.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 10-02-01 | 02 | 2 | all | T-10-06..09 | schema without content; rebuild keeps rows, indexes, keys | integration + migration | migrations command, then `vitest run test/phase10-interfaces.test.ts test/invite-egress.test.ts test/phase9-interfaces.test.ts` | ✅ extend | ⬜ pending |
| 10-02-02 | 02 | 2 | BRIEF-01, 02 | — | caps in one object | unit | `vitest run test/egress-gate.test.ts` | ✅ extend | ⬜ pending |
| 10-03-01 | 03 | 3 | BRIEF-03, 04, 05 | T-10-11..13 | options carried; phase-3 ids unchanged | integration | `vitest run test/brief-options.test.ts test/send-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 10-03-02 | 03 | 3 | BRIEF-03, 04, 05 | T-10-10 | what is confirmed is what leaves | integration | `vitest run test/brief-options.test.ts test/confirm-page.test.ts` | ✅ extend | ⬜ pending |
| 10-04-01 | 04 | 4 | BRIEF-05, 03, 04 | T-10-14..16, T-10-18 | additive surface; server-authored template text | e2e in-process | `vitest run test/brief-template-tracer.test.ts test/tool-surface.test.ts test/phase5-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 10-04-02 | 04 | 4 | BRIEF-04, 05 | T-10-17 | options visible before every decision | integration | `vitest run test/brief-template-tracer.test.ts test/confirm-page.test.ts test/message-page.test.ts test/list-inbox.test.ts` | ✅ extend | ⬜ pending |
| 10-05-01 | 05 | 5 | BRIEF-04 | T-10-19, T-10-20, T-10-23 | read once, erased in the same batch; concurrency | integration + time travel | `vitest run test/read-once.test.ts test/open-message.test.ts test/recall-semantics.test.ts` | ❌ W0 | ⬜ pending |
| 10-05-02 | 05 | 5 | BRIEF-04 | T-10-21, T-10-22, T-10-24 | no text on GET; no-store; sender cannot re-read | integration | `vitest run test/read-once.test.ts test/copy-csp.test.ts test/envois-pages.test.ts` | ✅ extend | ⬜ pending |
| 10-06-01 | 06 | 6 | BRIEF-01 | T-10-25..27 | fixed recipient; uniform refusal; previous re-checked in the INSERT | integration | `vitest run test/brief-version.test.ts test/reply-core.test.ts` | ❌ W0 | ⬜ pending |
| 10-06-02 | 06 | 6 | BRIEF-01 | T-10-28, T-10-29 | after-read hold; diff escaped; golden reviewed | e2e in-process | `vitest run test/brief-version.test.ts test/tool-surface.test.ts test/reply-always-held.test.ts` | ✅ extend | ⬜ pending |
| 10-07-01 | 07 | 7 | BRIEF-01 | T-10-30..32, T-10-34 | only the latest version reaches Claude; earlier text erased at acceptance | integration | `vitest run test/version-reads.test.ts test/open-message.test.ts test/pending-line.test.ts` | ❌ W0 | ⬜ pending |
| 10-07-02 | 07 | 7 | BRIEF-01 | T-10-33 | diff from the same sender only | integration | `vitest run test/version-reads.test.ts test/envois-pages.test.ts test/copy-csp.test.ts` | ✅ extend | ⬜ pending |
| 10-08-01 | 08 | 8 | BRIEF-02 | T-10-35, T-10-38 | confirmed contacts only; owner in every WHERE | integration | `vitest run test/send-lists.test.ts` | ❌ W0 | ⬜ pending |
| 10-08-02 | 08 | 8 | BRIEF-02 | T-10-36, T-10-37 | owner-only pages; same origin; name nowhere else | integration | `vitest run test/send-lists.test.ts test/next-url.test.ts test/copy-csp.test.ts` | ✅ extend | ⬜ pending |
| 10-09-01 | 09 | 9 | BRIEF-02 | T-10-39, T-10-40 | always held; no member data to Claude | e2e in-process | `vitest run test/list-send.test.ts test/tool-surface.test.ts test/reply-always-held.test.ts` | ❌ W0 | ⬜ pending |
| 10-09-02 | 09 | 9 | BRIEF-02 | T-10-41..45 | digest re-check; per-member caps; privacy toward members | integration | `vitest run test/list-send.test.ts test/limits.test.ts test/confirm-page.test.ts` | ✅ extend | ⬜ pending |
| 10-10-01 | 10 | 10 | BRIEF-03 | T-10-47..50 | web-only progress and consent, recipient only | integration | `vitest run test/action-progress.test.ts test/message-page.test.ts` | ❌ W0 | ⬜ pending |
| 10-10-02 | 10 | 10 | BRIEF-03 | T-10-46 | sender sees nothing without consent | integration | `vitest run test/action-progress.test.ts test/envois-pages.test.ts test/list-sent.test.ts` | ✅ extend | ⬜ pending |
| 10-11-01 | 11 | 11 | BRIEF-05, 02, 03, 04 | T-10-51, T-10-52, T-10-54, T-10-55 | web composer always held; body bound | integration | `vitest run test/brief-composer.test.ts test/copy-csp.test.ts` | ❌ W0 | ⬜ pending |
| 10-11-02 | 11 | 11 | BRIEF-01 | T-10-53 | prefill only of the sender's own shown text | integration | `vitest run test/brief-composer.test.ts test/brief-version.test.ts test/envois-pages.test.ts` | ✅ extend | ⬜ pending |
| 10-12-01 | 12 | 12 | all | T-10-56, T-10-57 | corpus replay; canaries; erasure at rest; rotation | assume-breach | `vitest run test/assume-breach.test.ts test/brief-comfort-log-canary.test.ts test/no-plaintext.test.ts test/vault.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 10-12-02 | 12 | 12 | all | T-10-58..60 | honest security page; installer guidance; real HTTP; no deploy | smoke + full | `bash apps/server/scripts/smoke-local.sh` + full suite + `git diff --quiet 528e646 -- apps/server/wrangler.jsonc` | ✅ extend | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `apps/server/test/phase10-interfaces.test.ts` — seams (10-01), schema 0017 (10-02)
- [ ] `apps/server/test/brief-actions.test.ts`, `apps/server/test/brief-templates.test.ts` — shared rules (10-01)
- [ ] `apps/server/test/helpers/phase10.ts` — briefPair, templatedBrief, withActions, committedBrief, heldBrief (10-03), committedVersion (10-06), listOf (10-08)

Every later test file is created RED by the task that needs it.

---

## Requirement → test map

| Requirement | Roadmap criterion | Tests |
|-------------|-------------------|-------|
| BRIEF-01 | 1 | `brief-version.test.ts`, `version-reads.test.ts`, `brief-composer.test.ts` (version) |
| BRIEF-02 | 2 | `send-lists.test.ts`, `list-send.test.ts`, `brief-composer.test.ts` (list) |
| BRIEF-03 | 3 | `brief-actions.test.ts`, `brief-options.test.ts`, `action-progress.test.ts` |
| BRIEF-04 | 4 | `read-once.test.ts`, `brief-template-tracer.test.ts` (announcement) |
| BRIEF-05 | 5 | `brief-templates.test.ts`, `brief-template-tracer.test.ts`, `brief-composer.test.ts` |
| I3 / I5 / I6 | — | `assume-breach.test.ts` (phase-10 describe), `brief-comfort-log-canary.test.ts`, `no-plaintext.test.ts` |

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Wording of the three templates | BRIEF-05 | owner's product decision | Read `packages/shared/src/brief-templates.ts` and `/briefs/nouveau?modele=…`; approve or edit the headings and guidance |
| Real claude.ai flows (template from Claude, a version, a list send, a read-once read by Claude) | BRIEF-01..05 | needs a real Claude | From claude.ai web and mobile: ask for each; compare the empreinte on `/confirmer` and the recipient pages |
| Screen readers, keyboard, 320 px, 200 % zoom, forced colours, both themes on `/listes`, `/listes/:id`, `/briefs/nouveau`, `/confirmer` (list, version), `/messages/:id` (version, read-once, actions), `/envois/:id` (progress) | all | assistive technology | VoiceOver / TalkBack pass; record findings in WINDOWS.md |
| Remote application of migration 0017 (pending_send rebuild) | all | production database, owner-run | At the next deploy: time-travel bookmark first, then `wrangler d1 migrations apply --remote`, then the public smoke |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 300 s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** approved 2026-12-02 (planning delegate, inline)
