# Phase 10 — Confort des briefs — RESEARCH (light)

**Researched:** 2026-12-02
**Mode:** light. No new library, no external platform fact: every question is answered from the code at `528e646` (HIGH) and from SQLite / D1 semantics already relied on by phases 3-9 (HIGH). The decisions are in `10-CONTEXT.md` (F1-F14, G1-G36).
**Agent note:** no Agent tool in this session; research, UI-SPEC, UI check, planning and plan check are done inline by the planning delegate (precedent: phases 8 and 9).
**npm:** no dependency is added; the package-legitimacy check is not needed and is recorded as such.

## Summary

1. All five requirements fit the existing send pipeline: a version is `prepareResolved` with a fixed recipient (the `prepareReply` pattern) plus a link re-checked inside the INSERT (the `parentOpen` pattern); a list send is N ordinary commits behind one held request; read-once is a variant of the read mark that erases in the same statement; actions are content (a new canonical version 4) plus closed bookkeeping columns; templates are a structural check of the six existing fields.
2. Two schema facts force one table rebuild: `pending_send.canon_v` has `CHECK (canon_v IS NULL OR canon_v IN (1, 2, 3))` (0016) and the exactly-one CHECK of 0014 forbids a row with neither recipient nor invitee. A held list request and a held brief with actions need both relaxed: `pending_send` is rebuilt in 0017 on the 0014 pattern (nothing references it, proved by `phase5-interfaces`).
3. The egress wrapper handles one `PreparedSend`; a list hold needs `EgressReady` to become a union (prepared | list). The four-step contract stays (prepare, replay, held, commit); the list tool's commit fails closed, like `share_skill`.
4. The latest-version rule needs one SQL fragment used in five places (`markTransmitted`, `list_inbox`, the accept statement, `open_message`, the decision page); defining it once in `src/core/version.ts` is the main guard against a path that hands an outdated version to Claude.
5. Read-once fits the read gate: the conditional read UPDATE already decides who gets the text (`markTransmitted`); adding `ciphertext = NULL` to the same UPDATE, with `read_at IS NULL` in its WHERE, makes the erasure and the single read atomic.

## 1. Seams verified at 528e646 (HIGH)

| Need | Seam | Note for the plans |
|------|------|--------------------|
| Fourth content kind (actions) | `MessageContent` brief kind; `canonicalContent`, `canonVersionOf`, `sealedPayloadOf` (packages/shared/src/reply.ts) | Optional `actions` on the brief kind keeps every `kind === "brief"` call site compiling; each reader that renders parts must show the actions (`contentParts`), each opener must accept v4 (`readAccepted`, `openPending`, `SealedPendingSchema`). |
| Canon / link agreement | `readAccepted` decides the kind from (canon_v, reply link) before parsing; `pendingCanonAgrees` | v4 ⇔ no reply link, no invitee; v4 sealed `v` must be 4; an actions array of 1-10 items. |
| Options at commit | `commitSend` message INSERT column list (14 columns) | gains `read_once`, `template`, `version_of`, `version_no`, `list_send_id`, `action_count`; the held and unheld statements both. |
| Re-prepare a held send | `confirmerSendPost` → `prepareSend(to: recipientContactId)` | options come back from the pending row (`read_once`, `template`, `supersedes_id`) and the actions from the sealed v4 payload; a version re-prepares through `prepareVersion`. |
| Fixed-recipient prepare | `prepareReply` (recipient read with the caller in the WHERE, both directed rows active) | `prepareVersion` copies it with `sender_id = caller` and the version rules. |
| Link checked in the INSERT | `parentOpen(placeholder)` in `commitSend` | `previousOpen`: the previous version is the caller's, open, valid, with its text, and still the latest of its chain. |
| Held request kinds | `listOpenPendings` kinds contact / invitation / reply / skill; `getPendingView` pending / invitation / decided | add `list` and `version` (a version is a brief kind with `supersedes_id`); `PendingView` gains `list`. |
| Hold caps | `holdSend` (expire, dedupe, hourly bucket 5, open cap 3) | the list row dedupes on `(user_id, list_id, content_sha256)` (new partial UNIQUE index). |
| Read gate | `markTransmitted` (open state, validity, ciphertext, skill install) | read-once: same WHERE plus `read_at IS NULL`, SET adds `ciphertext = NULL, purged_at = ?1`; then `DELETE FROM message_key` conditioned on the erased row. |
| Recall | `recallMessage` requires `read_at IS NULL`, excludes canon_v 3 | unchanged: covers read-once (unread) and versions (each its own message). |
| Purge | `purgeClosedMessages` erases closed states only | a superseded or consumed message is erased by its own batch, never by the hourly run; the hourly run still aligns expiry. |
| Thread | `threadFor` reads `(id = root OR thread_id = root)` | a version gets `thread_id` = the root's thread; nothing else reads `thread_id` (grep: `thread.ts`, `reply.ts`, `send-message.ts`, `messages.ts`). |
| Diff | `diffLines`, `SkillDiff` (`skill-diff`, `diff-add`, `diff-del`, `diff-gap`) | reuse the component as it is (its `label` prop already exists); no new class. |
| Web deposit pattern | `skill-envoyer.tsx` (body bound before parse, contact radio, `holdSend`, 303 to `/confirmer/:id`) | the composer reuses it, urlencoded form only (no file input). |
| Tool registration | `buildMcpServer` order; `assertDeclaration` (egress ⇒ destructive; none ⇒ read-only) | new tools: `get_brief_template` (none), `send_brief_version` (egress after-read), `send_to_list` (egress always). |
| Hold-policy map | `relayEgressHoldPolicies`; `reply-always-held.test.ts` pins it with `toEqual` | `{ send_message: after-read, reply_to_message: always, share_skill: always, send_brief_version: after-read, send_to_list: always }`. |
| Nav | `NAV_ITEMS` pinned by phase41 / phase6 tests | unchanged (G34). |

## 2. SQLite / D1 facts used (HIGH)

- `ALTER TABLE … ADD COLUMN x INTEGER NOT NULL DEFAULT 0 CHECK (x IN (0, 1))` is accepted (a NOT NULL column needs a non-NULL default); the local D1 accepted CHECK clauses on ADD COLUMN in 0015 (08-01 summary). A REFERENCES clause on ADD COLUMN is allowed only with a NULL default; the new message columns carry no foreign key.
- Bitwise operators `|`, `&`, `~`, `<<` work on INTEGER: `actions_done = (actions_done | ?1) & ((1 << action_count) - 1)` keeps the mask inside the action range; with 10 actions the mask fits in 1 023.
- A partial UNIQUE index treats NULLs as distinct: `pending_send_dedupe (user_id, recipient_id, content_sha256) WHERE status = 'pending'` ignores list rows (recipient NULL); the list dedupe needs its own partial index `WHERE status = 'pending' AND list_id IS NOT NULL`.
- D1 `batch()` runs the statements in one transaction in order; a later statement can condition on the effect of an earlier one (`EXISTS (SELECT 1 FROM message WHERE id = ?1 AND accepted_at = ?2)`), the pattern of `commitSend` and of the skill install batch. No interactive transaction.
- `PRAGMA defer_foreign_keys = true` inside the migration is the only way to rebuild a table with foreign keys in D1 (0010, 0014, 0016 precedents).
- `INSERT OR IGNORE … SELECT … WHERE <conditions>` writes nothing when the conditions fail; the re-read tells the refusal apart (commitSend pattern).

## 3. Version chains

```
root brief  R : version_of NULL, version_no NULL (number 1), thread_id = R.thread_id (NULL for a root)
version 2   V2: version_of = R, version_no = 2, thread_id = coalesce(R.thread_id, R.id), reply_to_id NULL
version 3   V3: version_of = R, version_no = 3, …  (made from V2, the latest open one)
```

Latest-open predicate for a message `m` at `now` (placeholders named in the plan):

```sql
NOT EXISTS (SELECT 1 FROM message n
             WHERE n.recipient_id = m.recipient_id AND n.sender_id = m.sender_id
               AND n.version_of = coalesce(m.version_of, m."id")
               AND n.version_no > coalesce(m.version_no, 1)
               AND n.state IN ('delivered', 'accepted', 'read') AND n.expires_at > ?now)
```

Served by `message_version_idx (version_of) WHERE version_of IS NOT NULL`. Erasure at acceptance of `Vk`: `UPDATE message SET ciphertext = NULL, purged_at = ?now, superseded_at = ?now WHERE (id = R OR version_of = R) AND coalesce(version_no, 1) < k AND ciphertext IS NOT NULL AND recipient_id = ?me AND EXISTS (accepted by this batch)`, then the `message_key` rows of those ids.

Edge cases decided: a newer version refused → the earlier one is the latest again (it was never erased); a newer version accepted then recalled → the earlier text is already gone (the page says so); the previous version expired before the new one is decided → the diff is replaced by a sentence (nothing to compare).

## 4. Read-once consumption

```
open (readAccepted) + prove hash          -- in memory, nothing written
UPDATE message SET state = 'read', read_at = ?now, ciphertext = NULL, purged_at = ?now
 WHERE id = ?id AND recipient_id = ?me AND read_once = 1 AND read_at IS NULL
   AND state IN ('accepted', 'read') AND expires_at > ?now AND ciphertext IS NOT NULL
   AND <latest-open predicate>                                  -- changes = 1 → this caller reads
DELETE FROM message_key WHERE message_id = ?id
   AND EXISTS (SELECT 1 FROM message WHERE id = ?id AND read_once = 1 AND ciphertext IS NULL)
```

Only the call whose UPDATE changed the row returns the text; a concurrent second call (web and Claude at the same instant) gets « déjà lu ». Bounds: title 120 + body 20 000 + headings ≈ 20 200 code points < `PAGE_TARGET_CHARS` 28 000, so a read-once brief is always one page (actions are forbidden with read-once).

## 5. List fan-out

Order at confirmation: open and prove → resolve members (both directed rows active, contact rows of the owner listed in `send_list_member`) → compare the members digest → capacity pre-check (read-only estimate of the hour, day, distinct-recipient and per-recipient buckets for every member) → claim the pending row (one conditional UPDATE) → per member `prepareResolved` + `admitAndCommit` (each admission atomic) → result. The pre-check is not atomic with the commits: a concurrent send can still make one member « limité »; the result page says which. Claiming before sending makes a double submit send nothing twice (the loser sees the decided view, which lists the messages of `list_send_id`). Worker budget: at most 10 members × (prepare ≈ 4 queries + admit ≈ 4 + commit batch 1 + re-read 2) ≈ 110 D1 calls, within the Workers limit of 1 000 subrequests.

## 6. Pitfalls

| # | Pitfall | Avoidance |
|---|---------|-----------|
| P1 | A path hands an earlier version to Claude (a reader that forgets the latest rule) | one predicate in `version.ts`; `markTransmitted` (the gate every read passes) carries it; a test reads an earlier version through `open_message` and gets nothing. |
| P2 | Accepting a version leaves the earlier text in `message_key` / ciphertext | the acceptance batch erases both; `no-plaintext`-style scan after acceptance finds the earlier canary nowhere. |
| P3 | A list send leaks member addresses to Claude | the held answer carries a count only; `assertServerAuthoredText` + a check that no member address appears in any tool answer of the journey. |
| P4 | A member added between the page and the click receives the brief unseen | members digest in the form, recomputed at POST (409 when different). |
| P5 | Half a list sent because a cap is hit midway | capacity pre-check; per-member outcomes shown honestly; deterministic ids make a later resend idempotent. |
| P6 | Read-once text survives in an HTTP cache or a download | `Cache-Control: no-store` on the read answer; `original.md` refused; the GET page never carries the text. |
| P7 | Two reads at once both get the text | the conditional UPDATE with `read_at IS NULL` decides; only `changes = 1` returns text. |
| P8 | The sender re-reads a read-once text on `/envois/:id` | `showsText` false for read-once; the sender's composer prefill refuses read-once. |
| P9 | A progress view leaks before consent (count, dates) | sender page reads progress columns only when `progress_shared_at` is set; test with ticks and no consent finds no count and no date. |
| P10 | A tool grants consent or ticks actions | no such tool; `FORBIDDEN_NAME` already contains `consent`; a test lists every tool's annotations and inputs. |
| P11 | The template structure check accepts a heading inside a sentence | headings must open a line of the field (after spaces and one optional `- `). |
| P12 | Options change the id of a default send (phase-3 ids move) | suffix only for non-default options; a test pins the id of a default brief. |
| P13 | The pending_send rebuild drops an index, a CHECK or a foreign key | scratch replay of the 0017 pending_send statements on a populated copy built from 0014 + 0015 + 0016 (the invite-egress pattern); index list and foreign keys compared before and after. |
| P14 | Model text echoes the list name or a template heading in a held answer | held answers are count + URL + time only; template text appears only in `get_brief_template`, which is server-authored. |
| P15 | A web composer body bomb | 200 000-byte bound read before `parseBody` (skill deposit precedent). |

## Validation Architecture

| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd, D1/KV per file); `node --test` scripts unchanged |
| Quick run | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| Full suite | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| Migrations | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` (local only) |
| Real HTTP | `bash apps/server/scripts/smoke-local.sh` (10-12 adds the phase-10 steps to `scripts/smoke.ts`) |
| Time travel | `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime`: version accepted after the previous one expired; read-once unread past 30 days; held list request past 30 minutes |

Requirement → test map: BRIEF-01 → `brief-version.test.ts`, `version-reads.test.ts`; BRIEF-02 → `send-lists.test.ts`, `list-send.test.ts`; BRIEF-03 → `brief-actions.test.ts` (model), `action-progress.test.ts`; BRIEF-04 → `read-once.test.ts`; BRIEF-05 → `brief-templates.test.ts`, `brief-composer.test.ts`; I3/I5/I6 → `assume-breach.test.ts` (phase-10 describe), `brief-comfort-log-canary.test.ts`, `no-plaintext.test.ts`.

## Sources
- Code at `528e646` (HIGH): files listed in §1 and in `10-CONTEXT.md` code_context.
- SQLite documentation: ALTER TABLE (ADD COLUMN restrictions), partial indexes, expression operators (HIGH, stable).
- Cloudflare D1 `batch()` semantics and the 1 000 subrequest limit, as relied on since phase 3 (HIGH).
- `.planning/phases/08-*/08-*-SUMMARY.md`, `.planning/phases/09-*/09-*-SUMMARY.md` (lessons: missed enumerations, migration count pins, model text without U+00A0).
