---
phase: 05-suivi-rappel-et-blocage
plan: 02
subsystem: sender-pages
tags: [ui, sent-list, sent-detail, recall-confirmation, nav, next-allow-list, icons, provenance-check, tdd]

requires:
  - phase: 05-suivi-rappel-et-blocage
    provides: "05-01 sender tracer (listSent, getSentView, recallMessage, the four routes), reconciliation table, effectiveState"
  - phase: 04-lecture-dans-claude-sans-danger
    provides: "UntrustedBlock self-claude variant, currentPendingCount, held-send nav item, invisible-character wording"
provides:
  - "Icons undo-2 and ban (lucide-static 1.84.0, vendored after an automated npm view and SHA-256 gate)"
  - "/envois complete: validity from the constant, closed legend, six states by word + icon + colour, empty states, 50-row limit, held-sends line"
  - "/envois/:id complete: identity card by state, recall section by state, JumpLinks, sent text in the self-claude untrusted box after a recomputed-hash check, SHA-256 in every state, 500 page on mismatch"
  - "Recall confirmation P24 verified by test: consequences by state, safe option first, one red fill"
  - "NavKey envoyes and the « Messages envoyés » nav item; safeNext allow-list for /envois and /contacts/ct_ pages; /connexion context sentence"
  - "fmtDuration renders whole days from two days up"
  - "listSent returns hasContact"
affects: [05-03, 05-05, 05-06, 05-08, 05-09]

actuals:
  tokens: 22154
  tasks: 3
  commits: 7
plan_head_before: 94542bcf0d70db1e4a9c3f03e21e2eeb2e4c3689
plan_head_after: 5c0ce511d7ed1ebd50c8fa5e3e43512ea837c202

tech-stack:
  added: []
  patterns:
    - "Sent text is rendered only after readAccepted and a comparison of the recomputed SHA-256 with the receipt; a failure re-reads the message once (a recall may have landed) before answering 500"
    - "Third-party text (chosen name) only in UntrustedInline; Claude-written text only in UntrustedBlock author=self-claude; a test strips both and asserts no canary remains"
    - "Exhaustive Record<IconName, number> pins the icon set at typecheck and at runtime"
    - "Pending-count nav item is spliced after the « envoyes » item, not after « messages »"

key-files:
  created:
    - apps/server/test/envois-pages.test.ts
  modified:
    - apps/server/src/ui/components.tsx
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/core/sent.ts
    - apps/server/src/pages/envois.tsx
    - apps/server/src/pages/connexion.tsx
    - apps/server/src/auth/next-url.ts
    - apps/server/src/ui/page.tsx
    - apps/server/test/ui-contract.test.ts
    - apps/server/test/next-url.test.ts
    - apps/server/test/auth-signin.test.ts
    - apps/server/test/recall-tracer.test.ts
    - apps/server/test/inbox.test.ts
    - apps/server/test/pending-list.test.ts
    - apps/server/test/phase41-interfaces.test.ts

key-decisions:
  - "Icon vendoring replaced the UI-SPEC human checkpoint by an automated gate (decision P11 and the owner's standing instruction): npm view, npm pack --ignore-scripts in a new scratch directory, SHA-256 compared; every value matched, so nothing stopped"
  - "fmtDuration renders days only from two days up: exactly one day stays « 24 heures » because REMIND_INTERVAL_MS (phase 04.1) is spoken as « toutes les 24 heures » in set_reminders and /notifications and « 1 jour » would read « toutes les 1 jour »"
  - "A hash mismatch or an unopenable text is a full 500 page (same shell, same static title) that still renders the identity card, the recall section when the state allows it and the hash, so a damaged message can still be recalled; renderStatus cannot carry a section"
  - "Invisible-character warning on /envois/:id reuses the phase-4 wording in the present tense (« Le texte envoyé est identique à l'original, sans ces repères. ») because the text has already left"
  - "No flash on /envois: the UI-SPEC order lists one but the copy tables define no ?msg= value for the list; flashes stay on /envois/:id"

patterns-established:
  - "Every app-shell variant of a sender page (list, detail, 404, 500) carries activeNav envoyes"
  - "A read race on /envois/:id is resolved by one more getSentView: only a still-open message that cannot be proven intact is an error"

requirements-completed: [SEND-04]

coverage:
  - id: D1
    description: "undo-2 and ban are vendored with the recorded shapes only after the package metadata and SHA-256 of both SVG files and LICENSE matched the UI-SPEC; the icon set is exactly the phase-4 names plus the two"
    verification:
      - kind: unit
        ref: "apps/server/test/ui-contract.test.ts#Icon: the two Lucide icons of phase 5 and the whole set"
        status: pass
      - kind: other
        ref: "npm view lucide-static@1.84.0 license repository.url dist.integrity scripts --json (values below)"
        status: pass
    human_judgment: false
  - id: D2
    description: "/envois lists the six states newest first with the verified e-mail, word, icon and colour per state, the second meta line per state, the closed legend with the honest « Transmis à Claude » item, the validity from the constant and the timezone once"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/envois-pages.test.ts#/envois"
        status: pass
    human_judgment: false
  - id: D3
    description: "Empty states (primary button only without a contact), 50-row limit with its note, « 1 caractère », held-sends line only while a send is held and absent when the count fails, long e-mail and name wrap"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/envois-pages.test.ts#/envois empty, limit and the held-sends line"
        status: pass
    human_judgment: false
  - id: D4
    description: "/envois/:id shows the identity card, recall section and facts by state, the sent text only in the self-claude untrusted box after the hash check, the SHA-256 in every state, « Effacé » identical for closed messages, the 500 page on mismatch, one uniform 404, no side effect"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/envois-pages.test.ts#/envois/:id"
        status: pass
      - kind: integration
        ref: "apps/server/test/envois-pages.test.ts#without side effects and without red"
        status: pass
    human_judgment: false
  - id: D5
    description: "The recall confirmation lists the consequences of the state with the safe option first, equal size, one red fill, no primary; a message no longer recallable answers 303 to its page"
    requirement: SEND-04
    verification:
      - kind: integration
        ref: "apps/server/test/envois-pages.test.ts#the recall confirmation"
        status: pass
    human_judgment: false
  - id: D6
    description: "« Messages envoyés » is in the nav with aria-current on every sender page, a visitor signs in and returns to /envois pages, safeNext allows and refuses exactly the six destinations"
    requirement: SEND-04
    verification:
      - kind: unit
        ref: "apps/server/test/next-url.test.ts#safeNext accepts the phase-5 destinations"
        status: pass
      - kind: integration
        ref: "apps/server/test/auth-signin.test.ts#sign-in returns to a phase-5 destination"
        status: pass
      - kind: integration
        ref: "apps/server/test/envois-pages.test.ts#the nav and the sign-in return"
        status: pass
    human_judgment: false
  - id: D7
    description: "Readability, wording and visual hierarchy of the sender pages at 320 px, in dark mode and with a screen reader (UI-SPEC post-build gates 10 to 13)"
    verification: []
    human_judgment: true
    rationale: "Layout, copy tone and critique scores are the review gate of 05-09; this plan proves behaviour and structure only"

duration: 24min
completed: 2026-12-01
status: complete
---

# Phase 5 Plan 02: Sender pages Summary

**The sender now reads every state of what they sent in honest words (« Transmis à Claude », never « lu »), sees the exact text that left only inside the Claude-written untrusted box after its SHA-256 matched the receipt, confirms a recall after reading its consequences with the safe button first, and reaches all of it from a « Messages envoyés » nav item and back after signing in.**

## Performance

- **Duration:** about 24 min (13:58 to 14:22 UTC, 2026-12-01)
- **Tasks:** 3 of 3, each tests first (RED) then the change
- **Files:** 15 changed (1 created)
- **Tests:** 1633 to 1727 vitest (+94), 43 node tests, `tsc` and Biome clean, `smoke-local.sh` prints SMOKE OK and SMOKE PUBLIC OK

## Accomplishments

- **Icons (Task 1, 9ff2ec9 RED, 8909d2f):** `undo-2` and `ban` vendored by hand after an automated provenance gate. The exhaustive `Record<IconName, number>` pins the whole set of 13 names at typecheck and at runtime.
- **Sender pages (Task 2, 2b0825a RED, 1f9be9b):** `/envois` and `/envois/:id` per the UI-SPEC order and copy tables; `fmtDuration` days; `listSent.hasContact`. The text is read through `readAccepted`, its recomputed SHA-256 compared with `content_sha256` before anything is rendered.
- **Confirmation, nav, return (Task 3, 357e6c1 RED, 504f7a7, 5c0ce51):** P24 proven for `delivered` and `accepted`, the 303 for every other state, `NavKey "envoyes"`, the nav item, the six-destination allow-list and the `/connexion` context sentence.

## Package provenance (recorded for the T-05-SC-02 mitigation)

`npm view lucide-static@1.84.0 license repository.url dist.integrity scripts --json`:

- license `ISC`
- repository.url `https://github.com/lucide-icons/lucide.git`
- dist.integrity `sha512-nr7xSL04HGusrhcIsFeUrPN0uGQ0ZJFx3oTBZStMBSjszS0xOtI/sl1YrRH3iQ1MDPo+yrJZlAmk2u+4P3WvIQ==` (equal to the UI-SPEC value)
- scripts: `build`, `clean`, `build:lib`, `typecheck`, `build:tags`, `build:icons`, `copy:license`, `build:bundles`; no `install`, `preinstall`, `postinstall` or `prepare`

`npm pack lucide-static@1.84.0 --ignore-scripts --json` in a new empty scratch directory (outside the repository), `tar -xzf`, then `sha256sum`:

| File | SHA-256 | UI-SPEC value |
|------|---------|---------------|
| `package/icons/undo-2.svg` | `e784a762d3486aa5c002c4be3cd412879d327fd8f55e221b9b979672dad5b297` | equal |
| `package/icons/ban.svg` | `e802265a1066004b61b08b230775bdbf88ebc26b110a06676df3b6426e9af895` | equal |
| `package/LICENSE` | `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57` | equal |

Both SVG files read: only `<path>` and `<circle>` elements, no script, no external reference. The npm tarball integrity reported by `npm pack` equals the registry value. Nothing from the tarball entered the repository except the child shapes typed into `components.tsx`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug avoided] `fmtDuration` renders days from two days up, not from one**
- **Found during:** Task 2 (behavior list says « 1 jour » at one day and « hour and minute outputs unchanged »)
- **Issue:** `REMIND_INTERVAL_MS` is 24 hours and is spoken as « toutes les 24 heures » by `set_reminders` (pinned in `test/set-reminders.test.ts`) and by `/notifications`. A day branch from one day would print « toutes les 1 jour ».
- **Fix:** whole days from two days up (`fmtDuration(30 jours)` = « 30 jours », 2 days = « 2 jours »); exactly 24 hours stays « 24 heures ». « 1 jour » is therefore not produced; the plan's `{MESSAGE_TTL}` use (30 days) is unaffected.
- **Files modified:** `apps/server/src/core/policy/egress.ts`; pinned in `envois-pages.test.ts#fmtDuration days`
- **Commit:** 1f9be9b

**2. [Rule 1 - Test assumption] Deliberate pins moved with the behaviour**
- **Found during:** Tasks 2 and 3
- **Issue:** `recall-tracer.test.ts` asserted that the canary never appears on `/envois/:id` (the text is now shown, by design); `inbox.test.ts`, `pending-list.test.ts` and `phase41-interfaces.test.ts` pinned the old nav order and keys; `next-url.test.ts` listed `/envois` among refused forms.
- **Fix:** the tracer asserts the canary appears inside the untrusted box only; the nav pins follow the D47 order (the held-sends item now follows « Messages envoyés »); `/envois` moved from the refused list to the accepted one.
- **Files modified:** `test/recall-tracer.test.ts`, `test/inbox.test.ts`, `test/pending-list.test.ts`, `test/phase41-interfaces.test.ts`, `test/next-url.test.ts`
- **Commits:** 1f9be9b, 357e6c1, 504f7a7

**3. [Rule 2 - Missing functionality] The 500 page renders the recall section**
- **Found during:** Task 2
- **Issue:** the plan wants « the recall section still rendered when the state permits » on the mismatch page, and the UI-SPEC copy says « Le rappel reste possible ». `renderStatus` carries only a heading, a body and one action.
- **Fix:** `CorruptedPage` is a full page (status 500, static title, app shell) with the h1 and body of the copy table, the identity card, the recall section, the hash and « Retour aux envois ». Nothing from the text is rendered.
- **Files modified:** `apps/server/src/pages/envois.tsx`
- **Commit:** 1f9be9b

**4. [Rule 1 - Race] A recall between the two reads is not a 500**
- **Found during:** Task 2
- **Issue:** `getSentView` then `readAccepted` are two reads; a recall landing between them would answer « Ce texte ne peut pas être affiché » for a message that is simply recalled.
- **Fix:** on a failed read the page re-reads the message once; only a message that is still open and cannot be proven intact answers 500, otherwise the page of the new state is shown.
- **Files modified:** `apps/server/src/pages/envois.tsx`
- **Commit:** 1f9be9b

**5. [Rule 3 - Acceptance equality] Comment reworded**
- **Found during:** Task 3 acceptance greps
- **Issue:** `grep -c 'Messages envoyés' page.tsx` must equal 1; a code comment made it 2.
- **Fix:** comment reworded in a follow-up commit (history is never rewritten).
- **Commit:** 5c0ce51

**Total deviations:** 5 auto-fixed (2 bugs avoided, 1 missing functionality, 1 test assumption, 1 acceptance equality). **Impact:** none on scope; the day-count rule is the one visible adaptation.

### Adaptations without a rule number

- The invisible-character body is the phase-4 text in the present tense (the held-send page says « sera identique »; a text that has left is « identique »).
- The empty `/envois` shows no « Heures de Paris. » caption (no date on the page); with rows it appears once.
- `listSent` answers `hasContact` through one `db.batch` of two statements; `envoisGet` no longer imports `countActiveContacts`.

## Authentication Gates

None.

## Issues Encountered

- One load-dependent timeout in `test/model-text.test.ts` ("match the UI-SPEC tables", 5 s) during one of three full-suite runs. The file passes alone (107 tests, 4.5 s, twice) and in the other two full runs; it exercises no file of this plan. Recorded here, not fixed (scope boundary).

## Known Stubs

None. Not built here by design: the conditional « Installer » nav item (05-08), the recipient-side deltas (05-03), `/contacts/ct_…` pages (05-05, 05-06; the allow-list already accepts their paths). No `?msg=` flash on `/envois` (no copy exists for it).

## Threat Flags

None. No new route or trust boundary beyond the planned allow-list extension (T-05-10). T-05-07 (text only in the self-claude box, hash recomputed first, no `<a>` or `<img>` inside, canary test outside the box), T-05-08 (name only for an active contact, inside `UntrustedInline`), T-05-09 (verified e-mail heading, verification sentence, safe option first), T-05-10 (anchored allow-list, the six accepted forms and a refusal corpus tested) and T-05-SC-02 (hash gate above) are covered by tests.

## Self-Check: PASSED

- Files exist (checked with `[ -f ]`): `apps/server/test/envois-pages.test.ts`, `apps/server/src/pages/envois.tsx`, `apps/server/src/ui/components.tsx`, `apps/server/src/auth/next-url.ts`.
- Commits reachable from HEAD: 9ff2ec9, 8909d2f, 2b0825a, 1f9be9b, 357e6c1, 504f7a7, 5c0ce51 (7, measured from the ledger base 94542bc).
- Acceptance greps: `"undo-2"` 2, `"ban"` 2, `M4.929 4.929 19.07 19.071` 1; `self-claude` 1, `readAccepted` 2, `Que signifient ces états` 1, `danger-outline` 0, `MESSAGE_TTL_MS` 2 (envois.tsx); `Messages envoyés` 1 and `envoyes` 3 (page.tsx), `envois` 1 and `contacts/ct_` 1 (next-url.ts), `consulter vos messages envoyés` 1 (connexion.tsx), `Ce qui se passe si vous rappelez` 1 (envois.tsx).
- Plan verification: `pnpm -r run test` (1727 vitest, 43 node), `pnpm -r run typecheck`, `pnpm exec biome check .` all green; `bash apps/server/scripts/smoke-local.sh` prints SMOKE OK then SMOKE PUBLIC OK.
