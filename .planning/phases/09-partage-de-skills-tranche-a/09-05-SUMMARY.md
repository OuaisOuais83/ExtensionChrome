---
phase: 09-partage-de-skills-tranche-a
plan: 05
subsystem: web-deposit
tags: [skills, deposit-page, multipart, bounded-body, text-area-field, file-field, held-confirmation, vitest]

requires:
  - phase: 09-partage-de-skills-tranche-a
    provides: "09-04: SkillSource, SkillFlags, SkillManifest and the /confirmer skill variant. 09-03: prepareSkill, skillRuleSentence. 09-01: the log seam (skill_share, skillRule incl. pas_skill_md, surface web, route templates)"
provides:
  - "apps/server/src/pages/skill-envoyer.tsx: skillEnvoyerGet, skillEnvoyerPost (/skills/envoyer)"
  - "apps/server/src/core/skill.ts: listSkillRecipients (active on both sides, by e-mail)"
  - "apps/server/src/ui/components.tsx: TextAreaField, FileField; relay.css input--area, input--file"
  - "the Envoyer une skill link on /envois; /skills/envoyer in the sign-in next allow-list"
affects: [09-06, 09-07, 09-08, 09-09, 09-10]

actuals:
  tokens: 31000
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "A POST that bounds the body itself (declared length, then bytes counted while reading) and parses the buffered bytes with new Response(bytes, {headers}).formData(), so the bound holds for a chunked body"
    - "A deposit looks up only a contact id (CONTACT_ID_PATTERN) and passes anything else as an empty query, so an e-mail or a name never reaches the resolver's other tiers"

key-files:
  created:
    - apps/server/src/pages/skill-envoyer.tsx
    - apps/server/test/skill-deposit.test.ts
  modified:
    - apps/server/src/app.ts
    - apps/server/src/core/skill.ts
    - apps/server/src/ui/components.tsx
    - apps/server/public/assets/relay.css
    - apps/server/src/pages/envois.tsx
    - apps/server/src/auth/next-url.ts
    - apps/server/test/helpers/css-classes.ts
    - apps/server/test/helpers/phase9.ts
    - apps/server/test/copy-csp.test.ts
    - apps/server/test/envois-pages.test.ts
    - apps/server/test/ui-pages.test.ts
    - apps/server/test/next-url.test.ts
    - .planning/WINDOWS.md

key-decisions:
  - "The held-send e-mail of a web deposit is dispatched when the notification is pending and only logged when the throttle suppressed it (announceHeldSend semantics, as the tool path); nothing for an identical request that already existed"
  - "A skill identical to one already sent to the same contact the same UTC day answers 409 on the deposit page (« Cette skill a déjà été envoyée à ce contact. » + link to /envois/:id), the web counterpart of the tool's duplicate answer; nothing is held"
  - "A contact value that is not a ct_ id is never looked up: it goes to prepareSkill as an empty query, so the rule is still named first and the answer is the not-a-contact sentence"
  - "A missing radio choice reads « Choisissez un destinataire. » (a sentence the UI-SPEC does not list); the other contact refusals use the one not-a-contact sentence of the tool"
  - "The skill refusal list on the page is the rule table without line numbers, capitalised"

patterns-established:
  - "A multipart page test serialises its body once (postMultipart in test/helpers/phase9.ts) so the request carries an exact Content-Length"

requirements-completed: []

coverage:
  - id: D1
    description: "/skills/envoyer GET: sign-in redirect for a visitor; for a signed-in person the D142 structure (radio group of exactly the active mutual contacts sorted by e-mail with the safe name labelled, file field, ou, text area, refusal list, one primary button), page policy, no script; empty state with a link to add a contact"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-deposit.test.ts (GET /skills/envoyer)"
        status: pass
    human_judgment: true
  - id: D2
    description: "POST with a file named SKILL.md or pasted text and a contact creates a held request (canon_v 3, hash = SHA-256 of the canonical text), logs skill_share held on the web surface, writes the send_pending notification and redirects 303 to /confirmer/<id>; nothing is sent"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-deposit.test.ts (the held request)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Refusals re-render with the rule sentence, aria-invalid, the contact still chosen and the text kept; .zip or any other file name, non-UTF-8, file and text together, neither; 413 over 300 000 bytes declared or chunked without parsing; 403 cross-origin; 409 held-request cap and repeat of a sent skill"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-deposit.test.ts (the source, bounds and origin, the cap)"
        status: pass
    human_judgment: false
  - id: D4
    description: "A forged contact id (stranger, removed, blocked, one-sided, invitation id, e-mail, name) is refused like an unknown contact and holds nothing"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/skill-deposit.test.ts (the recipient)"
        status: pass
    human_judgment: false
  - id: D5
    description: "/envois header link, the deposit in the page sweep (7 states), the copy-policy route table (W8) and the sign-in return path"
    requirement: SKILL-01
    verification:
      - kind: integration
        ref: "apps/server/test/envois-pages.test.ts, ui-pages.test.ts (phase 9 pages), copy-csp.test.ts, next-url.test.ts"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-12-02
plan_head_before: a23b416ff1c0a44553cab1f69b717bc17484850a
plan_head_after: 3dcc18895d530a08e47881f7646f74f03dcc53bd
status: complete
---

# Phase 9 Plan 05: The web deposit of a skill Summary

**A signed-in person can drop a SKILL.md (file or pasted text) on /skills/envoyer, pick a confirmed contact and land on the same held confirmation as the tool: the body is bounded to 300 000 bytes before any parsing, a forged contact id is refused like an unknown contact, and every refusal names its rule from the one shared sentence table.**

## Performance

- **Duration:** about 25 min
- **Completed:** 2026-12-02
- **Tasks:** 2 (each RED then GREEN)
- **Files:** 2 created, 13 modified

## Accomplishments

- `GET /skills/envoyer` (D142): h1, lead, radio group « Destinataire » (verified e-mail, safe name « nom choisi par ce contact »), `FileField` « Fichier SKILL.md », « ou », `TextAreaField` « Coller le texte de SKILL.md », `Details` « Ce que {produit} refuse » (the 17 rule sentences without line numbers), one primary button « Vérifier avant l'envoi ». No contact: empty state and « Ajouter un contact », no form. App shell, `CSP_PAGE`, no script, no copy button.
- `POST /skills/envoyer`: same-origin check, session, then the body is read through a bounded reader (declared `Content-Length` first, then bytes counted while streaming, so a chunked body is cut at 300 000 bytes and never held), then parsed from the buffered bytes. One source rule, file name rule (`skill.md`, any case), strict UTF-8 (`fatal: true`, BOM kept so the canonical form strips exactly one), `prepareSkill` with the contact id only, a repeat check, `holdSend` (same caps as the tool), the send_pending notice, 303 to `/confirmer/<id>`.
- Refusals re-render the same page: 422 rule (summary « Skill refusée : {phrase}. », field error, `aria-invalid`, contact still checked, pasted text kept, never any other part of the text), 413 « Le fichier dépasse 100 Ko. », 409 cap (phase-4 wording) and repeat, 403 cross-origin, sign-in redirect for a visitor. Every outcome logs `skill_share` with the closed outcome, the closed rule code and `surface: web`.
- `listSkillRecipients`: contacts active on the caller's row AND on the other directed row, by lower-cased e-mail, name through `safeLabel`.
- `TextAreaField`, `FileField` (`input--area`, `input--file`: phase-7 tokens only, no new colour) and the class set updated on purpose.
- `/envois` header: secondary text link « Envoyer une skill », with and without sent messages.

## Task Commits

1. **Task 1 RED:** `9c25a96` (test) deposit journey, source and file-name rules, bounds, forged ids, origin, cap, class set
2. **Task 1 GREEN:** `a9d69ea` (feat) the page, the fields, the CSS, the route, `listSkillRecipients`, copy-csp rows
3. **Task 2 RED:** `de342c7` (test) header link, sweep rows, sign-in return path
4. **Task 2 GREEN:** `3dcc188` (feat) the `/envois` link and the allow-list entry

**Plan metadata:** the `docs(09-05)` commit that follows this file.

## Decisions Made

See `key-decisions`. Hold notice (held-send e-mail): **dispatched when pending, logged when suppressed**, as `announceHeldSend` does for the tool; no new log field.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] The sign-in return path of the deposit**
- **Found during:** Task 2 (the visitor redirect carries `next=/skills/envoyer`, which `safeNext` would drop to `/installer`)
- **Issue:** a visitor sent to sign in from the deposit would land on the install guide instead of coming back.
- **Fix:** `skills/envoyer$` added to the allow-list of `src/auth/next-url.ts` (exact path, no sub-page, no query); cases in `next-url.test.ts` and the phase-9 sweep. The later plans must add `/skills` and `/skills/sk_...` (09-07, 09-08) the same way.
- **Files modified:** `apps/server/src/auth/next-url.ts`, `apps/server/test/next-url.test.ts`
- **Committed in:** `3dcc188` (RED in `de342c7`)

**2. [Rule 3 - Blocking] `copy-csp.test.ts` red by the new GET route (W8)**
- **Found during:** Task 1 full suite
- **Fix:** two rows for `/skills/envoyer` (with contacts, no contact), page policy, no copier script. Done in Task 1's GREEN commit (the plan listed it under Task 2) because the route appears there.
- **Committed in:** `a9d69ea`

### Plan wording interpreted

- **Order of checks:** the plan lists « parseBody never called » for the 413; the page reads the bounded bytes itself and parses them with `Response.formData()` (so a chunked body is bounded too, W9), and a body that would not parse is refused 413 first (tested with an unclosed multipart body).
- **« Choisissez un destinataire. »:** not in the UI-SPEC; added for a missing radio choice.
- **Repeat of a sent skill:** the plan does not say; 409 on the page with a link to the existing send (see key-decisions).
- **Cap wording:** `holdRefusalText` as asked, with its `limite_attentes` code visible on the web; recorded in WINDOWS.md as a deviation (a person-facing rewording is a later copy decision).
- **Existing tests edited (deliberate, none weakened):** `css-classes.ts` (+ input--area, input--file), `copy-csp.test.ts` (rows), `envois-pages.test.ts`, `ui-pages.test.ts` (phase 9 sweep, 7 states), `next-url.test.ts` (additive cases), `test/helpers/phase9.ts` (`postMultipart`, added imports).

**Total deviations:** 1 Rule 2, 1 Rule 3. **Impact on plan:** none on later plans except the allow-list note above.

## TDD record

- **Task 1 RED (`9c25a96`):** 21 tests failed (404, the route did not exist). Semantic assessment: every failure is the missing page, not a fixture fault.
- **Task 1 GREEN (`a9d69ea`):** after four test-side fixes of my own (the empty-state `<form` check matched the nav's logout form, the list capitalises its sentences, the champ_de_pouvoir sentence needs the `field` of the refusal which the page then passed through, a count compared to zero on a shared pair) 21 of 21 passed; full suite 3205 vitest + 92 node.
- **Task 2 RED (`de342c7`):** 4 failed (link absent twice, `safeNext` falling back twice); the 5 sweep rows of the existing page already passed. Semantic assessment: the missing link and allow-list entry only.
- **Task 2 GREEN (`3dcc188`):** full suite 3216 vitest + 92 node, typecheck, Biome 0 errors.

## Issues Encountered

- workerd prints `kj/async-io.c++:760: disconnected: read end of pipe was aborted` once when `skill-deposit.test.ts` runs: it is the chunked-413 test, where the page cancels the request stream at the bound. No failure; the message does not appear for any other file.

## Authentication Gates

None.

## Known Stubs

None. WINDOWS #67 (held-skill rendering on the recipient and sender pages) stays open for 09-06 and 09-07.

## Threat Flags

None. The register is covered: T-09-21 (same-origin check, the post only creates a held request, the confirmation is a second same-origin POST), T-09-22 (a contact id of the caller's own mutual active contacts only; stranger, removed, blocked, one-sided, invitation id, e-mail and name tested), T-09-23 (300 000 bytes declared and counted, 100 000-byte rule after decoding), T-09-24 (file name rule, fatal UTF-8, `validateSkill`), T-09-25 (the rule sentence only; the submitted text only in the person's own text area, tested outside the text area).

## npm legitimacy

No npm library was added or changed.

## Production safety

Nothing deployed and no remote command run. `git diff --quiet a1e19a9 -- apps/server/wrangler.jsonc` exits 0. The deposit only creates held requests; nothing installs, activates or applies a skill.

## Owner-pending checks

- Visual pass of `/skills/envoyer` and its 422, 413 and 409 re-renders at 320 and 768 px in both themes, a keyboard and screen reader pass of the summary links, and a real browser upload of a SKILL.md and of a .zip: owner-pending, recorded in `.planning/WINDOWS.md` (unrun-verify, `skill-envoyer.tsx`), to be repeated in the 09-10 manual pass.

## Verification records

- [VALIDATED: bash -n] on the verify lines of the plan (Task 1 vitest line, Task 2 vitest line, `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .`).
- `pnpm -r run test` (133 files, 3216 tests, then node 92 pass), `pnpm -r run typecheck` (0 `error TS`), `pnpm exec biome check .` (0 errors, 4 pre-existing infos).
- Acceptance: `export async function skillEnvoyerPost` (1), `"/skills/envoyer"` in app.ts (2), `export function TextAreaField` (1), `Envoyer une skill` in envois.tsx (1), `/skills/envoyer` in ui-pages.test.ts (21).

## Next Phase Readiness

- 09-06 and 09-07 can reuse `TextAreaField`, `FileField` (not needed) and the `listSkillRecipients` pattern; they must add their own routes to the next allow-list, the copy-csp table or EXCLUDED (W8), and the route templates already exist in the log seam.
- Requirement SKILL-01 stays open: five plans of the phase still declare it.

## Self-Check: PASSED

- FOUND: apps/server/src/pages/skill-envoyer.tsx, apps/server/test/skill-deposit.test.ts
- FOUND commits: 9c25a96, a9d69ea, de342c7, 3dcc188 (all ancestors of HEAD)
- Plan verification: targeted files, full suite, node tests, typecheck, Biome all green

---
*Phase: 09-partage-de-skills-tranche-a*
*Completed: 2026-12-02*
