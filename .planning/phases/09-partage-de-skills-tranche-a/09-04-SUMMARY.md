---
phase: 09-partage-de-skills-tranche-a
plan: 04
subsystem: sender-tool-and-confirmation
tags: [skills, mcp-tool, egress-hold-always, golden, confirmation-page, skill-source, flags, manifest, vitest]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-03: prepareSkill, skillRuleSentence, SKILL_FLAG_LABELS, the skill content kind (canon_v 3), the web release of a held skill. 09-02: scanSkill, splitLines. 09-01: validateSkill, the log seam (skill_share, skillRule, surface)"
provides:
  - "apps/server/src/mcp/tools/share-skill.ts: registerShareSkillTool (egress, holdPolicy always, prepare on prepareSkill, commit fails closed)"
  - "apps/server/src/read/model-text.ts: SKILL_SHARE_REASON_LINE, skillHeldLines, skillDuplicateText, skillInvalidText, SKILL_NOT_CONTACT_TEXT, SKILL_FAILED_TEXT"
  - "apps/server/src/ui/components.tsx: SkillSource, SkillFlags, SkillManifest (shared by the sender pages here and by 09-06, 09-07, 09-09)"
  - "the /confirmer skill variant (D143), the Skill tag on /envois-en-attente (D134), the installer guidance (S24)"
  - "tools/list gains share_skill (both goldens, additions only)"
affects: [09-05, 09-06, 09-07, 09-08, 09-09, 09-10]

actuals:
  tokens: 26000
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "A tool declared holdPolicy always: every call is held, the commit step fails closed, only the web confirmation sends"
    - "A model-facing sentence adapted from the web table when the phase-4 text contract forbids a character of it (backtick)"
    - "A shared component needing fr() imports it from ui/typography.ts, never from page.tsx (page.tsx imports the components)"

key-files:
  created:
    - apps/server/src/mcp/tools/share-skill.ts
    - apps/server/src/ui/typography.ts
    - apps/server/test/skill-tracer.test.ts
  modified:
    - apps/server/src/mcp/server.ts
    - apps/server/src/read/model-text.ts
    - apps/server/src/ui/components.tsx
    - apps/server/src/ui/page.tsx
    - apps/server/public/assets/relay.css
    - apps/server/src/pages/confirmer.tsx
    - apps/server/src/pages/envois-en-attente.tsx
    - apps/server/src/pages/installer.tsx
    - apps/server/test/tool-surface.golden.json
    - apps/server/test/tool-surface.invitations.golden.json
    - apps/server/test/tool-surface.test.ts
    - apps/server/test/reply-always-held.test.ts
    - apps/server/test/spike-gate.test.ts
    - apps/server/test/phase4-interfaces.test.ts
    - apps/server/test/phase5-interfaces.test.ts
    - apps/server/test/pending-line.test.ts
    - apps/server/test/phase6-interfaces.test.ts
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/installer.test.ts
    - apps/server/test/pending-list.test.ts
    - .planning/WINDOWS.md

key-decisions:
  - "share_skill has no minimum length on skill_md (the UI-SPEC lists only the 100 000 maximum): an empty text reaches the validator and is named « le fichier est vide »"
  - "The model-facing sentence of the load-time command rule spells its two forms in words: the phase-4 rule forbids a backtick in server-authored text, so the web sentence (with the literal forms) cannot be echoed to Claude"
  - "SkillSource uses the existing untrusted-label band (icon and label) instead of the untrusted-who paragraph of the UI-SPEC structure: same Untrusted frame as UntrustedBlock, two-toned as D100 requires"
  - "The skill name fact is labelled « Nom » as D143 says, next to the existing « Nom choisi par ce contact, non vérifié » fact"
  - "fr() moves to ui/typography.ts and page.tsx re-exports it, so the components can typeset their strings without an import cycle"

patterns-established:
  - "The skill variant of /confirmer drops the generic « Détails techniques » block: the manifest carries the empreinte"

requirements-completed: []

coverage:
  - id: D1
    description: "share_skill: held on every call (even untainted), answer = facts only (first line, skill reason, recipient with bytes and SHA-256, link, validity), structured pending, one pending row with canon_v 3, a repeat is the same request with the duplicate line"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-tracer.test.ts (tool: holds the skill even untainted)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Refusals name their rule (power field, reserved name, load-time command, too large, no header), say nothing left, log skill_share refused_rule with the closed rule code; not-a-contact is one sentence; ambiguous lists candidates; the held-request cap refuses the next skill"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-tracer.test.ts (tool: refuses a skill out of the rules; not a confirmed contact; candidates; held-request cap)"
        status: pass
    human_judgment: false
  - id: D3
    description: "tools/list gains exactly share_skill in both goldens (additions only), egress list, writers, destructive list, hold-policy map; FORBIDDEN_NAME refuses install, activ, enable, apply; every answer passes assertServerAuthoredText with share_skill in the tool names"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/tool-surface.test.ts, reply-always-held.test.ts, model-text.test.ts (skill texts), spike-gate.test.ts, phase4-interfaces.test.ts, phase5-interfaces.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "/confirmer skill variant: destination, name as untrusted inline text, warning, flags with « ne garantit rien », manifest without copy button, numbered raw text with no Markdown or link, cancel before send, one primary button, no script, CSP_PAGE; one click sends a delivered skill message; cap 409 and gone-contact variants"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-tracer.test.ts (confirmation page)"
        status: pass
    human_judgment: true
  - id: D5
    description: "/envois-en-attente tags a held skill; /installer refuses « Toujours autoriser » for the skill tool and lists its Claude Code rule"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/pending-list.test.ts (a held skill in the list), installer.test.ts (the skill tool)"
        status: pass
    human_judgment: false

duration: 20min
completed: 2026-12-02
plan_head_before: 8cedef93da3e79729c2183e9afe54f75a66cbefd
plan_head_after: 33e43891e0d41cfbdcd8fe8815f7a8f0f4e7c637
status: complete
---

# Phase 9 Plan 04: The share_skill tool and the sender's confirmation Summary

**Léa's Claude can now propose a skill with `share_skill`: nothing leaves, even untainted; the answer is facts only; the person sees the exact numbered text, its flags and its SHA-256 on `/confirmer/:id` and one click sends it as a delivered skill message.**

## Performance

- **Duration:** about 20 min
- **Completed:** 2026-12-02
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 3 created, 20 modified (plus WINDOWS.md)

## Accomplishments

- `share_skill` (title « Partager une skill avec un contact »): inputs `to` (same schema as `send_message.to`), `skill_md`, `idempotency_key`; annotations destructive and open-world; output schema = the closed `send_message` output; `holdPolicy: "always"`, `commit` fails closed. Registered right after `reply_to_message`. The egress list is now send_message, reply_to_message, share_skill; the hold-policy map gains `share_skill: always`.
- Answers (all server-authored, the skill name, description and lines never echoed): the held answer (first line, skill reason, « Destinataire : … Taille : n octets. Empreinte SHA-256 : … », link, validity), the duplicate line on a repeat, `Skill refusée : <phrase>. Rien n'a été envoyé.` for each rule, the one not-a-contact sentence, the ambiguous candidate list, the held-request cap text. Refusals log `skill_share` with the closed `skillRule` and `surface: tool`.
- Both goldens gain one object each (85 added lines, 0 deleted against `a1e19a9`); every other entry is byte-identical; `FORBIDDEN_NAME` now also refuses install, activ, enable and apply, and every production name still passes.
- `SkillSource` (numbered `ol`, one `li#L{n}` per line, invisible characters as `[U+XXXX]`, flagged lines marked « signalée », no link, image, heading or script, no Markdown), `SkillFlags` (« Signalements (n) », fixed lead, links to the lines, the zero sentence, the 200 cap) and `SkillManifest` (file, size, empreinte without copy button on `/confirmer`, « pas signée par l'expéditeur »).
- `/confirmer/:id` skill variant (D143): « Confirmer l'envoi de cette skill ? », destination, skill name as untrusted inline text, warning, flags, manifest, source, if-confirm / if-cancel / decision line, « Annuler l'envoi » before « Envoyer la skill », skill « why » body, cap lead « La skill n'a pas pu partir. », « Cette skill ne peut plus partir ». Brief and reply pages are untouched (`confirm-page.test.ts` byte-identical to `a1e19a9`, `reply-tracer.test.ts` unchanged and green).
- `/envois-en-attente` tags a held skill « Skill »; `/installer` adds « Partager une skill avec un contact » to the tools never always-allowed and `mcp__<slug>__share_skill` to the Claude Code do-not-add list.

## Task Commits

1. **Task 1 RED:** `d0905cb` (test) failing tests, goldens, tool-surface expectations
2. **Task 1 GREEN:** `c31571b` (feat) the tool, its texts, registration, goldens formatted
3. **Task 2 RED:** `454ee9f` (test) failing tests for the page, the list tag, the installer
4. **Task 2 GREEN:** `33e4389` (feat) components, `/confirmer` variant, tag, installer

**Plan metadata:** the `docs(09-04)` commit that follows this file.

## Decisions Made

See `key-decisions`. The hold notice D144 on `/confirmer` and the install-driven hold are 09-09, not this plan.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The load-time command sentence cannot be echoed to Claude as written**
- **Found during:** Task 1 (every answer must pass `assertServerAuthoredText`)
- **Issue:** the UI-SPEC sentence of `commande_au_chargement` contains backticks (`!\`` and a fenced form); the phase-4 contract rule `markdown` forbids a backtick in any server-authored model text.
- **Fix:** `skillInvalidText` spells the two forms in words for the model; the web keeps the UI-SPEC sentence (`skillRuleSentence` unchanged).
- **Files modified:** `apps/server/src/read/model-text.ts`
- **Verification:** `skill-tracer.test.ts` (rules table, exact sentence), `model-text.test.ts` (every rule passes the contract)
- **Committed in:** `c31571b`; recorded in WINDOWS.md as a deviation

**2. [Rule 3 - Blocking] `fr()` could not be imported by a shared component**
- **Found during:** Task 2
- **Issue:** `ui/page.tsx` imports `ui/components.tsx`; a component importing `fr` from the page would create an import cycle.
- **Fix:** `fr` moved to `ui/typography.ts`; `page.tsx` imports and re-exports it (every page keeps importing it from `page.tsx`, behaviour identical).
- **Files modified:** `apps/server/src/ui/typography.ts`, `apps/server/src/ui/page.tsx`
- **Committed in:** `33e4389`

### Plan wording interpreted

- **`skill_md` schema:** no `.min(1)` (the plan says min 1, the approved UI-SPEC only the 100 000 maximum): an empty text is named by the validator (« le fichier est vide »). A text over 100 000 UTF-16 units is cut by the schema before a rule can name it; the « too large » test uses multi-byte text (under 100 000 units, over 100 000 bytes). Recorded in WINDOWS.md as a deviation.
- **`SkillSource` label band:** the UI-SPEC structure writes `<p class="untrusted-who">`; the component uses the `untrusted-label` band of `UntrustedBlock` (icon and label) so the frame is the same two-toned Untrusted box (D100). The group is still labelled by `aria-label`.
- **Manifest empreinte label:** the dt is « Empreinte SHA-256 », the `CommandBlock` label « SHA-256 de SKILL.md » (so the term is not read twice).
- **Generic « Détails techniques » block** is not rendered for a skill (the manifest carries the empreinte).
- **Existing tests edited (B1, deliberate, none weakened):** `tool-surface.test.ts` (egress, writers, destructive lists; stricter `FORBIDDEN_NAME`), `reply-always-held.test.ts` (hold-policy map), `spike-gate.test.ts` and `phase4-interfaces.test.ts` (`PRODUCTION_TOOLS`), `phase5-interfaces.test.ts` (nine tools to ten), `pending-line.test.ts` (minimal arguments for `share_skill`, repeatable false: a repeat carries the duplicate line), `phase6-interfaces.test.ts` and `css-classes.ts` (`PHASE9_CSS_CLASSES`: skill-source, skill-line), `compromised-model.ts` (`CONNECTOR_TOOL_NAMES`), both goldens (one added object each), plus new cases in `model-text.test.ts`, `installer.test.ts`, `pending-list.test.ts`. The `phase4-interfaces` migration pin (`names[15]`, length 16) and the `phase8-interfaces` pins were already moved by 09-02 and stayed green.
- **W8 (`copy-csp.test.ts`):** this plan adds no GET route, so the route table needed no row; it stays green.

**Total deviations:** 1 Rule 1, 1 Rule 3, 0 Rule 2. **Impact on plan:** none on later plans; `SkillSource`, `SkillFlags`, `SkillManifest` are ready for 09-06, 09-07 and 09-09.

## TDD record

Plan type `execute`, tasks `tracer` and `auto tdd`; the cycle was followed.

- **Task 1 RED (`d0905cb`):** `tool-surface`, `model-text` (import of the missing exports) and `skill-tracer` failed, plus the golden comparison. Semantic assessment: the tool and its texts do not exist; the goldens and lists describe them; no syntax or fixture fault.
- **Task 1 GREEN (`c31571b`):** 201 tests green across the seven targeted files; one further red found by the full suite (`pending-line.test.ts`, no minimal arguments for the tenth tool) and fixed in the same commit.
- **Task 2 RED (`454ee9f`):** 10 tests failed (page order, name fact, numbered lines, list tag, flags, cap and gone variants, installer sentences). Semantic assessment: the variant, the components and the sentences are absent; no unrelated fault.
- **Task 2 GREEN (`33e4389`):** full suite 132 files, 3184 vitest tests (was 3162), 92 node tests, typecheck, Biome (0 errors, 4 pre-existing infos). One test expectation of my own was adjusted after the first GREEN run (the e-mail address is split in two spans by `EmailAddress`, so it cannot be searched in the flattened text; the address is asserted through the if-confirm sentence).

## Issues Encountered

- `pnpm exec biome check --write apps/server/test` reformatted my hand-written golden entries (compact arrays as the rest of the file); the formatted version is the committed one.
- A full-suite run overlapped edits to test files; it was re-run clean on the committed state before the GREEN commit.

## Authentication Gates

None.

## Known Stubs

None added. `apps/server/src/read/content-parts.ts` still gives a skill one raw `SKILL.md` part for the recipient and sender pages (WINDOWS #67 stays open for 09-06 and 09-07); the `/confirmer`, `/envois-en-attente` and `cannotLeave` part of that stub is replaced by this plan.

## Threat Flags

None. The register is covered: T-09-16 (holdPolicy always, commit fails closed, the person sees the exact text, flags and SHA-256 before departure), T-09-17 (FORBIDDEN_NAME stricter; the release is the cookie-session same-origin POST of 09-03), T-09-18 (assertServerAuthoredText on every answer with share_skill in the tool names; canaries for name, description and body never echoed), T-09-19 (SkillSource escapes and never transforms; the test checks no `a`, `img`, `script` or heading inside the list; CSP_PAGE, no script), T-09-20 (held-request cap tested; send caps at confirmation tested, 409 on the same page).

## npm legitimacy

No npm library was added or changed.

## Production safety

Nothing deployed and no remote command run. `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc` exits 0. No installs exist yet (09-06 to 09-08), and nothing here installs, activates or applies a skill.

## Owner-pending checks

- Visual pass of the `/confirmer` skill variant at 320 and 768 px in both themes, a screen reader pass of the flags and the numbered source (owner-pending, recorded in `.planning/WINDOWS.md` as an unrun-verify entry for `confirmer.tsx`, to be repeated in the 09-10 manual pass).

## Verification records

- [VALIDATED: bash -n] on the verify lines of the plan (Task 1 vitest line, Task 2 vitest line, `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .`).
- `pnpm -r run test` (132 files, 3184 tests, then node 92 pass), `pnpm -r run typecheck`, `pnpm exec biome check .` (0 errors, 4 pre-existing infos).
- Acceptance: `"share_skill"` in both goldens; `git diff --numstat a1e19a9` on both goldens: 85 added, 0 deleted; `holdPolicy: "always"` in share-skill.ts (1); `Confirmer l'envoi de cette skill` in confirmer.tsx (1); `share_skill` in installer.tsx (2); `git diff --quiet a1e19a9 -- confirm-page.test.ts` exits 0.

## Next Phase Readiness

- 09-05 (web deposit) can call `prepareSkill` and reuse `SkillSource`, `SkillFlags`, `SkillManifest` and the `/confirmer` variant as is.
- 09-06 and 09-07 reuse the three components (recipient wording for the source label, `copyId` on the manifest).
- 09-09 adds the hold notice D144 to `/confirmer` (every variant) and the install-driven hold.
- Requirement SKILL-01 stays open: six plans of the phase still declare it.

## Self-Check: PASSED

- FOUND: apps/server/src/mcp/tools/share-skill.ts, apps/server/src/ui/typography.ts, apps/server/test/skill-tracer.test.ts
- FOUND commits: d0905cb, c31571b, 454ee9f, 33e4389 (all ancestors of HEAD)
- Plan verification: targeted files, full suite, node tests, typecheck, Biome all green

---
*Phase: 09-partage-de-skills-tranche-a*
*Completed: 2026-12-02*
