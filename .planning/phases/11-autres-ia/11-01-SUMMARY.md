---
phase: 11-autres-ia
plan: 01
subsystem: oauth-assistant-kind
tags: [assistant-kind, wave-0, oauth, grant-schemas, log-seam, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: closed log seam pattern, Wave-0 interface test pattern, the 13-tool surface and its goldens
provides:
  - "apps/server/src/oauth/assistant.ts: ASSISTANT_KINDS, AssistantKind, AssistantWordsKind, AssistantWords, assistantOf, assistantName, assistantWords"
  - "AccountPropsSchema and GrantMetadataSchema: optional assistant (z.enum(ASSISTANT_KINDS)), every pre-phase grant still parses"
  - "apps/server/test/phase11-interfaces.test.ts: typed Wave-0 proof of the ten seams phase 11 builds on"
  - "log seam: closed assistant field (claude, chatgpt, lechat, local, other, legacy) and the route templates /assistants, /assistants/chatgpt, /assistants/le-chat"
affects: [11-02, 11-03, 11-04, 11-05, 11-06, 11-07]

requirements-completed: []

actuals:
  tokens: 7700
  tasks: 2
  commits: 3

tech-stack:
  added: []
  patterns:
    - "The assistant kind is a label derived once from the verified redirect host (exact match, dot-suffix for mistral.ai); the client name and id never reach the rule"
    - "Absent kind = a grant written before phase 11, read as legacy (today's Claude words and surface lines)"
    - "Log seam first: later plans log through the closed enum and never edit log.ts"

key-files:
  created:
    - apps/server/src/oauth/assistant.ts
    - apps/server/test/assistant.test.ts
    - apps/server/test/phase11-interfaces.test.ts
  modified:
    - apps/server/src/auth/account.ts
    - apps/server/src/log.ts
    - apps/server/test/log.test.ts
    - .planning/WINDOWS.md

key-decisions:
  - "assistantOf lets loopback decide first, then exact claude.ai or claude.com, exact chatgpt.com, exact mistral.ai or a host ending with .mistral.ai, else other (W4: claude.com recognised, www.claude.com and claude.com.evil.example are other)"
  - "assistantName gives local the name Claude (Claude Code is the supported local client); other has no name (null)"
  - "AccountPropsSchema and GrantMetadataSchema refuse the value legacy: it is a reading of an absent field, never a stored value; only the log enum carries legacy"
  - "The RED commit carries a stub of src/oauth/assistant.ts so that the tests fail on their assertions and not on a missing module (tdd.md: a load failure is not RED)"

patterns-established:
  - "Wave-0 interface test of a phase documents seams without pinning what a later plan adds, except one deliberate « before » pin (the scope-less grant) that the plan that changes it must edit"

coverage:
  - id: D1
    description: "Every G30 seam is proven by a typed running test against 58b2066, with the names recorded once in the reconciliation table"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/phase11-interfaces.test.ts (10 tests)"
        status: pass
      - kind: other
        ref: "git diff --quiet 58b2066 -- apps/server/src (after Task 1)"
        status: pass
    human_judgment: false
  - id: D2
    description: "assistantOf names an assistant from the redirect host only, with a look-alike table; assistantName and assistantWords per kind"
    requirement: MULTI-02
    verification:
      - kind: unit
        ref: "apps/server/test/assistant.test.ts#assistantOf, #assistantName, #assistantWords (36 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Both grant schemas accept an optional assistant of the G1 enum, refuse any other value and key, and accept every object written before this phase"
    requirement: MULTI-02
    verification:
      - kind: unit
        ref: "apps/server/test/assistant.test.ts#the grant schemas carry the kind and keep every grant written before phase 11"
        status: pass
    human_judgment: false
  - id: D4
    description: "The log seam accepts the assistant enum and the three route templates; a host, URL, client name or unknown value prints only log_rejected"
    requirement: MULTI-02
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent phase-11 seam (plan 11-01) and the SAMPLE_PATHS loops"
        status: pass
    human_judgment: false
  - id: D5
    description: "The real callback host of Claude's hosted surfaces is claude.ai or claude.com"
    requirement: MULTI-02
    verification:
      - kind: other
        ref: ".planning/WINDOWS.md row 106 (owner check, real account)"
        status: pending
    human_judgment: true
    rationale: "Only a real claude.ai connection shows the host Anthropic uses today; the rule falls back to other (neutral words, no permission) if neither"

duration: 12min
completed: 2026-12-03
plan_head_before: 614eacaf106b78c12f2825d7aa1ce8da2f9e302b
plan_head_after: ca599a6244fefedd83be88aa406d451ebc6ea966
status: complete
---

# Phase 11 Plan 01: Assistant kind, schema fields, log seam and Wave-0 proof Summary

**One rule names an assistant (claude, chatgpt, lechat, local, other) from the verified redirect host only, the two grant schemas carry it as an optional label without breaking a single existing grant, the log can say which family without saying who, and ten typed tests prove every seam the phase builds on.**

## Performance

- **Duration:** about 12 min of wall time (first commit 05:05Z, last about 05:10Z)
- **Tasks:** 2 (Task 2 in RED then GREEN)
- **Files:** 7 (3 created, 4 modified including WINDOWS.md); production change confined to `src/oauth/assistant.ts`, `src/auth/account.ts` and `src/log.ts`

## Accomplishments

- `phase11-interfaces.test.ts` (10 tests, green against the unmodified production code at `58b2066`): AS metadata (RFC 9207 flag, CIMD, DCR, S256 only, both scopes); a DCR client with a `chatgpt.com` redirect gets a consent page naming the host and its approval redirects there with `code`, `state` and `iss` = the issuer; the scope-less pin (see finding below); `grantMetadataFor` shapes and both strict schemas; `readTaint` keyed by account (a read through one grant taints a send from the other grant of the same account); `/mcp` without `Origin` passes and a foreign one is 403; `UNKNOWN_ACCOUNT_TEXT`; the `NAV_ITEMS` label; the `/installer/*` static handler; the 13 tool names.
- `assistantOf` / `assistantName` / `assistantWords` in `src/oauth/assistant.ts`, with a 25-row look-alike table (claude.ai.evil.example, claude.com.evil.example, www.claude.com, notclaude.ai, evilchatgpt.com, www.chatgpt.com, mistral.ai.example, evil-mistral.ai, evilmistral.ai, empty host, Teams, Gemini) and a test that the declared client name is not an input of the rule (`@ts-expect-error`).
- `assistant: z.enum(ASSISTANT_KINDS).optional()` in `AccountPropsSchema` and `GrantMetadataSchema`; `grantMetadataFor` unchanged (11-02 adds the kind at the call site).
- Log seam: `assistant` enum (with `legacy`) and the three route templates (static, so `/assistants/other`, `/assistants/`, `/assistants/chatgpt/x`, `/assistants/lechat` stay in `other`).

## Finding: today's status of a scope-less grant (not the one the plan expected)

The plan expected a token without a grantable scope to be refused at `/mcp` (403). Observed at `58b2066`: a request with an empty `scope` renders the consent page (200, no hidden `scope` field), its approval redirects with a code, the token exchange succeeds with `"scope": ""`, and **`/mcp` serves it in full** (`ping` answers 200 with `pong: true`). The library's resource-server check does not refuse an empty scope. Consequences for the next plans:

- G4 (11-02) still holds as a decision (the approval grants `["mcp:tools"]` explicitly, so the scope the token carries is honest and Le Chat's unknown scope behaviour cannot yield an unlabelled grant), but its stated reason « a grant without `mcp:tools` would be useless (403) » is wrong. 11-02 must edit the pin of `phase11-interfaces.test.ts` (token scope `"mcp:tools"` after the change, the ping still 200) and should decide whether a request with an empty scope plus an explicit refusal of unknown scopes is also needed. Pre-existing behaviour, not introduced here; flagged under Threat Flags.

## Interface reconciliation

Proven at `58b2066` by `phase11-interfaces.test.ts` (one `it` per row). Differences from 11-CONTEXT.md and the plan are in the last column; every later plan uses these names.

| Seam | Exact name and signature (as proven) | Difference from CONTEXT / plan |
|------|--------------------------------------|--------------------------------|
| AS metadata | `GET /.well-known/oauth-authorization-server`: `authorization_response_iss_parameter_supported` true, `client_id_metadata_document_supported` true, `registration_endpoint` `${BASE}/register`, `code_challenge_methods_supported` `["S256"]`, `scopes_supported` has `mcp:tools` and `offline_access`; `issuer` = `BASE` | none |
| Consent description | `ConsentDescription { clientId, clientName, clientDomain?, clientUri?, logoUri?, redirectUri, redirectHost, redirectIsLoopback, scope: string[] }` (type exported by `@cloudflare/workers-oauth-provider`); the consent page prints `redirectHost` in the « L'accès sera envoyé à » row | none |
| DCR + approval | `registerClient([uri], name)` (status 201); approving a `chatgpt.com` client redirects to the exact URI with `code`, `state`, `iss` = `BASE` | none |
| Scope-less request | `startAuthorize({ ..., scope: "" })` renders the page (200, no `name="scope"` field); posting without `scope` approves; token `scope` is `""`; `/mcp` `ping` is **200** | **differs: the plan expected 403** (see Finding) |
| Grant metadata | `grantMetadataFor(details): { v: 1, client, domain?, surface: "hosted" \| "local" }`; `GrantMetadataSchema` and `AccountPropsSchema` are `z.strictObject` (an extra key is refused) | none |
| Taint | `readTaint(db, userId, now): Promise<{ tainted, sourceSenderId, cause }>` keyed by account; an `open_message` through grant 2 of an account makes `tainted` true and holds `send_message` through grant 1 (`structured.status` `"pending"`) | none |
| Hold | `holdSend` exported by `core/policy/egress.ts` (signature proven in `phase10-interfaces.test.ts`) | none |
| `/mcp` meta and Origin | `mcpApiHandler.fetch`; `RequestMeta { era, clientCaps }` today; `Origin` absent: 200, `Origin: https://evil.example`: 403 | none |
| Unknown-account text | `UNKNOWN_ACCOUNT_TEXT = "Compte inconnu : reconnectez ce Claude."` in `read/model-text.ts` | **differs from G7's call-site list:** the constant is used only by `open_message`, `list_inbox`, `set_reminders`, `list_sent` (4 tools); `ping`, `whoami`, `find_contacts`, `send_message`, `reply_to_message`, `share_skill`, `send_brief_version`, `send_to_list` (8 tools) **inline the same literal** (`share-skill.ts:107`, `send-brief-version.ts:235`, `ping.ts:45`, `send-to-list.ts:130`, `reply-to-message.ts:202`, `send-message.ts:742`, `find-contacts.ts:62`, `whoami.ts:41`). 11-03 must replace the 8 literals too |
| Nav | `NAV_ITEMS` item `{ key: "appareils", href: "/appareils", label: "Claudes connectés", when: "signedIn" }` in `ui/page.tsx` | none |
| Installer static route | `app.get("/installer/*", serveStatic)`; `staticAssets.fetch("/installer/does-not-exist.png")` is 404 `Not found`; the app then falls through to its own 404 | none (no page may be put under `/installer/*`) |
| Tool surface | `tools/list` through `/mcp` returns the 13 `CONNECTOR_TOOL_NAMES` plus the two spike tools (`SPIKE_TOOLS` of `helpers/golden.ts`) in the test environment; the test filters the spike tools like the golden does | **differs: the raw list has 15 names in tests** (`SPIKE_TOOLS` is on), the golden excludes them |

## Existing tests edited (deliberate, additive)

| File | Change |
|------|--------|
| `apps/server/test/log.test.ts` | `SAMPLE_PATHS` gains `/assistants`, `/assistants/chatgpt`, `/assistants/le-chat` (the loops over `ROUTE_TEMPLATES` and over `SAMPLE_PATHS` need one each; lesson 09-01); new describe « logEvent phase-11 seam (plan 11-01) » |

The grep of `ROUTE_TEMPLATES`, `authorize_decision`, `mcp_request`, `AccountPropsSchema` and `GrantMetadataSchema` in `apps/server/test` (before the RED commit) found only containment checks (`toContain`), the canaries' `ROUTE_TEMPLATES` membership and the phase-2 / tracer schema checks that use the pre-phase shape and an e-mail key (still refused): nothing else enumerates the new values; the whole suite stayed green without any further edit. `oauth-conformance.test.ts`, `authorize-consent.test.ts`, `connections.test.ts` and both tool-surface goldens are byte-identical to `58b2066`.

## TDD record

- **RED (Task 2):** `assistant.test.ts` and the phase-11 cases of `log.test.ts`; run with `vitest --reporter=tap-flat`: 22 `not ok` (18 in `assistant.test.ts`, 4 in `log.test.ts` including the pre-existing « phase-3 routes > collapses every token, ticket and id into its template », which loops over `SAMPLE_PATHS` and failed on `/assistants` mapping to `other`), 192 `ok`. **Semantic assessment:** every failure is an assertion on the planned behaviour (a `not ok` for `assistantOf` returning the stub's `other`, for the words being empty, for the schemas refusing `assistant`, for the unmapped routes and the `log_rejected` line); no zero-test file, no import or fixture fault, because the commit carries a RED stub of `src/oauth/assistant.ts`. The machine classifier `gsd_run check tdd-red-evidence` was not run: the plan is `type: execute` (the `tdd="true"` tasks are not a `type: tdd` plan, so no plan-level gate record is required).
- **RED (Task 1):** none by design: the Wave-0 tests prove existing behaviour and are green against the unmodified code (`git diff --quiet 58b2066 -- apps/server/src` after Task 1: yes).
- **GREEN:** `assistant.ts` (real rule), the two schema fields, the log enum and templates.
- **REFACTOR:** none.

## Task Commits

1. **Task 1: Wave 0, prove the seams phase 11 builds on** - `6a41b12` (test)
2. **Task 2 RED: assistant kind and log seam** - `7de2f12` (test)
3. **Task 2 GREEN: assistant kind from verified facts; phase-11 log seam** - `ca599a6` (feat)

**Plan metadata:** the `docs(11-01)` commit that follows this file.

## Files Created/Modified

- `apps/server/src/oauth/assistant.ts` - the kind, its name and its words (header: « a label, never a permission »)
- `apps/server/src/auth/account.ts` - optional `assistant` on both schemas
- `apps/server/src/log.ts` - phase-11 header paragraph, `assistant` enum, three static route templates
- `apps/server/test/phase11-interfaces.test.ts`, `assistant.test.ts`, `log.test.ts` - the tests above
- `.planning/WINDOWS.md` - row 106 (owner check of Claude's real callback host, W4)

## Decisions Made

See `key-decisions` in the frontmatter. The one later plans must know: the stored kind never says `legacy` (an absent field does, and only the log enum names it).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] RED stub of `src/oauth/assistant.ts` in the RED commit**
- **Found during:** Task 2 RED
- **Issue:** `assistant.test.ts` imports a module that does not exist; a missing module is a load failure, not a valid RED (tdd.md, #3770), and would hide whether the assertions are right.
- **Fix:** committed a stub exporting the planned API with wrong behaviour; the GREEN commit replaces it.
- **Files modified:** `apps/server/src/oauth/assistant.ts`
- **Commit:** `7de2f12`

**2. [Rule 1 - Plan assumption] Scope-less grant is served, not refused**
- **Found during:** Task 1
- **Issue:** the plan expected 403 for a token without a grantable scope; observed 200 (see Finding).
- **Fix:** the test pins the observed behaviour and records it; no production change (out of this plan, and pre-existing).
- **Files modified:** `apps/server/test/phase11-interfaces.test.ts`
- **Commit:** `6a41b12`

**3. [Rule 1 - Plan assumption] Spike tools in the tool list**
- **Found during:** Task 1
- **Issue:** the test environment lists 15 tools (the two spike tools) while the plan said exactly 13.
- **Fix:** the test filters `SPIKE_TOOLS` like the golden helper does.
- **Commit:** `6a41b12`

W4 (claude.com recognised, table test, WINDOWS owner-check row) is part of the dispatch block and implemented as written; it is not a deviation.

## Issues Encountered

None beyond the three items above.

## Verification

- `pnpm --filter @relay/server exec vitest run test/assistant.test.ts test/log.test.ts test/phase11-interfaces.test.ts test/oauth-conformance.test.ts test/authorize-consent.test.ts test/connections.test.ts`: 6 files, 283 tests passed.
- Full suite (`pnpm -r run test`): 158 files, 4119 vitest tests passed and 92 `node --test` tests passed; `pnpm -r run typecheck` clean; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance greps: `export function assistantOf` 1; `grep -rn "oauth/assistant" apps/server/src/core apps/server/src/mcp/register.ts` prints nothing; `"/assistants/le-chat"` in `log.ts` 2; `git diff --quiet 58b2066 -- apps/server/test/oauth-conformance.test.ts apps/server/test/tool-surface.golden.json apps/server/test/tool-surface.invitations.golden.json apps/server/wrangler.jsonc` exits 0; `git diff --quiet 58b2066 -- apps/server/src` exits 0 after Task 1.
- Production safety: nothing deployed, no remote command, `wrangler.jsonc` untouched.

## Known Stubs

None (the RED stub was replaced by the GREEN commit).

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: scope-enforcement | apps/server/src/oauth.ts (pre-existing) | A token issued with an empty scope is served in full at `/mcp` (observed, pinned by `phase11-interfaces.test.ts`). Not introduced by this plan; 11-02 changes the default grant to `mcp:tools` and should decide whether an empty-scope token must be refused |

Mitigations of the plan's threat register: T-11-01 (name never decides; look-alike table, `@ts-expect-error` test), T-11-02 (grep acceptance empty; 11-06 adds the test), T-11-03 (both pre-phase shapes parse, tested), T-11-04 (closed enum; `log_rejected` for a host, URL, name, `gemini`, empty string) are in place.

## User Setup Required

None. Owner check pending (WINDOWS.md row 106): the real callback host of Claude's hosted surfaces (`claude.ai` or `claude.com`).

## Next Phase Readiness

- 11-02 consumes `assistantOf`, `ASSISTANT_KINDS`, the schema fields and the `authorize_decision` `assistant` enum; it must edit the scope-less pin of `phase11-interfaces.test.ts` and may rely on `grantMetadataFor` being unchanged.
- 11-03 consumes `assistantWords` and the `RequestMeta` shape pinned here (`era`, `clientCaps`); it must also replace the 8 inline copies of the unknown-account literal, not only the constant.
- 11-04 consumes the `NAV_ITEMS` item and the `/installer/*` constraint; 11-05 the three route templates and the rule that no page lives under `/installer/*`.
- Requirements MULTI-01 and MULTI-02 are not marked complete: six other plans of the phase declare them and have no SUMMARY yet.

---
*Phase: 11-autres-ia*
*Completed: 2026-12-03*

## Self-Check: PASSED
