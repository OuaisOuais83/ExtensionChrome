---
schema_version: 1
open_count: 1
waived_count: 0
fixed_count: 0
total_count: 1
last_updated: 2026-11-30T15:12:11.644Z
---

# Broken Windows Ledger

> Cross-phase defect register. With `workflow.windows_enforce` enabled, `/gsd-ship` blocks while `open_count > 0`.
> Waive with `gsd-tools windows waive <id> "<reason>"` (reason required).
> Mark fixed with `gsd-tools windows fixed <id>`.

| id | phase | kind | file | line | description | status | reason | recorded_at | resolved_at |
|----|-------|------|------|------|-------------|--------|--------|-------------|-------------|
| 1 | 2 | todo | apps/server/src/pages/installer.tsx |  | [À CONFIRMER] install steps 3-4, Free-plan notice and Owner-only note are drafts: reconcile with the SPIKE-LOG real-account measurement (02-08) before the first external user | open |  | 2026-11-30T15:12:11.644Z |  |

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
  }
]
````
