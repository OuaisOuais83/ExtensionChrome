---
phase: 11-autres-ia
plan: 04
subsystem: ui-connected-assistants
tags: [appareils, connected-assistants, nav, installer, assistant-kind, revoke, vitest, hono-jsx]

requires:
  - phase: 11-autres-ia
    provides: GrantMetadataSchema.assistant (11-01), the kind stored in the grant metadata at consent except for claude (11-02), model words by kind (11-03)
provides:
  - "ConnectedClaude.assistant (AssistantKind | null) read from the grant metadata"
  - "/appareils copy of D172: title, h1, lead, per-kind surface line, retired flash, another paragraph with the /assistants link, empty state, consequence, missing action"
  - "Nav label « Assistants connectés » (href, order, conditions unchanged) and installer link « Voir les assistants connectés »"
  - "apps/server/test/connected-assistants.test.ts: one row per kind, legacy rows, revoke of a ChatGPT or Le Chat grant, page copy, nav label"
affects: [11-05, 11-06, 11-07]

requirements-completed: []

actuals:
  tokens: 9500
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "The row line comes from the stored kind (redirect host, G1) through a closed table; the declared application name only titles the row"
    - "A kind absent from the metadata is read as claude for a hosted grant (the metadata of a Claude grant never stores it) and as null for a local one (written before phase 11)"

key-files:
  created:
    - apps/server/test/connected-assistants.test.ts
  modified:
    - apps/server/src/oauth/grants.ts
    - apps/server/src/pages/appareils.tsx
    - apps/server/src/ui/page.tsx
    - apps/server/src/pages/installer.tsx
    - apps/server/test/connections.test.ts
    - apps/server/test/empty-states.test.ts
    - apps/server/test/nav-installer.test.ts
    - apps/server/test/inbox.test.ts
    - apps/server/test/envois-pages.test.ts
    - apps/server/test/phase11-interfaces.test.ts

key-decisions:
  - "The type name ConnectedClaude (and listConnectedClaudes, findConnectedClaude, revokeConnectedClaude) is kept: internal names, used by nav-context, installer and premiers-pas; renaming would touch four more files for no visible change"
  - "Absent kind: hosted = claude, local = null. The 11-02 carry-over says a Claude grant stores no kind in its metadata, so the five-kind page must show the D172 claude line for it; a local grant without a kind can only predate phase 11 and keeps today's « Claude Code, sur un ordinateur »"
  - "The « existing unverified mention » of D172 did not exist on /appareils: the row of an `other` assistant now carries one line « Nom déclaré par l'application, non vérifié » (the consent page's wording, capitalised); no other kind carries it"
  - "The « another » paragraph keeps its two links on one line: « Voir l'installation » then « Autres assistants » (/assistants, a 404 until 11-05, asserted by href only)"

patterns-established:
  - "Navigation label changes are made in the same plan as the page title they mirror, with the enumerations grepped before the first RED"

coverage:
  - id: D1
    description: "/appareils lists every linked assistant with the surface line of its kind (five kinds on one account), legacy rows keep a legacy line, the declared name of an unknown application is marked unverified and never reads as ChatGPT"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/connected-assistants.test.ts#one row per assistant kind (D172), #a grant written before phase 11 (no stored kind)"
        status: pass
    human_judgment: false
  - id: D2
    description: "The page copy of D172 replaces the Claude-only sentences (lead, retired, another, empty state, consequence, missing action) with the revoke flow, URLs, same-origin POST and D1 mirror unchanged; a ChatGPT or Le Chat grant is revoked like a Claude one (next /mcp call answers 401, the Claude grant still works), and another account cannot revoke it"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/connected-assistants.test.ts#revoking a non-Claude access, #the page copy of D172"
        status: pass
      - kind: integration
        ref: "apps/server/test/connections.test.ts#POST /appareils/:grantId/retirer"
        status: pass
    human_judgment: false
  - id: D3
    description: "The nav item reads « Assistants connectés » on every page (position and conditions unchanged) and the installer link reads « Voir les assistants connectés »; no « Claudes connectés » is left in src"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/nav-installer.test.ts, test/inbox.test.ts, test/envois-pages.test.ts, test/connections.test.ts#the connected banner of /installer"
        status: pass
      - kind: unit
        ref: "apps/server/test/phase11-interfaces.test.ts#NAV_ITEMS has the /appareils item labelled « Assistants connectés »"
        status: pass
    human_judgment: false
  - id: D4
    description: "Visual rendering of the longer surface lines in the row tag and of the unverified-name line (320 px, both themes)"
    verification: []
    human_judgment: true
    rationale: "Visual approval is owner-only; recorded in .planning/WINDOWS.md (unrun-verify, phase 11)"

duration: 13min
completed: 2026-12-03
status: complete
plan_head_before: 236550fede5b55fba1bbe49522ad8b4dc96ff910
plan_head_after: 8d341788733610d0859cae80a2979c1753a76db3
---

# Phase 11 Plan 04: Connected assistants Summary

**/appareils becomes « Assistants connectés »: each row names its kind (Claude, Claude Code or a local app, ChatGPT, Le Chat, another assistant) from the stored grant kind, the revoke flow cuts any of them, and the nav and installer link say « assistants ».**

## Performance

- **Duration:** 13 min
- **Started:** 2026-12-03T05:50:00Z
- **Completed:** 2026-12-03T06:05:00Z
- **Tasks:** 2
- **Files modified:** 11 (1 created)

## Accomplishments

- `ConnectedClaude.assistant` reads the stored kind from the grant metadata; a hosted grant without one reads as `claude`, a local one as `null` (legacy line).
- `/appareils` copy of D172 in place, with a `surfaceLine(row)` helper over a closed table; the route, its sub-routes, the same-origin POST and the D1 mirror are untouched (`git diff 58b2066 -- app.ts wrangler.jsonc` empty).
- Revoking a ChatGPT or Le Chat grant is covered end to end (GET confirmation, POST, flash, token 401 on /mcp, Claude grant still 200, mirror row revoked, another account gets 404).
- Nav label and installer link renamed; every enumeration updated; no `Claudes connectés` left in `apps/server/src`.
- Suite: 4225 vitest + 92 node, typecheck and Biome clean (Biome: 4 pre-existing infos).

## Task Commits

1. **Task 1: Assistant kind on each connected access and the page copy** - `e0aa532` (test RED), `5184206` (feat GREEN)
2. **Task 2: Nav label and installer link** - `c7896da` (test RED), `8d34178` (feat GREEN)

**Plan metadata:** committed after this file (docs: complete plan)

## Files Created/Modified

- `apps/server/src/oauth/grants.ts` - `ConnectedClaude.assistant`
- `apps/server/src/pages/appareils.tsx` - D172 copy, `surfaceLine`, unverified-name line for `other`, `/assistants` link
- `apps/server/src/ui/page.tsx` - nav label
- `apps/server/src/pages/installer.tsx` - `connectedLink`
- `apps/server/test/connected-assistants.test.ts` - new suite (15 tests plus the nav one)
- Edited enumerations: `connections.test.ts` (title, h1, lead, empty, another, consequence, retired, missing action, nav, installer link, rows by kind, `assistant` on the 50-row stub), `empty-states.test.ts` (B3), `nav-installer.test.ts`, `inbox.test.ts`, `envois-pages.test.ts`, `phase11-interfaces.test.ts`

## Existing tests that went red and their edit (plan table plus the grep of F11)

| File | Edit |
|------|------|
| `connections.test.ts` | D172 strings; W6: the signed-out check keeps its meaning (`not.toContain` of the new label, and of the old one), the nav check on a connected account asserts the new label present and the old one absent; rows of a loopback grant now show the `local` line, a Claude row shows « Claude — claude.ai, Desktop ou mobile » |
| `empty-states.test.ts` (B3, not in the plan table) | « Aucun assistant n'est relié à votre compte. » |
| `nav-installer.test.ts` (5 places), `inbox.test.ts` (1), `envois-pages.test.ts` (2) | « Assistants connectés » |
| `phase11-interfaces.test.ts` (added by the F11 grep, Rule 3) | the NAV_ITEMS label pin from 11-01 |
| not touched on purpose | `authorize-consent.test.ts` (REMOVAL_58B2066 literal, 11-02), `invite-guide.test.ts` « Relier un autre Claude » (a premiers-pas line, not this page), `oauth-multi-client.test.ts` (already `not.toContain("Claudes connectés")` on the consent page) |

## Decisions Made

See `key-decisions` above. The unverified mention and the hosted/local reading of an absent kind are the two points an owner may want to ratify (WINDOWS rows 107 and 108 of the ledger).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] phase11-interfaces.test.ts pinned the old nav label**
- **Found during:** Task 2 (grep of `NAV_ITEMS` before the RED)
- **Issue:** the 11-01 seam test asserts `label === "Claudes connectés"`, not in the plan's table
- **Fix:** updated to « Assistants connectés » in the Task 2 RED
- **Files modified:** apps/server/test/phase11-interfaces.test.ts
- **Committed in:** c7896da

**2. [Rule 3 - Blocking] empty-states.test.ts**
- **Found during:** Task 1 (orchestrator correction B3)
- **Fix:** string updated and file added to the targeted verify
- **Committed in:** e0aa532

**3. [Orchestrator carry-over] Absent kind reads as claude for a hosted grant**
- **Found during:** Task 1
- **Issue:** the plan says a grant with no stored kind shows exactly today's line, but 11-02 stores no kind for Claude grants, so the five-kind page needs the D172 claude line for them
- **Fix:** hosted without kind = `claude` (line « Claude — claude.ai, Desktop ou mobile », which contains today's phrase); local without kind = `null` (today's « Claude Code, sur un ordinateur »)
- **Commit:** 5184206

**4. [Rule 2 - Missing critical] Unverified mention added for `other` rows**
- **Found during:** Task 1 (threat T-11-14)
- **Issue:** D172 says the declared name keeps « the existing unverified mention », but /appareils had none
- **Fix:** one line « Nom déclaré par l'application, non vérifié » on `other` rows only
- **Commit:** 5184206

**5.** The nav assertion of the Task 1 RED (`not.toContain("Claudes connectés")` on the empty state) could not hold before Task 2; it moved to the Task 2 RED (`names the page « Assistants connectés » in the nav…`). Committed in 5184206 and c7896da.

---

**Total deviations:** 5 (2 Rule 3, 1 Rule 2, 1 orchestrator carry-over, 1 test move)
**Impact on plan:** no scope creep; copy and behaviour as D172.

## Issues Encountered

None. The first legacy-grant tests failed on the `connector_grant` foreign key (the mirror row needs a real user); fixed in the test helper before the RED commit.

## Known Stubs

None. `/assistants` is linked but answers 404 until plan 11-05 (asserted by href only, as planned).

## Threat Flags

None. T-11-14 (spoofed name): the line comes from the stored kind, the name is marked unverified for `other`; T-11-15: user id from the session only, covered by a new cross-account test; T-11-16: hono/jsx escaping, covered by a markup-name test.

## Owner-pending

- WINDOWS.md: visual check of the longer row tags and of the unverified-name line (320 px, both themes); ratification of the hosted-without-kind reading.

## Next Phase Readiness

11-05 can add `/assistants` (the link already points to it) and the installer section; no blocker.

## Self-Check: PASSED

- Created and modified files exist; commits `e0aa532`, `5184206`, `c7896da`, `8d34178` are ancestors of HEAD.
- Acceptance criteria: `grep -c "Claudes connectés" src/pages/appareils.tsx` = 0; `grep -c "ChatGPT, sur le web"` = 1; `git diff --quiet 58b2066 -- app.ts wrangler.jsonc` = 0; `grep -rc "Claudes connectés" apps/server/src` = 0 everywhere; tool goldens, oauth-conformance and wrangler.jsonc byte-identical to 58b2066.
- Verification: targeted files green, full suite (4225 vitest + 92 node), typecheck, Biome (0 errors).

---
*Phase: 11-autres-ia*
*Completed: 2026-12-03*
