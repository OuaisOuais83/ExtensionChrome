---
phase: 09-partage-de-skills-tranche-a
plan: 01
subsystem: shared-model
tags: [skills, validation, canonical-form, log-seam, wave-0, vitest, typescript]

requires:
  - phase: 08-fil-de-reponse
    provides: MessageContent union, canonical forms v1 and v2, held-request and taint seams, Vault, log seam
provides:
  - "packages/shared/src/skill.ts: validateSkill, canonicalSkillMarkdown, SKILL_LIMITS, SKILL_RULES, POWER_FIELDS, STANDARD_FIELDS, RESERVED_SKILL_PREFIXES, RESERVED_SKILL_NAMES, SKILL_CANON_VERSION = 3, ParsedSkill, SkillRefusal"
  - "apps/server/test/phase9-interfaces.test.ts: typed Wave-0 proof of every seam phase 9 uses"
  - "log seam: sendKind skill, skill_share / skill_install / skill_zip / skill_withdraw / skill_removed, closed skillRule and outcome enums, surface, four /skills route templates"
affects: [09-02, 09-03, 09-04, 09-05, 09-06, 09-07, 09-08, 09-09, 09-10]

actuals:
  tokens: 17000
  tasks: 2
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Strict line-based header parser, no YAML library; every refusal is { rule, line?, field? } with field taken from a fixed list"
    - "Closed log enums built from the shared rule list (single source: SKILL_RULES plus the web-only pas_skill_md)"
    - "Per-line anchored patterns and manual scans only; size checked before any line is read"

key-files:
  created:
    - packages/shared/src/skill.ts
    - apps/server/test/phase9-interfaces.test.ts
    - apps/server/test/skill-model.test.ts
  modified:
    - packages/shared/src/index.ts
    - apps/server/src/log.ts
    - apps/server/test/log.test.ts

key-decisions:
  - "A canonical text is a fixed point: canonicalSkillMarkdown removes exactly one leading U+FEFF and adds one final LF only when it is missing (trailing blank lines stay the author's); validateSkill refuses a text that still starts with U+FEFF after that (two leading marks) with the rule encodage, so the digest recomputed from a sealed text always equals the digest computed at send"
  - "A block scalar keeps YAML clip semantics: > and | end with one newline, >- and |- none; leading and trailing blank lines of a block are dropped; a comment line is refused anywhere in the header, block content included"
  - "A metadata key outside [A-Za-z0-9_.-]{1,64}, a value above 500 code points, more than 20 pairs and a scalar value of metadata are metadata_invalide (reported after the name, description, licence and compatibility rules); a repeated metadata key is champ_double"
  - "log.ts imports SKILL_RULES from @relay/shared so the closed skillRule enum cannot drift from the validator"

patterns-established:
  - "Wave-0 interface test of a phase documents seams without pinning anything a later plan of the phase adds (no migration count, no tool count, no absence of future columns)"
  - "Refusal canary: a deterministic 200-input property test proves no refusal carries submitted text"

requirements-completed: [SKILL-01]

coverage:
  - id: D1
    description: "Every v1 and phase-8 seam phase 9 builds on is proven by a typed running test"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/phase9-interfaces.test.ts (17 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "validateSkill accepts a standard SKILL.md and refuses every other form with exactly one named rule, never echoing submitted text"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/skill-model.test.ts (82 tests, including the 200-input canary property test)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Canonical form v3 (CRLF and CR to LF, one leading U+FEFF removed, one final LF); brief and reply forms byte-identical"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/skill-model.test.ts#canonicalSkillMarkdown and the canonical versions; test/brief.test.ts; test/reply-content.test.ts (unchanged)"
        status: pass
      - kind: other
        ref: "git diff --quiet a1e19a9 -- packages/shared/src/brief.ts packages/shared/src/reply.ts apps/server/test/brief.test.ts apps/server/test/reply-content.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "The log seam accepts exactly the phase-9 fields, closed enums and route templates"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent phase-9 skill fields (plan 09-01)"
        status: pass
    human_judgment: false

duration: 14min
completed: 2026-12-02
plan_head_before: bf44bc2e9f80d0bc127c43075cf1b1ae81678689
plan_head_after: 388a4acad39be7e7abdb07bc578aef7cb465d14e
status: complete
---

# Phase 9 Plan 01: Shared skill model and log seam Summary

**One shared, dependency-free validator decides what a SKILL.md may be (standard header only, power fields and load-time commands refused by name, one named rule per refusal, no submitted text echoed), with canonical form v3 and a closed log seam for the skill events.**

## Performance

- **Duration:** 14 min (measured from the first test written)
- **Started:** 2026-12-02T17:35:23Z
- **Completed:** 2026-12-02T17:49Z
- **Tasks:** 2 (Task 2 in RED then GREEN)
- **Files modified:** 6 (3 created, 3 modified)

## Accomplishments

- `phase9-interfaces.test.ts` (17 tests) proves, with typed imports, the seams of 09-RESEARCH.md section 1: an egress tool with `holdPolicy: "always"` read back by `relayEgressHoldPolicies`; `readTaint` before and after `markTainted` (and after the 2 h window); `prepareResolved` plus `commitSend` writing `canon_v` 1 for a brief and 2 for a reply with its link; `decideMessage` accepting once; `recallMessage` answering `too_late` after a read; `readAccepted` refusing a `canon_v` that disagrees with the reply link; the original-download headers; a Vault round trip under a `skl_<id>` subject; the notification CHECK and indexes; `markInvisible` on U+200B and U+202E; the unchanged navigation.
- `validateSkill` in `packages/shared/src/skill.ts`: 16 closed rule codes in a fixed order (encodage, trop_gros, controle, vide, entete_absent, then each header line in file order, then the value rules, then commande_au_chargement). Refusals are `{ rule, line?, field? }`; `field` is always one of the 13 `POWER_FIELDS`.
- `canonicalSkillMarkdown` and `SKILL_CANON_VERSION = 3`; `CANON_VERSION` (1) and `REPLY_CANON_VERSION` (2) untouched, and `brief.ts`, `reply.ts` and their two test files are byte-identical to a1e19a9.
- Log seam: `sendKind` gains `skill`; five events with closed outcomes; `skillRule` enum built from `SKILL_RULES` plus `pas_skill_md`; `surface`; templates `/skills`, `/skills/envoyer`, `/skills/:id`, `/skills/:id/:action` (the id form is anchored on `sk_` and 22 base64url characters, so `/skills/envoyer` and look-alikes stay apart).
- Parser cost measured on pathological 100 KB inputs (a line of spaces, quote runs, tab runs, colon runs, backtick runs): 0.2 to 2.8 ms each.

## Interface reconciliation

Proven at a1e19a9 by `phase9-interfaces.test.ts`. Every name matches 09-RESEARCH.md section 1; the notes record the exact signatures the plans below rely on.

| Seam | Exact name and signature | Difference from 09-RESEARCH.md section 1 |
|------|--------------------------|-------------------------------------------|
| Egress hold policy | `registerRelayTool(server, ctx, def)`; `EgressHoldPolicy = "after-read" \| "always"`; `relayEgressHoldPolicies(server): ReadonlyMap<string, EgressHoldPolicy>`; `relayToolEffects(server)` | none |
| Egress tool definition | `{ effect: "egress", holdPolicy, prepare, replay, held, commit, annotations (destructiveHint true), failureText }`; `prepare` returns `{ refusal: ToolStep } \| { ready: EgressReady }` | none |
| Taint read | `readTaint(db, userId, now): Promise<{ tainted: boolean; sourceSenderId: string \| null }>`; `markTainted(db, userId, sourceSenderId \| null, now): Promise<void>`; `TAINT_TTL_MS` = 2 h | none (callers: `mcp/register.ts`, `mcp/tools/send-message.ts`, `mcp/tools/set-reminders.ts`; phase4 and phase41 interface tests only import it) |
| Held requests | `holdSend`, `openPending`, `getPendingView`, `listOpenPendings` exported from `core/policy/egress.ts` | none (kinds not re-proven here: 09-03 owns that) |
| Send core | `prepareResolved(deps: SendDeps, recipient: ContactCandidate, content: MessageContent, idempotencyKey: string \| undefined, replyTo: ReplyLink \| null): Promise<{ ok: true; prepared: PreparedSend } \| CONFLICT>`; `commitSend(deps, prepared, options?: CommitOptions): Promise<SendResult>`; `SendDeps = { db, ring, senderId, now? }`; `ReplyLink = { parentId, threadId }` | none; note the success shape is `{ ok: true; prepared }` (not `{ ready }`) |
| Content union | `MessageContent = brief \| reply`; `canonVersionOf(content): 1 \| 2`; `CANON_VERSION` 1, `REPLY_CANON_VERSION` 2 | none |
| Accept | `decideMessage(db, id, recipientId, "accepted" \| "refused", now): Promise<{ changed, alreadyDecided }>`; second accept on the same row: `{ changed: false, alreadyDecided: true }` | none |
| Recall | `recallMessage(db, id, senderId, now): Promise<{ changed, outcome }>`; after a read: `{ changed: false, outcome: "too_late" }` | none |
| Version and link agreement | `readAccepted(db, ring, id)`: a `canon_v` that disagrees with the reply link gives `{ ok: false }` (proved with `canon_v = 3` on a brief) | none |
| Vault | `seal(ring, subject, plaintext): { ciphertext, wraps }`; `open(ring, subject, ciphertext, wraps): Promise<string>`; a different subject fails; `rewrapPending(db, ring, limit)` and `runVaultMaintenance` exported by `vault/rewrap.ts` | none (`MAX_CIPHERTEXT_BYTES` = 1 000 000 is not exported) |
| Notification table | CHECK `kind IN ('message_received', 'contact_request', 'contact_confirmed', 'send_pending')`; `NotificationKind` has the same four | none |
| Notification indexes (for the 0016 rebuild, W5) | `notification_pair_idx` on `(user_id, actor_id, created_at)`; two automatic indexes (`sqlite_autoindex_*`: the TEXT primary key of the STRICT table and `UNIQUE (kind, ref_id)`); three indexes in all | none |
| Download headers | `/messages/:id/original.md`: `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: no-store`, `Content-Disposition: attachment` | none |
| Components | `markInvisible`, `countInvisible`, `UntrustedBlock`, `UntrustedInline`, `Steps`, `renderPage` exported; `[U+200B]` and `[U+202E]` markers | none |
| Navigation | `NAV_ITEMS` keys: messages, envoyes, contacts, installer, appareils, securite, connexion, deconnexion | none (phase adds no item) |
| Model-text helpers | `CONNECTOR_TOOL_NAMES`, `assertServerAuthoredText` in `test/helpers/compromised-model.ts` | none |

## Task Commits

1. **Task 1: Wave 0, prove the seams phase 9 builds on** - `c804a70` (test)
2. **Task 2 RED: failing tests for the skill model and the log seam** - `ec117cc` (test)
3. **Task 2 GREEN: shared skill model and the phase-9 log seam** - `388a4ac` (feat)

**Plan metadata:** the `docs(09-01)` commit that follows this file.

## Files Created/Modified

- `packages/shared/src/skill.ts` - the validator, the canonical form and the constants of E2-E6, S2, S3
- `packages/shared/src/index.ts` - exports of the above
- `apps/server/src/log.ts` - phase-9 events, enums, route templates and matchers
- `apps/server/test/phase9-interfaces.test.ts` - Wave-0 seams
- `apps/server/test/skill-model.test.ts` - 82 tests: acceptance vectors, one refusal per rule, order, canonical form, canary property test
- `apps/server/test/log.test.ts` - six new `it` blocks and one sample path per new template

## Decisions Made

See `key-decisions`. In short: the canonical form is a fixed point (second leading mark refused as `encodage`), block scalars follow YAML clip and strip, metadata value problems are reported after the name, description, licence and compatibility rules, and the closed `skillRule` log enum is built from the validator's own list.

## Deviations from Plan

### Existing tests edited (listed per the orchestrator's B1 relaxation; no security assertion weakened)

**1. [Rule 3 - Blocking] `log.test.ts` SAMPLE_PATHS gains one sample per new route template**
- **Found during:** Task 2 (RED)
- **Issue:** the existing `ROUTE_TEMPLATES` loop requires a sample path for every template, so four new templates needed four sample entries (and one constant `SKILL_INSTALL_ID`), not only new `it` blocks. The test "phase-3 routes > collapses every token, ticket and id into its template" iterates the same record and was red between the RED and the GREEN commits for that reason.
- **Fix:** data-only addition (four entries, one constant, one import of `SKILL_RULES` for the new blocks); no existing assertion changed.
- **Files modified:** apps/server/test/log.test.ts
- **Verification:** full suite green after GREEN (127 files, 2888 tests)
- **Committed in:** `ec117cc`

### Plan wording interpreted

**2. [Rule 1 - Bug avoided] « guarantees exactly one final LF » and « removes one leading U+FEFF » kept literal, with a fixed-point guard**
- **Found during:** Task 2 (design)
- **Issue:** removing exactly one leading mark is not idempotent for an input with two marks; the digest recomputed later from the sealed text (09-03 `canonicalContent` on the stored text) would then differ from the digest computed at send, so the message would read as corrupted.
- **Fix:** `canonicalSkillMarkdown` is literal (one mark, one added LF, trailing blank lines kept as the S2 decision says « added when missing »); `validateSkill` refuses a text still starting with U+FEFF after it with `encodage`, so every accepted text is a fixed point (test: idempotent on every accepted vector; double mark refused).
- **Files modified:** packages/shared/src/skill.ts
- **Verification:** skill-model.test.ts (« encodage » and « is idempotent » blocks)
- **Committed in:** `388a4ac`

---

**Total deviations:** 1 existing-test edit (data only), 1 design guard (Rule 1 class). No scope creep, no architectural change.
**Impact on plan:** none on later plans: `ParsedSkill.text` is the canonical text they hash, seal and zip.

## TDD record

Plan type is `execute` (tasks `tdd="true"`), so the plan-level gate sequence is not enforced; the cycle was followed anyway.

- **RED (Task 2, `ec117cc`):** `skill-model.test.ts` failed at collection (`POWER_FIELDS is not iterable`: the export did not exist yet, the validator was absent) and five new `log.test.ts` blocks plus the sample-path loop failed on their assertions (unknown `sendKind` and events rejected as `log_rejected`, routes mapped to `other`). Semantic assessment: the failures are the planned ones (missing behaviour), not a syntax, fixture or unrelated fault.
- **GREEN (`388a4ac`):** 294 tests of the five targeted files pass (skill-model 82, log, brief, reply-content, phase9-interfaces 17); full suite 127 files and 2888 tests pass, 85 node tests pass, typecheck and Biome clean.
- **Task 1** documents existing code and passed on first run by design (it documents, it does not drive).

## Issues Encountered

None. The editor tooling rewrote the written escape sequence of U+FEFF as the raw character in the test source once; it was restored to the escape before the RED commit (the committed file holds no raw mark).

## Authentication Gates

None.

## Known Stubs

None.

## Threat Flags

None. The plan's register is covered: T-09-01 (every `POWER_FIELDS` entry has a vector, including `allowed-tools: [Bash]` classified before parsing), T-09-02 (`!` followed by a backtick anywhere, fences opened with three or more backticks or tildes then `!`), T-09-03 (reserved prefixes and names), T-09-04 (anchors, aliases, tags, comments, flow collections, sequences, tab indentation, `...` all refused with their line), T-09-05 (refusal shape plus the 200-input canary test), T-09-06 (size first, anchored per-line patterns, header closed within 200 lines; pathological 100 KB inputs measured under 3 ms).

## User Setup Required

None - no external service configuration required.

## Production safety

Nothing deployed, no remote command run; `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc` exits 0.

## Next Phase Readiness

- 09-02 (pure helpers, `0016_skills.sql`) can rely on the notification index list above (W5 rebuild comparison) and extends `phase9-interfaces.test.ts` with the 0016 schema.
- 09-03 uses `canonicalSkillMarkdown` and `SKILL_CANON_VERSION` for the third `MessageContent` kind and `validateSkill` in `prepareSkill`; its `skill-text.ts` rule sentences are keyed by `SkillRule`.
- Requirement SKILL-01 stays open: nine plans of the phase still declare it.

## Self-Check: PASSED

- FOUND: packages/shared/src/skill.ts, apps/server/test/phase9-interfaces.test.ts, apps/server/test/skill-model.test.ts
- FOUND commits: c804a70, ec117cc, 388a4ac (all ancestors of HEAD)
- Acceptance criteria re-run: `export function validateSkill` present; `SKILL_CANON_VERSION = 3`; `"/skills/:id/:action"` in log.ts; brief and reply sources and tests unchanged since a1e19a9; wrangler.jsonc unchanged
- Plan verification: targeted files, `pnpm -r run test` (2888 vitest, 85 node), `pnpm -r run typecheck`, `pnpm exec biome check .` all green
- [VALIDATED: bash -n] on both task verify command lines

---
*Phase: 09-partage-de-skills-tranche-a*
*Completed: 2026-12-02*
