---
phase: "9"
slug: "partage-de-skills-tranche-a"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: true
wave_0_complete: false
created: "2026-12-02"
---

# Phase 9 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: 09-RESEARCH.md « Validation Architecture », 09-UI-SPEC.md « Post-build review gate », mapped onto plans 09-01 to 09-10.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd, D1/KV per file); `node --test` for scripts (push scripts, copier, and the new `scripts/skill-zip.test.ts` which runs `unzip -t` and `python3 -I -m zipfile -t`) |
| **Config file** | `apps/server/vitest.config.ts`; migrations (0016 added by 09-02) applied by `test/apply-migrations.ts` |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Script tests** | `cd apps/server && node --test scripts/push-scripts.test.ts scripts/copier-script.test.ts scripts/skill-zip.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Migrations command** | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` (local only, never `--remote`) |
| **Real HTTP command** | `bash apps/server/scripts/smoke-local.sh` (09-10 adds the skill steps) |
| **Time travel** | `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` (hold at t0 + 3 h and t0 + 40 days; archive after the 30-day message expiry) |
| **Estimated runtime** | ~280 s full suite (corpus replay grows by the skill describe), 4–40 s per file, ~120 s local smoke |

---

## Sampling Rate

- **After every task commit:** the quick command on the files listed in the task's `<verify>`
- **After every plan:** the full suite command (every plan's last verify)
- **Before `/gsd-verify-work`:** full suite, script tests and local smoke green; owner checks recorded in WINDOWS.md
- **Max feedback latency:** 280 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 09-01-01 | 01 | 1 | SKILL-01 (Wave 0) | — | seams proven | integration | `vitest run test/phase9-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 09-01-02 | 01 | 1 | SKILL-01 | T-09-01..06 | named rules, no echo, canonical v3; log enums closed | unit | `vitest run test/skill-model.test.ts test/log.test.ts test/brief.test.ts test/reply-content.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 09-02-01 | 02 | 2 | SKILL-01 | T-09-07..09 | flags without verdict; bounded diff; valid stored zip | unit + node script | `vitest run test/skill-scan.test.ts test/line-diff.test.ts test/skill-zip.test.ts` + `node --test scripts/skill-zip.test.ts` | ❌ W0 | ⬜ pending |
| 09-02-02 | 02 | 2 | SKILL-01 | T-09-10, T-09-11 | schema without plaintext; notification rebuild keeps rows and indexes | integration | migrations command, then `vitest run test/phase9-interfaces.test.ts test/phase4-interfaces.test.ts` | ✅ extend | ⬜ pending |
| 09-03-01 | 03 | 3 | SKILL-01 | T-09-13 | version and payload agree or fail closed; briefs and replies unchanged | integration | `vitest run test/skill-core.test.ts test/reply-core.test.ts test/reply-content.test.ts test/confirm-page.test.ts` | ❌ W0 | ⬜ pending |
| 09-03-02 | 03 | 3 | SKILL-01 | T-09-12, T-09-14, T-09-15 | contacts only; hash proven before send; accept closed to skills | integration | `vitest run test/skill-core.test.ts test/message-page.test.ts test/confirm-page.test.ts` | ✅ extend | ⬜ pending |
| 09-04-01 | 04 | 4 | SKILL-01 | T-09-16..18, T-09-20 | always held; server-authored texts; golden additions only; stricter forbidden names | e2e in-process | `vitest run test/skill-tracer.test.ts test/tool-surface.test.ts test/reply-always-held.test.ts test/model-text.test.ts` | ❌ W0 | ⬜ pending |
| 09-04-02 | 04 | 4 | SKILL-01 | T-09-19 | sender confirmation shows exact raw text, flags, manifest; script-free | integration | `vitest run test/skill-tracer.test.ts test/confirm-page.test.ts test/installer.test.ts test/design-invariants.test.ts` | ✅ extend | ⬜ pending |
| 09-05-01 | 05 | 5 | SKILL-01 | T-09-21..25 | web deposit: origin, contacts only, size bound, file rule, held | integration | `vitest run test/skill-deposit.test.ts test/design-invariants.test.ts` | ❌ W0 | ⬜ pending |
| 09-05-02 | 05 | 5 | SKILL-01 | — | entry link; page sweep | integration | `vitest run test/envois-pages.test.ts test/ui-pages.test.ts test/copy-csp.test.ts` | ✅ extend | ⬜ pending |
| 09-06-01 | 06 | 6 | SKILL-01 | T-09-26, T-09-27, T-09-29, T-09-31 | preview raw and marked; atomic web install | integration | `vitest run test/skill-install.test.ts test/message-page.test.ts test/recv03-guard.test.ts` | ❌ W0 | ⬜ pending |
| 09-06-02 | 06 | 6 | SKILL-01 | T-09-28, T-09-30 | archive = reviewed text; owner only; counted guide | integration | `vitest run test/skill-install.test.ts test/ui-pages.test.ts test/copy-csp.test.ts` | ✅ extend | ⬜ pending |
| 09-07-01 | 07 | 7 | SKILL-01 | T-09-32..34 | metadata before install; data in envelope after | integration | `vitest run test/skill-reads.test.ts test/list-inbox.test.ts test/list-sent.test.ts test/open-message.test.ts` | ❌ W0 | ⬜ pending |
| 09-07-02 | 07 | 7 | SKILL-01 | T-09-35, T-09-36 | lists, /skills, recall closed to skills | integration | `vitest run test/skill-reads.test.ts test/envois-pages.test.ts test/ui-pages.test.ts test/copy-csp.test.ts` | ✅ extend | ⬜ pending |
| 09-08-01 | 08 | 8 | SKILL-01 | T-09-37..39, T-09-42 | hold while installed, at 3 h and 40 days; cause texts | time travel | `vitest run test/skill-hold.test.ts test/egress-gate.test.ts test/set-reminders.test.ts` | ❌ W0 | ⬜ pending |
| 09-08-02 | 08 | 8 | SKILL-01 | T-09-40, T-09-41 | mark removed (checkbox, same origin); /confirmer notice | integration | `vitest run test/skill-hold.test.ts test/confirm-page.test.ts test/copy-csp.test.ts` | ✅ extend | ⬜ pending |
| 09-09-01 | 09 | 9 | SKILL-01 | T-09-43, T-09-44 | versions: diff, no automatic update, replacement on install | integration | `vitest run test/skill-versions.test.ts test/skill-hold.test.ts` | ❌ W0 | ⬜ pending |
| 09-09-02 | 09 | 9 | SKILL-01 | T-09-45..48 | withdrawal keeps the hold; e-mail metadata only; rewrap | integration | `vitest run test/skill-withdraw.test.ts test/vault.test.ts test/recall-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 09-10-01 | 10 | 10 | SKILL-01 | T-09-49, T-09-50 | corpus replay through skills; canary journey | assume-breach | `vitest run test/assume-breach.test.ts test/skill-log-canary.test.ts test/no-plaintext.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 09-10-02 | 10 | 10 | SKILL-01 | T-09-51..53 | security page; real HTTP; no deploy | smoke + full | `bash apps/server/scripts/smoke-local.sh` + full suite + `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc` | ✅ extend | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `apps/server/test/phase9-interfaces.test.ts` — seams (09-01) and schema 0016 (09-02)
- [ ] `apps/server/test/skill-model.test.ts` — the shared skill model (09-01)
- [ ] `apps/server/test/helpers/phase9.ts` — skillPair, sampleSkill, commitSkill, heldSkill, deliveredSkill (09-03, 09-06)
- [ ] `apps/server/test/helpers/zip-reader.ts` — independent ZIP reader (09-02)

Every later test file is created RED by the task that needs it.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Import of the generated .zip into claude.ai (web, Desktop) and arrival in Claude Code | SKILL-01 criterion 3 | real accounts; menu labels may change | Download from /skills/<id>, follow the guide, count the steps, take screenshots; check `~/.claude/skills/synced/` or the skill list in Claude Code |
| Free plan import | SKILL-01 | contradictory official pages | Try the import on a Free account |
| Faithful copy of a long SKILL.md by Claude into share_skill | SKILL-01 criterion 1 | needs a real Claude | Ask « envoie ma skill X à Paul » with a 20 000-character skill; compare the empreinte on /confirmer with `sha256sum SKILL.md` |
| Screen readers, keyboard, 320 px, 200 % zoom, forced colours, both themes on the preview, installed page, deposit and sender confirmation | SKILL-01 | assistive technology | VoiceOver / TalkBack pass; record findings in WINDOWS.md |
| Withdrawal e-mail rendering and link | SKILL-01 criterion 5 | real inboxes | Withdraw a test skill; open the e-mail in Gmail and Outlook |
| Directory policy question (2.F / 1.G) | — | Anthropic answer | Add the question to the planned e-mail to mcp-review@anthropic.com |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 300 s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** approved 2026-12-02 (planning delegate, inline)
