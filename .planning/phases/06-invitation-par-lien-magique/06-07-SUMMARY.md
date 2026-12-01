---
phase: 06-invitation-par-lien-magique
plan: 07
subsystem: invitations-tool-surface
tags: [mcp-tool, send_message, to_email, d1-batch, insert-select-caps, inert-rows, golden-surface, model-text-gate, account-oracle]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 flag, limits, reconciliation; 06-02 link and code derivation, address HMAC, share builders; 06-03 createInvitation tracer and the address branch; 06-06 invitation_report rows
  - phase: 04-lecture-dans-claude-sans-danger
    provides: registerRelayTool, readTaint, bucket helpers, assertServerAuthoredText and its "must never appear" rules
  - phase: 03-envoi-de-brief-entre-contacts
    provides: resolveContacts (exact e-mail tier), phase-3 send path
provides:
  - send_message to_email, description sentence and widened output schema (status invitation) only while invitations are open; flag-off surface byte-identical to phase 5
  - Every invitation result of the UI-SPEC model-facing table (created, replay, pending-other, accepted-awaiting, caps, service limit, invalid and own address, flag off) with INVITATION_RESULT_ERRORS
  - Caps decided inside the creation INSERT (suspension, global breaker, open, rolling 24 h, young account) and inert rows for suppressed or over-invited addresses
  - admitInvitationSend / releaseInvitationSend (phase-4 hour and day slots for one invitation)
  - Account-existence oracle closed (UI-SPEC D76, carry-over a) and the provisional output schema replaced (carry-over b)
  - Model-facing text gate for invitation results (URL forms, hint amendment, distinct-URL bound)
affects: [06-08, 06-09, 06-10, 06-11, 06-12]

actuals:
  tokens: 22900
  tasks: 3
  commits: 7
plan_head_before: e61ca5a257997cf974742a54e2d8831397fee308
plan_head_after: c1e26dcb7b1cb6ad52d86d4f5b4044bcf10af408

tech-stack:
  added: []
  patterns:
    - "Every cap is a condition of one INSERT ... SELECT; one CASE column decides inert and nulls the sealed bytes; a single read after a refused insert picks the refusal code in a fixed order"
    - "Flag-dependent tool surface: input schema, description and output schema chosen at server build from invitationsOpen(env); two golden snapshots"
    - "Address step never looks at whether an account exists: no lookup, so shape, counters and side effects cannot differ"
    - "Gate options instead of gate edits: the invitation URL forms and the masked hint are opt-in for invitation results only"

key-files:
  created:
    - apps/server/test/invite-create.test.ts
    - apps/server/test/invite-caps.test.ts
    - apps/server/test/tool-surface.invitations.golden.json
  modified:
    - apps/server/src/read/invite-text.ts
    - apps/server/src/mcp/tools/send-message.ts
    - apps/server/src/core/invite/create.ts
    - apps/server/src/core/policy/limits.ts
    - apps/server/test/tool-surface.test.ts
    - apps/server/test/model-text.test.ts
    - apps/server/test/helpers/compromised-model.ts
    - apps/server/test/helpers/phase6.ts
    - apps/server/test/helpers/in-process.ts
    - apps/server/test/send-tracer.test.ts
    - apps/server/test/block-oracle.test.ts
    - apps/server/test/contact-end.test.ts
    - apps/server/test/contacts-confirm.test.ts
    - apps/server/test/recv03-guard.test.ts
    - apps/server/scripts/smoke.ts

key-decisions:
  - "The address step of send_message never reads whether an account exists for the address: an existing non-contact, a removed ex-contact, a person the sender blocked and a person who blocked the sender are answered, counted and logged exactly like an unknown address (UI-SPEC D76, T-06-32)"
  - "Order of checks in the address step: flag, address rule, own address, claimed-and-unexpired invitation (tainted or not), taint gate, then send unit, creation and caps; a send unit is taken only when no open row of the pair exists and is given back unless the outcome is created"
  - "Caps live inside the INSERT of the creation batch; when the insert changes no row one read decides the code in the order service (suspension or breaker), open, rolling day or young with the next possible time computed from the invitation whose leaving the window brings the count under the cap"
  - "The per-invitee cap counts the non-inert rows of other senders created within 24 hours; inert rows carry NULL ciphertext, wrap and wrap_ref and count like any invitation for the sender's caps and ledger"
  - "The flag-on output schema makes the receipt fields optional and adds status invitation with an invitation object { outcome created|exists|accepted_awaiting, indice, sizeChars, expiresAt, link?, backupCode? }; a replay reports outcome created, the accepted outcome carries no link and no code"
  - "An invitation takes only the phase-4 hour and day slots (no recipient or fan-out slot: there is no recipient account)"

patterns-established:
  - "Test with a fake Date through callInProcess (no OAuth token to refresh) and a base clock 20 days ahead so seeded rows never meet another test's hour"
  - "Compare two tool answers for the same case with addressShape(text, address): hint, token, code and ISO dates replaced by markers"

requirements-completed: [INV-01, INV-04]

coverage:
  - id: D1
    description: "send_message with to_email (or an address in to) answers every invitation case with the contract text in the D75 order: created seven lines with hint and ISO date, byte-identical replay, pending-other as isError with the existing link and code, accepted-awaiting without link or code tainted or not, invalid and own address, flag-off text"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-create.test.ts#creates an invitation with the seven lines of the contract, the hint and an ISO date"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-create.test.ts#answers the same call again with identical text and structured content, whatever the idempotency key"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-create.test.ts#refuses another brief while the first is pending, with the existing link and code and nothing written"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-create.test.ts#answers « accepted by the invitee » without link or code, tainted or not"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-create.test.ts#refuses an invalid address and the user's own address with their codes and writes nothing"
        status: pass
    human_judgment: false
  - id: D2
    description: "Account-existence oracle closed: an existing non-contact, an ex-contact, a blocked person and a blocker get the same text, structured shape, row, ledger line, send units, mails and notices as an unknown address; the address of an active contact takes the phase-3 path"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/invite-create.test.ts#answers an existing account that is no contact, an ex-contact, a blocked person and a blocker exactly like an unknown address"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-create.test.ts#takes the phase-3 path for the address of an active contact, with no invitation row"
        status: pass
      - kind: integration
        ref: "apps/server/test/block-oracle.test.ts#writes nothing and moves only the per-grant call bucket by one, to a deleted, a blocked and from a blocked person"
        status: pass
    human_judgment: false
  - id: D3
    description: "Production tool surface unchanged while invitations are closed (phase-5 golden untouched), invitations golden differs by exactly the sentence, to_email and the widened output schema, and the closed flag text carries no limit wording"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/tool-surface.test.ts#lists the phase-5 surface with invitations closed and the invitations golden with them open"
        status: pass
      - kind: integration
        ref: "git diff --exit-code -- apps/server/test/tool-surface.golden.json"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-create.test.ts#answers the flag-off text for any address while invitations are closed, and writes nothing"
        status: pass
    human_judgment: false
  - id: D4
    description: "INV-04: the rolling 10 per 24 h, the young-account 3, the 25 open, the per-invitee, the global breaker and the report suspension caps are decided inside the INSERT; fifteen concurrent creations never exceed the cap; a replay, a refusal or a cap costs no send unit and no ledger line"
    requirement: INV-04
    verification:
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#allows ten invitations in a rolling 24 hours, refuses the eleventh with the next possible time, and allows one again then"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#refuses the fourth invitation of an account younger than 24 hours"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#refuses the 26th open invitation, and never counts an invitation that ran out of time"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#never creates more than the cap when fifteen calls run together"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#takes the send units of ten calls only when fifteen tool calls run together"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#takes one send unit and one ledger line per created invitation, and nothing for a replay"
        status: pass
    human_judgment: false
  - id: D5
    description: "A suppressed or over-invited address returns the created shape with an inert row (no ciphertext), counted like any invitation, whose link leads to the neutral page and whose code and sign-in request do nothing; the suspension and the breaker answer byte-identically"
    requirement: INV-04
    verification:
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#answers a suppressed address with the created shape, an inert row and a link that leads nowhere"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#makes the third sender's invitation inert once two others invited the address within 24 hours, and ignores an older one"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#answers the service limit identically for the global breaker and for a suspended account"
        status: pass
      - kind: integration
        ref: "apps/server/test/invite-caps.test.ts#aligns a pending row of the pair that ran out of time to expired and creates a new invitation"
        status: pass
    human_judgment: false
  - id: D6
    description: "Every invitation result is server-authored: URL forms bounded, at most two distinct URLs in created and pending-other and one elsewhere, no typed address, no report, opt-out, block or share-URL vocabulary, isError flags equal the table"
    requirement: INV-01
    verification:
      - kind: integration
        ref: "apps/server/test/model-text.test.ts#passes the phase-4 rules for every builder fed hostile names and hints"
        status: pass
      - kind: integration
        ref: "apps/server/test/model-text.test.ts#accepts the three invitation pages and still refuses every other path, query and host"
        status: pass
      - kind: integration
        ref: "apps/server/test/model-text.test.ts#carries the isError flag of the table through the real endpoint"
        status: pass
      - kind: integration
        ref: "apps/server/test/model-text.test.ts#uses « pas encore ouvertes » only in the flag text and « limite » never in it"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 07: send_message invitations, caps and the closed account oracle Summary

**`send_message` answers every invitation case with the contract text in the D75 order, treats an existing non-contact account exactly like an unknown address, and enforces the daily, young-account, open, per-invitee, breaker and suspension caps inside the creation INSERT, so fifteen concurrent calls never create more than ten invitations.**

## Performance

- **Duration:** about 25 min
- **Completed:** 2026-12-01T21:30Z
- **Tasks:** 3 (each RED then GREEN)
- **Files:** 18 changed (3 created, 15 modified), 7 commits

## Accomplishments

- **Account-existence oracle closed (carry-over a).** The address step no longer reads the `user` table for the typed address (`hasAccount` is gone). A test sends the same brief to an unknown address, an existing non-contact, a removed ex-contact, a person the sender blocked and a person who blocked the sender, and compares the text (hint, token, code and dates replaced by markers), the structured shape and the deltas of invitations, ledger lines, send units, mails and notices: all equal. The same holds in the tainted pairs of `block-oracle` and `contact-end`.
- **Provisional schema replaced (carry-over b).** The flag-on output schema adds `status: invitation` and an `invitation { outcome, indice, sizeChars, expiresAt, link?, backupCode? }` object; the receipt fields are optional in that variant only. `tool-surface.golden.json` is untouched (`git diff --exit-code` is clean); `tool-surface.invitations.golden.json` differs from it by exactly three items (description sentence, `to_email` with `maxLength 254`, widened output schema).
- **Every result text of the UI-SPEC table** in `src/read/invite-text.ts` with `INVITATION_RESULT_ERRORS`; the address step follows D75: flag, address rule, own address, claimed invitation (tainted or not), taint gate, then caps and creation.
- **Caps inside one INSERT ... SELECT** (`src/core/invite/create.ts`): suspension (3 reports in 30 days), global breaker (200 in the last hour), 25 open, rolling 24 h (10, or 3 for an account younger than 24 h). One CASE column makes the row inert (suppressed address, or two other senders within 24 h) and NULLs ciphertext, wrap and wrap_ref. A refused insert triggers one read that returns the code in the order service, open, day or young, with the next possible time computed from the invitation whose leaving the window brings the count under the cap.
- **Send units:** an invitation takes the phase-4 hour and day slots (`admitInvitationSend`), only when no open row of the pair exists, and gives them back for every outcome except `created`.
- **Model-text gate** extended for invitation results (opt-in `invitation` and `maxDistinctUrls` options) and exercised over every builder with hostile names and hints.

## Task Commits

1. **Task 1: results, to_email, golden surfaces** - `b73c808` (test, RED), `c7bcecd` (feat, GREEN)
2. **Task 2: caps, inert rows, service limit** - `70078cf` (test, RED), `82007b5` (feat, GREEN)
3. **Task 3: model-text gate** - `13d459e` (test, RED), `cad05ab` (fix, GREEN)
4. **Local smoke** - `c1e26dc` (fix, found by `smoke-local.sh`)

**Plan metadata:** recorded by the `docs(06-07)` commit that adds this file.

## Decisions Made

See `key-decisions`. The two worth restating: the address step never asks whether an account exists, and the cap refusal reason is read only after the insert changed no row.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Account-existence oracle (mandatory carry-over a)**
- **Found during:** Task 1 (read of `addressStep`)
- **Issue:** `addressStep` answered the phase-3 refusal for an existing account and an invitation for an unknown address, so an authenticated sender could tell them apart.
- **Fix:** `hasAccount` removed; every non-contact address goes to the invitation path. Tests that relied on the old distinction now send by name (`send-tracer`, `contacts-confirm`) or compare an ex-contact's address with a stranger's (`block-oracle`, `contact-end`); `smoke.ts` refuses the blocked contact by name.
- **Files modified:** `src/mcp/tools/send-message.ts`, `test/send-tracer.test.ts`, `test/contacts-confirm.test.ts`, `test/block-oracle.test.ts`, `test/contact-end.test.ts`, `scripts/smoke.ts`
- **Commits:** `c7bcecd`, `c1e26dc`

**2. [Rule 1 - Bug] The created text trusted its caller for the sender's name**
- **Found during:** Task 3 (builder fed a name with Markdown, a link and invisible characters)
- **Issue:** `invitationCreatedText` put `senderName` into the proposed text as given; only the tool applied `safeLabel`.
- **Fix:** the builder applies `safeLabel` itself (idempotent for the tool's value).
- **Files modified:** `src/read/invite-text.ts`
- **Commit:** `cad05ab`

**3. [Rule 3 - Blocker] No recorded send-admission helper fits an address**
- **Found during:** Task 2
- **Issue:** `admitSend` needs a recipient user id for its recipient and fan-out slots; an invitation has none.
- **Fix:** `admitInvitationSend` / `releaseInvitationSend` in `limits.ts` (hour and day slots only, same buckets and same `limite_envois_*` texts).
- **Files modified:** `src/core/policy/limits.ts`, `src/mcp/tools/send-message.ts`
- **Commit:** `82007b5`

**4. [Rule 3 - Blocker] Existing suites that read the tool's surface or one stimulus**
- **Found during:** full suite after Task 1
- **Issue:** `recv03-guard` sweeps every string argument (`to_email` joined the list); the production list over HTTP now carries the flag-on surface, so `tool-surface.test.ts` could no longer compare it to the phase-5 golden.
- **Fix:** `recv03-guard` expects `to_email`; `tool-surface.test.ts` builds the flag-off list in-process (`listToolsInProcess`, new in `in-process.ts`) for the phase-5 golden and compares the HTTP list to the invitations golden.
- **Commit:** `c7bcecd`

### Differences of form, not behaviour

- **Contact shortcut without a pre-resolved recipient.** `resolveContacts` already matches an exact e-mail (tier 2), so `prepareSend` is called with the typed address when `to_email` is given and no extra input was added. A one-sided active pair (not produced by `endContact`) is refused by the phase-3 pair guard at commit.
- **A 255-character `to_email` never reaches the handler:** the schema's `maxLength 254` (pinned by the golden) refuses it as a validation error with no write; `adresse_invalide` still covers non-ASCII, malformed and own addresses, and `isAcceptableAddress` keeps its 254 bound for an address typed in `to`.
- **The hour cap reaches first in a burst.** The phase-4 hour slot (10) equals the 24 h invitation cap (10), so eleven invitations asked within one hour answer `limite_envois_heure` (kept, as the plan says phase-4 refusals keep their texts); `limite_invitations_jour` appears when they are spread over hours, and the INSERT-level cap is the backstop that the core-level `Promise.all` test proves.
- **The per-invitee count ignores inert rows**, so a third and a fourth sender both get an inert row.
- `invitationExistsWithheldText` is exported for plan 06-09 and not yet called; the tainted branch still answers the 06-03 withheld text, as the plan states.

---

**Total deviations:** 4 auto-fixed (1 Rule 2, 1 Rule 1, 2 Rule 3). **Impact on plan:** none on the contract; both mandatory carry-overs are done and tested.

## Issues Encountered

- A test file that only writes to `console.log` shows nothing in this runner: the golden was generated by a throwaway test that threw its JSON as an error message, deleted before the commit.
- `smoke-local.sh` caught the one place outside vitest that sent to an ex-contact's address (`smoke.ts`, block step).

## Known Stubs

None added. Remaining by design: a tainted sender still gets `INVITATION_WITHHELD_TEXT` for every address (06-09 turns it into the held send and the « already exists » result), and WINDOWS entry 23 (links to pages of later plans) is unchanged. WINDOWS entry 24 (the 06-03 interim of this branch) is marked fixed.

## Threat Flags

None beyond the plan's register. T-06-31 (all caps inside one INSERT, Promise.all tests at core and tool level), T-06-32 (inert rows with the created shape, service limit identical for suspension and breaker, existing accounts and strangers identical), T-06-33 (typed address never echoed: gate and endpoint tests), T-06-34 (URL allow-list and distinct-URL bound), T-06-35 (phase-5 golden unchanged) and T-06-SC-07 (nothing installed) are covered by tests.

## User Setup Required

None. Nothing was deployed, no remote Cloudflare or Resend command was run, and `apps/server/wrangler.jsonc` is untouched (`INVITATIONS_ENABLED "false"`, empty legal values).

## Next Phase Readiness

- 06-08 (sender surfaces) can show the facts the tool returns; the `invitation` object carries `indice`, `sizeChars`, `expiresAt`.
- 06-09 replaces the tainted branch: `invitationExistsWithheldText`, the `exists_withheld` and `held` log outcomes and the `invitation_existante_masquee` code are ready, and the gate accepts `/contacts` and `/confirmer/<32 hex>` with the one-URL bound.
- The young-account cap (3 in the first 24 hours) applies to accounts created through the test helpers: a suite that needs volume uses `ageAccount` or `seedInvitation`.

---
*Phase: 06-invitation-par-lien-magique*
*Completed: 2026-12-01*

## Self-Check: PASSED

- Files exist: `apps/server/test/invite-create.test.ts`, `apps/server/test/invite-caps.test.ts`, `apps/server/test/tool-surface.invitations.golden.json`, `apps/server/src/read/invite-text.ts`, `apps/server/src/core/invite/create.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `b73c808`, `c7bcecd`, `70078cf`, `82007b5`, `13d459e`, `cad05ab`, `c1e26dc`; `git rev-list --count e61ca5a..HEAD` measured 7 before this file.
- Acceptance greps: `to_email` in `send-message.ts` 5 and in the invitations golden 1, `adresse_utilisateur` in `invite-text.ts` 2, `invitationsOpen(` in `send-message.ts` 3, `perInviteeOtherSendersPer24h` in `create.ts` 1, `invitation_report` 2, `invitation_suppression` 1, `invitation` in `compromised-model.ts` and `invite-text` in `model-text.test.ts` at least 1.
- Verification: `pnpm -r run test` green (2151 vitest, 43 node tests), `pnpm -r run typecheck` and `pnpm exec biome check .` clean, `git diff --exit-code -- apps/server/test/tool-surface.golden.json` clean, `smoke-local.sh` printed `SMOKE OK` and `SMOKE PUBLIC OK`.
