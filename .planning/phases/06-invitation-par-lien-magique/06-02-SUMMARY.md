---
phase: 06-invitation-par-lien-magique
plan: 02
subsystem: invitations-pure-seams
tags: [crypto, hmac, crockford, share-links, log-seam, next-allow-list, wave-0]

requires:
  - phase: 06-invitation-par-lien-magique
    provides: 06-01 reconciliation table, INVITATION_SECRET binding, flag and limits, migration 0013
  - phase: 03-envoi-de-brief-entre-contacts
    provides: message id formula family, MESSAGE_ID_PATTERN, log seam, next allow-list
provides:
  - src/core/invite/crypto.ts (inviteKeys, deriveLink, sha256Hex, normalizeEmail, isAcceptableAddress, addressHmac, maskEmail, normalizeCode, formatCode, newInvitationId, invitationMessageId, three patterns)
  - src/core/invite/share.ts (shareText, waLink, mailtoLink, mailSubject)
  - Seven phase-6 route templates, four phase-6 log events and their closed fields in src/log.ts
  - next allow-list for /i/<40 hex>, /premiers-pas/<32 hex>, /partager/<32 hex>
affects: [06-03, 06-04, 06-05, 06-06, 06-07, 06-08, 06-09, 06-10, 06-11, 06-12]

actuals:
  tokens: 8650
  tasks: 2
  commits: 4
plan_head_before: b1b452e6813b012a5bcf56c47fbaf54eaa6fa7d8
plan_head_after: 8b27eeca5f5d9fd73d1e299744266638efe3149e

tech-stack:
  added: []
  patterns:
    - "Derived, never stored: token and code are recomputed from the invitation id and epoch; only their SHA-256 is meant for the database"
    - "One sub-key per purpose (link-key, pii-key) from a single INVITATION_SECRET; HMAC and digest only, the Vault keeps the monopoly of encrypt and decrypt"
    - "Anchored allow-list extension: each new destination or log template carries its exact identifier length and alphabet"

key-files:
  created:
    - apps/server/src/core/invite/crypto.ts
    - apps/server/src/core/invite/share.ts
    - apps/server/test/invite-crypto.test.ts
  modified:
    - apps/server/src/log.ts
    - apps/server/src/auth/next-url.ts
    - apps/server/test/log.test.ts
    - apps/server/test/next-url.test.ts
    - apps/server/test/phase5-interfaces.test.ts

key-decisions:
  - "The phase-3 message id helper is private to send-message.ts, so invitationMessageId reproduces the formula (relay/msg/v1| + sender + |invite: + invitation id, first 22 base64url of the SHA-256) and a test recomputes it independently; send-message.ts was not touched"
  - "shareText takes one argument object { senderName, productName, hint, link } (the plan action's form, not the positional form of its behaviour list); a blank sender name selects the nameless variant"
  - "The log action words of /i/:token/:action are limited to code, accepter, refuser and signaler; any other word under /i/<token>/ stays in 'other'"
  - "phase5-interfaces.test.ts no longer pins the absence of /i/:token (the pin said 06-02 adds it); it now asserts its presence"

patterns-established:
  - "Phase-6 identifiers: link token /^[0-9a-f]{40}$/, invitation id /^[0-9a-f]{32}$/, normalised code /^[0-9A-HJKMNP-TV-Z]{12}$/; the log matcher and the next allow-list repeat the same shapes"
  - "Backup code input is normalised once (upper case, separators removed, I and L read as 1, O as 0) and U or any other character is refused"

requirements-completed: [INV-01, INV-02]

coverage:
  - id: D1
    description: "Link token (40 hex) and backup code (12 Crockford characters, 60 unbiased bits) are derived reproducibly per invitation id and epoch from separate labels; address HMAC, hint, code normalisation and the invitation message id are pure functions"
    requirement: INV-01
    verification:
      - kind: unit
        ref: "apps/server/test/invite-crypto.test.ts#deriveLink"
        status: pass
      - kind: unit
        ref: "apps/server/test/invite-crypto.test.ts#addressHmac"
        status: pass
      - kind: unit
        ref: "apps/server/test/invite-crypto.test.ts#invitationMessageId"
        status: pass
    human_judgment: false
  - id: D2
    description: "The wa.me and mailto builders produce links whose decoded text is exactly the fixed share template; the mailto has no recipient; the nameless variant exists"
    requirement: INV-01
    verification:
      - kind: unit
        ref: "apps/server/test/invite-crypto.test.ts#share builders"
        status: pass
    human_judgment: true
    rationale: "The French wording is the UI-SPEC template verbatim and is pinned by tests; whether the text reads well in a real WhatsApp or mail application is judged at the phase's end-of-phase phone check"
  - id: D3
    description: "The log seam knows every phase-6 route as a template and the four phase-6 events with enum or integer fields only; a token, an id or an address never reaches a log line"
    requirement: INV-02
    verification:
      - kind: unit
        ref: "apps/server/test/log.test.ts#phase-6 routes"
        status: pass
      - kind: unit
        ref: "apps/server/test/log.test.ts#logEvent phase-6 events"
        status: pass
    human_judgment: false
  - id: D4
    description: "The next allow-list accepts exactly /i/<40 hex>, /premiers-pas/<32 hex> and /partager/<32 hex> in addition to the earlier destinations, and nothing that only resembles them"
    requirement: INV-02
    verification:
      - kind: unit
        ref: "apps/server/test/next-url.test.ts#safeNext refuses what only looks like a phase-6 destination"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-12-01
status: complete
---

# Phase 6 Plan 02: Pure seams of the invitation Summary

**Link token (40 hex) and backup code (12 Crockford, unbiased) derived from the invitation id and epoch under HMAC-SHA-256 sub-keys, address reduced to a keyed HMAC and a « p***@domaine » hint, message id in the phase-3 family, wa.me and mailto builders over the fixed template, plus the phase-6 log templates and events and the `next` allow-list for `/i`, `/premiers-pas` and `/partager`.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-01T19:07:00Z
- **Completed:** 2026-12-01T19:15:00Z
- **Tasks:** 2
- **Files modified:** 8 (3 created, 5 modified)

## Accomplishments

- `crypto.ts`: `inviteKeys(secret)` returns two 32-byte sub-keys (labels `link-key`, `pii-key`; an empty secret throws); `deriveLink(linkKey, id, epoch)` returns the 40-hex token (first 20 bytes of the HMAC on `invite-link:v1:<id>:<epoch>`) and the 12-character code (60 bits read in 5-bit groups from the HMAC on `invite-code:v1:<id>:<epoch>`, no modulo); a 300-code sample covers the 32 symbols of the alphabet. `normalizeCode` accepts what a person types or dictates, `formatCode` gives `ABCD-EFGH-JKMN`.
- `isAcceptableAddress` returns the trimmed, lower-cased address or `null` (non-ASCII, IDN, more than 254 characters or a value `z.email()` refuses); `addressHmac` keys the normalised address under label `invitee:v1:`; `maskEmail` keeps the first character and the domain.
- `invitationMessageId(sender, id)` matches `MESSAGE_ID_PATTERN` and the phase-3 formula with key `invite:<id>`, proven by an independent recomputation in the test.
- `share.ts`: `shareText` (fixed UI-SPEC template and nameless variant), `waLink` (no-number wa.me form), `mailtoLink` (empty recipient), `mailSubject`; decoded text round-trips exactly.
- `log.ts`: seven templates (`/i/:token`, `/i/:token/:action`, `/invitation`, `/invitation-fermee`, `/premiers-pas/:id`, `/partager/:id`, `/partager/:id/retirer`) with tokens anchored on 40 lowercase hex and ids on 32; events `invitation_create`, `invitation_step`, `invitation_maintenance`, `invitation_config` with enum fields `inviteOutcome`, `inviteStep`, `stepOutcome`, `configProblem` and four non-negative integer counts. `/invitations/:token` and every earlier template keep their match.
- `next-url.ts`: three anchored alternatives added; 34 look-alike values (upper-case hex, short or long identifiers, sub-pages, queries, fragments, encoded slashes, other hosts, swapped formats) fall back.

## Task Commits

1. **Task 1: link and code derivation, address HMAC and hint, message id, share builders** - `9331976` (test, RED), `d385688` (feat, GREEN)
2. **Task 2: log templates and events, next allow-list** - `efd1b3a` (test, RED), `8b27eec` (feat, GREEN)

**Plan metadata:** recorded by the `docs(06-02)` commit that adds this file.

## Files Created/Modified

- `apps/server/src/core/invite/crypto.ts` - derivations, normalisation, HMAC, hint, message id, patterns
- `apps/server/src/core/invite/share.ts` - share text and the two links
- `apps/server/test/invite-crypto.test.ts` - 30 tests of the two modules
- `apps/server/src/log.ts` - phase-6 templates, events, fields and header paragraph
- `apps/server/src/auth/next-url.ts` - three anchored destinations and header paragraph
- `apps/server/test/log.test.ts` - one sample path per new template, routes and events cases
- `apps/server/test/next-url.test.ts` - accepted and refused phase-6 destinations
- `apps/server/test/phase5-interfaces.test.ts` - the « no phase-6 route yet » pin flipped

## Decisions Made

See `key-decisions` above: the message id formula is reproduced and pinned (the phase-3 helper is private), `shareText` takes an argument object, the action words under `/i/<token>/` are the four the routes will answer, and the phase-5 absence pin is replaced by a presence assertion.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocker] Phase-5 interface pin on the absence of `/i/:token`**
- **Found during:** Task 2 (GREEN)
- **Issue:** `phase5-interfaces.test.ts` asserted `ROUTE_TEMPLATES` does not contain `/i/:token` with the comment « 06-02 adds its log seam », so adding the template made the existing suite red.
- **Fix:** replaced the negative assertion by `toContain("/i/:token")`, the move the pin itself announced.
- **Files modified:** `apps/server/test/phase5-interfaces.test.ts`
- **Verification:** full suite green (2026 vitest tests)
- **Committed in:** `8b27eec`

---

**Total deviations:** 1 auto-fixed (blocker). **Impact on plan:** none on scope; the file is not in the plan's `files_modified` but the edit is the pin's own announced hand-over.

### Differences of form, not behaviour

- The behaviour list writes `shareText(name, product, hint, link)`; the plan's action and the implementation use one argument object, which the tests exercise.
- Counts measured: 2026 vitest tests (1940 before this plan plus 86 added), 43 node tests unchanged.

## Issues Encountered

None. The two RED commits fail on a missing module and on the missing templates respectively, as intended; the full suite, typecheck and Biome are clean at HEAD.

## Known Stubs

None. Every export is a pure function used by the later plans; nothing flows to a rendered page yet.

## Threat Flags

None. No endpoint, no storage, no new trust boundary. T-06-SC-02 (nothing installed, lockfile unchanged, Crockford encoding is about fifteen lines), T-06-04 (templates for every token- or id-bearing path, strict event schema, `log_rejected` on anything else), T-06-05 (three anchored patterns, look-alikes refused) and T-06-06 (HMAC-SHA-256 with separate labels, 160-bit token, 60-bit unbiased code, `grep -cE 'subtle\.(encrypt|decrypt)'` returns 0 in `crypto.ts`) are covered by tests and greps.

## User Setup Required

None. Nothing was deployed and no remote Cloudflare or Resend command was run; production values of `wrangler.jsonc` are untouched.

## Next Phase Readiness

- 06-03 (tracer) calls `inviteKeys`, `deriveLink`, `sha256Hex`, `addressHmac`, `maskEmail`, `newInvitationId` and `invitationMessageId`; the routes it adds log under the new templates and the sign-in `next` can carry `/i/<40 hex>`.
- `StatusCode` still has no 503 (06-04), the code page still needs its `/i/…` notice (06-04), and the migration number for the `pending_send` rebuild stays 0014 (06-09).

---
*Phase: 06-invitation-par-lien-magique*
*Completed: 2026-12-01*

## Self-Check: PASSED

- Files exist: `apps/server/src/core/invite/crypto.ts`, `apps/server/src/core/invite/share.ts`, `apps/server/test/invite-crypto.test.ts` (checked with `[ -f ]`).
- Commits reachable from HEAD: `9331976`, `d385688`, `efd1b3a`, `8b27eec`; `git rev-list --count b1b452e..HEAD` measured 4 before this file.
- Acceptance greps: `export async function deriveLink` 1, `subtle.(encrypt|decrypt)` in `crypto.ts` 0, `export function waLink` 1, `"/i/:token/:action"` in `log.ts` 2, `"invitation_create"` 1, `premiers-pas` in `next-url.ts` 2.
- Verification: `pnpm -r run test` green (2026 vitest, 43 node tests), `pnpm -r run typecheck` and `pnpm exec biome check .` clean, `smoke-local.sh` printed `invitation config OK (flag false)`, `SMOKE OK` and `SMOKE PUBLIC OK`.
