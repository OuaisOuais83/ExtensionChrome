---
phase: 10-confort-des-briefs
plan: 08
subsystem: send-lists
tags: [send-lists, owner-only, members, eligibility, membersDigest, hono-jsx, vitest, typescript]

requires:
  - phase: 10-confort-des-briefs
    provides: "10-01 validateListName / listNameKey and the list_change log seam; 10-02 send_list, send_list_member, pending_send.list_id, LIMITS.listsPerUser / listMembers"
provides:
  - "core/send-list.ts: createList, renameList, setMembers, deleteList, listLists, getListForOwner, eligibleMembers, listCandidates, membersDigest, resolveListByName, LIST_ID_PATTERN"
  - "pages/listes.tsx: /listes, /listes/:id, /listes/:id/supprimer and the POSTs membres, renommer, supprimer (owner only, same origin, 404 page otherwise)"
  - "sign-in allow-list: /listes, /listes/ls_..., /briefs/nouveau (exact paths)"
  - "/contacts header link « Listes d'envoi »"
  - "test helper listOf(owner, members, name?)"
affects: [10-09, 10-11, 10-12]

actuals:
  tokens: 20750
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Owner in every WHERE: a list id is only ever read together with its owner, so another person's, an unknown and a malformed id are the same not-found"
    - "setMembers validates the whole set first (owner's active rows), then one batch deletes the absent, inserts the new (INSERT OR IGNORE keeps added_at) with the rule repeated in its WHERE"
    - "deleteList closes the owner's open held requests of the list (refused, payload purged) in the same batch, since pending_send.list_id has no foreign key"

key-files:
  created:
    - apps/server/src/core/send-list.ts
    - apps/server/src/pages/listes.tsx
    - apps/server/test/send-lists.test.ts
  modified:
    - apps/server/src/app.ts
    - apps/server/src/auth/next-url.ts
    - apps/server/src/pages/contacts.tsx
    - apps/server/test/next-url.test.ts
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/helpers/phase10.ts

key-decisions:
  - "Saving the members replaces the set with the ticked boxes (the core's one-batch replacement): a member whose contact ended is shown under « Ne recevront rien » and is dropped when the owner saves again; it is never part of eligibleMembers either way"
  - "A person with no active mutual contact sees the empty state with a link to /contacts instead of the member form"
  - "eligibleMembers and the page checkboxes use one SQL fragment (MUTUAL_ACTIVE): the owner's row and the member's row back are both active"
  - "membersDigest takes the member user ids (sorted, LF-joined, SHA-256 hex) so 10-09 can compare the page's digest with a fresh resolution"
  - "No page title carries the list name; the 403 and 400 pages are the generic status pages"

patterns-established:
  - "Form fields of the list pages: nom, membre-N (value = the owner's contact id); a forged value is one sentence, 422, nothing changed"

requirements-completed: []

coverage:
  - id: D1
    description: "List core: create (name rule, twin name by key, cap of 20), rename (members kept), set members (owner's active contacts only, cap 10, one batch), delete (members and the owner's open held requests of the list closed), owner in every statement"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/send-lists.test.ts#core"
        status: pass
    human_judgment: false
  - id: D2
    description: "eligibleMembers follows every end of a contact (either side, removed or blocked) in e-mail order, membersDigest follows the set and not the order, resolveListByName finds a list among its owner's only"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/send-lists.test.ts#core eligibleMembers and membersDigest"
        status: pass
      - kind: integration
        ref: "apps/server/test/send-lists.test.ts#core resolveListByName and listLists"
        status: pass
    human_judgment: false
  - id: D3
    description: "List pages: owner only (another person's or unknown list is one 404 page, for every page and POST), same-origin POSTs (403), visitor to sign-in with an allowed next, 303 with ?msg=, 422 with the rule sentence, forged contact id refused, ended members shown as « ne recevront rien »"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/send-lists.test.ts#pages"
        status: pass
      - kind: integration
        ref: "apps/server/test/next-url.test.ts#safeNext and the send lists and the composer"
        status: pass
      - kind: integration
        ref: "apps/server/test/copy-csp.test.ts#holds the triple equivalence on every state of every covered route"
        status: pass
    human_judgment: false
  - id: D4
    description: "The list name appears only on its owner's pages: not in any log line, e-mail or page of a member or a stranger"
    requirement: BRIEF-02
    verification:
      - kind: integration
        ref: "apps/server/test/send-lists.test.ts#pages privacy of the name"
        status: pass
    human_judgment: false
  - id: D5
    description: "Visual and wording approval of /listes, /listes/:id and the delete confirmation at 320 px and on desktop"
    requirement: BRIEF-02
    verification: []
    human_judgment: true
    rationale: "Owner-only visual approval (recorded as OWNER CHECK PENDING in .planning/WINDOWS.md)"

duration: 14min
completed: 2026-12-03
plan_head_before: 93202e83a127b3a3829bee4bd8eb80be2fbefdd6
plan_head_after: 03baa8eeda420485a86be5013ff2b64a162a48c7
commits: 4
status: complete
---

# Phase 10 Plan 08: Send lists, management side Summary

**Léa can create « équipe marketing » on the web, tick her confirmed contacts, rename or delete it, and the server can say at any moment exactly which members would receive a brief (both directed contact rows active), with the list name visible to its owner only.**

## Performance

- **Duration:** about 14 min
- **Started:** 2026-12-03T02:21Z
- **Completed:** 2026-12-03T02:35Z
- **Tasks:** 2
- **Files modified:** 9 (3 created, 6 modified)

## Accomplishments
- `core/send-list.ts`: list management and member resolution, owner in every WHERE; cap and row decided in one INSERT; one-batch replacement of the members; one-batch deletion that also closes the owner's open held requests of that list.
- `eligibleMembers` (two directed rows active, e-mail order), `membersDigest` (SHA-256 of the sorted member user ids joined by LF) and `resolveListByName` (name key, owner in the WHERE) ready for 10-09.
- Web pages `/listes`, `/listes/:id`, `/listes/:id/supprimer` with the four POSTs; same-origin check first, then the session; another person's list is the same 404 page as an unknown one; sign-in allow-list entries; header link on `/contacts`; no new CSS class, `NAV_ITEMS` unchanged.

## Task Commits

1. **Task 1: The list core** - `9ab4e93` (test, RED), `5210df2` (feat)
2. **Task 2: The list pages and their entry** - `1179628` (test, RED), `03baa8e` (feat)

**Plan metadata:** the docs commit that carries this file.

## Files Created/Modified
- `apps/server/src/core/send-list.ts` - list core (create, rename, members, delete, lists, eligibility, digest, resolution)
- `apps/server/src/pages/listes.tsx` - the pages and POSTs
- `apps/server/src/app.ts` - seven routes, registered with the other literal routes
- `apps/server/src/auth/next-url.ts` - `listes$`, `listes/ls_{22}$`, `briefs/nouveau$`
- `apps/server/src/pages/contacts.tsx` - « Listes d'envoi » link button
- `apps/server/test/send-lists.test.ts` - core and pages describes (30 tests)
- `apps/server/test/next-url.test.ts`, `apps/server/test/copy-csp.test.ts` - deliberate edits listed below
- `apps/server/test/helpers/phase10.ts` - `listOf`

## Existing tests edited (deliberate)

| File | Change |
|------|--------|
| `apps/server/test/next-url.test.ts` | new describe: `/listes`, `/listes/ls_...`, `/briefs/nouveau` accepted exactly; trailing slash, query, sub-pages and other forms refused |
| `apps/server/test/copy-csp.test.ts` | world gains a list owner, a list and a stranger; six rows for `/listes`, `/listes/:id`, `/listes/:id/supprimer` (owner states and the 404 of another person's list) |

Before the first RED commit the enumerations were grepped (`app.routes` only in copy-csp, no assertion on the `/contacts` header links beyond contact-pages.test.ts, which stays green and unedited). `contact-pages.test.ts`, `ui/page.tsx` and `test/helpers/css-classes.ts` are byte-identical to the baseline `528e646`.

## Decisions Made
See `key-decisions`. The member save replaces the set with the ticked boxes, which drops an ended member when the owner saves: this follows « one batch replacing the set » of the plan and G14 (an ended member is kept and shown until then); recorded for the owner in WINDOWS.md.

## Deviations from Plan

None - plan executed exactly as written.

Product copy added where the UI-SPEC is silent (flash texts, the 404 page of a list, the error-summary links, the rename label) is listed in WINDOWS.md for the owner; none of it changes a DOM contract.

## Issues Encountered
- Two test-side slips fixed before the GREEN commit, no production impact: a display name with a digit is not a safe label (no « nom choisi par ce contact » helper), and the apostrophe of « Listes d'envoi » is escaped in markup (assertions go through `decode`).

## Verification
- `pnpm -r run test`: 3833 vitest + 92 node, all green; `pnpm -r run typecheck`: clean; `pnpm exec biome check .`: no error (4 pre-existing infos).
- Task 1 command (`send-lists`, `phase10-interfaces`, `contacts-flow`): 96 passed. Task 2 command (7 files): 500 passed.
- Acceptance criteria: `export async function membersDigest` 1; `owner_id = ?` 18 occurrences in `send-list.ts`; `"/listes/:id/membres"` in `app.ts` 1; `Listes d'envoi` in `contacts.tsx` 1; `git diff --quiet 528e646` on `ui/page.tsx`, `css-classes.ts`, `contact-pages.test.ts` and `wrangler.jsonc` exits 0.
- Nothing deployed, no remote command; `apps/server/wrangler.jsonc` untouched.

## Known Stubs
None.

## Threat Flags
None (the new routes are the ones of the plan's threat model T-10-35 to T-10-38).

## User Setup Required
None - no external service configuration required.

## Owner-pending
OWNER CHECK PENDING (WINDOWS.md): visual and wording approval of `/listes`, `/listes/:id`, `/listes/:id/supprimer` and the `/contacts` link at 320 px and on desktop, dark and light; confirmation of the product copy beyond the UI-SPEC and of the save behaviour for ended members.

## Next Phase Readiness
Ready for 10-09: `eligibleMembers(db, ownerId, listId)`, `membersDigest(userIds)`, `resolveListByName(db, ownerId, name)` and `LIST_ID_PATTERN` are the entry points of the held list send and its confirmation; a deleted list closes its held requests here, and the confirmation must still refuse a request whose list is gone (no foreign key). `listOf` is in `test/helpers/phase10.ts`.

## Self-Check: PASSED
