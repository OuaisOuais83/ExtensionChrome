---
phase: 04-lecture-dans-claude-sans-danger
plan: 03
subsystem: read-listing-paging
tags: [mcp, list_inbox, open_message, pagination, safeDisplayName, envelope, nonce, caps, truncation]
status: complete

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: open_message tracer and held sends (04-01), sanitiser and counters line (04-02), phase-3 helpers and Vault
provides:
  - "src/read/display-name.ts: safeDisplayName, the only way a sender-written name reaches Claude (phase-3 label alphabet, 40 code points, fewer than 4 words, else null)"
  - "src/read/paginate.ts: pageCount, bodyOf, slicePage, capPage, PAGE_* constants, TRUNCATION_MARKER"
  - "list_inbox: metadata-only listing (id, verified e-mail, date, size, state), no title, no preview, no text, no write (LIST_INBOX_TAINTS false)"
  - "open_message paging by part, slice then sanitise then cap, whole answer within 40 000 characters and 48 000 bytes"
  - "buildEnvelope: filtered name sentence, injectable nonce generator, nonce checked to occur exactly twice"
  - "test/helpers/phase4.ts: readerPair, acceptedMessage, seedAcceptedMessage, seededCanonical, setDisplayName, openMessage, markersOf, taintOf, pendingRows, tableSnapshot"
affects: [04-04, 04-05, 04-06, 04-07, 04-08, 04-09, 04-10, 04-11, 04-12]

actuals:
  tokens: 16600
  tasks: 2
  commits: 5
plan_head_before: 0a2e7c436581c7055d95bdbc95608cbcfc3ec92d
plan_head_after: c306e4167dfe70747dd2d54f69267fe25c554b2c
commits: 5

tech-stack:
  added: []
  patterns:
    - "The list is built from one prepared statement that never selects the payload column and parses every row with a strict zod object before rendering; a row that fails is left out"
    - "Slice, sanitise, cap, in that order: the cap binds the whole answer (header, markers, counters) because the page limits are lowered by the measured size of the envelope around it"
    - "The nonce is drawn after the content is fixed and re-drawn until it occurs exactly twice in the whole text, header and footer included"
    - "The page count is a pure function of the stored size_chars (ceil / 28 000), used by both the list and the reader, so they cannot disagree"

key-files:
  created:
    - apps/server/src/read/display-name.ts
    - apps/server/src/read/paginate.ts
    - apps/server/src/mcp/tools/list-inbox.ts
    - apps/server/test/helpers/phase4.ts
    - apps/server/test/list-inbox.test.ts
    - apps/server/test/open-message.test.ts
    - apps/server/test/envelope.test.ts
  modified:
    - apps/server/src/read/model-text.ts
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/mcp/server.ts
    - apps/server/src/core/policy/egress.ts
    - apps/server/test/tool-surface.test.ts

key-decisions:
  - "capPage takes optional limits and open_message lowers them by the measured envelope size plus a 32-unit margin, so the whole answer (not only the body) stays within 40 000 characters and 48 000 bytes"
  - "The Markdown-character test on authored lines forbids # * [ ] and the backtick, ](, ![ but not parentheses: the UI-SPEC's own fixed header and counters line contain « (adresse vérifiée par le service) » and « image(s) »"
  - "list_inbox uses LIMIT 50 with COUNT(*) OVER () for the total instead of LIMIT 51 plus a second COUNT: one statement, same result"
  - "A page out of range is answered after the ownership and acceptance checks and before the taint write, with the page count of list_inbox"

requirements-completed: [RECV-04, RECV-03, RECV-05]

coverage:
  - id: D1
    description: "list_inbox lists the recipient's received messages from server metadata only, newest first, at most 50, with the exact UI-SPEC wording and states, and writes nothing"
    requirement: RECV-04
    verification:
      - kind: integration
        ref: "apps/server/test/list-inbox.test.ts#lists the three states, newest first, with the exact wording and the fixed sentences"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-inbox.test.ts#shows the 50 most recent of 51 and still counts all"
        status: pass
      - kind: integration
        ref: "apps/server/test/list-inbox.test.ts#leaves read_taint, pending_send and message rows identical"
        status: pass
    human_judgment: false
  - id: D2
    description: "No sender-written title, body or unfiltered name reaches the list; every line matches an allow-list pattern even with hostile names, titles and bodies"
    requirement: RECV-03
    verification:
      - kind: integration
        ref: "apps/server/test/list-inbox.test.ts#shows a safe name in its labelled sentence and omits every other name"
        status: pass
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#keeps list_inbox a read-only, closed-world listing"
        status: pass
    human_judgment: false
  - id: D3
    description: "A long message is served page by page; the page count matches the list, slices are at most 30 000 characters cut at a blank line or newline, each sanitised on its own and reassembling exactly"
    requirement: RECV-04
    verification:
      - kind: integration
        ref: "apps/server/test/open-message.test.ts#serves 120 000 code points in five pages that agree with the list and reassemble"
        status: pass
      - kind: unit
        ref: "apps/server/test/open-message.test.ts#cuts at a blank line, else at a newline, else at the target, and joins back losslessly"
        status: pass
    human_judgment: false
  - id: D4
    description: "No answer exceeds 40 000 characters or 48 000 bytes: amplified and dense pages end with the truncation marker"
    requirement: RECV-04
    verification:
      - kind: integration
        ref: "apps/server/test/open-message.test.ts#ends an amplified page with the truncation marker, within both caps, with nothing live"
        status: pass
      - kind: integration
        ref: "apps/server/test/open-message.test.ts#truncates a dense page by the byte cap"
        status: pass
    human_judgment: false
  - id: D5
    description: "Unknown, foreign, refused, expired and unreadable messages answer one uniform text; an out-of-range part and a delivered message record no read"
    requirement: RECV-03
    verification:
      - kind: integration
        ref: "apps/server/test/open-message.test.ts#answers the same error for unknown, foreign, refused, expired and unreadable messages"
        status: pass
      - kind: integration
        ref: "apps/server/test/open-message.test.ts#answers a page out of range without recording a read"
        status: pass
    human_judgment: false
  - id: D6
    description: "Envelope rules: a fresh 22-character nonce exactly twice and regenerated on collision, forged markers inert, sender name only through safeDisplayName, authored lines free of URLs, tool names, Markdown and imperatives"
    requirement: RECV-05
    verification:
      - kind: unit
        ref: "apps/server/test/envelope.test.ts#discards a generated nonce that occurs in the title or the body"
        status: pass
      - kind: unit
        ref: "apps/server/test/envelope.test.ts#keeps every authored line free of URLs, tool names, Markdown and imperatives"
        status: pass
      - kind: integration
        ref: "apps/server/test/envelope.test.ts#keeps a forged marker in the sender's text inert and inside the real markers"
        status: pass
    human_judgment: false
  - id: D7
    description: "How the real Claude surfaces handle a five-page read, the page size against their own limits, and whether Claude lists then opens in the order the descriptions suggest"
    requirement: RECV-04
    verification: []
    human_judgment: true
    rationale: "Real-surface limits and tool-calling behaviour (research assumption A5, UI-SPEC open questions) are measured by the 04-11 live protocol and the 04-12 human check, not by a local test"
---

# Phase 4 Plan 03: « Lis mes messages » then page-by-page reading Summary

**Claude can now list the recipient's messages from server metadata alone (`list_inbox`, no title, no preview, names only through `safeDisplayName`, nothing written) and read any accepted message through `open_message` in pages that agree with the list, sliced from the original, sanitised alone, then capped so that the whole answer never exceeds 40 000 characters or 48 000 bytes.**

## Performance

- **Duration:** about 9 min
- **Started:** 2026-12-01T08:53:49Z
- **Completed:** 2026-12-01T09:02Z
- **Tasks:** 2 (each as RED then GREEN)
- **Files:** 12 (7 created, 5 modified)
- **Suite:** 783 tests before, 815 after (+32); typecheck and `biome check .` clean

## Accomplishments

- `safeDisplayName` imports the phase-3 `safeLabel` instead of copying its alphabet, then adds NFC, at most 40 code points and fewer than 4 words. A name that fails is omitted with no fallback text. Mutation check: replacing the filter by a plain trim fails the hostile-name test.
- `list_inbox`: one prepared statement (recipient in the WHERE, states delivered, accepted and read, not past validity, ciphertext present, newest first, limit 50, `COUNT(*) OVER ()` for the total). The payload column is never selected and the module does not import the Vault (grep gate 0). Every row passes a strict zod object (opaque id pattern, e-mail, integer epoch, positive size, state enum) before rendering. `LIST_INBOX_TAINTS = false`; a test flips it through the `taints` parameter and sees a `read_taint` row with no source sender.
- Allow-list proof: the test file holds one regular expression per line shape (count line, item line with optional name sentence, the three fixed sentences, the empty answer) and every line of every result in the file must match one, including with seven hostile display names, hostile titles and bodies carrying canaries.
- `open_message` paging: `pages = pageCount(size_chars)` with `ceil(size / 28 000)`; `part` defaults to 1; a `part` above the count answers « Cette page n'existe pas : ce message compte N page(s). » before the taint write, so it records nothing. Slicing works on code points (target `ceil(length / pages)`, cut at the end of the last blank line, else the last newline, in the last 2 000 code points, else the target; never before the previous cut), so a surrogate pair is never split and the slices always rejoin into the body.
- Caps: slice, then sanitise, then `capPage`. `capPage` returns the longest code-point prefix that, with a newline and the truncation marker, fits both caps. `open_message` lowers the limits by the measured size of the envelope around the page (header, markers, title line on page 1, counters), so the answer as a whole is within 40 000 characters and 48 000 bytes. `![` × 20 000 (about 180 000 characters once neutralised) ends on the marker on both of its pages and its inside passes the CommonMark oracle; 27 800 CJK characters are cut by the byte cap while staying under the character cap. Mutation check: returning the uncapped body fails both tests.
- Envelope: the name sentence « Nom choisi par l'expéditeur, non vérifié : « … ». » sits after the verified e-mail and only when `safeDisplayName` returns a value. The nonce is drawn by an injectable generator (default 16 random bytes, base64url) and re-drawn until `text.split(nonce).length === 3` over the whole text, so a clash in the title, the body or the header is discarded; 16 failed draws throw `envelope_nonce_collision` (unreachable with the real generator). A body that forges a closing marker with another nonce stays inside the real markers; the sanitiser also escapes the third `<` of such a marker.
- Reassembly proof: for a 120 000-code-point message (5 pages) the test recomputes each slice independently from the canonical text, checks it is at most 30 000 characters and ends on a blank line, and checks that the inside of every page equals the sanitised slice and that the five insides joined back equal the concatenation of the sanitised slices.
- `tools/list` now names `list_inbox` (read-only, not destructive, closed world) and its description states that it returns no title or text.

## Task Commits

1. **Task 1:** `dbc690f` (test, RED: list tests, shared phase-4 helpers, surface list) then `fa7efda` (feat, GREEN: name filter, page count, list tool, strings, registration, `markTainted` accepting a null source)
2. **Task 2:** `aafba6e` (test, RED: paging, caps, uniform answers, envelope) then `c306e41` (feat, GREEN: paginate, reader, envelope)

The measured `plan_head_before..HEAD` range also holds `531fb26` (01-07 production deploy docs, another agent), which is why `commits:` is 5 for 4 plan commits.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Out-of-range text used a plural rule instead of « page(s) »**
- **Found during:** Task 2 (writing the out-of-range test from the UI-SPEC text)
- **Issue:** 04-01 wrote `pageOutOfRangeText` as « … compte 5 pages. » / « 1 page. »; the UI-SPEC row and this plan's behaviour list say « ce message compte {N} page(s). »
- **Fix:** the function returns `{N} page(s)` as specified; nothing else pinned the old wording
- **Files modified:** apps/server/src/read/model-text.ts
- **Commit:** c306e41

**2. [Rule 3 - Blocking] `markTainted` required a source sender**
- **Found during:** Task 1 (the plan says the flipped `LIST_INBOX_TAINTS` calls `markTainted` « with no source sender »)
- **Issue:** the 04-01 signature took a `string`, although the column is nullable
- **Fix:** the parameter is `string | null`; a null source keeps the previous one (`coalesce`), a sender id still overwrites as before
- **Files modified:** apps/server/src/core/policy/egress.ts
- **Commit:** fa7efda

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking). **Impact:** none on scope.

### Choices inside the plan's freedom

- The plan's header test lists « ( ) » among forbidden Markdown characters, but the UI-SPEC's fixed header and counters lines contain parentheses (« (adresse vérifiée par le service) », « image(s) »). The test forbids `#`, `*`, `[`, `]`, the backtick, `](` and `![`, which is the UI-SPEC's own list (convention 6).
- `list_inbox` uses `LIMIT 50` with `COUNT(*) OVER ()` instead of `LIMIT 51` plus a second count: one statement, same visible result.
- The plan mentions passing a truncation flag to `buildEnvelope`. The marker is already the last line of the body returned by `capPage`, so the flag would carry nothing the text does not already say; `capPage` still returns it for tests and for later logging (04-04).
- `list_inbox` has its own fixed failure text (« Liste impossible pour le moment : … ») for a thrown error; the UI-SPEC does not list one, and it never carries the error.
- The awaiting sentence is conditioned on the listed rows, not on the whole inbox.

## Known Stubs

None. The 04-01 stubs (confirmation page identity rows, « Envois en attente » rubrique) are unchanged and tracked in `.planning/WINDOWS.md`.

## Authentication Gates

None.

## Threat Flags

None. No new route, table or trust boundary. T-04-13 (list exposes no sender text beyond the filtered name, allow-list patterns), T-04-14 (slice before sanitise, caps after, marker, amplification and dense-text tests), T-04-15 (one uniform answer, part checked after ownership, no write on out-of-range or not-accepted) and T-04-16 (nonce twice, regenerated, forged marker test) are mitigated as registered. T-04-17 (weak injection through a validated name) is accepted as registered: at most 40 code points, label alphabet, fewer than 4 words, labelled as chosen and not verified.

## Residual risks carried forward

- Real Claude surfaces may still treat a 40 000-character answer differently from the local caps (research A5); measured by 04-11.
- The truncation counters (« Neutralisé à la lecture ») count what the sanitiser neutralised in the whole slice, including the part cut off by the cap.
- The brief size cap of phase 3 (20 000 characters of body) keeps tool-sent messages on one page; multi-page reading is reachable today only through seeded or future larger messages, which is why the tests seed directly.

## Next Phase Readiness

Ready for 04-04. Open points for later plans: the log seam (route templates, `sendOutcome`) still has no entry for `list_inbox`, `open_message` pages or truncation (04-04); the per-grant call rate of decision O2 is not applied to the two read tools yet (04-08).

## Self-Check: PASSED

- Files found: display-name.ts, paginate.ts, list-inbox.ts, phase4.ts, list-inbox.test.ts, open-message.test.ts, envelope.test.ts, plus the five modified files.
- Commits found in HEAD: dbc690f, fa7efda, aafba6e, c306e41.
- Acceptance criteria: `export function safeDisplayName` 1, `"list_inbox"` in the tool 1, `LIST_INBOX_TAINTS = false` 1, `registerListInboxTool` in server.ts 2, `vault/vault` in list-inbox.ts 0, `PAGE_MAX_BYTES` in paginate.ts 2, `slicePage` in open-message.ts 2, `safeDisplayName` in model-text.ts 5; `structuredContent` and `outputSchema` in the two read tools 0.
- `pnpm -r run test` (815 passed), `pnpm -r run typecheck` and `pnpm exec biome check .` all green.
