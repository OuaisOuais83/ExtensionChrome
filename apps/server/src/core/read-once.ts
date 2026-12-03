// Read once (plan 10-05, BRIEF-04, 10-CONTEXT G18 and F9). A read-once brief is announced before it
// is read; its text is handed to exactly one reader, on the web or to the recipient's Claude, and
// is erased from the service in the very batch that records the read. The only path to the text of
// a read-once message is consumeReadOnce: markTransmitted never hands it (read_once = 0 in its
// WHERE, T-10-23).
//
// The order is the guarantee (research §4, orchestrator correction B6): the content is opened and
// proven against the receipt hash IN MEMORY, the caller may build what it will return (and refuse
// to, for a text its answer would cut), and only then does one batch erase. The UPDATE decides who
// reads (the recipient, read_once = 1, read_at IS NULL, an open state, the validity and the
// presence of the ciphertext are all in its WHERE): only the call whose UPDATE changed one row
// returns the text (T-10-20). The key wraps are deleted in the same batch, conditioned on that
// erasure.
import { type Brief, canonicalContent } from "@relay/shared";
import { logEvent } from "../log.ts";
import {
  bodyOf,
  PAGE_MAX_BYTES,
  PAGE_MAX_CHARS,
  pageCount,
} from "../read/paginate.ts";
import { sanitizeForModel } from "../read/sanitize.ts";
import type { Keyring } from "../vault/vault.ts";
import { type OpenedMessage, readAccepted } from "./messages.ts";

type Opened = Extract<OpenedMessage, { ok: true }>;

export interface ConsumeOptions {
  // Where the read happens: the logged surface of the event.
  surface: "tool" | "web";
  // What the caller will return, built from the opened content BEFORE anything is erased. A null
  // answer means the content cannot be handed over whole by this surface: nothing is erased and
  // the result is « not_displayable » (B6: a read-once text is never lost half read). It may be
  // asynchronous (the web page reads its thread and renders its HTML here, finding 3 of
  // 2026-12-03): it is awaited, and a render that throws or rejects erases nothing either.
  render?: (opened: Opened) => string | null | Promise<string | null>;
}

export type ConsumeResult =
  | {
      ok: true;
      opened: Opened;
      // What `render` built, null when the caller gave none.
      rendered: string | null;
    }
  // Another read already consumed it (the loser of a race, a replay).
  | { ok: false; reason: "already_read" }
  // Not this reader's, not a read-once brief, not open, past its validity, or damaged: nothing was
  // read and nothing was erased.
  | { ok: false; reason: "unavailable" }
  // The caller's render refused: the text is intact on the server.
  | { ok: false; reason: "not_displayable" };

interface ReceiptRow {
  content_sha256: string;
}

export async function consumeReadOnce(
  db: D1Database,
  ring: Keyring,
  id: string,
  recipientId: string,
  now: number,
  options: ConsumeOptions,
): Promise<ConsumeResult> {
  // The same conditions as the UPDATE below, read first: the receipt hash to prove, and the
  // reason of a refusal when there is no such row.
  const receipt = await db
    .prepare(
      `SELECT content_sha256 FROM message
        WHERE id = ?1 AND recipient_id = ?2 AND read_once = 1 AND read_at IS NULL
          AND state = 'accepted' AND expires_at > ?3 AND ciphertext IS NOT NULL`,
    )
    .bind(id, recipientId, now)
    .first<ReceiptRow>();
  if (!receipt) {
    return (await alreadyRead(db, id, recipientId))
      ? lost(options.surface)
      : { ok: false, reason: "unavailable" };
  }
  const opened = await readAccepted(db, ring, id);
  // Only a brief without actions is ever read once; anything else fails closed, text untouched.
  if (
    !opened.ok ||
    opened.recomputedSha256 !== receipt.content_sha256 ||
    opened.content.kind !== "brief" ||
    opened.content.actions !== undefined
  ) {
    return { ok: false, reason: "unavailable" };
  }
  let rendered: string | null = null;
  if (options.render !== undefined) {
    rendered = await options.render(opened);
    if (rendered === null) {
      return { ok: false, reason: "not_displayable" };
    }
  }
  // One batch: the erasure and the read mark are one UPDATE, the key wraps go with it only when
  // that UPDATE erased this very row at this very instant.
  const [erase] = await db.batch([
    db
      .prepare(
        `UPDATE message
            SET state = 'read', read_at = ?1, ciphertext = NULL, purged_at = ?1
          WHERE id = ?2 AND recipient_id = ?3 AND read_once = 1 AND read_at IS NULL
            AND state = 'accepted' AND expires_at > ?1 AND ciphertext IS NOT NULL`,
      )
      .bind(now, id, recipientId),
    db
      .prepare(
        `DELETE FROM message_key
          WHERE message_id = ?1
            AND EXISTS (SELECT 1 FROM message
                         WHERE id = ?1 AND read_once = 1 AND ciphertext IS NULL
                           AND read_at = ?2 AND purged_at = ?2 AND state = 'read')`,
      )
      .bind(id, now),
  ]);
  if ((erase?.meta.changes ?? 0) !== 1) {
    return lost(options.surface);
  }
  logEvent({
    event: "read_once",
    readOnceOutcome: "consumed",
    surface: options.surface,
  });
  return { ok: true, opened, rendered };
}

// Whether the message is a read-once brief of this recipient that a read already consumed.
async function alreadyRead(
  db: D1Database,
  id: string,
  recipientId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS done FROM message
        WHERE id = ?1 AND recipient_id = ?2 AND read_once = 1 AND read_at IS NOT NULL`,
    )
    .bind(id, recipientId)
    .first<{ done: number }>();
  return row !== null;
}

function lost(surface: "tool" | "web"): ConsumeResult {
  logEvent({
    event: "read_once",
    readOnceOutcome: "already_read",
    surface,
  });
  return { ok: false, reason: "already_read" };
}

// The room an answer keeps for the frame around the text of a brief (the facts, the markers, the
// counters): chars and bytes. The real frame is under 1 500 of each (an address of at most 254
// characters, a filtered name, the sha256, the product name); the margin makes a size that fits
// here fit the real answer too.
const FRAME_ALLOWANCE = 3_000;

// Whether the whole of a read-once brief reaches Claude in ONE answer (orchestrator correction B6):
// the brief is sanitised exactly as open_message does, and the sanitised body and title, with the
// frame allowance, must be within the character and byte caps of an answer. Decided at send time,
// so that the sender hears « trop volumineux » before sending; open_message keeps its own guard
// (consumeReadOnce's render) for a sanitiser that changed since.
export function readOnceFitsOnePage(brief: Brief): boolean {
  const canonical = canonicalContent({ kind: "brief", brief });
  if (pageCount([...canonical].length) !== 1) {
    return false;
  }
  const encoder = new TextEncoder();
  const body = sanitizeForModel(bodyOf(canonical)).text;
  const title = sanitizeForModel(brief.title).text;
  const chars = [...body].length + [...title].length + FRAME_ALLOWANCE;
  const bytes =
    encoder.encode(body).length +
    encoder.encode(title).length +
    FRAME_ALLOWANCE;
  return chars <= PAGE_MAX_CHARS && bytes <= PAGE_MAX_BYTES;
}
