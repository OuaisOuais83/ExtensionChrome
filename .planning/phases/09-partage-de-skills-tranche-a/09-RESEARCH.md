# Phase 9 — Partage de skills, tranche A — RESEARCH (addendum)

**Researched:** 2026-12-02
**Mode:** light addendum. The ecosystem, platform and security research is `.planning/research/SKILLS-SHARING.md` (2026-12-01, tranche A = this phase); its recommended answers are decisions (09-CONTEXT.md E1-E12). This addendum answers only the technical questions the plans need, from the code at `a1e19a9` (HIGH) and from the file-format specifications (HIGH for ZIP and CRC-32, which are stable public formats).
**Agent note:** no Agent tool in this session; research, UI-SPEC, UI check, planning and plan check are done inline by the planning delegate (precedent: phase 8).

## Summary

1. Every v1 / phase-8 seam the phase needs exists and is generic enough: the content union (`MessageContent`) already discriminates two kinds by `canon_v` and the reply link; adding a third kind with `canon_v = 3` reuses the Vault, the digest, the deterministic id, the caps, the credit row, recall, expiry and block without schema change on `message`.
2. The hold rule fits the egress gate as a second source of the one taint read (`readTaint`), which already has exactly three callers (`runEgress`, the invitation branch of `send_message`, `set_reminders`). No parallel path is needed.
3. Two places would let a skill bypass the install bookkeeping if left as they are: the generic `POST /messages/:id/accepter` (`decideMessage`) and the generic recall (`recallMessage`, refused after a read). Both get a skill-specific rule (S10, S15).
4. A stored `.zip` of one folder and one file is about 200 lines of TypeScript with a CRC-32 table; no library is needed (npm check not required, S7).
5. The frontmatter needs a strict subset parser, not a YAML library: refusing everything outside the subset is itself the security rule (E3).
6. The only schema change that rebuilds a table is the notification kind list (`skill_withdrawn`), with the exact precedent of `0010_notification_send_pending.sql`.

## 1. Seams verified at a1e19a9 (HIGH)

| Need | Seam | Note for the plans |
|------|------|--------------------|
| Egress tool always held | `EgressHoldPolicy` `"always"`, `runEgress` | `share_skill` declares `always`; its `commit` fails closed like `reply_to_message` (quick task M1). |
| Hold-policy map | `relayEgressHoldPolicies(server)`; `test/reply-always-held.test.ts` pins `{ send_message: "after-read", reply_to_message: "always" }` with `toEqual` | gains `share_skill: "always"` (test edit). |
| Taint read | `readTaint(db, userId, now) → { tainted, sourceSenderId }` | becomes `{ tainted, sourceSenderId, cause }`; `phase4-interfaces` and `phase41-interfaces` only import it (no shape pin). |
| Content union | `packages/shared/src/reply.ts` `MessageContent`, `canonicalContent`, `canonVersionOf` (`1 | 2`), `sealedPayloadOf` | extend with `skill`; every `kind === "reply" ? … : brief` site must be revisited: `read/content-parts.ts`, `pages/message.tsx` (reading view), `pages/confirmer.tsx` (`isReply`, `confirmerSendPost`, `cannotLeave`), `pages/envois-en-attente.tsx`, `mcp/tools/open-message.ts`, `core/messages.ts` (`readAccepted`), `core/policy/egress.ts` (`openPending`, `listOpenPendings`). |
| Version / link agreement | `readAccepted` refuses unless `canon_v` matches the reply link | add: `canon_v = 3` ⇔ sealed `v = 3` and no reply link. |
| Held payload kind | `pending_send` has no `canon_v`; `openPending` decides by `invitee_hmac` then `reply_to_id` | add nullable `pending_send.canon_v`; `holdSend` writes it for every new row; a row with `canon_v = 3` opens as a skill only. |
| Accept | `decideMessage` one conditional UPDATE | add `AND canon_v <> 3` to the accept statement only. |
| Recall | `recallMessage` requires `read_at IS NULL` | skill withdrawal is a separate function (S15). |
| Notification kinds | `NotificationKind` union + CHECK in the table (0010) + `phase4-interfaces.test.ts` line ~500 pins the CHECK text | rebuild in 0016; edit that one expected string. |
| Rewrap | `rewrap.ts` loops `message_key` and conditional UPDATE of `brief_invitation` wraps | add a third loop for `skill_install` (same conditional pattern). |
| Download headers | `messageOriginalGet`: `nosniff`, `CSP default-src 'none'; sandbox`, `no-store`, `Content-Disposition: attachment` | reuse for `/skills/:id/telecharger` with `application/zip`. |
| Vault cap | `MAX_CIPHERTEXT_BYTES = 1 000 000` | 100 000-byte skill sealed as JSON stays far below (worst case about 2× for escapes). |
| Installer guidance | `pages/installer.tsx` lines 165-175 and the Claude Code rule list near 431 | add « Partager une skill » (S24). |
| Nav | `NAV_ITEMS` pinned with `toEqual` in `phase41-interfaces` and `phase6-interfaces` | no new nav item (S19). |
| CSS classes | `test/helpers/css-classes.ts` class set, `design-invariants.test.ts` | new classes added on purpose (UI-SPEC D150). |
| `/securite` | `test/securite.test.ts` `H2_SEQUENCE` | insert « Skills reçues » (test edit). |
| Tool names in answers | `CONNECTOR_TOOL_NAMES` in `test/helpers/compromised-model.ts` | add `share_skill`. |
| Forbidden names | `FORBIDDEN_NAME` in `tool-surface.test.ts` | made stricter: add `install|activ|enable|apply` (`share_skill` passes). |

## 2. Stored ZIP (PKWARE APPNOTE 6.3.x, HIGH)

All integers little-endian. Entries: `<name>/` (directory) then `<name>/SKILL.md`.

| Record | Layout |
|--------|--------|
| Local file header (30 + n) | `50 4B 03 04` · version needed `20` (u16) · flags `0` · method `0` (stored) · mod time (u16) · mod date (u16) · CRC-32 (u32) · compressed size (u32) · uncompressed size (u32) · name length (u16) · extra length `0` · name · data |
| Central directory header (46 + n) | `50 4B 01 02` · version made by `20` (MS-DOS, upper byte 0) · version needed `20` · flags `0` · method `0` · time · date · CRC · sizes · name length · extra `0` · comment `0` · disk start `0` · internal attributes `0` · external attributes (`0x10` for the directory, `0` for the file) · offset of the local header · name |
| End of central directory (22) | `50 4B 05 06` · disk `0` · disk of CD `0` · entries on disk · total entries · CD size · CD offset · comment length `0` |

- DOS time `(hour << 11) | (minute << 5) | (second >> 1)`, date `((year - 1980) << 9) | (month << 5) | day`, from the UTC fields of the message creation time (deterministic bytes for one message).
- Directory entry: CRC 0, sizes 0, name ends with `/`.
- CRC-32: reflected polynomial `0xEDB88320`, init `0xFFFFFFFF`, final XOR `0xFFFFFFFF`. Test vectors: `""` → `0x00000000`, `"123456789"` → `0xCBF43926`, `"The quick brown fox jumps over the lazy dog"` → `0x414FA339`.
- Names are `[a-z0-9-]` plus `/SKILL.md`: ASCII, so the UTF-8 flag (bit 11) stays 0. No ZIP64 (sizes far below 4 GiB), no data descriptor (bit 3 off: sizes known).
- Verification: an independent reader in `test/helpers/zip-reader.ts` (parses EOCD, then central directory, then local headers, checks CRC with its own table) and a `node --test` script running `unzip -t` and `python3 -I -m zipfile -t` on a generated file (both available in the session environment: `/usr/bin/unzip`, `/usr/local/bin/python3`). Node type stripping runs `packages/shared` directly (erasable TypeScript rule of 08-01).
- Library alternative considered: `fflate` (compression and reading); not needed for writing one stored entry. Deferred to tranche C when a `.zip` must be read, with its npm legitimacy check then.

## 3. Frontmatter subset grammar (decision S3)

```
file        := "---" LF header "---" (LF | EOF) body
header      := { blank | entry }
entry       := key ":" ( SP scalar | SP block-indicator LF block-lines | "" LF map-lines )   ; map only for metadata
key         := [A-Za-z0-9_-]+ at column 0
scalar      := plain | single-quoted | double-quoted
plain       := first char not in  [ ] { } & * ! | > ' " % @ ` # ,  and no ": " and no " #"
single      := "'" ( any but "'" | "''" )* "'"
double      := '"' ( any but '"' and "\" | '\"' | "\\" )* '"'
block       := "|" | ">" | "|-" | ">-"            ; description, license, compatibility only
block-lines := lines indented by the same >= 1 spaces (no tab); a blank line keeps a newline
map-lines   := lines "  key: scalar" with the same indentation (metadata only), key [A-Za-z0-9_.-]{1,64}
```

Refused anywhere in the header with « syntaxe non acceptée » and the line number: comment lines, tabs used for indentation, `&` anchors, `*` aliases, `!` tags, flow collections `[` `{`, sequences `- `, `---` or `...` inside, a key repeated (own rule « champ en double »). The header must close within the first 200 lines. Classification happens on the key before its value is parsed, so `allowed-tools: [Bash]` is refused as « champ de pouvoir » (named) rather than as a syntax error.

Folding of block scalars (`>`): lines joined with one space, blank lines kept as newlines; literal (`|`): newlines kept; `-` chomping removes the final newline. The folded value is what is length-checked and compared for version matching (the name is never a block scalar).

## 4. Line diff (decision S6)

Myers' O(ND) greedy algorithm on arrays of lines (`text.split("\n")` after removing the final LF), with a `maxEdits` bound (2 000): when D exceeds the bound the function returns `{ ok: false, reason: "too_many_changes" }` before building a trace. Output: an array of `{ op: "same" | "add" | "del", text, oldLine?, newLine? }` in order. The page shows two lines of context around each change and folds the rest (« … {n} lignes inchangées »). Test vectors: identical, empty to text, text to empty, the classic `ABCABBA` / `CBABAC` (D = 5), a one-line change in 3 000 lines (fast), 2 001 changes (refused).

## 5. Multipart deposit in a Worker (S17)

- Read `Content-Length` (and, when absent, stop after 300 000 bytes while reading) before `c.req.parseBody()`; above the bound: 413 page « Le fichier dépasse 100 Ko. » with no parse.
- `parseBody()` gives `File` for a file input; `await file.arrayBuffer()`, then `new TextDecoder("utf-8", { fatal: true })` (refusal rule « encodage » on a throw). The file name is checked case-insensitively against `SKILL.md`; a name ending in `.zip` gets the explicit « pas une archive » sentence.
- Exactly one source: a file and a non-empty textarea together are refused (« choisissez l'une des deux façons »).
- `isSameOriginPost` applies to multipart posts as to urlencoded ones.

## 6. Pitfalls

| # | Pitfall | Avoidance |
|---|---------|-----------|
| P1 | The generic acceptance route accepts a skill without an install row → Claude reads it and no hold applies | S10: the accept statement excludes `canon_v = 3`; a test posts `/accepter` on a skill and proves nothing changed. |
| P2 | A clear `name` column would put content outside the Vault | S14: names are compared by opening the person's own installed copies from that sender. |
| P3 | The hold lifts when the sender withdraws, while the skill is still in Claude | S11: only `removed_at` (the person) or `replaced_at` (a newer install) end an install's hold. |
| P4 | `set_reminders` refusal text speaks of a 2 h window while the cause is a skill | cause-aware texts in `model-text.ts`. |
| P5 | The held-answer « Raison » line claims a read that did not happen | cause-aware reason lines for `send_message`, the invitation branch and the confirmation page. |
| P6 | A skill message expires (30 days) and the `.zip` or the diff disappears | S9: sealed installed copy in `skill_install`. |
| P7 | Rotation of the master key leaves the installed copies on an old key | S9: `rewrap.ts` third loop, tested in `vault.test.ts`. |
| P8 | The notification rebuild drops an index or a default | copy the current `CREATE TABLE` from `sqlite_master` at execution (0010 pattern), keep `notification_pair_idx` and every index listed by `sqlite_master` for that table; the test of 0016 compares the index list before and after. |
| P9 | A model-facing sentence echoes the skill name (attacker-chosen even within `[a-z0-9-]`) | S16: no name outside the markers; `assertServerAuthoredText` on every skill answer. |
| P10 | Heuristic flags presented as a verdict | UI-SPEC D136: count + « ne garantit rien », never « sûr », no success colour or check icon. |
| P11 | A huge skill makes the preview page heavy | 100 000 bytes max; one `<li>` per line; no syntax highlighting. |
| P12 | Diff CPU on two 100 KB files | Myers bounded by `maxEdits`; tested at 3 000 lines. |

## Validation Architecture

| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd, D1/KV per file); `node --test` for scripts (copier, push scripts, and new `scripts/skill-zip.test.ts`) |
| Quick run | `pnpm --filter @relay/server exec vitest run test/<file>.test.ts` |
| Full suite | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |
| Migrations | `pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local` (local only) |
| Real HTTP | `bash apps/server/scripts/smoke-local.sh` (09-10 adds the skill steps) |
| Time travel | `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` — hold at t0 + 2 h + 1 min and t0 + 40 days; message expiry vs installed copy |
| External tools in tests | `unzip`, `python3` (node script test only) |

Requirement → test map: SKILL-01 criterion 1 → `skill-model.test.ts`, `skill-core.test.ts`, `skill-tracer.test.ts`, `skill-deposit.test.ts`; criterion 2 → `skill-install.test.ts`, `skill-reads.test.ts`, `tool-surface.test.ts`; criterion 3 → `skill-zip.test.ts` (vitest + node), `skill-install.test.ts`; criterion 4 → `skill-hold.test.ts` (fake clock); criterion 5 → `skill-versions.test.ts`, `skill-withdraw.test.ts`; I3/I5/I6 → `assume-breach.test.ts` (skill describe), `skill-log-canary.test.ts`, `no-plaintext.test.ts`.

## Sources
- Code at `a1e19a9` (HIGH): files listed in §1.
- PKWARE APPNOTE.TXT 6.3.10, sections 4.3.7, 4.3.12, 4.3.16, 4.4 (HIGH, stable format).
- CRC-32 check values: ISO-HDLC / IEEE 802.3 catalogue entry « CRC-32 » (check `0xCBF43926`) (HIGH).
- E. Myers, « An O(ND) Difference Algorithm and Its Variations », Algorithmica 1986 (HIGH).
- `.planning/research/SKILLS-SHARING.md` (platform facts, import steps, M1-M14).
