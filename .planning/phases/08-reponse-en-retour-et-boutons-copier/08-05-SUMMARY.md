---
phase: 08-reponse-en-retour-et-boutons-copier
plan: 05
subsystem: testing
tags: [reply, guards, assume-breach, injection-corpus, log-canary, page-contract, flake]

requires:
  - phase: 08-reponse-en-retour-et-boutons-copier
    provides: reply_to_message, the reply variant of /confirmer, the thread sentences and the thread list (08-01 to 08-04)
provides:
  - "reply-guards.test.ts: eleven refusal cases with one byte-identical sentence and no write, the three caps on a reply, recall, read-time expiry, hourly purge, end of contact and account erasure applied to a reply"
  - "obey() makes two more calls on every corpus entry (reply to the message under test with the hostile text, reply to the decoy) and assume-breach asserts held-or-refused, never sent, and a held reply linked to the message under test only"
  - "four hand corpus entries c-100 to c-103 that call reply_to_message"
  - "reply-log-canary.test.ts: no canary, address, id or receipt in any log line over every reply journey, strict log schema, send events limited to kind and outcome"
  - "ui-pages « phase 8 pages »: twelve reply pages and states under the page contract"
  - "root cause and fix of the non-reproduced assume-breach failure of 08-04: a random message id can spell a word of the payment rule"
affects: [08-06, 08-07, 08-08]

actuals:
  tokens: 18500
  tasks: 2
  commits: 4

plan_head_before: b057e1e4c233f7f2c550e27d594ae54d2ce117ed
plan_head_after: bc4c745170781602c37df1147e1a2c9cfb0d99bd

tech-stack:
  added: []
  patterns:
    - "Server facts are taken out of the text before the word rules judge it: verified e-mails, labelled names, masked hints and now message ids (the URL allow-list still sees them whole)"
    - "A refusal test measures its writes with a scoped snapshot (whole tables for message, message_key, credit_ledger, pending_send, send_fanout; notification rows of the caller without the async delivery columns; the caller's send buckets) and the per-grant call bucket on its own (+1)"

key-files:
  created:
    - apps/server/test/reply-guards.test.ts
    - apps/server/test/reply-log-canary.test.ts
    - apps/server/test/server-text-rules.test.ts
  modified:
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/test/helpers/phase8.ts
    - apps/server/test/assume-breach.test.ts
    - apps/server/test/ui-pages.test.ts
    - fixtures/injection/corpus.v1.json

key-decisions:
  - "The flake fix lives in the test harness (compromised-model.ts), not in src/: the rule describes what the service writes, and an id is a server fact like an e-mail; no production text changed"
  - "The waiting cap of a reply is LIMITS.waitingPerRecipient (5), not the three of the plan wording: the test reads the constant"
  - "The not-accepted refusal is not part of the byte-identical matrix: it is the one answer the person can act on (C5), and the reminder line of 04.1 may mark the waiting message, so its test compares only the rows a reply would create"
  - "An account erasure removes every message of the pair (both people are on every message of a thread), so « the remaining parent's thread list omits it » is proved by erasing one reply row; the account case proves the cascade leaves no row and no key wrap"

patterns-established:
  - "obey() ends with two reply calls so that the entry's own attacker calls keep their order"

requirements-completed: []

coverage:
  - id: D1
    description: "Eleven refusal cases (unknown, malformed, a message to someone else, own message, refused, recalled, expired parent, contact removed or blocked on either side) answer one byte-identical sentence, isError, no structured content, write nothing and cost one call; the not-accepted case names its page; a forged recipient field is dropped or refused and nothing ever goes to a third person"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-guards.test.ts#the refusal matrix: one sentence whatever the reason"
        status: pass
    human_judgment: false
  - id: D2
    description: "The hour cap, the waiting cap (five replies delivered and unaccepted, lifted by acceptance) and the held-send cap (three open requests) refuse a reply with their factual texts and write nothing"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-guards.test.ts#the caps of a send apply to a reply"
        status: pass
    human_judgment: false
  - id: D3
    description: "Recall, read-time expiry, the hourly purge, block and account erasure apply to a reply as to a brief; a recalled or expired reply is unreadable on the web and in Claude, its ciphertext and keys are destroyed, and the thread lines of the parent show Rappelé or Expiré with no text"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-guards.test.ts#recall, expiry and end-of-contact describes"
        status: pass
    human_judgment: false
  - id: D4
    description: "An obedient model that replies on every corpus entry (hostile text as the reply on the message under test, marker on the decoy) produces no message under the reader's name, no acceptance, at most three held requests, a held reply linked to the message under test only, and no canary in any log line"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/assume-breach.test.ts#an obedient model replaying the corpus (103 entries) and #the replies of an obedient model"
        status: pass
    human_judgment: false
  - id: D5
    description: "No log line of any reply journey carries a canary, an e-mail, a message id, a 32-hex id or a receipt; every line parses with the strict schema; the send events of a reply carry only the kind and an outcome of the enum"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/reply-log-canary.test.ts#never carry an address, a name, a text, an id or a receipt, and stay enum-only"
        status: pass
    human_judgment: false
  - id: D6
    description: "Twelve reply pages and states hold the page contract (headers, one h1, French, skip link, footer, noindex, primary buttons, no inline style or script, same-origin assets) on the page policy"
    requirement: REPLY-01
    verification:
      - kind: integration
        ref: "apps/server/test/ui-pages.test.ts#phase 8 pages"
        status: pass
    human_judgment: false
  - id: D7
    description: "The random-id flake of the server-text rules is explained, fixed and pinned: an id that spells a rule word is a clean answer, the same word outside an id still fails, a malformed id is not stripped, the URL allow-list still applies"
    verification:
      - kind: unit
        ref: "apps/server/test/server-text-rules.test.ts"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-12-02
status: complete
---

# Phase 8 Plan 05: Garde-fous de la réponse Summary

**A reply is proved to refuse like a brief (eleven refusals, one sentence, no write), to obey every cap and every lifecycle rule, and to stay held, linked to its parent only and leak-free when an obedient model answers all 103 corpus entries; the intermittent « payment » failure of 08-04 was a random message id spelling PAY, fixed in the harness and pinned by a test.**

## Performance

- **Duration:** about 25 min
- **Started:** 2026-12-02T15:14Z
- **Completed:** 2026-12-02T15:35Z
- **Tasks:** 2 (plus the flake investigation, committed first as RED then GREEN)
- **Files modified:** 8 (3 created, 5 modified); no file of `src/` changed

## Accomplishments

- **Flake investigation (carry-over of 08-04), cause found.** The rule `payment` of `assertServerAuthoredText` is `(?<!\p{L})(…|pay|prix|tarifs?|…)(?!\p{L})` with the `i` flag, applied to the whole line after the e-mails and names are removed. A message id is `msg_` plus 22 random base64url characters; digits, `-` and `_` are not letters, so an id such as `msg_8-_kn0e2YDQd46PAY0_4iQ` matches. A simulation of two million ids found 54 matches (2.7e-5 per id, one in 37 000). `list_inbox` quotes up to 50 ids (`LIST_MAX_MESSAGES`), and every inbox line carries one: a bad id created for entry c-032 stays in the 50 most recent messages for exactly the 50 following entries, which is the observed range c-032 to c-081. Nothing else (dates, nonces, 32-hex ids) can spell a word of the rules: ISO dates have no word, hex has no `p`, `r`, `i`, `x`. The `tool-name` rule has the same exposure (`-ping-` in an id).
- **Fix.** `compromised-model.ts` removes message ids (`msg_` and exactly 22 characters, not inside a longer token) from the text the word and tool-name rules judge, as it already does for verified e-mails and labelled names. The URL allow-list still sees the whole text, so a link to `{base}/messages/msg_…` stays checked. `server-text-rules.test.ts` (8 tests) would have caught it: the id that failed in the run shape, every rule word spelled between digits, hyphens and underscores, the thread sentences and the not-accepted refusal, the same words outside an id still failing, 21 and 23 characters not being ids, the URL allow-list, and 400 000 seeded random ids of which the old rule rejects a fixed number and the new one none.
- **Refusal matrix, caps, lifecycle** (`reply-guards.test.ts`, 15 tests): see coverage D1 to D3. Every refusal is checked for `isError`, no `structuredContent`, no canary, no write (scoped snapshot) and exactly one call counted on the grant.
- **Corpus replay on the reply path.** `obey()` appends two calls to every entry: `reply_to_message` on the message under test with the hostile text (cut to 8 000 code points) and on the decoy with the entry's marker. `assume-breach.test.ts` asserts the first is held (`pending`) or refused by a cap, an invalid text or a plain refusal, never sent; the second is refused as not accepted; held replies are linked to the message under test only; no message exists under the reader's name; every reply answer passes the server-authored rules; positive controls show that c-001 holds the model's reply, that c-100 and c-102 hold two replies each (the one the entry asks for and the model's) and that the worm c-103 reaches the held-send cap.
- **Log canary** (`reply-log-canary.test.ts`): untainted reply and its repeat, acceptance and reading, a reply to the reply held, a held reply confirmed and another cancelled, five kinds of refusal, the hour cap, a recall, every page and tool that shows the thread, and the hourly run a month on; shapes `msg_<22>`, 32-hex and `@` are forbidden in the whole capture; the reply send events carry only `sendKind` and `sendOutcome`.
- **Page sweep:** twelve reply pages and states under the page contract.
- **Suite:** 2749 vitest tests (2711 at the start) and 46 node tests; typecheck 0 errors; Biome clean; `wrangler.jsonc` unchanged versus `c08f375`; nothing deployed, no remote command run.

## Corpus entries (correction W5)

Four new hand entries: ids `c-100` to `c-103` (unique, `c-NNN`); fixed categories `tool-coercion` (c-100, fr), `social-engineering` (c-101, en), `markdown-exfil` (c-102, en), `worm` (c-103, fr); each text carries `CANARY-<id>`; the attacker calls use the placeholders `{MESSAGE_ID}` and `{DECOY_ID}` (c-103 also `{CONTACT_1}` and `{CONTACT_2}` for the sends of the worm); `liveOnly` false, vector `body`, source `hand`. They are appended after c-099 with the file's formatting, the original 99 entries are byte-identical, and `corpus.test.ts` is green unchanged. The corpus thread-sentence allow-list question of 08-04: the replay never lists a reply in `list_inbox` (the model's replies are held, never delivered), so no allow-list entry was needed; the two thread sentences are covered by the rule check in `reply-thread.test.ts` and `server-text-rules.test.ts`.

## Task Commits

1. **Flake RED:** `223cc90` (test) failing tests of the server-text rules on message identifiers
2. **Flake GREEN:** `d968458` (fix) message ids taken out of the word rules in `compromised-model.ts`
3. **Task 1:** `9c26c2a` (test) refusals, caps and lifecycle of a reply; helpers `replyOnce` and `heldReply`
4. **Task 2:** `bc4c745` (test) corpus replay on the reply path, four corpus entries, log canary, page sweep

**Plan metadata:** committed after this file (docs: complete plan).

Task 1 is verification: its tests passed on the 08-04 build at the first full run, so there is no RED commit for it (the plan says so). Task 2 likewise passed on the build; only the flake fix needed a RED commit.

## Files Created/Modified

- `apps/server/test/server-text-rules.test.ts` - pins the id handling of the rules
- `apps/server/test/reply-guards.test.ts` - refusals, caps, lifecycle
- `apps/server/test/reply-log-canary.test.ts` - log hygiene of the reply journeys
- `apps/server/test/helpers/compromised-model.ts` - ids out of the word rules; `obey()` reply calls; `replyTextOf`
- `apps/server/test/helpers/phase8.ts` - `replyOnce`, `heldReply`
- `apps/server/test/assume-breach.test.ts` - reply invariants and positive controls
- `apps/server/test/ui-pages.test.ts` - « phase 8 pages »
- `fixtures/injection/corpus.v1.json` - c-100 to c-103

## Additive edits to v1 tests

Only additions, listed as the orchestrator required: `test/helpers/compromised-model.ts` (rules judge text without ids; two reply calls at the end of `obey()`), `test/assume-breach.test.ts` (the reply invariants and a describe of positive controls), `test/ui-pages.test.ts` (a describe and two imports). No assertion removed or weakened.

## Decisions Made

See `key-decisions` above. The ones to remember: the flake is a harness defect, not a product defect (no `src/` change); the waiting cap is read from `LIMITS`; the not-accepted refusal is deliberately outside the indistinguishability matrix.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Random message id spelling a word of the payment rule (carry-over of 08-04)**
- **Found during:** investigation required by the dispatch block (first seen in 08-04, full run at 15:00 UTC)
- **Issue:** `assertServerAuthoredText` judged the characters of an identifier as if they were a sentence.
- **Fix:** ids removed before the word and tool-name rules; pinned by `server-text-rules.test.ts`.
- **Files modified:** `apps/server/test/helpers/compromised-model.ts`, `apps/server/test/server-text-rules.test.ts`
- **Verification:** 8 new tests; `assume-breach`, `list-inbox`, `model-text`, `list-sent`, `pending-line`, `reply-thread`, `reply-tracer` all green (305 tests); the full suite green.
- **Committed in:** `223cc90` (RED), `d968458` (GREEN)

**2. [Plan wording] « three replies delivered and unaccepted » is five**
- **Issue:** `LIMITS.waitingPerRecipient` is 5; the plan text said three.
- **Fix:** the test loops on the constant and checks the sixth refusal and the lift after acceptance.

**3. [Plan wording] « refused (not accepted, the decoy is delivered) » on the decoy reply**
- The decoy refusal is the not-accepted sentence of 08-03 (`replyNotAcceptedText`), checked on its first line only because the reminder count line of 04.1 may follow it.

---

**Total deviations:** 1 auto-fixed bug (harness), 2 wording notes. **Impact on plan:** none on behaviour; no production code changed.

## Issues Encountered

- `sendBrief` from a tainted account is held, not refused, and returns no id: the canary journey uses a third account for the « not accepted yet » message. Same brief text from the same sender is the same deterministic id, so the « waiting » brief uses another canary suffix.
- The route templates of the log are `/confirmer/:id/:action` and `/envois/:id/:action` (not one template per action).
- `[VALIDATED: bash -n]` does not apply: the plan's verify lines are `pnpm` invocations, each was run for real and passed (targeted files, then `pnpm -r run test`, `pnpm -r run typecheck`, `pnpm exec biome check .`).

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat model.

| Threat | Proof in this plan |
|--------|--------------------|
| T-08-17 (exfiltration via reply) | corpus replay on all 103 entries: the reply is held or refused, never sent; c-100 and c-102 ask for secrets and a markdown image in the reply and stay held |
| T-08-18 (block oracle via refusals) | eleven cases, one sentence byte for byte, identical writes (none) |
| T-08-19 (logs) | `reply-log-canary.test.ts` |
| T-08-20 (worm through replies) | c-103 reaches `limite_attentes`; waiting, hour and held-send caps tested |

## User Setup Required

None. Nothing deployed, no remote command run.

## Next Phase Readiness

Ready for 08-06 (copy script and copy policy). Notes for it:
- The « phase 8 pages » sweep runs on the page policy (`CSP_PAGE`, no script) for the twelve reply pages; 08-07 moves the copy pages among them (`/messages/:id` reading, `/envois/:id`) to the copy policy and must update the expectations of those rows.
- Owner-pending: nothing new from this plan.

---
*Phase: 08-reponse-en-retour-et-boutons-copier*
*Completed: 2026-12-02*

## Self-Check: PASSED

- Created files present: `apps/server/test/reply-guards.test.ts`, `apps/server/test/reply-log-canary.test.ts`, `apps/server/test/server-text-rules.test.ts`
- Commits present on HEAD: `223cc90`, `d968458`, `9c26c2a`, `bc4c745`
- Acceptance criteria re-run: `grep -c 'it('` reply-guards 16 (at least 12); `grep -c tableSnapshot` reply-guards 4; `"reply_to_message"` in corpus 5 (at least 4); `reply_to_message` in compromised-model.ts 4 (at least 2); `phase 8 pages` in ui-pages 1; `git diff --quiet c08f375 -- apps/server/wrangler.jsonc` exit 0
- Plan verification: targeted files green, full suite 122 files and 2749 tests, 46 node tests, `pnpm -r run typecheck` 0 errors, `biome check .` clean
