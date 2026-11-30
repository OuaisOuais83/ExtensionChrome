---
schema_version: 1
open_count: 2
waived_count: 0
fixed_count: 0
total_count: 2
last_updated: 2026-11-30T17:14:42.787Z
---

# Broken Windows Ledger

> Cross-phase defect register. With `workflow.windows_enforce` enabled, `/gsd-ship` blocks while `open_count > 0`.
> Waive with `gsd-tools windows waive <id> "<reason>"` (reason required).
> Mark fixed with `gsd-tools windows fixed <id>`.

| id | phase | kind | file | line | description | status | reason | recorded_at | resolved_at |
|----|-------|------|------|------|-------------|--------|--------|-------------|-------------|
| 1 | 2 | todo | apps/server/src/pages/installer.tsx |  | [À CONFIRMER] install steps 3-4, Free-plan notice and Owner-only note are drafts: reconcile with the SPIKE-LOG real-account measurement (02-08) before the first external user | open |  | 2026-11-30T15:12:11.644Z |  |
| 2 | 3 | unrun-verify | apps/server/migrations/0006_credit_ledger_guard.sql |  | A8: the credit-ledger triggers of migration 0006 are verified in local emulation only; confirm on the production D1 at first deployment (03-USER-SETUP.md), remove 0006 if refused | open |  | 2026-11-30T17:14:42.787Z |  |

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
    "status": "open",
    "reason": "",
    "recorded_at": "2026-11-30T17:14:42.787Z",
    "resolved_at": null,
    "milestone": null
  }
]
````
