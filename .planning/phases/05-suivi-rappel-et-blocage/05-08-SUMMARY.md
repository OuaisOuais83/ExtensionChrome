---
phase: 05-suivi-rappel-et-blocage
plan: 08
subsystem: shell-and-public-promise
tags: [nav, connected-claudes, securite, confidentiality-statement, retention, recall, tdd]

requires:
  - phase: 05-suivi-rappel-et-blocage
    provides: 05-01 reconciliation (no SQL-only connected-Claude predicate, listConnectedClaudes), 05-02 fmtDuration days branch and NAV_ITEMS « Messages envoyés », 05-07 hourly erasure and the retention statement it allows
provides:
  - currentConnectedCount() in the request-scoped nav store (src/ui/nav-context.ts)
  - Conditional « Installer » rule for a signed-in user (src/ui/page.tsx), fail visible
  - /appareils install line and link « Voir l'installation »
  - CONFIDENTIALITY_STATEMENT_FR in its phase-5 wording (present tense, « effacé »)
  - /securite sections « Durée de conservation et rappel » (#conservation) and « Suivi des envois et contacts »
  - test/securite-phase4.snapshot.json (phase-4 text nodes of /securite, frozen)
affects: [05-09]

actuals:
  tokens: 9600
  tasks: 2
  commits: 4
plan_head_before: 58d4584a1cf51dbe568ccff65931de25945ab21b
plan_head_after: 36f9dfefc6478bca3c68352e20c5b74390a58580

tech-stack:
  added: []
  patterns:
    - "Nav counts fail independently: each is its own try/catch inside the middleware, null means « show the default »"
    - "Public page frozen by a committed text-node snapshot taken before the change, plus exact-text assertions for the additions"

key-files:
  created:
    - apps/server/test/nav-installer.test.ts
    - apps/server/test/securite-phase4.snapshot.json
  modified:
    - apps/server/src/ui/nav-context.ts
    - apps/server/src/ui/page.tsx
    - apps/server/src/pages/appareils.tsx
    - apps/server/src/pages/securite.tsx
    - packages/shared/src/confidentiality.ts
    - apps/server/test/connections.test.ts
    - apps/server/test/securite.test.ts
    - apps/server/test/envois-pages.test.ts

key-decisions:
  - "The connected count is the very predicate of the /appareils list (listConnectedClaudes: KV grants with a live D1 mirror row), per the 05-01 hand-off; a D1 pre-check on connector_grant (revoked_at IS NULL) answers a certain zero without listing KV for accounts that have nothing connected"
  - "The pending count and the connected count fail independently, so a broken connector_grant query does not hide the held-send item and vice versa"
  - "The nav context is only read for requests that accept text/html (unchanged rule): test helpers that send no Accept header (page()) see the default nav, so the nav tests use an Accept header like a browser"

patterns-established:
  - "{MESSAGE_TTL} is fmtDuration(MESSAGE_TTL_MS) in the page source; a test forbids the literal « 30 jours » there"
  - "Erasure and deletion words are confined to the two phase-5 sections and the statement card of /securite by a test"

requirements-completed: [RECV-07, CONT-02, SEND-04]

coverage:
  - id: D1
    description: "Signed-in nav drops « Installer » once a Claude is connected; visitors, accounts with none or only revoked Claudes, and any failed count still see it; full D47 order"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/nav-installer.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "/appareils with a connected Claude shows the install line and « Voir l'installation » under the list; none without a Claude"
    verification:
      - kind: integration
        ref: "apps/server/test/connections.test.ts#keeps the install guide one click away"
        status: pass
    human_judgment: false
  - id: D3
    description: "CONFIDENTIALITY_STATEMENT_FR is exactly the phase-5 wording and holds no future, deletion or end-to-end word"
    requirement: RECV-07
    verification:
      - kind: unit
        ref: "apps/server/test/securite.test.ts#CONFIDENTIALITY_STATEMENT_FR"
        status: pass
      - kind: integration
        ref: "apps/server/test/ui-contract.test.ts#keeps the statement in a blockquote inside a card"
        status: pass
    human_judgment: false
  - id: D4
    description: "/securite and /security carry the two new sections in the exact UI-SPEC wording, in place, with the duration from fmtDuration(MESSAGE_TTL_MS), and every other text node equals its phase-4 value"
    requirement: CONT-02
    verification:
      - kind: integration
        ref: "apps/server/test/securite.test.ts"
        status: pass
      - kind: other
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK, SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The new public wording is honest and readable (tone, no overpromise beyond the pinned regexes)"
    verification: []
    human_judgment: true
    rationale: "Wording quality and the legal reading of the retention and block statements belong to the 05-09 review gate"

duration: 13min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 08: Nav « Installer » rule and the public promise Summary

**Once a Claude is connected the signed-in nav drops « Installer » (fail visible, `/appareils` keeps the install guide one click away), and `/securite` plus the single confidentiality constant now state in the present tense the 30-day validity, the hourly erasure, what a recall can and cannot take back, what the sender sees and what deleting or blocking a contact does and reveals.**

## Accomplishments

- **Nav (D47, P9).** `nav-context.ts` stores `connectedCount` next to `pendingCount` and exports `currentConnectedCount()`. The count is `listConnectedClaudes(...).items.length`, the exact `/appareils` predicate; a D1 pre-check (`connector_grant`, `revoked_at IS NULL`) returns a certain 0 without a KV listing. `page.tsx` hides the `installer` item only for a signed-in user whose count is above 0; signed-out visitors, 0, null (failure) keep it. The error is never logged.
- **`/appareils` (P29).** Under a non-empty list: « Pour relier un autre Claude, sur un autre appareil ou dans Claude Code, suivez à nouveau l'installation. » and the link « Voir l'installation » to `/installer`. `/notifications` stays linked from `/appareils` (04.1 D94 untouched).
- **Statement (P30).** `CONFIDENTIALITY_STATEMENT_FR` ends « …ni lu, et son contenu chiffré est effacé. » (ASCII apostrophe). Quoted by `/securite` only; the ui-contract card test and `smoke.ts` compare against the constant and needed no change.
- **`/securite`.** Two sections inserted after `#limites` and before « Où sont vos données » (order kept: Notifications du navigateur still before « Qui sommes-nous »): « Durée de conservation et rappel » (`id="conservation"`, five paragraphs, `fmtDuration(MESSAGE_TTL_MS)`) and « Suivi des envois et contacts » (four paragraphs), `fr()` applied, header tense-rule comment extended.
- **Frozen phase-4 text.** `test/securite-phase4.snapshot.json` holds the 34 text nodes of the page taken before the change (committed with the RED test); the test removes the statement and the new nodes and compares the rest byte for byte.

## Task Commits

1. Task 1 RED: `da80b62` test(05-08): nav drops Installer once a Claude is connected, RED
2. Task 1 GREEN: `9c4d0b6` feat(05-08): the nav drops Installer once a Claude is connected and /appareils keeps the guide
3. Task 2 RED: `d552bf3` test(05-08): /securite and the single wording, RED
4. Task 2 GREEN: `36f9dfe` feat(05-08): /securite and the single wording state retention, recall and contact control

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Design] Two independent counts instead of one try/catch**
- **Found during:** Task 1
- **Issue:** the plan computes the connected count in the same try/catch as the pending count; one failing query would then blank both nav facts.
- **Fix:** session read once, then each count has its own `.catch(() => null)`. A failing `connector_grant` query keeps « Installer » and still shows « Envois en attente (n) »; the pending failure behaviour is unchanged (pending-list tests pass untouched).
- **Files modified:** apps/server/src/ui/nav-context.ts
- **Commit:** 9c4d0b6

**2. [Rule 3 - Blocking] Predicate is the KV-backed `listConnectedClaudes`, not one COUNT**
- **Found during:** Task 1
- **Issue:** the plan text says « one COUNT on connector_grant »; the 05-01 hand-off (and P9: « same predicate as the /appareils list ») says there is no SQL-only predicate. A bare mirror count would hide « Installer » for an account whose only grant expired in KV.
- **Fix:** `listConnectedClaudes` with a D1 short-circuit for accounts with no live mirror row. Cost: one KV listing per HTML page of an account that has a Claude connected.
- **Commit:** 9c4d0b6

### Test updates recorded (plan asked for them)

- `test/envois-pages.test.ts`: the two signed-in nav lists (account with a connected Claude via `accountWithClaude`) moved to the D47 order, without « Installer ».
- `test/securite.test.ts`: (a) the constant-level rule that forbade « effac » is replaced: the erasure stem is allowed, `supprim`, `sera`/`arrivera`, end-to-end and promise wording stay forbidden; (b) the page-level list (03-10) no longer forbids « supprimé » and « effacé » anywhere: a new test confines both words to the two new sections and the statement card, the earlier sections stay free of them; every other forbidden phrase and `FORBIDDEN_WORDING` are unchanged.
- `test/inbox.test.ts` was left as it was: its reader is an account without a connected Claude, so « Installer » stays in its nav. (It was edited in the RED commit and restored in the GREEN commit, net zero.)
- `test/connections.test.ts`: the nav check of the new line test fetches with `Accept: text/html`, because the nav context is only read for browser requests (the shared `page()` helper sends no Accept header).

**Total deviations:** 2 auto-fixed (1 design, 1 blocking-interpretation), no scope change.

## Verification

- `vitest run test/nav-installer.test.ts test/connections.test.ts test/pending-list.test.ts test/ui-pages.test.ts`, `test/securite.test.ts test/ui-contract.test.ts`: green.
- `pnpm -r run test`: 1890 vitest tests in 74 files plus 43 node tests, all passing (suite was 1870).
- `pnpm -r run typecheck`: clean. `pnpm exec biome check .`: no errors.
- `bash apps/server/scripts/smoke-local.sh`: SMOKE OK and SMOKE PUBLIC OK.
- Acceptance greps: `currentConnectedCount` export 1, used in page.tsx 2, « Voir l'installation » 1; confidentiality.ts: new sentence 1, old « La destruction… » 0, `sera|supprimé|bout en bout` 0; securite.tsx: the two titles 1 each, `MESSAGE_TTL_MS` 2.

## Known Stubs

None.

## Threat Flags

None. The nav middleware gains one D1 read (`connector_grant`) and a KV listing for a connected account, both for the session user only (T-05-40 accepted); no new endpoint.

## Next Phase Readiness

Ready for 05-09 (post-build review): the wording review of the two new `/securite` sections is the open human-judgment item (D5).

## Self-Check: PASSED

- Files: nav-installer.test.ts, securite-phase4.snapshot.json, nav-context.ts, page.tsx, appareils.tsx, securite.tsx, confidentiality.ts all present.
- Commits da80b62, 9c4d0b6, d552bf3, 36f9dfe are ancestors of HEAD; `git rev-list --count` from the plan base is 4.
