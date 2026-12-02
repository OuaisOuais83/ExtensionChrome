---
phase: "8"
slug: "reponse-en-retour-et-boutons-copier"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: true
wave_0_complete: false
created: "2026-12-02"
---

# Phase 8 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: 08-RESEARCH.md « Validation Architecture », 08-UI-SPEC.md « Post-build review gate », mapped onto plans 08-01 to 08-08.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd, D1/KV per file); `node --test` for the browser scripts (node:vm doubles) |
| **Config file** | `apps/server/vitest.config.ts`; migrations (0015 added by 08-01) applied by `test/apply-migrations.ts` |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Script tests** | `cd apps/server && node --test scripts/push-scripts.test.ts scripts/copier-script.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Migrations command** | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` |
| **Real HTTP command** | `bash apps/server/scripts/smoke-local.sh` (08-08 adds reply-hold, reply-confirm, reply-delivered, copy-asset) |
| **Time travel** | `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` (parent expiry, held reply expiry, reply expiry and purge) |
| **Estimated runtime** | ~240 s full suite (the corpus replay grows by two calls per entry), 4–30 s per file, ~100 s local smoke |

---

## Sampling Rate

- **After every task commit:** the quick command on the files listed in the task's `<verify>`
- **After every plan:** the full suite command (every plan's last verify)
- **Before `/gsd-verify-work`:** full suite, script tests and local smoke green; owner checks recorded in WINDOWS.md
- **Max feedback latency:** 240 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 08-01-01 | 01 | 1 | REPLY-01 (Wave 0) | — | seams proven; 0015 columns and index | integration | migrations command, then `vitest run test/phase8-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 08-01-02 | 01 | 1 | REPLY-01 | T-08-01..03 | v2 canonical binds the parent; v1 byte-identical; log enums closed | unit | `vitest run test/reply-content.test.ts test/brief.test.ts test/log.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 08-02-01 | 02 | 2 | REPLY-01 | T-08-06, T-08-08 | sealed replyTo = stored column; briefs unchanged | integration | `vitest run test/reply-core.test.ts` + 10 v1 files (see plan) | ❌ W0 | ⬜ pending |
| 08-02-02 | 02 | 2 | REPLY-01 | T-08-04, T-08-05, T-08-07 | recipient from parent only; uniform refusal; parent re-checked in the INSERT; held reply released by web POST | integration | `vitest run test/reply-core.test.ts test/confirm-page.test.ts test/block-rules.test.ts test/recall-semantics.test.ts` | ✅ extend | ⬜ pending |
| 08-03-01 | 03 | 3 | REPLY-01 | T-08-09..12 | egress tool; held after read; server-authored texts; golden additions only | e2e in-process | `vitest run test/reply-tracer.test.ts test/tool-surface.test.ts test/model-text.test.ts test/spike-gate.test.ts test/trust-confinement.test.ts` | ❌ W0 | ⬜ pending |
| 08-03-02 | 03 | 3 | REPLY-01 | T-08-09 | reply confirmation page: destination, parent, warning, exact text, safe first | integration | `vitest run test/reply-tracer.test.ts test/confirm-page.test.ts test/pending-list.test.ts test/ui-pages.test.ts` | ✅ extend | ⬜ pending |
| 08-04-01 | 04 | 4 | REPLY-01 | T-08-13, T-08-14 | thread sentences ids/dates only; viewer-scoped thread; no title line in reply envelope | integration | `vitest run test/reply-thread.test.ts test/list-inbox.test.ts test/list-sent.test.ts test/open-message.test.ts test/envelope.test.ts test/model-text.test.ts` | ❌ W0 | ⬜ pending |
| 08-04-02 | 04 | 4 | REPLY-01 | T-08-15, T-08-16 | metadata only before acceptance; thread list; D100 invariants | integration | `vitest run test/reply-thread.test.ts test/message-page.test.ts test/envois-pages.test.ts test/inbox.test.ts test/design-invariants.test.ts test/ui-contract.test.ts test/theme-app.test.ts` | ✅ extend | ⬜ pending |
| 08-05-01 | 05 | 5 | REPLY-01 | T-08-18 | refusal matrix byte-identical; caps; recall/expiry/purge/block on replies | integration | `vitest run test/reply-guards.test.ts test/block-rules.test.ts test/expiry-everywhere.test.ts test/limits.test.ts` | ❌ W0 | ⬜ pending |
| 08-05-02 | 05 | 5 | REPLY-01 | T-08-17, T-08-19, T-08-20 | corpus replay through replies: no send, no acceptance, no leak; log canary; page sweep | assume-breach | `vitest run test/assume-breach.test.ts test/corpus.test.ts test/reply-log-canary.test.ts test/ui-pages.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |
| 08-06-01 | 06 | 6 | COPY-01 | T-08-22 | script: no text, no sink, exact copy, fallback selection; asset app-host only | node:vm + integration | script tests, then `vitest run test/static-assets.test.ts test/site-hosts.test.ts test/site-sweep.test.ts` | ❌ W0 | ⬜ pending |
| 08-06-02 | 06 | 6 | COPY-01 | T-08-21, T-08-23 | CSP_COPY only when a copy button is rendered; forged marker ignored | integration | `vitest run test/copy-render.test.ts test/ui-contract.test.ts test/design-invariants.test.ts test/ui-pages.test.ts` | ❌ W0 | ⬜ pending |
| 08-07-01 | 07 | 7 | COPY-01 | T-08-25, T-08-27 | buttons on copy pages, none on /confirmer; unique ids; names | integration | `vitest run test/ui-pages.test.ts test/message-page.test.ts test/installer.test.ts test/envois-pages.test.ts test/contact-pages.test.ts test/invite-share.test.ts test/invite-guide.test.ts test/confirm-page.test.ts test/open-in-claude.test.ts` | ✅ extend | ⬜ pending |
| 08-07-02 | 07 | 7 | COPY-01 | T-08-26 | route-by-route triple equivalence; unlisted route fails | integration | `vitest run test/copy-csp.test.ts` | ❌ W0 | ⬜ pending |
| 08-08-01 | 08 | 8 | REPLY-01, COPY-01 | T-08-28 | real-HTTP reply and copy asset | smoke | `bash apps/server/scripts/smoke-local.sh` | ✅ extend | ⬜ pending |
| 08-08-02 | 08 | 8 | all | T-08-29 | full suite; wrangler.jsonc unchanged | full | full suite command + `git diff --quiet c08f375 -- apps/server/wrangler.jsonc` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `apps/server/test/phase8-interfaces.test.ts` — seams and schema (08-01)
- [ ] `apps/server/test/reply-content.test.ts` — content model (08-01)
- [ ] `apps/server/test/helpers/phase8.ts` — replyPair, ringOf, messageThreadRow (08-02)

Every later test file is created RED by the task that needs it.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real reply from claude.ai web and mobile | REPLY-01 | needs real accounts and the deployed connector | read a brief, « réponds à … que … », open the confirmation link on the phone, confirm; the sender sees the reply in the thread |
| Copy on phones, no-JS fallback | COPY-01 | real browsers and clipboards | iOS Safari, Android Chrome on /installer, /messages/:id, /premiers-pas, /partager; then with JavaScript disabled |
| Screen readers, keyboard, zoom, forced colours | COPY-01, REPLY-01 | assistive technology | VoiceOver/TalkBack announce « Copié. »; button names distinct; 320 px, 200 %; reply confirmation page read aloud |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 240 s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** approved 2026-12-02 (planning delegate)
