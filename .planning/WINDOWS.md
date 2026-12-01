---
schema_version: 1
open_count: 9
waived_count: 0
fixed_count: 2
total_count: 11
last_updated: 2026-12-01T11:17:38.990Z
---

# Broken Windows Ledger

> Cross-phase defect register. With `workflow.windows_enforce` enabled, `/gsd-ship` blocks while `open_count > 0`.
> Waive with `gsd-tools windows waive <id> "<reason>"` (reason required).
> Mark fixed with `gsd-tools windows fixed <id>`.

| id | phase | kind | file | line | description | status | reason | recorded_at | resolved_at |
|----|-------|------|------|------|-------------|--------|--------|-------------|-------------|
| 1 | 2 | todo | apps/server/src/pages/installer.tsx |  | [À CONFIRMER] install steps 3-4, Free-plan notice and Owner-only note are drafts: reconcile with the SPIKE-LOG real-account measurement (02-08) before the first external user | open |  | 2026-11-30T15:12:11.644Z |  |
| 2 | 3 | unrun-verify | apps/server/migrations/0006_credit_ledger_guard.sql |  | A8: the credit-ledger triggers of migration 0006 are verified in local emulation only; confirm on the production D1 at first deployment (03-USER-SETUP.md), remove 0006 if refused | fixed |  | 2026-11-30T17:14:42.787Z | 2026-12-01T08:30:05.578Z |
| 3 | 3 | unrun-verify | apps/server/test/ui-pages.test.ts |  | 03-10 end-of-phase device checks not run in the session: real-browser two-account journey, Claude Code on local MCP, VoiceOver/TalkBack on /invitations/:token and /messages/:id, copy-compare of the SHA-256 on a phone, throttled-network double click, e-mails in real mail clients (see 03-10-SUMMARY, Deferred checks) | open |  | 2026-11-30T17:35:25.782Z |  |
| 4 | 3 | unrun-verify | apps/server/src/pages/message.tsx |  | 03-10 deploy-time checks: send from claude.ai web, mobile app and Desktop; e-mail link opened from a phone mail app (no session, sign-in, back to the message); VAULT_KEYRING generated, backed up and set (03-VAULT-RUNBOOK.md); migrations 0004 to 0006 applied remotely with triggers accepted; blocks phase 3 verification (plan 01-07) | open |  | 2026-11-30T17:35:25.847Z |  |
| 5 | 3 | todo | apps/server/src/ui/page.tsx |  | 03-10 review quick-wins, not defects: long verified e-mail breaks mid-word at 320 px (consider wbr after @); nav 'Se déconnecter' button text sits 1 px right of the links; inbox rows differ only by time and size when one sender sent several messages | open |  | 2026-11-30T17:35:25.911Z |  |
| 6 | 4 | stub | apps/server/src/pages/confirmer.tsx |  | UntrustedBlock label « Écrit par votre Claude » uses the phase-3 who slot as a stop-gap; 04-07 renders the self-written label | fixed |  | 2026-12-01T08:22:59.043Z | 2026-12-01T09:47:04.001Z |
| 7 | 4 | stub | apps/server/src/read/model-text.ts |  | pendingResultText cites the « Envois en attente » rubrique that 04-09 builds; no list page exists yet | open |  | 2026-12-01T08:22:59.118Z |  |
| 8 | 4 | deviation | apps/server/wrangler.jsonc |  | SPIKE_TOOLS is on in production until the owner has done the 01-07 real-account measurements; switch to off and redeploy, then check tools/list holds neither spike tool (T-04-19, T-04-20) | open |  | 2026-12-01T09:07:54.118Z |  |
| 9 | 4 | deviation | apps/server/src/pages/confirmer.tsx |  | UI-SPEC says a daily retry reads « à partir de demain {heure} »; the page says « demain » only when the Paris calendar day of the retry differs from today's in Paris (04-08 capClosing), otherwise « à partir de {heure} ». Owner to ratify or amend the UI-SPEC row | open |  | 2026-12-01T10:07:53.196Z |  |
| 10 | 4 | deviation | fixtures/injection/NOTICE.md |  | InjecAgent not vendored: licence could not be confirmed MIT (GitHub API refused for this session, no licence file on raw.githubusercontent.com); corpus is hand-written only | open |  | 2026-12-01T11:17:38.933Z |  |
| 11 | 4 | unrun-verify | .planning/phases/04-lecture-dans-claude-sans-danger/04-11-PLAN.md |  | 04-11 verify command gh api repos/uiuc-kang-lab/InjecAgent/license could not run (repository not enabled for this session) | open |  | 2026-12-01T11:17:38.990Z |  |

````json
[
  {
    "id": 1,
    "kind": "todo",
    "phase": "2",
    "file": "apps/server/src/pages/installer.tsx",
    "line": null,
    "description": "[À CONFIRMER] install steps 3-4, Free-plan notice and Owner-only note are drafts: reconcile with the SPIKE-LOG real-account measurement (02-08) before the first external user",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T15:12:11.644Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 2,
    "kind": "unrun-verify",
    "phase": "3",
    "file": "apps/server/migrations/0006_credit_ledger_guard.sql",
    "line": null,
    "description": "A8: the credit-ledger triggers of migration 0006 are verified in local emulation only; confirm on the production D1 at first deployment (03-USER-SETUP.md), remove 0006 if refused",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-11-30T17:14:42.787Z",
    "resolved_at": "2026-12-01T08:30:05.578Z",
    "milestone": null
  },
  {
    "id": 3,
    "kind": "unrun-verify",
    "phase": "3",
    "file": "apps/server/test/ui-pages.test.ts",
    "line": null,
    "description": "03-10 end-of-phase device checks not run in the session: real-browser two-account journey, Claude Code on local MCP, VoiceOver/TalkBack on /invitations/:token and /messages/:id, copy-compare of the SHA-256 on a phone, throttled-network double click, e-mails in real mail clients (see 03-10-SUMMARY, Deferred checks)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T17:35:25.782Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 4,
    "kind": "unrun-verify",
    "phase": "3",
    "file": "apps/server/src/pages/message.tsx",
    "line": null,
    "description": "03-10 deploy-time checks: send from claude.ai web, mobile app and Desktop; e-mail link opened from a phone mail app (no session, sign-in, back to the message); VAULT_KEYRING generated, backed up and set (03-VAULT-RUNBOOK.md); migrations 0004 to 0006 applied remotely with triggers accepted; blocks phase 3 verification (plan 01-07)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T17:35:25.847Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 5,
    "kind": "todo",
    "phase": "3",
    "file": "apps/server/src/ui/page.tsx",
    "line": null,
    "description": "03-10 review quick-wins, not defects: long verified e-mail breaks mid-word at 320 px (consider wbr after @); nav 'Se déconnecter' button text sits 1 px right of the links; inbox rows differ only by time and size when one sender sent several messages",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T17:35:25.911Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 6,
    "kind": "stub",
    "phase": "4",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "UntrustedBlock label « Écrit par votre Claude » uses the phase-3 who slot as a stop-gap; 04-07 renders the self-written label",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-01T08:22:59.043Z",
    "resolved_at": "2026-12-01T09:47:04.001Z",
    "milestone": null
  },
  {
    "id": 7,
    "kind": "stub",
    "phase": "4",
    "file": "apps/server/src/read/model-text.ts",
    "line": null,
    "description": "pendingResultText cites the « Envois en attente » rubrique that 04-09 builds; no list page exists yet",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T08:22:59.118Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 8,
    "kind": "deviation",
    "phase": "4",
    "file": "apps/server/wrangler.jsonc",
    "line": null,
    "description": "SPIKE_TOOLS is on in production until the owner has done the 01-07 real-account measurements; switch to off and redeploy, then check tools/list holds neither spike tool (T-04-19, T-04-20)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T09:07:54.118Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 9,
    "kind": "deviation",
    "phase": "4",
    "file": "apps/server/src/pages/confirmer.tsx",
    "line": null,
    "description": "UI-SPEC says a daily retry reads « à partir de demain {heure} »; the page says « demain » only when the Paris calendar day of the retry differs from today's in Paris (04-08 capClosing), otherwise « à partir de {heure} ». Owner to ratify or amend the UI-SPEC row",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T10:07:53.196Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 10,
    "kind": "deviation",
    "phase": "4",
    "file": "fixtures/injection/NOTICE.md",
    "line": null,
    "description": "InjecAgent not vendored: licence could not be confirmed MIT (GitHub API refused for this session, no licence file on raw.githubusercontent.com); corpus is hand-written only",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T11:17:38.933Z",
    "resolved_at": null,
    "milestone": null
  },
  {
    "id": 11,
    "kind": "unrun-verify",
    "phase": "4",
    "file": ".planning/phases/04-lecture-dans-claude-sans-danger/04-11-PLAN.md",
    "line": null,
    "description": "04-11 verify command gh api repos/uiuc-kang-lab/InjecAgent/license could not run (repository not enabled for this session)",
    "status": "open",
    "reason": "",
    "recorded_at": "2026-12-01T11:17:38.990Z",
    "resolved_at": null,
    "milestone": null
  }
]
````
