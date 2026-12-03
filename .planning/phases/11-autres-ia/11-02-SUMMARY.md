---
phase: 11-autres-ia
plan: 02
subsystem: oauth-consent
tags: [oauth, consent-page, cimd, dcr, chatgpt, le-chat, default-scope, assistant-kind, vitest, typescript]

requires:
  - phase: 11-autres-ia
    provides: assistantOf / assistantName, optional assistant on the grant schemas, the closed log enum (11-01)
provides:
  - "authorize.tsx: requestedScopes (mcp:tools default when nothing grantable is requested), assistantOf at render and at approval, heading and scope line by assistant kind, D171 failure bodies, removal line « Assistants connectés »"
  - "grantMetadataFor(details, assistant?) and a grant whose props always carry the kind (metadata carries it for every kind but claude)"
  - "apps/server/test/helpers/phase11.ts: CHATGPT_CALLBACK, CHATGPT_CALLBACK_ID_URI, CHATGPT_CIMD_ID, LECHAT_CALLBACK, OTHER_CALLBACK, LOCAL_CALLBACK, chatgptCimdSpy(vi), registerConfidentialClient, tokenWithBasic, startAuthorizeRaw, approveAsBrowser, grantMetadataOf, grantBehind, accountWithAssistant(prefix, kind)"
  - "apps/server/test/oauth-multi-client.test.ts: OAuth conformance of ChatGPT (CIMD and DCR) and Le Chat (confidential DCR), 29 tests"
affects: [11-03, 11-04, 11-05, 11-06, 11-07]

requirements-completed: []

actuals:
  tokens: 13900
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Default scope shown before it is granted: the page lists mcp:tools and posts it as a hidden field, the approval then hands the library an explicit scope"
    - "Claude byte-identity proven against a literal captured from 58b2066, never a snapshot regenerated after the change (W7)"
    - "Metadata of a Claude grant is left exactly as 58b2066 wrote it; an absent metadata kind reads as Claude"

key-files:
  created:
    - apps/server/test/helpers/phase11.ts
    - apps/server/test/oauth-multi-client.test.ts
  modified:
    - apps/server/src/authorize.tsx
    - apps/server/src/auth/account.ts
    - apps/server/test/authorize-consent.test.ts
    - apps/server/test/phase11-interfaces.test.ts
    - apps/server/test/assistant.test.ts

key-decisions:
  - "A request naming nothing grantable (no scope, empty scope, or only unknown names) gets mcp:tools, listed on the page and posted back; offline_access is never defaulted and « offline_access » alone keeps today's intersection (pinned, not fixed)"
  - "/mcp keeps serving existing empty-scope tokens (orchestrator decision): no enforcement change, so no existing connection is cut"
  - "The grant props always carry the kind; the grant metadata carries it for chatgpt, lechat, other and local but NOT for claude, because tracer.flow.test.ts (must stay byte-identical) pins the metadata keys to v, client, domain, surface. An absent metadata kind reads as Claude (today's words and surface lines), so nothing is lost; 11-04 must read absent as claude"
  - "The removal-line label « Assistants connectés » changes here for every kind (W8, plan Task 2); the nav and the connected page are renamed by 11-04, no deploy happens between waves"

patterns-established:
  - "Heading, scope line and failure copy are chosen from the verified redirect host only; a declared client name (« ChatGPT » on another host) never decides"

coverage:
  - id: D1
    description: "ChatGPT-shaped CIMD client completes authorization code + PKCE S256 on both URIs of its document with iss, refresh rotation and deny; ChatGPT public DCR and Le Chat confidential DCR (HTTP Basic, wrong secret refused with invalid_client) complete too"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-multi-client.test.ts#ChatGPT-shaped CIMD client, #ChatGPT-shaped public DCR client, #Le Chat-shaped confidential DCR client"
        status: pass
    human_judgment: false
  - id: D2
    description: "A scope-less request lists and grants mcp:tools (token scope mcp:tools, ping succeeds); a request naming scopes keeps today's intersection; a foreign resource is refused"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-multi-client.test.ts#a request that names nothing grantable gets mcp:tools, #the resource is bound to the /mcp URL"
        status: pass
    human_judgment: false
  - id: D3
    description: "The consent page names ChatGPT, Le Chat or a generic assistant from the redirect host (D170), the failure pages follow D171, and the Claude page is byte-identical to 58b2066 apart from the removal label"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-multi-client.test.ts#the consent page names the assistant being linked (D170)"
        status: pass
      - kind: unit
        ref: "apps/server/test/authorize-consent.test.ts#the consent page of a Claude client is the page of 58b2066"
        status: pass
    human_judgment: false
  - id: D4
    description: "The assistant kind is stored at approval: read back through the library's grant listing (metadata) and unwrapToken (props) for claude, chatgpt, lechat, other and local"
    requirement: MULTI-02
    verification:
      - kind: integration
        ref: "apps/server/test/oauth-multi-client.test.ts#the assistant kind is stored at consent (G1, G3)"
        status: pass
    human_judgment: false
  - id: D5
    description: "The real redirect URIs of ChatGPT and Le Chat are the placeholders of the tests; the server holds no allow-list, so the real ones are owner checks"
    verification:
      - kind: other
        ref: ".planning/phases/11-autres-ia/11-CONTEXT.md G29 (owner check, real accounts)"
        status: unknown
    human_judgment: true
    rationale: "Only a real ChatGPT or Le Chat connection shows the exact callback and the scope parameter they send"

duration: 21min
completed: 2026-12-03
plan_head_before: 8766e95c38c6072f3d650657d6f701438ea90c02
plan_head_after: 07478cbf462378500b817c3cca65cda320f4b109
status: complete
---

# Phase 11 Plan 02: Multi-client OAuth consent Summary

**ChatGPT (CIMD and DCR) and Le Chat (confidential DCR) now connect in-process with per-user OAuth exactly as the research describes: a scope-less request gets an honest, visible mcp:tools, the grant stores the assistant kind, and the consent page says what is being linked, while the Claude page and conformance suite stay byte-identical.**

## Performance

- **Duration:** about 21 min (first commit 05:15Z, last 05:26Z plus verification)
- **Tasks:** 2, each RED then GREEN (4 task commits)
- **Files:** 7 (2 created, 5 modified); production change confined to `src/authorize.tsx` and `src/auth/account.ts`

## Accomplishments

- `oauth-multi-client.test.ts` (29 tests): ChatGPT CIMD (consent naming `chatgpt.com`, code + state + `iss` on the stable callback, token exchange, ping, refresh rotation with `invalid_grant` on replay, the callback-id URI, deny with `access_denied` + `state` + `iss`), ChatGPT public DCR, Le Chat confidential DCR (secret returned at registration, HTTP Basic code and refresh, wrong secret 401 `invalid_client`), scope-less and resource cases, stored kind for the five kinds plus the CIMD grant.
- `requestedScopes(details)`: the grantable scopes asked for, else `["mcp:tools"]`; used for the hidden inputs and the lines. Observed and pinned: an empty scope, no scope parameter and `openid profile` all default; `offline_access` alone stays `offline_access` alone.
- Consent copy by kind (D170): `Relier ChatGPT à votre compte`, `Relier Le Chat à votre compte`, `Relier un assistant à votre compte`, Claude and loopback unchanged; scope line names Claude, ChatGPT, Le Chat or « cet assistant »; removal line `« Assistants connectés »`; failure pages (D171) name « votre assistant (Claude, ChatGPT ou Le Chat) ».
- Claude byte-identity (W7): `CLAUDE_CONSENT_PAGE_58B2066` in `authorize-consent.test.ts`, the full document captured from the `58b2066` page code (its `ConsentPage` differed only by the default-scope helper, which the fixed inputs do not reach) and compared after swapping the new removal label back; never regenerated from the code under test.
- Spoof cases (T-11-01, T-11-06): a declared name « ChatGPT » on `assistant.example` gets the generic heading and keeps « nom déclaré par l'application, non vérifié »; a declared « Claude » on `chatgpt.com` gets the ChatGPT heading; the account-changed page keeps the assistant heading.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Plan conflict] Claude grant metadata does not carry the kind**
- **Found during:** Task 1 GREEN
- **Issue:** the plan wants `metadata.assistant` on every grant and `tracer.flow.test.ts` byte-identical and green; that test fails on any metadata key outside `v, client, domain, surface` (« keeps every personal datum out of OAUTH_KV »).
- **Fix:** the props always carry the kind; the metadata carries it for chatgpt, lechat, other and local and omits it for claude (an absent kind reads as Claude, the same words and surface lines). The Claude grant metadata is therefore byte-identical to `58b2066` (T-11-09). `oauth-multi-client.test.ts` asserts `undefined` for claude and the kind for the others; `grantMetadataFor(details, assistant?)` itself is generic.
- **Consequence for 11-04:** the connected-assistants page must read an absent metadata kind as `claude` (and the `local` surface line still comes from `surface`).
- **Files modified:** `apps/server/src/authorize.tsx`
- **Commit:** `a2041d9`

**2. [Rule 1 - Plan assumption] « listConnectedClaudes returns metadata.assistant »**
- **Issue:** `ConnectedClaude` has no `assistant` field (11-04 adds it); the plan's test sentence reads it through that function.
- **Fix:** the tests read the library's own `listUserGrants` (metadata) and `unwrapToken` (decrypted props) through `helpers/phase11.ts`; no test-only decryptor was written.
- **Commit:** `a04b896`

### Plan notes

- I1 respected: the h1 cases exist only in Task 2's RED (`fed4e3c`); Task 1's RED asserts the publisher row, token, ping, scope and stored kind only.
- The Claude byte-identity test and the D171 edits of `authorize-consent.test.ts` belong to Task 2's RED. The identity test failed there on the renamed removal label only and is green after GREEN.
- W8: the removal label change stays in this plan (plan Task 2); 11-04 renames the nav item and the page. Between the two plans the consent page says « Assistants connectés » while the nav still says « Claudes connectés » (no deploy in between).
- Existing tests edited (deliberate): `phase11-interfaces.test.ts` (scope-less pin, comments « changed by 11-02 (G4) »: page lists `mcp:tools`, token scope `mcp:tools`, ping 200), `authorize-consent.test.ts` (D171 bodies, an added full-body assertion for the unverifiable page), `assistant.test.ts` (one-argument `grantMetadataFor` keeps the old shape, with the kind it adds exactly that key). The grep of `Retournez dans Claude`, `Claudes connectés`, `Relier un Claude`, `scopeLine`, `intersectScopes`, `grantMetadataFor` in `apps/server/test` found no other file to change (`connections`, `nav-installer`, `inbox`, `envois-pages` assert « Claudes connectés » for the nav and the page, not the consent line; `tracer.flow.test.ts` asserts `Relier un Claude à votre compte`, still true).

## TDD record

- **RED Task 1 (`a04b896`):** 9 `not ok` of 20, all assertions on the planned behaviour (scope-less lines and token scope, stored kind for the five kinds and the CIMD grant); the 11 others describe behaviour the library already provides and are green by design (conformance of the new clients).
- **GREEN Task 1 (`a2041d9`):** default scope, kind at approval, `grantMetadataFor` parameter, log field.
- **RED Task 2 (`fed4e3c`):** 9 `not ok` in `oauth-multi-client.test.ts` (headings, lines, spoof cases), 3 D171 failure bodies and the Claude identity test (removal label) in `authorize-consent.test.ts`.
- **GREEN Task 2 (`07478cb`):** `HEADINGS` by kind, `scopeLine(scope, productName, kind)`, removal and failure copy.

## Task Commits

1. Task 1 RED: `a04b896` (test) multi-client OAuth conformance
2. Task 1 GREEN: `a2041d9` (feat) default scope and assistant kind at consent
3. Task 2 RED: `fed4e3c` (test) consent wording by assistant
4. Task 2 GREEN: `07478cb` (feat) the consent page names the assistant being linked

## Verification

- Targeted: `oauth-multi-client`, `authorize-consent`, `tracer.flow`, `oauth-conformance`, `log-guard`, `next-url`, `connections`, `phase11-interfaces`, `assistant`: all green.
- Full: `pnpm -r run test` 159 files, 4150 vitest tests and 92 `node --test` tests passed; `pnpm -r run typecheck` clean; `pnpm exec biome check .` exit 0 (4 pre-existing infos).
- Acceptance: `grep -c "Relier un Claude à votre compte"` 1, `"Relier ChatGPT à votre compte"` 1, `"Retournez dans Claude"` 0 in `authorize.tsx`; `git diff --quiet 58b2066` on `oauth-conformance.test.ts`, `tracer.flow.test.ts`, `helpers/oauth-flow.ts`, `src/oauth.ts`, `wrangler.jsonc` and both tool goldens exits 0.
- Production safety: nothing deployed, no remote command, `wrangler.jsonc` untouched, no redirect URI added to any configuration.

## Known Stubs

None.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: scope-enforcement | apps/server/src/oauth.ts (pre-existing, unchanged) | `/mcp` still serves a token whose scope is empty (written before this plan, or by a forged consent post carrying no scope field). New grants of a real consent page always carry `mcp:tools`; no enforcement was added by decision of the orchestrator so that no existing connection is cut |

Mitigations of the plan's register: T-11-05 (default scope listed on the page before approval, only when nothing grantable was asked, `offline_access` never defaulted: tested), T-11-06 and T-11-01 (heading from the redirect host, declared name still marked unverified: spoof tests), T-11-07 (PKCE, `iss`, resource binding proven by the new file), T-11-08 (`log-guard` green, secrets never logged), T-11-09 (Claude conformance, tracer and Claude page byte-identical).

## User Setup Required

None. Owner checks stay pending in 11-CONTEXT G29: the real ChatGPT and Le Chat callbacks and the scope parameter they send.

## Next Phase Readiness

- 11-03 reads `props.assistant` from `/mcp` (always stored for new grants; absent = legacy = Claude words) and still has to replace the 8 inline unknown-account literals.
- 11-04 reads the kind from `metadata.assistant`, treating absent as `claude`, and renames the nav item and the page (the consent removal line already says « Assistants connectés »).
- Requirements MULTI-01 and MULTI-02 are not marked complete: other plans of the phase declare them and have no SUMMARY yet.

---
*Phase: 11-autres-ia*
*Completed: 2026-12-03*

## Self-Check: PASSED
