---
phase: 09-partage-de-skills-tranche-a
plan: 03
subsystem: send-core-skill-kind
tags: [skills, message-content-union, canon-v-3, vault, egress-hold, prepare-skill, rule-sentences, vitest]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-01: validateSkill, canonicalSkillMarkdown, SKILL_CANON_VERSION 3. 09-02: migration 0016 (pending_send.canon_v, skill_install), scanSkill and SKILL_FLAG_CODES"
provides:
  - "packages/shared/src/reply.ts: MessageContent third kind { kind: skill, skill: { text } }, canonicalContent / canonVersionOf (1 | 2 | 3) / sealedPayloadOf switch exhaustively"
  - "apps/server/src/core/skill.ts: prepareSkill(deps, { to, text, idempotencyKey }), SkillPrepareRefusal"
  - "apps/server/src/read/skill-text.ts: skillRuleSentence(refusal, productName) for the 16 validator codes plus pas_skill_md, SKILL_FLAG_LABELS"
  - "apps/server/test/helpers/phase9.ts: skillPair, sampleSkill, preparedSkill, commitSkill, heldSkill"
  - "readAccepted, holdSend, openPending, listOpenPendings, getPendingView understand canon_v 3; decideMessage never accepts a canon_v 3 row"
affects: [09-04, 09-05, 09-06, 09-07, 09-08, 09-09, 09-10]

actuals:
  tokens: 12800
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "A content kind is decided from the stored (canon_v, reply link) pair before any payload is parsed; any other pair fails closed"
    - "A held row stores the canonical-form version of its payload; a stored version that disagrees with the other columns or the sealed version never opens"
    - "Rule sentences typed again in the test from the UI-SPEC table, so the production table cannot drift unnoticed"

key-files:
  created:
    - apps/server/src/core/skill.ts
    - apps/server/src/read/skill-text.ts
    - apps/server/test/helpers/phase9.ts
    - apps/server/test/skill-core.test.ts
  modified:
    - packages/shared/src/reply.ts
    - packages/shared/src/index.ts
    - apps/server/src/core/messages.ts
    - apps/server/src/core/policy/egress.ts
    - apps/server/src/read/content-parts.ts
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/mcp/tools/open-message.ts
    - .planning/WINDOWS.md

key-decisions:
  - "prepareSkill also checks the reverse directed contact row (the resolver reads only the sender's own row), so a contact who removed or blocked the sender is « not_contact » at preparation, not only at the commit (E1: confirmed on both sides)"
  - "One « not_contact » answer covers a stranger, an address with a pending invitation, an address never seen, a removed or blocked contact and a contact who left: it reveals nothing about the other person's choices"
  - "The rule is checked before the recipient: a refused text says nothing about who is a contact"
  - "pendingCanonAgrees: a skill needs no reply link and no invitee, a reply needs a link, a brief or invitation needs no link; a NULL canon_v (row held before 0016) keeps the old behaviour"
  - "open_message fails closed on a skill content until the install of 09-08/09-09 opens it, so a row forced into an accepted state still hands nothing to Claude"
  - "skillRuleSentence falls back to « une ligne » when a rule that names a line arrives without one; the sentence stays whole and never carries a submitted character"

patterns-established:
  - "Interim rendering recorded in WINDOWS.md as a stub with the plans that replace it"

requirements-completed: []

coverage:
  - id: D1
    description: "MessageContent carries a skill (canon_v 3, sealed { v: 3, text }); briefs and replies byte-identical"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/skill-core.test.ts (content kind: the shared union; commit and read), reply-content.test.ts and reply-core.test.ts untouched and green"
        status: pass
    human_judgment: false
  - id: D2
    description: "A held skill stores canon_v 3, opens only as a skill, is listed as kind skill; the stored version, the sealed version and the reply link must agree"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/skill-core.test.ts (content kind: the hold, mismatch matrix of readAccepted and openPending)"
        status: pass
    human_judgment: false
  - id: D3
    description: "prepareSkill refuses by rule first, resolves confirmed contacts only, answers one not_contact, ambiguous, too_many, conflict; writes nothing"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/skill-core.test.ts (prepareSkill)"
        status: pass
    human_judgment: false
  - id: D4
    description: "A held skill leaves only through the web confirmation that re-prepares it and proves its hash; a recipient who is no longer a contact closes the request; POST /accepter on a skill changes nothing"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-core.test.ts (held skill on the web, acceptance closed to skills)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The rule sentences of the UI-SPEC live in one table used by every later surface"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/skill-core.test.ts (skill-text: the rule sentences, flag labels)"
        status: pass
    human_judgment: false

duration: 21min
completed: 2026-12-02
plan_head_before: a537e136ed77c0d0d62c9460aacff6fede706482
plan_head_after: 53d9edea299dcfc40fd40b9739abec5029b0e244
status: complete
---

# Phase 9 Plan 03: The skill content kind through the send core Summary

**A skill is now a third message content kind (canon_v 3, sealed as { v: 3, text }) that the send core can prepare, hold, release by the web confirmation and read back, with the version, the reply link and the sealed payload always agreeing, and with the generic acceptance closed to it.**

## Performance

- **Duration:** 21 min
- **Started:** 2026-12-02T18:15Z
- **Completed:** 2026-12-02T18:37Z
- **Tasks:** 2 (each in RED then GREEN)
- **Files modified:** 12 (4 created, 8 modified including WINDOWS.md)

## Accomplishments

- `MessageContent` gains `{ kind: "skill"; skill: { text } }`; `canonicalContent` is `canonicalSkillMarkdown(text)`, `canonVersionOf` is 3, `sealedPayloadOf` is `{"v":3,"text":...}`. The three helpers are now exhaustive switches. The brief and reply outputs did not change: `reply-content.test.ts`, `reply-core.test.ts` and `confirm-page.test.ts` are byte-identical to `a1e19a9`.
- `readAccepted` decides the kind from (canon_v, reply link) first (1 and no link, 2 and a link, 3 and no link) and fails closed on any other pair; tested with a canon_v 1 row over a sealed v 3 payload, a canon_v 3 row over a sealed v 1 brief, a canon_v 3 row with a reply link, and a brief row forced to canon_v 3.
- `holdSend` writes `pending_send.canon_v` (1 brief or invitation, 2 reply, 3 skill); `openPending` takes the stored version and refuses a disagreement before parsing; a NULL version (row held before 0016) still opens by reply link as before; `listOpenPendings` reports kind `skill` for 3; `getPendingView` passes the version through.
- `prepareSkill` (E1, S1, S10): `validateSkill` first (the refusal is `{ rule, line?, field? }`), then the resolver of `send_message`, then the reverse directed row, then `prepareResolved` with a skill content, so id, digest, idempotency and replay are those of every message. Writes nothing (row counts of message, message_key, pending_send, credit_ledger unchanged in a test).
- `confirmerSendPost` re-prepares a held skill with `prepareSkill` from the sealed text and the stored contact, proves the hash, then goes through `admitAndCommit`. A recipient who left closes the request (409, `refused`, payload erased, no credit row); a wrong stored hash answers 500 and sends nothing; another account's request is a 404.
- `decideMessage` accept statement gains `AND canon_v <> 3` (T-09-14): `POST /messages/:id/accepter` on a skill answers 303 and changes nothing (state `delivered`, `accepted_at`, `accepted_via`, `read_at` all unchanged, twice); refusing a skill works as for a brief.
- `skillRuleSentence` gives the exact UI-SPEC sentence for the 16 validator codes plus `pas_skill_md` (the test types them again independently), inserting only the line number, the power-field name from the fixed list and the product name. `SKILL_FLAG_LABELS` maps the ten flag codes to their labels.

## Task Commits

1. **Task 1 RED: failing tests for the skill content kind** - `504b52f` (test)
2. **Task 1 GREEN: the skill kind through the seal, the hold and the read** - `3afa3a1` (feat)
3. **Task 2 RED: failing tests for prepareSkill, the sentences, the confirmation and the closed acceptance** - `2901eab` (test)
4. **Task 2 GREEN: prepareSkill, sentences, web release, closed acceptance** - `53d9ede` (feat)

**Plan metadata:** the `docs(09-03)` commit that follows this file (SUMMARY, STATE, ROADMAP, WINDOWS).

## Files Created/Modified

- `packages/shared/src/reply.ts`, `index.ts` - the union, the three switches, `SkillContent` export
- `apps/server/src/core/skill.ts` - `prepareSkill`
- `apps/server/src/read/skill-text.ts` - rule sentences and flag labels
- `apps/server/src/core/messages.ts` - `readAccepted` kind decision, `SealedSkillSchema`, accept predicate
- `apps/server/src/core/policy/egress.ts` - hold writes and reads `canon_v`, skill kind in the list and the view
- `apps/server/src/read/content-parts.ts` - one `SKILL.md` part (interim, see Known Stubs)
- `apps/server/src/pages/confirmer.tsx` - third branch of `confirmerSendPost`
- `apps/server/src/mcp/tools/open-message.ts` - fail-closed branch for a skill
- `apps/server/test/skill-core.test.ts` (29 tests), `test/helpers/phase9.ts` - proofs and helpers

## Decisions Made

See `key-decisions`. The `SealedSkillSchema` is defined in both `messages.ts` and `egress.ts`, as the reply and brief schemas already are (the two modules do not import each other).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] The skill is released only to a contact who is a contact on both sides**
- **Found during:** Task 2 (E1: confirmed on both sides)
- **Issue:** the resolver of `send_message` reads only the sender's own contact row, so a contact who had removed or blocked the sender would still be resolved at preparation; only the commit would refuse, with the generic unknown-recipient reply, after the held request had been created and a confirmation page shown.
- **Fix:** `prepareSkill` asks for the reverse directed row and answers `not_contact`; `commitSend` still asks again inside its INSERT.
- **Files modified:** `apps/server/src/core/skill.ts`
- **Verification:** `skill-core.test.ts` « answers not_contact… a contact who left » (their row removed, then blocked).
- **Committed in:** `53d9ede`

**2. [Rule 2 - Missing critical functionality] `open_message` fails closed on a skill content**
- **Found during:** Task 1 (every content-kind switch site)
- **Issue:** `open_message` built an envelope from any content; acceptance is closed to skills, so none reaches it, but a row forced into an accepted state would have been handed to Claude as a plain message with no install bookkeeping (B3 arrives in 09-09).
- **Fix:** after `readAccepted`, a skill content answers the uniform not-found text, before the mark; `read_at` stays NULL.
- **Verification:** `skill-core.test.ts` « never hands a skill to Claude, even when its row is forced into an accepted state ».
- **Committed in:** `3afa3a1`

### Plan wording interpreted

- **Interim rendering of a held skill.** The plan asks that every page and tool that switched on brief | reply renders a skill through `content-parts` without error. `/confirmer` therefore shows a held skill as one `SKILL.md` part under the brief wording, `cannotLeave` uses the brief wording, and `/envois-en-attente` shows the plain tag. Nothing creates a held skill before 09-04 (tool) and 09-05 (deposit); recorded in `.planning/WINDOWS.md` (#67, kind `stub`).
- **Task 1 `confirmerSendPost` skill branch.** Between the two tasks the compile needed a branch for a skill; Task 1 made it fail closed (a skill never leaves) and Task 2 replaced it by `prepareSkill`. The committed Task 1 state therefore never releases a skill.
- **Existing tests edited:** none. The plan expected none (B1 lists no test of this plan), and no existing test turned red: the full suite grew from 3133 to 3162 with only `skill-core.test.ts` added.

**Total deviations:** 2 Rule 2, 0 Rule 1, 0 Rule 3. **Impact on plan:** none on later plans.

## TDD record

Plan type is `execute` (tasks `tdd="true"`); the cycle was followed anyway.

- **Task 1 RED (`504b52f`):** 10 of 12 tests failed (`canonicalReplyMarkdown` read `content.reply.replyTo` of a skill, and the hold, open and read assertions). The two that passed are the unchanged brief and reply guards. Semantic assessment: the planned behaviour is missing; no syntax, fixture or unrelated fault.
- **Task 1 GREEN (`3afa3a1`):** 13 tests in the file (one `open_message` test added before the commit), full suite 131 files, 3146 tests.
- **Task 2 RED (`2901eab`):** the file failed at collection (`../src/core/skill.ts` not found), which fails all tests of the file. Semantic assessment: the module the tests describe does not exist yet; no unrelated fault.
- **Task 2 GREEN (`53d9ede`):** 29 tests in the file; full suite 131 files, 3162 vitest tests, 92 node tests, typecheck, Biome (0 errors, 4 pre-existing infos).

## Issues Encountered

None. One non-blocking hiccup: a `pnpm exec biome check --write` run from `apps/` with a relative path did nothing; re-run from the repository root.

## Authentication Gates

None.

## Known Stubs

- `apps/server/src/read/content-parts.ts` (and the brief wording `/confirmer` reuses for a held skill): interim rendering, intentional, resolved by 09-04 (sender confirmation variant D143), 09-06 and 09-07 (recipient and sender pages). Recorded in `.planning/WINDOWS.md` #67. No data flows to a user page before 09-04 creates a held skill.

## Threat Flags

None. The register is covered: T-09-12 (confirmed contacts only, reverse row checked at preparation, active pair checked again in the commit INSERT), T-09-13 (stored version and reply link decided before parsing; `canon_v` on `pending_send`; mismatch matrix tested on `readAccepted` and `openPending`), T-09-14 (accept statement excludes `canon_v` 3, posted twice in a test), T-09-15 (`confirmerSendPost` re-prepares from the sealed payload and proves the hash; a tampered stored hash sends nothing).

## npm legitimacy

No npm library was added or changed.

## Production safety

Nothing deployed and no remote command run. `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc` exits 0. No tool can create a skill yet, so the production behaviour is unchanged.

## Verification records

- [VALIDATED: bash -n] on the three verify command lines of the plan (Task 1 vitest line, Task 2 vitest line, the full `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` line).
- `pnpm exec vitest run` (131 files, 3162 tests) then `node --test scripts/push-scripts.test.ts scripts/copier-script.test.ts scripts/skill-zip.test.ts` (92 pass), `pnpm -r run typecheck`, `pnpm exec biome check .` (0 errors, 4 pre-existing infos).
- Acceptance: `kind: "skill"` in reply.ts (1), `canon_v` in egress.ts (12), `export async function prepareSkill` (1), `canon_v <> 3` in messages.ts (2: statement and comment), `prepareSkill(` in confirmer.tsx (1); `git diff --quiet a1e19a9 -- reply-content.test.ts reply-core.test.ts confirm-page.test.ts` exits 0.

## Next Phase Readiness

- 09-04 can register `share_skill` on `prepareSkill` (`SkillPrepareRefusal` reasons invalid, not_contact, ambiguous, too_many, conflict) and render the refusal with `skillRuleSentence(refusal, productName)`; its sender confirmation variant replaces the interim `SKILL.md` part and the brief wording on `/confirmer`.
- `commitSkill`, `heldSkill`, `preparedSkill`, `sampleSkill` and `skillPair` in `test/helpers/phase9.ts` are the fixtures of the later suites.
- 09-08 and 09-09 must open `open_message` for a skill only through an active `skill_install` (B3); until then the fail-closed branch holds.
- Requirement SKILL-01 stays open: seven plans of the phase still declare it.

## Self-Check: PASSED

- FOUND: apps/server/src/core/skill.ts, apps/server/src/read/skill-text.ts, apps/server/test/helpers/phase9.ts, apps/server/test/skill-core.test.ts
- FOUND commits: 504b52f, 3afa3a1, 2901eab, 53d9ede (all ancestors of HEAD)
- Plan verification: targeted files, full suite, node tests, typecheck, Biome all green

---
*Phase: 09-partage-de-skills-tranche-a*
*Completed: 2026-12-02*
