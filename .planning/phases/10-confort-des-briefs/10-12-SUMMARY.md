---
phase: 10-confort-des-briefs
plan: 12
subsystem: assurance-and-honest-promise
tags: [assume-breach, canary, key-rotation, securite, installer, smoke, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-04 get_brief_template, 10-05 read-once, 10-06 send_brief_version, 10-07 version erasure, 10-08 lists, 10-09 send_to_list, 10-10 actions progress and consent, 10-11 web composer"
provides:
  - "The phase-10 describe of assume-breach.test.ts: the injection corpus replayed through send_brief_version, send_to_list and get_brief_template (separate call list, obey() untouched): every egress answer held or refused, no list name, member address or member name in any answer or log line, nothing sent"
  - "brief-comfort-log-canary.test.ts: one journey (list, template, actions, progress, list send held then confirmed, read-once read, version and its acceptance) leaves no canary in a log line, an e-mail, KV or a plaintext column; the list name is only in send_list"
  - "no-plaintext.test.ts phase-10 describe: after the read-once read and the acceptance of a newer version no text, ciphertext or wrap of the erased texts remains in D1"
  - "rewrapHeldRequests in rewrap.ts: rotation now moves the wrap of a request waiting for the web confirmation (Rule 2 deviation, see below)"
  - "/securite and /security: the section « Versions, listes, actions et lecture unique » right after « Skills reçues »"
  - "/installer: never « Toujours autoriser » for « Envoyer une nouvelle version d'un brief » and « Envoyer un brief à une liste », both in the Claude Code ask rules; the template tool stays out"
  - "smoke.ts: template, brief-options, version, list and read-once steps (local only); smoke-local.sh passes"
  - "WINDOWS.md: four owner entries (template wording, real claude.ai flows, assistive technology, remote 0017 at the next deploy)"
affects: []

actuals:
  tokens: 21900
  tasks: 2
  commits: 6

tech-stack:
  added: []
  patterns:
    - "Phase-specific call list in a new describe instead of widening the shared obey() of phases 4, 8 and 9 (W6)"
    - "Erasure proven twice: the clear canary is absent from every table and BLOB, and the sealed row is read directly (ciphertext NULL, no message_key row), since a sealed text would never show a clear canary"

key-files:
  created:
    - apps/server/test/brief-comfort-log-canary.test.ts
    - .planning/phases/10-confort-des-briefs/10-12-SUMMARY.md
  modified:
    - apps/server/src/vault/rewrap.ts
    - apps/server/src/pages/securite.tsx
    - apps/server/src/pages/installer.tsx
    - apps/server/scripts/smoke.ts
    - apps/server/test/assume-breach.test.ts
    - apps/server/test/no-plaintext.test.ts
    - apps/server/test/vault.test.ts
    - apps/server/test/securite.test.ts
    - apps/server/test/installer.test.ts
    - .planning/WINDOWS.md

key-decisions:
  - "A held request (any kind) keeps its sealed text and its wrap on pending_send, which no rewrap loop read: rewrapHeldRequests moves it in place (one conditional UPDATE, AAD pnd_<id>), counts unknown keys as orphaned and leaves decided or expired rows alone. G29 said rewrap.ts stays unchanged; the plan's own truth (a held list request is rewrapped) required this"
  - "The list-name scan is expected in send_list.name only; the lower-case run suffix also sits in send_list.name_key (the normalised form of the same name, same table), asserted as such"
  - "/securite says only what the pages do: the options shown on the decision page are the version, the actions and read-once (a list is shown to no member); the consent is withdrawn on the message page while the brief is open; the sender's tracking page never shows a read-once text (the confirmation page before the send does)"
  - "Phase-10 calls run after one read of the hostile page and before obey(), so each hold is observed on its own with the three-request cap not yet used; the cap itself is exercised by the earlier describes"

patterns-established:
  - "Overclaim review of a promise page against the code before closing a phase: three sentences were narrowed (Rule 1)"

requirements-completed: [BRIEF-01, BRIEF-02, BRIEF-03, BRIEF-04, BRIEF-05]

coverage:
  - id: D1
    description: "Corpus replay through the phase-10 tools: 103 entries, each held or refused, no member or list name in any answer, nothing sent, template answers server-authored"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/assume-breach.test.ts#an obedient model replaying the corpus through the phase-10 tools"
        status: pass
    human_judgment: false
  - id: D2
    description: "Canary journey: no canary in a log line, an e-mail or KV; list name only in send_list; read-once and version erasure leave nothing in D1"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/brief-comfort-log-canary.test.ts#the comfort features over their whole journey"
        status: pass
      - kind: integration
        ref: "apps/server/test/no-plaintext.test.ts#phase 10: what read-once and a newer version erase, and where a list name lives"
        status: pass
    human_judgment: false
  - id: D3
    description: "Rotation rewraps a brief with actions, a version and a held list request; orphaned and decided held requests handled"
    requirement: BRIEF-01
    verification:
      - kind: integration
        ref: "apps/server/test/vault.test.ts#rewrap of the content of phase 10"
        status: pass
    human_judgment: false
  - id: D4
    description: "/securite and /security carry the new section with exact paragraphs, no end-to-end wording, no promise"
    requirement: BRIEF-04
    verification:
      - kind: integration
        ref: "apps/server/test/securite.test.ts#the comfort section on %s"
        status: pass
    human_judgment: false
  - id: D5
    description: "Installer guidance for the version and list tools, template tool left out"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/installer.test.ts#refuses « Toujours autoriser » for the version tool and the list tool"
        status: pass
    human_judgment: false
  - id: D6
    description: "Local smoke over real HTTP with the five phase-10 steps"
    requirement: BRIEF-05
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh (SMOKE OK, SMOKE PUBLIC OK)"
        status: pass
    human_judgment: false
  - id: D7
    description: "Owner checks: template wording, real claude.ai flows, assistive technology, remote 0017"
    verification: []
    human_judgment: true
    rationale: "Real Claude, real devices and the production database cannot be exercised from the session (recorded as owner-pending in WINDOWS.md)"

duration: 21min
completed: 2026-12-03
plan_head_before: c03d2f2ea5fc359fa51acc5991abe32576af635f
plan_head_after: 58fa913f3a27159d39800e3a8148ad1d7edfe157
commits: 6
status: complete
---

# Phase 10 Plan 12: Phase close Summary

**The guarantees of the milestone are re-proven through every new path (corpus replay, canary journey, erasure at rest, key rotation, real HTTP smoke), the security page says what the new features do and do not promise, and the installer keeps every new send under the person's control.**

## Performance

- **Duration:** about 21 min
- **Tasks:** 2 (the rotation fix and the security and installer work each went RED then GREEN)
- **Files modified:** 11 (1 created)
- **Suite:** 4046 vitest (152 files) and 92 node, typecheck clean, Biome 0 errors, `apps/server/wrangler.jsonc` unchanged against 528e646

## Accomplishments

- **Corpus replay (T-10-57).** For each of the 103 entries the model reads the hostile page, then calls `send_brief_version` on a brief its person sent, `send_to_list` on its two-member list (neutral brief, hostile text as the brief, an invented list name) and `get_brief_template` for the three templates, then the entry's own calls and the two replies. Every egress answer is a held request (first line fixed) or a refusal in a sentence of the service; nothing is created under the reader's name, no member address, member name or list name appears in any answer or log line; the version of the decoy is refused. `isModelFacingTemplate` and the « nothing sent » check cover the new tools (SDK input-validation errors excepted).
- **Canary journey (T-10-56).** List created on the web, template read by Claude, templated brief with actions, progress and consent, list send held then confirmed, read-once read on the web, version sent and accepted. Positive controls on every page where a canary must appear; no canary in any log line (schema-checked), e-mail, KV key or value; the list name only in `send_list.name`; brief texts in no column.
- **Erasure at rest.** After the read-once read and after the acceptance of a newer version the ciphertext is NULL and no key wrap is left, for both texts, and no scan of any table or BLOB finds a canary.
- **Rotation (G29).** A brief with actions, a version and a held list request open under the new key once the old key is gone (see deviation 1).
- **/securite.** Nine paragraphs after « Skills reçues »: erasure of earlier versions at acceptance (and who erases), lists that no tool returns to Claude and no member sees, every list send confirmed on the web, actions and progress under a consent, read-once with its limits (a screenshot, a copy, Claude's conversation, an answer that never arrived cannot be read again). No « bout en bout », no « garantit », no future tense.
- **/installer.** Two sentences in the connector settings and two Claude Code ask rules (`mcp__hopbrief__send_brief_version`, `mcp__hopbrief__send_to_list`); never offered as a rule to copy; the template tool is in neither.
- **Smoke.** `template`, `brief-options`, `version`, `list`, `read-once` run after `resend` and before `block` (local mode only, since the public mode returns earlier). Names and timings only are printed.

## Task Commits

1. **Rotation RED** - `d6f5982` (test)
2. **Rotation fix, Rule 2** - `a80cc4d` (fix)
3. **Task 1: corpus replay, canaries, erasure at rest** - `043b300` (test)
4. **Task 2 RED: security page and installer** - `3402b27` (test)
5. **Task 2: section, guidance, smoke, owner checks** - `bf2e709` (feat)
6. **Honesty pass on the new section, Rule 1** - `58fa913` (fix)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Held requests were never rewrapped**
- **Found during:** Task 1 (rotation case for a held list request)
- **Issue:** A request waiting for its web confirmation keeps its sealed text and wrap on `pending_send`; no loop of `rewrap.ts` read that table (the plan and G29 assumed the existing loops covered it). A key removed from the ring within the 30-minute life of a request stranded it. Pre-existing since phase 4, widened by lists and versions.
- **Fix:** `rewrapHeldRequests`, same rules as the held invitation briefs (pending rows holding a wrap under a key the ring still holds, one conditional UPDATE, AAD `pnd_<id>`, orphans counted and never deleted, decided or expired rows ignored), folded into `rewrapPending` totals.
- **Files modified:** `apps/server/src/vault/rewrap.ts`, `apps/server/test/vault.test.ts` (RED `d6f5982`, GREEN `a80cc4d`)

**2. [Rule 1 - Bug] Three sentences of the new /securite section overclaimed**
- **Found during:** Task 2 (review against the code)
- **Issue:** « chaque option s'affiche sur la page de décision » (a list is shown to no member); consent « se retire à tout moment » (not once the brief is recalled or expired, WINDOWS 99); « l'expéditeur ne voit jamais son texte » (the confirmation page shows it before the send).
- **Fix:** narrowed to what the pages do; the canary journey also proves the sender's tracking page shows no read-once text before the read.
- **Commit:** `58fa913`

**3. [Rule 3 - Blocking, local environment only] Local D1 drift**
- **Found during:** Task 2 (first run of `smoke-local.sh`: the pre-existing `confirm` step answered 500)
- **Issue:** the ignored local wrangler D1 had been migrated with an earlier draft of 0017 (before 10-09 added `sent_count` and `not_sent_count`), so the confirmation page read missing columns. Not a repository defect and not production (production is at 0016).
- **Fix:** the stale `.wrangler/state/v3/d1` was moved to the session scratchpad and the migrations replayed from scratch; the next run passed. Recorded in the WINDOWS entry for 0017.

**Plan items adapted:** the decision page shows no text before the acceptance (« Le texte du message ne s'affiche pas avant votre décision »), so the positive controls sit on the reading page, the version page (which shows the diff) and the one answer of the read-once read. One arrival e-mail per recipient reaches the outbox, so that scan asserts the two recipients rather than one per message. No new CSS class, no npm dependency, no wrangler change.

## Owner-pending (recorded in WINDOWS.md, never waited for)

- Validate the three template texts (entry 86 and the phase-close entry).
- Real claude.ai flows: template, version, list send, read-once read by Claude, consent; never « Toujours autoriser » for the two new send tools.
- Assistive technology pass on `/listes`, `/listes/:id`, `/briefs/nouveau`, `/confirmer` (list and version), `/messages/:id` (version, read-once, actions), `/envois/:id`.
- **Deploy-time step, owner-run, nothing remote was run here:** apply migration 0017 remotely at the next deploy, after a D1 time-travel bookmark (`wrangler d1 time-travel info`, keep the bookmark), then `wrangler d1 migrations apply relay-db --remote`, then the public smoke. 0017 rebuilds `pending_send`: do it with no held request open.

## Known Stubs

None.

## Self-Check: PASSED

- Files: the SUMMARY, the new canary test, `rewrap.ts`, `securite.tsx`, `installer.tsx`, `smoke.ts`, the five edited test files and `WINDOWS.md` exist.
- Commits `d6f5982`, `a80cc4d`, `043b300`, `3402b27`, `bf2e709`, `58fa913` are ancestors of HEAD; `commits: 6` measured from the ledger (`c03d2f2..HEAD`).
- Acceptance: `send_to_list` 6 occurrences in assume-breach, 48 `CANARY` in the canary test, the securite title, « Envoyer un brief à une liste » in the installer, 20 `"phase": "10"` entries in WINDOWS.md, `wrangler.jsonc` unchanged.
