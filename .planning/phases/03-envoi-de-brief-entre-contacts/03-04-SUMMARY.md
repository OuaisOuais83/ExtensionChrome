---
phase: 03-envoi-de-brief-entre-contacts
plan: 04
subsystem: messaging
tags: [contact-resolution, find_contacts, send_message, prompt-injection, tool-surface, mcp]

requires:
  - phase: 03-envoi-de-brief-entre-contacts
    provides: sendMessage use case and send_message tool (03-01), log seam with refused_ambiguous already declared (03-02), brief validation, idempotent send and credit ledger (03-03), test/helpers/phase3.ts
provides:
  - "resolveContacts(db, ownerId, query): one resolver for search and send (exact id, exact e-mail, exact normalised name, word prefix), at most 5 candidates, none above that"
  - "normaliseName, safeLabel (charset filter on third-party display names), candidateLine, ContactCandidate"
  - "find_contacts: read-only, 2 to 80 characters, bounded candidate search among the caller's active contacts"
  - "send_message resolution: exactly one match sends, zero refuses, several refuse with the candidate list, more than 5 refuse without a list"
  - "Receipt.recipient.name, present only when it passed safeLabel"
  - "tool-surface.test.ts: tools/list allow-list, annotations, no third-party text in descriptions, no server instructions"
affects: [03-05, 03-06, 03-07, 03-08, phase-4-reading]

actuals:
  tokens: 10000
  tasks: 2
  commits: 4
plan_head_before: 8120dd53411e60e3dfb157e90103ad710337e3dd
plan_head_after: 1ee57442243632fd4fd29e274c59aec3ee1eacbc
commits: 4

tech-stack:
  added: []
  patterns:
    - "One resolver, two adapters: find_contacts and send_message call the same function, so search and send always agree on who matches"
    - "Third-party text is filtered at the output to Claude (safeLabel), never at write time; unsafe names fall back to identifier and verified e-mail"
    - "Refusals without structuredContent: ambiguity and too-many are isError text, candidates as 'ct_… | name | e-mail' lines"
    - "Tool surface locked by a literal allow-list test: a new tool must be added on purpose"

key-files:
  created:
    - apps/server/src/core/resolve-contact.ts
    - apps/server/src/mcp/tools/find-contacts.ts
    - apps/server/test/resolve-contact.test.ts
    - apps/server/test/tool-surface.test.ts
  modified:
    - apps/server/src/core/send-message.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/mcp/server.ts

key-decisions:
  - "Matching runs on the stored display name even when safeLabel refuses it; only the output is filtered. A contact named 'Paul2' is findable by 'Paul' but shown by identifier and e-mail only"
  - "safeLabel additionally requires at least one letter and returns the trimmed name, so a name of spaces or dots never produces an empty-looking label; the typographic apostrophe is accepted next to the straight one"
  - "The surface test names markdown_image_probe as the one allowed write besides send_message (non-destructive spike diagnostic writing its own probe row); only send_message may be destructive"
  - "A too_many refusal is logged with the same sendOutcome as an ambiguity (refused_ambiguous): the log enum has no separate value and 03-02 owns it"

requirements-completed: [CONT-03, SEND-01]

coverage:
  - id: D1
    description: "Two matching contacts (« Paul ») send nothing: isError with the candidates (identifier, safe name, verified e-mail), no message and no ledger row, outcome logged refused_ambiguous"
    requirement: CONT-03
    verification:
      - kind: integration
        ref: "apps/server/test/resolve-contact.test.ts#sends nothing and lists the candidates when two contacts match"
        status: pass
    human_judgment: false
  - id: D2
    description: "One matching contact receives the brief by name, contact id or e-mail from the connector; the receipt names the recipient by verified e-mail"
    requirement: SEND-01
    verification:
      - kind: integration
        ref: "apps/server/test/resolve-contact.test.ts#sends to the one contact named in full, by id and by e-mail"
        status: pass
    human_judgment: false
  - id: D3
    description: "The address book is never listed: 2-character minimum, 5-candidate maximum, none above 5 with a « précisez » notice, caller's active contacts only"
    requirement: CONT-03
    verification:
      - kind: unit
        ref: "apps/server/test/resolve-contact.test.ts#resolveContacts tiers"
        status: pass
      - kind: integration
        ref: "apps/server/test/resolve-contact.test.ts#find_contacts through the real /mcp endpoint"
        status: pass
      - kind: integration
        ref: "apps/server/test/resolve-contact.test.ts#refuses above five matches without listing anyone"
        status: pass
    human_judgment: false
  - id: D4
    description: "A display name reaches Claude only through safeLabel; an unsafe name is dropped from data, candidate lines, receipt and text, and never appears in a description"
    requirement: CONT-03
    verification:
      - kind: unit
        ref: "apps/server/test/resolve-contact.test.ts#safeLabel"
        status: pass
      - kind: integration
        ref: "apps/server/test/resolve-contact.test.ts#returns an unsafe name without it, and the text has no trace of it"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#describes what each tool does, with no third-party text in a description"
        status: pass
    human_judgment: false
  - id: D5
    description: "The connector exposes exactly find_contacts, markdown_image_probe, measure_text, ping, send_message and whoami with annotations; no tool accepts, refuses or reads a message; no server instructions"
    verification:
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#exposes exactly the allow-listed tools"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#sends no server instructions at initialize"
        status: pass
    human_judgment: false
  - id: D6
    description: "A third-party display name made only of letters and spaces (up to 80 characters) passes safeLabel and can still read as an instruction in a candidate line"
    verification: []
    human_judgment: true
    rationale: "Accepted residual risk of decision Q4 (charset filter, not a semantic one). The name stays in data fields and candidate lines of a user-initiated search, never in a description; whether that is enough needs a judgment on real Claude behaviour"

duration: 6min
completed: 2026-11-30
status: complete
---

# Phase 3 Plan 04: Contact resolution and tool surface Summary

**`send_message` and the new read-only `find_contacts` now share one server-side resolver over the caller's confirmed contacts: two Pauls make Claude ask (candidate list, nothing written), one Paul receives the brief, the book is never listed, third-party names reach Claude only through a charset filter, and the connector's tool list is locked by a test.**

## Performance

- **Duration:** ~6 min
- **Started:** 2026-11-30T16:10:44Z
- **Completed:** 2026-11-30T16:16:00Z
- **Tasks:** 2 (each RED then GREEN)
- **Files modified:** 7 (4 created, 3 modified)

## Accomplishments

- `resolveContacts`: one prepared statement filtered on owner and `active` status, then the first non-empty tier among exact `ct_` id, exact e-mail (any case), exact normalised name and word prefix (every query word prefixes a word of the name; NFKD, marks removed). More than 5 matches in the winning tier return no candidate and `moreMatches`.
- `find_contacts` (title « Chercher un contact », `readOnlyHint: true`): query 2 to 80 characters, structured candidates `{ contactId, email, name? }` without the internal user id, text lines `ct_… | name | e-mail`, fixed sentences for none and for more than 5.
- `sendMessage` replaces its one-statement lookup by the resolver: one candidate sends, none gives `unknown_recipient`, several give `ambiguous` with the candidates, over five give `too_many`, all before any write. The tool answers isError text without structuredContent, logs `refused_ambiguous`, and the receipt carries `recipient.name` only when it passed `safeLabel`.
- Tool surface locked: literal allow-list of six tools, names matching `^[a-z0-9_]{1,64}$`, a title and boolean `readOnlyHint` and `destructiveHint` on each, no seeded contact name, e-mail or account id in any tool JSON, no `instructions` in the initialize answer. Grep gate `UPDATE message SET` under `src/mcp` is 0.
- Suite 479 passing (446 before, 33 new), typecheck and Biome clean.

## Task Commits

1. **Task 1 RED: resolver tiers, safeLabel and find_contacts tests** - `43ce76b` (test)
2. **Task 1 GREEN: resolver and find_contacts tool** - `261247b` (feat)
3. **Task 2 RED: send_message ambiguity and tool-surface tests** - `1c0ec5b` (test)
4. **Task 2 GREEN: send_message refuses ambiguous or over-broad recipients** - `1ee5744` (feat)

**Plan metadata:** committed after this summary (docs: complete plan).

## Decisions Made

- Matching reads the stored name, filtering happens at the output: a name rejected by `safeLabel` stays searchable (by prefix or exact name) but is shown as identifier and e-mail only. Matching only on safe names would have made legitimate names with a digit or parenthesis unreachable by name.
- `safeLabel` also demands one letter and trims: the plan's charset alone accepts « .. » or a run of spaces, which would print as an empty label.
- The probe tool is an allowed exception in the surface test (see deviation 1).
- `too_many` shares the `refused_ambiguous` log value because the enum is owned by 03-02 and the plan says not to touch `log.ts`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Plan assumption about the only writing tool is false**
- **Found during:** Task 2 (tool-surface test)
- **Issue:** the plan says `send_message` is the only tool with `readOnlyHint: false`, but the phase-1 spike tool `markdown_image_probe` is annotated `readOnlyHint: false, destructiveHint: false` (it inserts a probe row in its own table).
- **Fix:** the test asserts the writers are exactly `markdown_image_probe` and `send_message`, and that only `send_message` is destructive; the probe is named on purpose with a comment. The probe tool itself is unchanged (removing the spike is outside this plan).
- **Files modified:** apps/server/test/tool-surface.test.ts
- **Verification:** `tool-surface.test.ts#lets only send_message and the spike probe write, and only send_message destroy`
- **Committed in:** 1c0ec5b

**2. [Rule 2 - Missing critical] safeLabel accepted label-less names**
- **Found during:** Task 1 (resolver design)
- **Issue:** `/^[\p{L}\p{M}' .-]{2,80}$/u` accepts « .. », « -- » or two spaces, producing an empty-looking label in a candidate line.
- **Fix:** require at least one letter and return the trimmed name; accept U+2019 next to the straight apostrophe (smart-quote names such as « d’Arc »).
- **Files modified:** apps/server/src/core/resolve-contact.ts
- **Verification:** `resolve-contact.test.ts#safeLabel`
- **Committed in:** 261247b

---

**Total deviations:** 2 auto-fixed (1 bug in the plan's premise, 1 missing critical)
**Impact on plan:** both inside the plan's files and intent; no scope creep.

## Issues Encountered

None. The commit guard flagged the session branch as protected (known false positive); commits were made on it as instructed.

## Known Stubs

None.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: residual-injection | apps/server/src/core/resolve-contact.ts | A letters-and-spaces display name of up to 80 characters passes `safeLabel` and reaches the sender's Claude in a candidate line or receipt (decision Q4, covered by coverage D6). T-03-22 is mitigated for markup, digits, punctuation and line breaks, not for plain words. |

## User Setup Required

None.

## Next Phase Readiness

- 03-05 invitations create the `contact` rows this resolver reads (`status = 'active'` only; blocked and removed never match).
- Any later tool must be added to `EXPECTED_TOOLS` in `apps/server/test/tool-surface.test.ts` on purpose; phase 4 reading tools must keep `UPDATE message SET` out of `src/mcp`.
- A contact's name in the web pages (03-06 to 03-08) is not filtered by `safeLabel` here; those pages escape text and must not hand it to Claude.

## Self-Check: PASSED

- Files: resolve-contact.ts, find-contacts.ts, resolve-contact.test.ts, tool-surface.test.ts verified present; send-message.ts (core and tool) and server.ts modified.
- Commits `43ce76b`, `261247b`, `1c0ec5b`, `1ee5744` verified ancestors of HEAD; `git rev-list --count` from the ledger base is 4.
- Acceptance criteria re-run: `export function safeLabel` 1, `readOnlyHint: true` in find-contacts 1, `registerFindContactsTool` in server.ts 2, `resolveContacts` in core send-message 2, `find_contacts` in tool-surface test 1, `UPDATE message SET` under src/mcp 0.
- Verification re-run: full suite 479 passed, `pnpm -r run typecheck` no error, `pnpm exec biome check .` clean.

---
*Phase: 03-envoi-de-brief-entre-contacts*
*Completed: 2026-11-30*
