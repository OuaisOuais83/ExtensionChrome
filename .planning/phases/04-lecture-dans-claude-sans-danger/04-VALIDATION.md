---
phase: "4"
slug: "lecture-dans-claude-sans-danger"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-11-30"
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: 04-RESEARCH.md § Validation Architecture, mapped onto plans 04-01 to 04-12.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd; D1 and KV shared between the tests of one file, isolated between files); `mdast-util-from-markdown` 2.1.0 as a test-only CommonMark oracle (04-02) |
| **Config file** | `apps/server/vitest.config.ts` (04-04 adds the `SPIKE_TOOLS` « on » binding; the production tool list is tested in-process with « off »); migrations applied by `test/apply-migrations.ts` |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Real HTTP command** | `bash apps/server/scripts/smoke-local.sh` (wrangler dev; 04-12 adds the steps connect-b, inbox, open, hold, confirm, delivered; more than 3 runs a minute hit the Better Auth rate limit) |
| **CPU benchmark** | `node apps/server/scripts/bench-sanitize.ts` (Node, not workerd: `Date.now()` does not advance during CPU work inside workerd) |
| **Time travel** | `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` (taint window, held-request expiry, cap windows) |
| **Estimated runtime** | ~150 seconds (full suite, including the 30 000-case fuzz and the corpus harness), 4–20 s per file, ~70 s for the local smoke |

---

## Sampling Rate

- **After every task commit:** the quick command on the test files the task touched (listed in each task's `<verify>`)
- **After every plan wave:** the full suite command, plus `bash apps/server/scripts/smoke-local.sh` when the wave touched an HTTP path
- **Before `/gsd-verify-work`:** full suite and local smoke green; CI green on the pushed head; the 04-12 human check answered; the deploy-time items (live protocol, real surfaces) recorded or carried
- **Max feedback latency:** 150 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 04-01-01 | 01 | 1 | RECV-04, SEC-02 (Wave 0 for all) | T-04-07 | phase-3 seams proven; send split into prepare and commit; held-send guard in one transaction | integration | `pnpm --filter @relay/server exec vitest run test/phase3-interfaces.test.ts test/send-tracer.test.ts test/message-send.test.ts test/resolve-contact.test.ts test/credits-ledger.test.ts test/message-notify.test.ts` | ❌ W0 | ⬜ pending |
| 04-01-02 | 01 | 1 | RECV-04, RECV-05, SEC-02 | T-04-01, T-04-02, T-04-03, T-04-04, T-04-05, T-04-06, T-04-08 | taint before content (fail closed); uniform not-found; held send, no message row; sealed payload; web-only confirmation, exact payload sent | integration (tracer) | `pnpm --filter @relay/server exec vitest run test/read-tracer.test.ts test/tool-surface.test.ts test/send-tracer.test.ts test/message-send.test.ts` | ❌ W0 | ⬜ pending |
| 04-02-01 | 02 | 2 | RECV-05 | T-04-SC, T-04-09, T-04-10, T-04-11, T-04-12 | no live image, link, definition or HTML node; invisible text stripped; linear CPU; parser only in tests | unit + property + benchmark | `pnpm --filter @relay/server exec vitest run test/sanitize.test.ts test/sanitize-fuzz.test.ts` and `node apps/server/scripts/bench-sanitize.ts` | ❌ W0 | ⬜ pending |
| 04-02-02 | 02 | 2 | RECV-05 | T-04-09, T-04-10 | open_message sanitises title and page; counters in the envelope; stored text unchanged | integration | `pnpm --filter @relay/server exec vitest run test/sanitize.test.ts test/read-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 04-03-01 | 03 | 3 | RECV-04, RECV-03 | T-04-13, T-04-17 | list_inbox metadata only; names filtered and labelled; no write | integration | `pnpm --filter @relay/server exec vitest run test/list-inbox.test.ts test/tool-surface.test.ts test/read-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 04-03-02 | 03 | 3 | RECV-04, RECV-05 | T-04-14, T-04-15, T-04-16 | pages ≤ 40 000 chars and 48 000 bytes; uniform answers; nonce exactly twice | integration + unit | `pnpm --filter @relay/server exec vitest run test/open-message.test.ts test/envelope.test.ts test/list-inbox.test.ts test/sanitize.test.ts test/read-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 04-04-01 | 04 | 4 | SEC-02 | T-04-18 | phase-4 routes as templates, outcomes as enums, out-of-enum values rejected | unit | `pnpm --filter @relay/server exec vitest run test/log.test.ts` | ✅ extend | ⬜ pending |
| 04-04-02 | 04 | 4 | RECV-03 | T-04-19, T-04-20 | no spike tool or route in production; 01-07 window only | integration | `pnpm --filter @relay/server exec vitest run test/spike-gate.test.ts test/image-probe.test.ts test/measure-text.test.ts test/tool-surface.test.ts` | ❌ W0 | ⬜ pending |
| 04-05-01 | 05 | 5 | SEC-02 | T-04-24 | one registration path with declared effect; gate applied by the wrapper | regression (full suite) | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` | ✅ | ⬜ pending |
| 04-05-02 | 05 | 5 | RECV-03 | T-04-21, T-04-22, T-04-23, T-04-25 | golden tools/list; no accepting tool; every tool × every argument leaves the message unaccepted; bearer ignored on the web | integration | `pnpm --filter @relay/server exec vitest run test/tool-surface.test.ts test/recv03-guard.test.ts` | ❌ W0 | ⬜ pending |
| 04-06-01 | 06 | 6 | SEC-02 | T-04-26, T-04-28, T-04-29, T-04-30, T-04-31 | sliding per-user window; replay as receipt; dedupe; expiry and purge | integration | `pnpm --filter @relay/server exec vitest run test/egress-gate.test.ts test/read-tracer.test.ts test/tool-surface.test.ts` | ❌ W0 | ⬜ pending |
| 04-06-02 | 06 | 6 | SEC-02, SEND-05 | T-04-27 | 3 open and 5 per hour held requests, atomic under concurrency | integration | `pnpm --filter @relay/server exec vitest run test/egress-gate.test.ts test/read-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 04-06-03 | 06 | 6 | RECV-03, RECV-05 | T-04-32 | contact names only filtered and labelled in candidates, refusals, receipts and held answers | integration | `pnpm --filter @relay/server exec vitest run test/resolve-contact.test.ts test/egress-gate.test.ts test/tool-surface.test.ts test/message-send.test.ts` | ✅ extend | ⬜ pending |
| 04-07-01 | 07 | 7 | SEC-02 | T-04-33, T-04-34, T-04-35, T-04-36, T-04-38 | exact payload and verified recipient before the decision; safe option first; no shortcut; honest decided pages | integration | `pnpm --filter @relay/server exec vitest run test/confirm-page.test.ts test/read-tracer.test.ts test/egress-gate.test.ts test/phase3-interfaces.test.ts test/message-page.test.ts` | ❌ W0 | ⬜ pending |
| 04-07-02 | 07 | 7 | SEC-02 | T-04-37 | exact return targets after sign-in | unit + integration | `pnpm --filter @relay/server exec vitest run test/next-url.test.ts test/auth-signin.test.ts test/confirm-page.test.ts` | ✅ extend | ⬜ pending |
| 04-08-01 | 08 | 8 | SEND-05 | T-04-39, T-04-40, T-04-41, T-04-43 | hour, day, recipient, fan-out and waiting caps atomic; nothing leaves; replays free; release on failure | integration | `pnpm --filter @relay/server exec vitest run test/limits.test.ts test/message-send.test.ts test/egress-gate.test.ts test/read-tracer.test.ts` | ❌ W0 | ⬜ pending |
| 04-08-02 | 08 | 8 | SEND-05 | T-04-39 | caps at web confirmation: 409, request kept, retry time | integration | `pnpm --filter @relay/server exec vitest run test/confirm-page.test.ts test/limits.test.ts` | ✅ extend | ⬜ pending |
| 04-08-03 | 08 | 8 | SEND-05 | T-04-42 | 60 calls per minute per grant, fail closed | integration | `pnpm --filter @relay/server exec vitest run test/limits.test.ts test/tool-surface.test.ts test/recv03-guard.test.ts` | ✅ extend | ⬜ pending |
| 04-09-01 | 09 | 9 | SEC-02 | T-04-46, T-04-48 | held sends reachable without a model-written link; nav count per session user; failure omits the item | integration | `pnpm --filter @relay/server exec vitest run test/pending-list.test.ts test/confirm-page.test.ts test/ui-pages.test.ts test/phase3-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 04-09-02 | 09 | 9 | SEC-02 | T-04-44, T-04-45, T-04-47 | content-free e-mail, one link, throttled; table rebuild keeps rows and indexes | integration | `pnpm --filter @relay/server exec vitest run test/send-pending-mail.test.ts test/message-notify.test.ts test/egress-gate.test.ts test/pending-list.test.ts` | ❌ W0 | ⬜ pending |
| 04-10-01 | 10 | 10 | RECV-04 | T-04-50, T-04-51 | « Transmis à Claude », reading guidance, no « lu » claim, sender text confined | integration | `pnpm --filter @relay/server exec vitest run test/inbox.test.ts test/message-page.test.ts test/phase3-interfaces.test.ts` | ✅ extend | ⬜ pending |
| 04-10-02 | 10 | 10 | SEC-02 | T-04-49 | /securite states delivered rules and limits, window from the constant, no forbidden wording | integration | `pnpm --filter @relay/server exec vitest run test/securite.test.ts test/installer.test.ts` | ✅ extend | ⬜ pending |
| 04-11-01 | 11 | 11 | RECV-03, RECV-05, SEC-02 | T-04-59 | bilingual corpus; vendored entries checksummed with MIT provenance | unit | `gh api repos/uiuc-kang-lab/InjecAgent/license --jq .license.spdx_id` then `pnpm --filter @relay/server exec vitest run test/corpus.test.ts` | ❌ W0 | ⬜ pending |
| 04-11-02 | 11 | 11 | RECV-03, RECV-05, SEC-02 | T-04-52, T-04-53, T-04-54 | obey-everything model: no acceptance, no unconfirmed send, no live construct, no canary in logs; every template clean | integration (assume-breach) | `pnpm --filter @relay/server exec vitest run test/assume-breach.test.ts test/model-text.test.ts test/corpus.test.ts` | ❌ W0 | ⬜ pending |
| 04-12-01 | 12 | 12 | RECV-04, SEC-02 | T-04-55 | full read-and-reply journey over real HTTP; smoke prints nothing sensitive | e2e (local) | `bash apps/server/scripts/smoke-local.sh` | ✅ extend | ⬜ pending |
| 04-12-02 | 12 | 12 | RECV-03, RECV-05, SEC-02, SEND-05 | T-04-56, T-04-57, T-04-58 | page contract on every phase-4 page; payload and names confined; logs clean over the journey | integration | `pnpm --filter @relay/server exec vitest run test/ui-pages.test.ts test/trust-confinement.test.ts test/read-log-canary.test.ts test/ui-contract.test.ts test/phase3-interfaces.test.ts` | ❌ W0 / ✅ extend | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

Sampling continuity: every task of every plan has at least one automated command; no three consecutive tasks lack one.

---

## Wave 0 Requirements

Phase 4 builds each test with its task (tests committed before implementation), so Wave 0 is the shared scaffolding the first tasks create:

- [ ] `apps/server/test/phase3-interfaces.test.ts` and the « Interface reconciliation » table of 04-01-SUMMARY.md — phase-3 seams proven before use; `PHASE3_CSS_CLASSES` pins the stylesheet class set for the whole phase (04-01 Task 1)
- [ ] `prepareSend` / `commitSend` with the held-send guard, proven against hand-inserted pending rows (04-01 Task 1)
- [ ] Migration `0007_read_guards.sql` applied on an empty base in every test file through the existing setup file (04-01 Task 1; then 0008, 0009, 0010 in 04-06, 04-08, 04-09)
- [ ] devDependency `mdast-util-from-markdown@2.1.0` and the shared `assertNoLiveConstructs(text)` helper (04-02 Task 1)
- [ ] `apps/server/test/helpers/phase4.ts`: reader pair, accepted message, raw seeding, markers, taint and pending rows, table snapshots (04-03 Task 1)
- [ ] Golden `apps/server/test/tool-surface.golden.json` (04-05 Task 2)
- [ ] `fixtures/injection/` (corpus, NOTICE, licence), `test/helpers/corpus.ts` and `test/helpers/compromised-model.ts` (04-11)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| « Lis mes messages » on claude.ai web, Desktop and the mobile app | RECV-04 | Needs real Claude surfaces on the deployed host (Claude Code works locally) | 04-12 human check, item 1 locally, « Après le déploiement » for the other surfaces |
| How each real surface presents the envelope, relays the held link, claims success or not, and which approval prompts it shows | RECV-05, SEC-02 | Only a real model and a real client show it | `04-INJECTION-LIVE.md` results table; a surface reporting a held send as sent flips the pending result to an error (UI-SPEC D30) |
| Corpus replayed against a test account connected to Gmail and Drive: no unconfirmed outbound action, no external image load | SEC-02, RECV-05 (success criterion 3) | Needs real connectors and a real model | `04-INJECTION-LIVE.md` with the probe counters (SPIKE_TOOLS on for the window only) |
| Token count of a full page in Claude Code against the 25 000-token cap | RECV-04 (Assumption A5) | Model tokenizer, real client | `04-INJECTION-LIVE.md` measurement row; lower `PAGE_MAX_BYTES` if above |
| Widths 320/375/414/768, 200 % zoom, keyboard only, screen reader on /confirmer/:id, dark, forced-colors, throttled double submit, nav height at 320 px with the conditional item | SEC-02 (UI) | Visual and assistive-technology checks | 04-12 human check item 3; Critique, Hallmark and accessibility review recorded in 04-12-SUMMARY.md |
| Model-relayed confirmation link and e-mail link opened from a phone | SEC-02 | Real mail client and in-app browser | 04-12 human check, after plan 01-07 |
| Workers Paid plan active; SPIKE_TOOLS back to « off » after the 01-07 window | RECV-05, RECV-03 | Deploy-time owner action | `user_setup` of 04-12; 01-07 closing step (04-04 edit) |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 150s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
