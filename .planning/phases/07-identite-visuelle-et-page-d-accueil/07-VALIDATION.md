---
phase: "7"
slug: "identite-visuelle-et-page-d-accueil"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-01"
---

# Phase 7 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Sources: 07-UI-SPEC.md (approved, revision 1) « Post-build review gate », « UI Considerations », « Tests changed on purpose », mapped onto plans 07-01 to 07-10. No RESEARCH.md for this phase (UI phase; the UI-SPEC carries the study of the owner's references). Phase 7 restyles phases 2–6 as built: 07-01 Task 1 refuses to start until every 05 and 06 SUMMARY exists.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd). Apex and www requests are made with full URLs through `SELF.fetch("https://hopbrief.com/…")`; the host dispatch reads the request URL host |
| **Config file** | `apps/server/vitest.config.ts` (07-01 pins `SITE_BASE_URL` "https://hopbrief.com", `SITE_HOSTS` "hopbrief.com,www.hopbrief.com" and the four `LEGAL_*` publisher values to "", so tests never depend on deploy-time values) |
| **Quick run command** | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| **Full suite command** | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| **Env variants** | the Worker default export called in-process with an env copy (pattern of `test/spike-gate.test.ts`): filled publisher values, invitations on/off, failing D1/KV bindings for the apex isolation proof; `LandingPage` rendered directly for the four flag combinations |
| **Stylesheet analysis** | rules flattened from `/assets/relay.css` (comments stripped, innermost blocks, @media bodies included), `var()` resolved against the base `:root` block — helpers of `trust-confinement.test.ts` and `ui-contract.test.ts` copied into `design-invariants.test.ts` |
| **Generator check** | `test/figures.test.ts` re-implements the isometric projection and recomputes every path constant of `src/ui/figures.tsx` |
| **Configuration check** | `node apps/server/scripts/check-site-config.ts` → `site config OK (apex routes: no)` (exit 1 when the apex or www is routed with an unresolved publisher value, or when the connector host is listed as a site host) |
| **Real HTTP commands** | `bash apps/server/scripts/smoke-local.sh` (app host, SMOKE OK + SMOKE PUBLIC OK); `bash apps/server/scripts/site-local.sh` (apex preview on port 8788 → `SITE OK` and the publish-gate line) |
| **Rendered review** | Playwright from `/opt/node-tools/node_modules` (environment tool, nothing installed), Chromium screenshots in dark and light at 320, 375, 414, 768, 1024, 1440 px, scratch directory only |
| **Estimated runtime** | ~260 seconds full suite (phase-6 suite plus about 12 new files, 2–15 s each); ~120 s local smoke; ~40 s site preview |

---

## Sampling Rate

- **After every task commit:** the quick command on the test files the task touched (listed in each task's `<verify>`)
- **After every plan wave:** the full suite command (every plan's last task runs it); `bash apps/server/scripts/site-local.sh` from 07-09 on
- **Before `/gsd-verify-work`:** full suite, local smoke and site preview green; `check-site-config.ts` prints `site config OK (apex routes: no)`; the 07-10 review gate recorded at its thresholds; the 07-10 human check answered for the local items; deployed-host items carried to the 07-USER-SETUP.md deploy step
- **Max feedback latency:** 260 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 07-01-01 | 01 | 1 | BRAND-01, BRAND-02 (Wave 0) | T-07-SC-01 | phase-2..6 seams proven; one class-set definition | integration | `pnpm --filter @relay/server exec vitest run test/phase6-interfaces.test.ts test/phase5-interfaces.test.ts test/phase41-interfaces.test.ts test/phase4-interfaces.test.ts test/phase3-interfaces.test.ts test/installer.test.ts` | ❌ W0 | ⬜ pending |
| 07-01-02 | 01 | 1 | BRAND-02 | T-07-01, T-07-02 | apex refused with incomplete legal notice; connector host never a site host | unit (TDD) + script | `pnpm --filter @relay/server exec vitest run test/site-config.test.ts test/phase6-interfaces.test.ts` then `node apps/server/scripts/check-site-config.ts` | ❌ W0 | ⬜ pending |
| 07-02-01 | 02 | 2 | BRAND-02 | T-07-SC-02, T-07-03, T-07-05, T-07-06 | tracer: host dispatch first, apex hero dark, no-JS theme POST, www 301, /mcp 404 without WWW-Authenticate, app host unchanged | integration (tracer) | `pnpm --filter @relay/server exec vitest run test/site-tracer.test.ts test/log.test.ts test/auth-signin.test.ts test/oauth-conformance.test.ts` | ❌ W0 | ⬜ pending |
| 07-02-02 | 02 | 2 | BRAND-02 | T-07-04, T-07-07, T-07-08 | only own paths on the apex; no private read; open-redirect and cookie hardening; robots apex-only | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/site-hosts.test.ts test/site-tracer.test.ts test/static-assets.test.ts test/ui-contract.test.ts` | ❌ W0 | ⬜ pending |
| 07-03-01 | 03 | 3 | BRAND-01 | T-07-SC-03, T-07-10, T-07-11 | revised tokens, AA in both themes, D17 test untouched | unit (TDD, stylesheet) | `pnpm --filter @relay/server exec vitest run test/ui-contract.test.ts test/trust-confinement.test.ts` then `git diff --exit-code -- apps/server/test/trust-confinement.test.ts` | ✅ extend | ⬜ pending |
| 07-03-02 | 03 | 3 | BRAND-01 | T-07-09 | theme on every app page; form only where harmless (D114); same-origin theme POST | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/theme-app.test.ts test/ui-contract.test.ts test/ui-pages.test.ts test/image-probe.test.ts test/tracer.flow.test.ts test/site-tracer.test.ts test/phase6-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 07-04-01 | 04 | 4 | BRAND-01 | T-07-SC-04, T-07-13 | exact hop-h mark and favicon, no imitation | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/shell-identity.test.ts test/ui-contract.test.ts test/static-assets.test.ts test/phase6-interfaces.test.ts` | ❌ W0 | ⬜ pending |
| 07-04-02 | 04 | 4 | BRAND-01 | T-07-12 | quiet nav with pill; legal link only once publishable | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/shell-identity.test.ts test/auth-signin.test.ts test/securite.test.ts test/ui-contract.test.ts test/installer.test.ts test/confirm-page.test.ts test/ui-pages.test.ts` | ✅ extend | ⬜ pending |
| 07-05-01 | 05 | 5 | BRAND-01 | T-07-SC-05, T-07-14 | four Untrusted invariants, shape lock, colour reservations written RED | unit (TDD, RED) | `pnpm --filter @relay/server exec vitest run test/design-invariants.test.ts; test $? -ne 0` | ❌ W0 | ⬜ pending |
| 07-05-02 | 05 | 5 | BRAND-01 | T-07-14, T-07-15 | restyle keeps the Untrusted box unmistakable; D17 unchanged | unit (GREEN) | `pnpm --filter @relay/server exec vitest run test/design-invariants.test.ts test/trust-confinement.test.ts test/ui-contract.test.ts test/phase6-interfaces.test.ts test/shell-identity.test.ts test/theme-app.test.ts` | ✅ extend | ⬜ pending |
| 07-06-01 | 06 | 6 | BRAND-01, BRAND-02 | T-07-SC-06, T-07-16 | figures regenerable, decorative, no script or style | unit (TDD) | `pnpm --filter @relay/server exec vitest run test/figures.test.ts` | ❌ W0 | ⬜ pending |
| 07-06-02 | 06 | 6 | BRAND-01 | T-07-16 | glyph above every empty state, copy unchanged | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/empty-states.test.ts test/figures.test.ts test/design-invariants.test.ts test/inbox.test.ts test/envois-pages.test.ts test/contacts-flow.test.ts test/connections.test.ts test/pending-list.test.ts` | ❌ W0 | ⬜ pending |
| 07-07-01 | 07 | 7 | BRAND-02 | T-07-SC-07 | header N9, hero, one accent button | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/landing.test.ts test/site-tracer.test.ts test/site-hosts.test.ts test/design-invariants.test.ts` | ❌ W0 | ⬜ pending |
| 07-07-02 | 07 | 7 | BRAND-02 | T-07-17, T-07-18, T-07-19 | mock inert and described, .example addresses, no Claude imitation, motion removable | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/landing.test.ts test/design-invariants.test.ts test/trust-confinement.test.ts test/site-tracer.test.ts` | ✅ extend | ⬜ pending |
| 07-08-01 | 08 | 8 | BRAND-02 | T-07-SC-08, T-07-21 | pillars, steps, security list from the real constants | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/landing.test.ts test/design-invariants.test.ts test/figures.test.ts` | ✅ extend | ⬜ pending |
| 07-08-02 | 08 | 8 | BRAND-02 | T-07-20, T-07-21 | honest FAQ by flag; no surface list, price, dash or hype; link allow-list; four sizes | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/landing.test.ts test/design-invariants.test.ts test/site-tracer.test.ts test/site-hosts.test.ts test/phase6-interfaces.test.ts` | ✅ extend | ⬜ pending |
| 07-09-01 | 09 | 9 | BRAND-02 | T-07-SC-09, T-07-22, T-07-24 | legal notice with visible placeholders; indexable public pages only | integration (TDD) | `pnpm --filter @relay/server exec vitest run test/legal-seo.test.ts test/landing.test.ts test/site-hosts.test.ts test/site-tracer.test.ts test/design-invariants.test.ts` | ❌ W0 | ⬜ pending |
| 07-09-02 | 09 | 9 | BRAND-02 | T-07-22, T-07-23, T-07-25 | apex over real HTTP; publish gate refuses placeholders; nothing printed | real HTTP + script | `bash apps/server/scripts/site-local.sh` then `node apps/server/scripts/check-site-config.ts` | ❌ W0 | ⬜ pending |
| 07-10-01 | 10 | 10 | BRAND-01, BRAND-02 | T-07-SC-10, T-07-27 | site contract in every theme; no remote resource; both hosts over HTTP | integration + real HTTP | `pnpm --filter @relay/server exec vitest run test/site-sweep.test.ts test/site-hosts.test.ts test/legal-seo.test.ts test/landing.test.ts test/ui-pages.test.ts test/trust-confinement.test.ts test/design-invariants.test.ts` then `bash apps/server/scripts/smoke-local.sh` then `bash apps/server/scripts/site-local.sh` | ❌ W0 | ⬜ pending |
| 07-10-02 | 10 | 10 | BRAND-01, BRAND-02 | T-07-26, T-07-28 | rendered review in both themes and six widths; Critique ≥ 7; owner approval | review + human check | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` then `bash apps/server/scripts/site-local.sh` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] Precondition: every 05-NN and 06-NN PLAN has its SUMMARY (07-01 Task 1 stops otherwise)
- [ ] `apps/server/test/phase6-interfaces.test.ts` and the « Interface reconciliation » table of 07-01-SUMMARY.md (Pages with D114 exclusions, Pins, Facts) (07-01 Task 1)
- [ ] `CURRENT_CSS_CLASSES` / `PHASE7_CSS_CLASSES` in `test/helpers/css-classes.ts`, used by every interface test (07-01 Task 1)
- [ ] Vars `SITE_BASE_URL`, `SITE_HOSTS`, `LEGAL_*` in `wrangler.jsonc` (no route change), pinned in `vitest.config.ts`, regenerated `worker-configuration.d.ts`; `src/site/config.ts` with `test/site-config.test.ts`; `scripts/check-site-config.ts` (07-01 Task 2)
- [ ] RED-first test files created by their plans: `site-tracer`, `site-hosts` (07-02); `theme-app` (07-03); `shell-identity` (07-04); `design-invariants` (07-05); `figures`, `empty-states` (07-06); `landing` (07-07, extended 07-08); `legal-seo` (07-09); `site-sweep` (07-10)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| The owner approves the visual identity (landing and app, dark and light) | BRAND-01, BRAND-02 | Taste and brand fit are the owner's call (STATE.md « Direction visuelle ») | 07-10 human check items 1–2, with the screenshots of 07-10-SUMMARY.md |
| Favicon legibility in a real tab, light and dark browser themes | BRAND-01 | Browser chrome is outside the page (UI-SPEC backstop) | 07-10 human check item 2 |
| Landing on a real phone, keyboard only, VoiceOver or TalkBack, reduced motion, 200 % zoom, forced colours | BRAND-02 | Assistive technology and devices (UI-SPEC backstops) | 07-10 human check item 3; automated proxies recorded in 07-10-SUMMARY.md |
| Publisher values supplied, apex and www routed, deployed site passes `check-site.ts --publish --www`, connector host unchanged from Claude | BRAND-02 (D101, D107) | Owner identity data and production routing (orchestrator only) | 07-USER-SETUP.md steps 1–9; 07-10 human check « Après le déploiement » |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 260s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
