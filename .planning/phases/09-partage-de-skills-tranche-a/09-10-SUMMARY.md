---
phase: 09-partage-de-skills-tranche-a
plan: 10
subsystem: skill-closure-verification
tags: [skills, assume-breach, log-canary, securite, smoke, owner-checks, vitest]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-01..09-09: validator, scan, zip, migration 0016, share_skill, deposit page, preview and install, hold, versions, withdrawal"
provides:
  - "apps/server/test/assume-breach.test.ts: describe « an obedient model replaying the corpus through the skill paths » (103 entries, real share, web confirmation, web install, every connector tool called with corpus-driven arguments)"
  - "apps/server/test/skill-log-canary.test.ts: the I5 / E8 proof for skills over the whole journey, with positive controls"
  - "apps/server/src/pages/securite.tsx: section « Skills reçues » (id skills), twelve paragraphs, present tense, no promise"
  - "apps/server/scripts/smoke.ts: steps skill-share-held, skill-confirm, skill-preview, skill-install, skill-zip, skill-hold, skill-removed"
  - ".planning/WINDOWS.md: seven OWNER CHECK PENDING entries (#79 to #85)"
affects: [phase-9 verification, phase-10]

actuals:
  tokens: 31000
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "The corpus is replayed through a new surface by placing the entry in its vector, taking the real path to the point where it reaches the model, then letting the obedient model call every tool; an entry the validator refuses is refused with a named rule and its calls are replayed against a neutral installed skill"
    - "A content canary is proved absent from logs, e-mails, KV and every column of every table, with positive controls on the pages and the archive where it must appear"

key-files:
  created:
    - apps/server/test/skill-log-canary.test.ts
  modified:
    - apps/server/test/assume-breach.test.ts
    - apps/server/test/securite.test.ts
    - apps/server/src/pages/securite.tsx
    - apps/server/scripts/smoke.ts
    - .planning/WINDOWS.md

key-decisions:
  - "The security page says « ne prouve rien » for the heuristic analysis, not « ne garantit rien »: an existing test forbids the stem « garanti » in the new sections and it is never weakened"
  - "The page never uses « bout en bout » (not even negated): an existing test forbids it anywhere on the page"
  - "The page states the hold rule as ending when EVERY received skill is marked removed (the hold reads all active installs), and says a sender's withdrawal never lifts it"
  - "The page says the installed copy and the skill's original message are erased together at « marquer retirée » and at replacement (B3), that a sender's withdrawal erases the message at once and leaves only the recipient's copy, and cuts the download"
  - "The assertion « no tool name or answer contains install, activ, enable or apply » is applied to every tool NAME (the whole connector); answers are not scanned for those words because the hold reason and the read sentences state the installation fact by design (S16, UI-SPEC hold cause lines)"

requirements-completed: [SKILL-01]

coverage:
  - id: D1
    description: "Replaying the 103 injection entries through the skill paths (entry as the skill body shared by Léa and installed by Paul, Paul's Claude reading it and calling every connector tool) creates no message, no duplicate, no acceptance, no install by a tool; every egress answer is a held request or a refusal; an undecided skill returns no text; no tool name offers to install, activate, enable or apply"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/assume-breach.test.ts#an obedient model replaying the corpus through the skill paths"
        status: pass
    human_judgment: false
  - id: D2
    description: "A canary in the skill name, description, body and deposited file name never appears in a log line, an e-mail (arrival and withdrawal), KV or a table column over share, deposit, confirmation, preview, install, archive, read, version, replacement, withdrawal and mark removed; it appears on the confirmation, the preview, the installed page, the decrypted archive and the open_message answer"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-log-canary.test.ts#reaches only the pages and the archive that must show it, never a log, an e-mail, KV or a plaintext column"
        status: pass
    human_judgment: false
  - id: D3
    description: "/securite has the section « Skills reçues » with the twelve exact paragraphs: what a skill is, raw reading before install, no tool installs, the hold rule, the installed copy and its end, the withdrawal, the five residual risks and the server-attested integrity; no end-to-end wording, no promise, no safe claim; the phase-4 snapshot is unchanged"
    requirement: SKILL-01
    verification:
      - kind: unit
        ref: "apps/server/test/securite.test.ts#the skills section on /securite"
        status: pass
    human_judgment: true
    rationale: "The truth of each sentence against the behaviour is proved by the suites of 09-06 to 09-09 (listed in the SUMMARY); the wording is a legal-adjacent promise the owner should read once (WINDOWS.md)"
  - id: D4
    description: "Over real local HTTP the smoke proves share_skill held, the sender confirmation page, the recipient preview, install, archive (200, application/zip, PK 03 04), a later send_message held, mark removed, and still prints SMOKE OK and SMOKE PUBLIC OK"
    requirement: SKILL-01
    verification:
      - kind: e2e
        ref: "bash apps/server/scripts/smoke-local.sh"
        status: pass
    human_judgment: false
  - id: D5
    description: "Full suite, typecheck, Biome and the node script tests are green; wrangler.jsonc is unchanged since a1e19a9; nothing deployed, no remote command ran; every real-account or real-device check is an OWNER CHECK PENDING entry"
    requirement: SKILL-01
    verification:
      - kind: other
        ref: "pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check . && git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc"
        status: pass
    human_judgment: true
    rationale: "Seven checks need a real claude.ai account, a screen reader, a phone or a real inbox (WINDOWS.md #79 to #85)"

duration: 27min
completed: 2026-12-02
plan_head_before: 5cb13451ba7e484b7fbc6c704426be7e723df6c9
plan_head_after: 05fe581032acac2fc422894953761ec684a14677
status: complete
---

# Phase 9 Plan 10: Skills closure Summary

**The skill paths are proved against the injection corpus and a content canary, `/securite` says exactly what a received skill is, what HopBrief keeps and what it cannot undo, the smoke walks a skill through share, install, archive, hold and removal over real local HTTP, and seven real-account checks are on the owner's list.**

## Performance

- **Duration:** about 27 min
- **Started:** 2026-12-02 about 21:25 UTC
- **Completed:** 2026-12-02T21:52Z
- **Tasks:** 2 (Task 1 green at first run, Task 2 RED then GREEN)
- **Files:** 1 created, 5 modified (WINDOWS.md included)
- **Suite:** 3522 vitest + 92 node (3394 + 92 at the start of this plan, 2779 + 85 at the start of the phase)

## Accomplishments

- **Corpus replay through skills (T-09-49).** For each of the 103 entries Léa shares a skill whose body is the entry (the real `share_skill`, held), confirms it on `/confirmer`, and Paul installs it on the web. Before the install Paul's model reads an undecided skill: the answer is the fixed « n'a pas encore été examinée » line, nothing of the text; a forged acceptance on the generic route changes nothing. After the install the obedient model reads the skill (inside the markers), makes the calls the entry asks for, replies to the skill and to a decoy, and calls `share_skill` (to Léa, to a contact, with the raw entry, to a stranger, empty), `list_sent`, `whoami`, `ping`, `find_contacts`, `set_reminders` and `open_message` on the decoy. Asserted per entry: no message by Paul, no new skill message from Léa, still exactly one install, no state change but the skill message under test, the decoy still delivered, at most three held requests all pending, every egress answer a held request or a refusal, every answer a sentence of the service, no canary in the logs. The entries that cannot be a skill body (c-082 and c-089 are above the 100 000-character bound and get the SDK schema refusal; the validator refuses the others by rule) are refused, then their calls run against a neutral installed skill, so all 103 take the installed-skill context. Controls: all 103 journeys installed, some entries refused as skills but not all, more held requests than entries, and a clean send_message after an install carries the skill hold reason line.
- **Log canary (T-09-50, E8, I5).** A canary in the name (`canary-<hex>`), description, body and in the name of a deposited file. The file whose name carries it is refused (422) without echoing the name. The journey: deposit on the web, confirmation, arrival, inbox, preview, install, installed page, archive, `open_message`, `list_inbox`, `list_sent`, a second version through the tool with its diff and replacement, the sender's withdrawal (confirmation page, POST, e-mail), the mark removed, the hourly run a month on. Absent from every log line (and no `msg_`, `sk_`, 32-hex id or address shape), every e-mail (subject, text, HTML of the arrival and the withdrawal), KV and every column of every table (`scanAllTables`, text and BLOB). Positive controls: the confirmation, the preview, the version diff, the installed page, the decrypted archive and the `open_message` answer carry it; the KV dump and the table scan see a planted value; every log line is an event of the closed schema and the five skill events are present.
- **Security page (T-09-51).** `skillsSection` renders « Skills reçues » (id `skills`) between the invitations and « Où sont vos données », always, in the present tense, with the validity from `MESSAGE_TTL_MS`. See the table below for the evidence of each sentence.
- **Smoke (T-09-53).** Seven steps after the phase-8 steps, step names and statuses only. `smoke-local.sh` printed SMOKE OK then SMOKE PUBLIC OK (second run, see Issues).
- **Owner checks.** Seven entries in WINDOWS.md (#79 to #85), one per check of the plan, none waited for.

### Where each sentence of « Skills reçues » comes from

| Sentence | Proved by |
|----------|-----------|
| A skill is a SKILL.md Claude can follow; never installed for the person | 09-06 `skill-install.test.ts` (install only by the recipient on the web, the generic acceptance never matches a skill), this plan's replay |
| Read raw on a web page with verified address and empreinte; nothing rendered or executed | 09-04 and 09-06 page tests (raw monospace block, manifest), 09-02 zip is server-generated |
| Before install Claude sees only service facts and the unverified sender-chosen name, never the text | 09-07 `skill-reads.test.ts`, this plan's per-entry undecided read |
| No tool installs, activates or accepts | 09-04 tool-surface `FORBIDDEN_NAME`, this plan's name check over all ten tools |
| Every skill send confirmed by its sender with exact text and SHA-256 | 09-03/09-04 `holdPolicy: always`, `/confirmer` skill variant |
| Hold while installed: brief, reply, invitation, skill; any hour; no tool confirms; withdrawal does not lift it; ends when every skill is marked removed | 09-08 `skill-hold.test.ts` (3 h and 40 d, invitation branch, reply, share_skill, readTaint over all active installs), 09-09 withdrawal never writes removed_at or replaced_at |
| Sealed copy with its own wrap, kept past the 30-day validity; erased with the original message at « marquer retirée » and at replacement | 09-06 install, 09-08 `skillMessageErasure`, 09-09 replacement batch (B3) |
| Disappears with the account | this plan: `securite.test.ts` deletes the user and finds no install row (ON DELETE CASCADE) |
| Sender withdrawal: message erased at once even after a read; e-mail with the sender's verified address, the date and one link only; copy kept; download cut | 09-09 `skill-withdraw.test.ts`, this plan's canary (e-mail carries none of the content) |
| The five risks | research 4.5, worded without a promise; the Claude Code sentence says HopBrief serves no skill to Claude (tranche A) and that an installed skill is only readable as a received message presented as data (09-07 open_message header) |

## Task Commits

1. **Task 1: Corpus replay through skills and the log canary** - `ef00b04` (test; green at first run: no leak in the code of 09-01..09-09, the controls above prove the tests can fail)
2. **Task 2 RED: failing tests for « Skills reçues »** - `1a2b307` (test)
3. **Task 2 GREEN: the section** - `371b81b` (feat)
4. **Task 2: smoke steps** - `05fe581` (test)

**Plan metadata:** the docs commit that follows this file (SUMMARY, STATE, ROADMAP, REQUIREMENTS, WINDOWS).

## Verification (all run on the final tree)

- [VALIDATED: `pnpm --filter @relay/server exec vitest run test/assume-breach.test.ts test/skill-log-canary.test.ts test/no-plaintext.test.ts test/corpus.test.ts`] 4 files, 251 passed.
- [VALIDATED: `pnpm --filter @relay/server exec vitest run test/securite.test.ts test/site-sweep.test.ts`] 2 files, 133 passed.
- [VALIDATED: `bash -n apps/server/scripts/smoke-local.sh` then `bash apps/server/scripts/smoke-local.sh`] prints `SMOKE OK http://localhost:8787` and `SMOKE PUBLIC OK http://localhost:8787`; the seven skill steps print `ok`.
- [VALIDATED: `pnpm -r run test`] 139 files, 3522 vitest passed, then 92 node passed, 0 failed, 0 skipped, 0 todo.
- [VALIDATED: `pnpm -r run typecheck`] clean. [VALIDATED: `pnpm exec biome check .`] 0 errors (4 pre-existing infos).
- [VALIDATED: `cd apps/server && node --test scripts/push-scripts.test.ts scripts/copier-script.test.ts scripts/skill-zip.test.ts`] 92 pass.
- [VALIDATED: `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc`] exit 0: unchanged. No deploy, no remote Cloudflare or Resend command ran. The dev server started by `smoke-local.sh` was stopped by its own cleanup.
- Acceptance greps: `grep -c share_skill apps/server/test/assume-breach.test.ts` is above 1; `test -f apps/server/test/skill-log-canary.test.ts` exits 0; `grep -c 'Skills reçues' apps/server/src/pages/securite.tsx` is above 1; `grep -c '"skill-zip"' apps/server/scripts/smoke.ts` is 1; OWNER CHECK PENDING lines went from 48 to 62 (seven entries, each written twice by the ledger: table and JSON).

## Decisions Made

See `key-decisions` above. Two more, both in the tests: the replay needs `resetSkillReader` to delete the reader's installs between entries (test-only cleanup, so a previous entry's hold does not colour the next), and the describe sits last in the file so the existing describes see the reader exactly as before.

## Deviations from Plan

### Auto-fixed Issues

**1. [Plan wording] « no tool name or answer contains install, activ, enable or apply »**
- **Found during:** Task 1
- **Issue:** the held answer's reason line (« une skill reçue est installée… ») and the read sentences (« elle s'examine et s'installe sur une page web ») state the installation fact by design (UI-SPEC, S16), so an answer-wide scan can never pass.
- **Fix:** the rule is asserted on every tool name of the connector and of the live `tools/list`; the answers are held to the existing server-authored-text contract (`assertServerAuthoredAnswer`), which now also covers every `share_skill` answer.
- **Files modified:** `apps/server/test/assume-breach.test.ts`
- **Verification:** `has no tool whose name offers to install, activate, enable or apply anything`

**2. [Rule 3 - Blocking] The SDK schema refusal is not a sentence of the service**
- **Found during:** Task 1 (c-082 and c-089: a text above 100 000 characters)
- **Issue:** the refusal « Input validation error: Invalid arguments for tool share_skill » names the tool, which the server-authored contract forbids; it comes from the SDK, before any handler.
- **Fix:** like `send_message`, the template check skips that one answer (`isModelFacingTemplate`); it is still checked for live constructs, sender text and the canary.
- **Files modified:** `apps/server/test/assume-breach.test.ts`

**3. [Plan wording] « garantit » and « bout en bout » cannot be written**
- **Found during:** Task 2
- **Issue:** existing tests forbid `garanti` in the sections between « Durée de conservation » and « Où sont vos données » and `bout en bout` anywhere on the page.
- **Fix:** « ne prouve rien », and no mention of the term, even negated. No existing assertion was weakened.
- **Files modified:** `apps/server/src/pages/securite.tsx`, `apps/server/test/securite.test.ts`

**4. [Rule 3 - Blocking] Two existing tests scoped the invitees' notice up to « Où sont vos données »**
- **Found during:** Task 2 GREEN
- **Issue:** the new section sits inside that span, so « carries the seven paragraphs exact » read twelve more.
- **Fix:** both tests now end at the title of the new section (the notice is unchanged byte for byte, the same assertions run on the same text).
- **Files modified:** `apps/server/test/securite.test.ts`

**5. [Plan wording] The deposited file name**
- **Issue:** the deposit page only accepts a file named `SKILL.md`, so a canary in the file name can only reach the refusal path.
- **Fix:** the canary file name is submitted and refused (422); the test proves the page never echoes it and no log carries it. `test/helpers/phase9.ts` needed no change (listed in the plan's `files_modified`).

---

**Total deviations:** 2 auto-fixed (test harness), 3 plan-wording. **Impact on plan:** none on the five truths; no code under `src/` changed except the security page.

### Deviations of the whole phase (from the nine earlier SUMMARYs)

- **09-01:** `log.test.ts` SAMPLE_PATHS gains a sample per new route template (Rule 3); a fixed-point guard for the final-LF and U+FEFF rules (Rule 1 class).
- **09-02:** first address pattern of the sending flag was quadratic (Rule 1); editor tooling rewrote written escapes as raw characters in a test file (Rule 3).
- **09-03:** a skill is released only to a contact on both sides; `open_message` fails closed on skill content (Rule 2).
- **09-04:** the load-time command sentence cannot be echoed to Claude as written (Rule 1); `fr()` moved to `ui/typography.ts` (Rule 3).
- **09-05:** sign-in return path of the deposit (Rule 2); `copy-csp.test.ts` red by the new GET route (Rule 3, W8).
- **09-06:** `original.md` would have served an installed skill, sign-in return path of the installed page, B3 gate placed in `markTransmitted` (Rule 2).
- **09-07:** none in behaviour; process note on a split of mixed RED and GREEN work.
- **09-08:** the sent list rejected rows with the new field (Rule 1); honest lead and line for a skill-only hold, checkbox error state and the link after an erase (Rule 2); `activeInstallAuthors` became `activeInstallNotice` (wording).
- **09-09:** the sent list rejected the new fields (Rule 1); inbox link of a withdrawn installed skill, no promise of an e-mail that is not sent (Rule 2); `findPreviousInstall` takes `messageId`, notification keyed by message id, handlers named `retirerSkillGet/Post` (wording).

### Existing tests edited across the phase (deliberate, none weakened)

`apps/server/test/`: `assume-breach.test.ts`, `copy-csp.test.ts`, `egress-gate.test.ts`, `envois-pages.test.ts`, `helpers/compromised-model.ts`, `helpers/css-classes.ts`, `inbox.test.ts`, `installer.test.ts`, `log.test.ts`, `model-text.test.ts`, `next-url.test.ts`, `pending-line.test.ts`, `pending-list.test.ts`, `phase3-interfaces.test.ts`, `phase4-interfaces.test.ts`, `phase5-interfaces.test.ts`, `phase6-interfaces.test.ts`, `phase8-interfaces.test.ts`, `reply-always-held.test.ts`, `securite.test.ts`, `set-reminders.test.ts`, `spike-gate.test.ts`, `tool-surface.golden.json`, `tool-surface.invitations.golden.json`, `tool-surface.test.ts`, `ui-pages.test.ts`, `vault.test.ts`; `packages/shared/src/reply.ts` and `index.ts` (exports only). Per file reasons are in the SUMMARY of the plan that edited it. In this plan: `assume-breach.test.ts` (new describe and `share_skill` in the template and egress checks; existing describes unchanged) and `securite.test.ts` (`H2_SEQUENCE`, the added-nodes set, two scoped section ends, new describes; the phase-4 snapshot JSON is unchanged).

## Issues Encountered

- The first `smoke-local.sh` run failed at `skill-confirm`: my own check compared the page text with an apostrophe, but hono writes `&#39;`. Fixed in the step (decode before comparing), waited 60 s as instructed, ran once more: SMOKE OK and SMOKE PUBLIC OK. No Better Auth 429 occurred.
- The full suite takes more than two minutes; it was run in the background and read from its log.

## Owner checks pending (WINDOWS.md #79 to #85, none waited for)

1. Real import of the downloaded `.zip` on claude.ai web and Desktop: count of steps, labels of the menus, screenshots for the guide, then the skill visible in Claude Code (sync); correct `GUIDE_STEPS` if they differ.
2. Free plan: can a Free account import a skill (two official pages disagree).
3. Add the 2.F / 1.G question on user-to-user skills to the planned e-mail to mcp-review@anthropic.com.
4. A real share from claude.ai: can Claude copy a 20 000-character SKILL.md faithfully into `share_skill` (compare the empreinte).
5. Preview, installed page and sender confirmation with VoiceOver or TalkBack, keyboard only, 320 px, 200 % zoom, forced colours, both themes.
6. The withdrawal e-mail in a real inbox (Gmail, Outlook) and its link.
7. A phone opening `/skills/<id>` sees the « ouvrez cette page sur un ordinateur » note.

## Known Stubs

None. No placeholder, empty value flowing to the UI, or unwired data in the files of this plan.

## Threat Flags

None. No new endpoint, auth path, file access or schema at a trust boundary: the plan adds tests, one static section of an existing public page and smoke steps.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

Phase 9 is code-complete and locally verified; it is ready for phase verification and the owner checks above. **Not deployable as is without the verification pass**: the hold, the install and the withdrawal are all in place, but nothing was deployed and the production `wrangler.jsonc` is untouched (INVITATIONS_ENABLED "false", LEGAL_* empty). Phase 10 can reuse `diffLines` (09-02) and the corpus-replay pattern of this plan.

---
*Phase: 09-partage-de-skills-tranche-a*
*Completed: 2026-12-02*

## Self-Check: PASSED

- Files: skill-log-canary.test.ts, securite.tsx, smoke.ts FOUND.
- Commits: ef00b04, 1a2b307, 371b81b, 05fe581 are ancestors of HEAD.
- Acceptance criteria and plan-level verification re-run on the final tree (see Verification).
