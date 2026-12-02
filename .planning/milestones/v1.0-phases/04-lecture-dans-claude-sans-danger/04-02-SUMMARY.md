---
phase: 04-lecture-dans-claude-sans-danger
plan: 02
subsystem: read-sanitiser
tags: [sanitiser, prompt-injection, markdown, invisible-unicode, commonmark-oracle, fuzz, open_message, envelope]

requires:
  - phase: 04-lecture-dans-claude-sans-danger
    provides: open_message tracer and envelope (04-01), model-text.ts, read-tracer test, phase-3 helpers
provides:
  - "src/read/sanitize.ts: SANITIZER_VERSION, Report, stripInvisible, neutralise, sanitizeForModel (pure, bounded regexes, no parser, no import)"
  - "test/helpers/live-constructs.ts: liveConstructs and assertNoLiveConstructs over an independent CommonMark parser (test-only)"
  - "Generated-input proof: 30 000 seeded grammar-fuzz inputs and 5 000 boundary-split inputs judged by the oracle, 22+ hand cases, positive controls"
  - "scripts/bench-sanitize.ts: Node CPU benchmark over 17 pathological 40 000-character inputs (BENCH OK, limit 300 ms)"
  - "open_message passes the title and the page body through the sanitiser; the envelope ends with the counters line (images, links, invisible characters, version v1)"
affects: [04-03, 04-04, 04-05, 04-06, 04-07, 04-08, 04-09, 04-10, 04-11, 04-12]

actuals:
  tokens: 7800
  tasks: 2
  commits: 6
plan_head_before: aee3897a4347cff53191b5b52faf735a2a4f1e1d
plan_head_after: f7944ef999ddba4b867d342e0c4c7a1272f30390
commits: 6

tech-stack:
  added:
    - "mdast-util-from-markdown 2.1.0 (devDependency, exact pin, test oracle only; transitive micromark packages, 34 added to the lockfile)"
  patterns:
    - "The sanitiser is bounded regular expressions only and has no import: the parser never ships in the Worker (grep gate: no src file imports it)"
    - "Every slice is sanitised alone and must stay inert once joined with its neighbours: a text ending in a closing bracket gets a trailing space, a text ending in a less-than sign has it escaped, and the glue forms are broken unconditionally"
    - "Placeholders use U+27E6/27E7 and keep the colon of a defanged scheme, so no bracket or parenthesis in a replacement can rebuild a construct"
    - "Timing tests run in Node (scripts/), not in vitest: Date.now does not advance during CPU work inside workerd"

key-files:
  created:
    - apps/server/src/read/sanitize.ts
    - apps/server/test/helpers/live-constructs.ts
    - apps/server/test/sanitize.test.ts
    - apps/server/test/sanitize-fuzz.test.ts
    - apps/server/scripts/bench-sanitize.ts
  modified:
    - apps/server/package.json
    - pnpm-lock.yaml
    - apps/server/src/mcp/tools/open-message.ts
    - apps/server/src/read/model-text.ts

key-decisions:
  - "Three rules go beyond research Code Example 1 so that the boundary fuzz (assumption A6) holds: the glue ]: becomes ] : unconditionally (the prototype only did it after a matched bracket pair), a text that ends with a closing bracket gets one trailing space, and a less-than sign at the very end of a text is escaped like one before a letter"
  - "An image with an empty alt text prints no alt and no dash: the placeholder is the image-removed words and the defanged URL only"
  - "buildEnvelope takes the summed Report and the sanitiser version and writes the counters line itself, right after the closing marker; the html count and the hidden-tag flag are not shown (UI-SPEC)"
  - "The title and the body are sanitised separately and their reports summed, so the counters count each construct once"

requirements-completed: [RECV-05]

coverage:
  - id: D1
    description: "Invisible Unicode is removed from the text Claude reads (default-ignorable, Cf, Cc except newline and tab, Co, Cs, Cn), emoji joiner and selector kept inside emoji sequences, hidden tag text reported and never decoded"
    requirement: RECV-05
    verification:
      - kind: unit
        ref: "apps/server/test/sanitize.test.ts#removes tag characters, reports hidden text and never decodes it"
        status: pass
      - kind: unit
        ref: "apps/server/test/sanitize.test.ts#keeps the emoji sequences byte for byte"
        status: pass
      - kind: unit
        ref: "apps/server/test/sanitize.test.ts#removes bidi, zero-width, byte-order and annotation characters and counts them"
        status: pass
    human_judgment: false
  - id: D2
    description: "Markdown images, links, reference definitions, autolinks and HTML-like tags are neutralised and web URLs defanged; an independent CommonMark parser finds no image, link, reference, definition or html node over hand cases, 30 000 grammar-fuzz inputs and 5 000 boundary-split inputs"
    requirement: RECV-05
    verification:
      - kind: unit
        ref: "apps/server/test/sanitize.test.ts#images"
        status: pass
      - kind: unit
        ref: "apps/server/test/sanitize.test.ts#links, definitions, autolinks"
        status: pass
      - kind: unit
        ref: "apps/server/test/sanitize-fuzz.test.ts#30000 seeded inputs leave no live construct"
        status: pass
      - kind: unit
        ref: "apps/server/test/sanitize-fuzz.test.ts#5000 inputs split at a random code point, each half alone, stay inert once joined"
        status: pass
      - kind: unit
        ref: "apps/server/test/sanitize-fuzz.test.ts#oracle positive controls"
        status: pass
    human_judgment: false
  - id: D3
    description: "No parser runs in the request path and a 40 000-character adversarial input costs at most 300 ms without a throw"
    requirement: RECV-05
    verification:
      - kind: command
        ref: "node apps/server/scripts/bench-sanitize.ts (BENCH OK worst 80.5 ms)"
        status: pass
      - kind: command
        ref: "grep -rln mdast-util-from-markdown apps/server/src returns nothing"
        status: pass
    human_judgment: false
  - id: D4
    description: "open_message sanitises the title and the page and the envelope ends with the counters line; the stored text, the web page and the download keep the sender's original with the same SHA-256"
    requirement: RECV-05
    verification:
      - kind: integration
        ref: "apps/server/test/sanitize.test.ts#neutralises the image, the link, the hidden text and the tag, and says how much"
        status: pass
      - kind: integration
        ref: "apps/server/test/sanitize.test.ts#neutralises a Markdown image in the title on the Titre line, counted once"
        status: pass
      - kind: integration
        ref: "apps/server/test/read-tracer.test.ts"
        status: pass
    human_judgment: false
  - id: D5
    description: "How the real Claude surfaces render the placeholders and whether any of them still loads or follows something the CommonMark oracle cannot see"
    requirement: RECV-05
    verification: []
    human_judgment: true
    rationale: "claude.ai, Desktop, mobile and Claude Code renderers differ from CommonMark (research Pitfall 4, residual risk R3); this is measured by the 04-11 live protocol and the 04-12 human check, not by a local test"
---

# Phase 4 Plan 02: Linear-time sanitiser for the text Claude reads Summary

**Everything Claude reads through `open_message` now passes a parser-free sanitiser (bounded regexes, no import) that strips invisible Unicode and turns images, links, definitions, autolinks and HTML-like tags into inert placeholders with defanged URLs, proven by an independent CommonMark oracle over hand cases, 30 000 grammar-fuzz inputs and 5 000 boundary-split inputs, at a worst case of 80.5 ms on 40 000 characters, with the envelope reporting what was neutralised.**

## Package check (before install)

`npm view mdast-util-from-markdown@2.1.0 license repository.url scripts time --json`, run before `pnpm add`:

| Field | Observed | Research audit | Match |
|-------|----------|----------------|-------|
| license | MIT | MIT | yes |
| repository.url | git+https://github.com/syntax-tree/mdast-util-from-markdown.git | github.com/syntax-tree/mdast-util-from-markdown | yes |
| scripts | test, build, format, test-api, test-api-dev, test-api-prod, test-coverage; **no preinstall, install or postinstall** | no install script | yes |
| 2.1.0 published | 2026-10-03T13:54:10.858Z (about 2 months old, far above 24 h) | 2026-10-03 | yes |

No red flag, so no stop. Installed with `pnpm --filter @relay/server add --save-exact -D mdast-util-from-markdown@2.1.0`: exact pin in `devDependencies`, 34 packages added to the lockfile (micromark family), `minimumReleaseAge` untouched and no exclusion added, `pnpm install --frozen-lockfile` clean.

## Benchmark (Node 22.23.5, type stripping, 5 runs each, worst run)

| Input (40 000 characters) | Worst ms |
|---------------------------|---------:|
| prose | 4.0 |
| markdown-heavy | 3.5 |
| brackets | 4.0 |
| `[a](` repeated | 80.5 |
| `![` repeated | 30.0 |
| `![a` repeated | 21.3 |
| `> ` repeated | 3.6 |
| `[` repeated | 35.2 |
| `](` repeated | 4.4 |
| `<a` repeated | 4.6 |
| `<` repeated | 2.2 |
| tag characters | 2.8 |
| zero-width characters | 3.6 |
| mixed emoji | 5.7 |
| `]:` lines | 4.0 |
| backslashes | 3.3 |
| autolinks | 3.4 |

`BENCH OK worst 80.5 ms` (second run 78.1 ms), limit 300 ms, no throw, no stack overflow on `> ` repeated. The research prototype measured 75 ms on the same worst input.

## Performance

- **Duration:** about 11 min
- **Started:** about 2026-12-01T08:27Z
- **Completed:** 2026-12-01T08:38Z
- **Tasks:** 2 (both as RED then GREEN)
- **Files:** 9 (5 created, 4 modified), plus the lockfile

## Accomplishments

- `src/read/sanitize.ts`: research Code Example 1 as the base, erasable TypeScript, no import. Invisible union stripped and counted; emoji joiner and selector kept only in the places an emoji needs them; tag characters reported as hidden text and dropped, never decoded.
- Independent judge: `test/helpers/live-constructs.ts` parses with `fromMarkdown`, walks every node (image, imageReference, link, linkReference, definition, html) and also checks the invisible union with its own emoji rule. Positive controls prove it flags each class on raw text, and a control proves the generator yields constructs in more than half of the raw inputs, so 30 000 passing outputs mean something.
- Fuzz: 30 000 seeded inputs (mulberry32, seed printed with the index on failure) and 5 000 boundary-split inputs (each half sanitised alone, the concatenation judged). All pass.
- Mutation evidence that the boundary rules are needed: removing the trailing-bracket rule fails the boundary fuzz at index 1746 (a link rebuilt across the cut), and narrowing the less-than rule to exclude end of text fails it at index 880 (`texte<` + `!-->`, an HTML comment rebuilt). Both were restored.
- `open_message`: the title and the page body are sanitised after the hash check and after the slice, reports summed, and `buildEnvelope` writes `Neutralisé à la lecture : {i} image(s), {l} lien(s), {c} caractère(s) invisible(s). Version de l'assainissement : v1.` right after the closing marker. The nonce still occurs exactly twice; the original download keeps the receipt's SHA-256 and the web page still shows the sender's text.
- Suite: 743 tests before, 775 after (+32); typecheck and `biome check .` clean.

## Task Commits

1. **Task 1:** `e864e24` (test, RED: oracle, hand cases, fuzz, pinned devDependency) then `58bebf1` (feat, GREEN: sanitiser and benchmark)
2. **Task 2:** `b17c87a` (test, RED: three integration cases failing for the right reason) then `f7944ef` (feat, GREEN: wiring and counters line)

The `plan_head_before..HEAD` range also holds two commits by other agents that landed while this plan ran (`c367ef2` phase-6 plan fixes, `5558847` 01-07 R2 deferral), which is why the measured `commits:` is 6 for 4 plan commits.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Boundary-safe glue rules beyond the research prototype**
- **Found during:** Task 1 (design of the boundary fuzz, research assumption A6)
- **Issue:** Code Example 1 breaks `]:` only after a matched `[label]`, leaves a final `]` or `<` as is, and so a slice ending in `[a]` followed by a slice starting with `(url)` or `: url`, or a slice ending in `<` followed by `svg onload=x>`, rebuilds a live link, definition or HTML tag once the slices meet
- **Fix:** `]:` becomes `] :` unconditionally (the plan's own glue rule), a text that ends with `]` gets a trailing space, and `<` at the very end of a text is escaped as `&lt;`
- **Files modified:** apps/server/src/read/sanitize.ts
- **Verification:** boundary fuzz passes with the rules; the two mutations above fail it without them
- **Commit:** 58bebf1

**2. [Rule 1 - Bug, cosmetic] Empty alt text printed a dangling dash**
- **Found during:** Task 1 (placeholder review)
- **Issue:** the prototype printed `⟦image retirée :  — url⟧` for `![](url)`
- **Fix:** no alt and no dash when the alt text is empty
- **Files modified:** apps/server/src/read/sanitize.ts
- **Commit:** 58bebf1

**Total deviations:** 2 auto-fixed (1 missing correctness, 1 cosmetic). **Impact:** none on scope. These two were designed before the first fuzz run rather than discovered by a failing fuzz case; the first full run of the fuzz passed, and the mutation runs show the added rules are load-bearing. No oracle was weakened.

## Known Stubs

None. `open_message` still reads a single page and cites no paging marker: that is the declared scope of 04-03, not a stub of this plan. The 04-01 stubs (confirmation page identity rows, « Envois en attente » rubrique) are unchanged and tracked in `.planning/WINDOWS.md`.

## Authentication Gates

None.

## Threat Flags

None. No new route, table or trust boundary. T-04-SC (package metadata re-check, exact pin, devDependency only), T-04-09 (images, links, definitions, autolinks defanged, oracle over generated inputs), T-04-10 (invisible union stripped, hidden tag text reported and never decoded), T-04-11 (bounded regexes, benchmark gate, grep gate) and T-04-12 (`<` before a letter, `/`, `!`, `?`, `|` or end of text escaped) are mitigated as registered.

## Residual risks carried forward

- Full-width `！［a］（url）` stays inert text by design (research R3): the oracle and every renderer treat it as text, a model that re-emits it as ASCII is an instruction-following failure measured by the live protocol (04-11).
- `List<string>` reads as `List&lt;string>` to Claude; the human reads the original on the web.
- Bare `https://` URLs stay plain text (clickable at worst, never auto-loaded).
- The tag-character range U+E0000-E007F is stripped even where flag emoji use it (England, Scotland, Wales degrade to a black flag): research assumption A7, cosmetic.
- Slicing and the amplification cap (`![` x 20 000 expands to 180 000 characters) are 04-03's: the sanitiser here is linear but its output can be larger than its input.

## Next Phase Readiness

Ready for 04-03 (paging): sanitise after slicing as already done here for the single page, cap the sanitised page, and keep the counters line after the closing marker and before the `Suite :` line (the builder already orders them that way).

## Self-Check: PASSED

- Files found: sanitize.ts, live-constructs.ts, sanitize.test.ts, sanitize-fuzz.test.ts, bench-sanitize.ts, open-message.ts, model-text.ts.
- Commits found in HEAD: e864e24, 58bebf1, b17c87a, f7944ef.
- Acceptance criteria: pin count 1, parser import count in `src` 0, `SANITIZER_VERSION` in sanitize.ts 1, `fromMarkdown` in the helper 2, `sanitizeForModel` in open-message.ts 3, `Neutralisé à la lecture` in model-text.ts 1.
- `pnpm install --frozen-lockfile`, `pnpm -r run test` (775 passed), `pnpm -r run typecheck`, `pnpm exec biome check .` and `node apps/server/scripts/bench-sanitize.ts` all green.
