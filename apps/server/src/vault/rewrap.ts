// Key rotation job (plan 03-09, SEC-01): wraps every data key under the current master key so an
// old key can be removed from the keyring. Only message_key rows are rewritten; a ciphertext is
// never read or written here. The job is idempotent and resumable: each message is one D1 batch
// that adds the new wrap and removes the old one only if the new one exists, so a message always
// keeps at least one wrap, whatever fails and whenever the job stops.
import { logEvent } from "../log.ts";
import {
  type Keyring,
  type KeyWrap,
  keyringFromEnv,
  rewrapKey,
} from "./vault.ts";

// One run does at most this many messages; the hourly cron resumes where the last one stopped.
const BATCH_LIMIT = 200;

export interface RewrapResult {
  // Wraps moved to the current key in this run.
  rewrapped: number;
  // Wraps whose key is not in the ring (removed too early): left untouched, they fail closed.
  orphaned: number;
  // Wraps still not under the current key after the run (orphans included).
  remaining: number;
}

interface WrapRow {
  message_id: string;
  key_ref: string;
  wrapped: unknown;
}

function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

async function count(
  db: D1Database,
  where: string,
  binds: readonly unknown[],
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM message_key WHERE kind = 'kms' AND ${where}`,
    )
    .bind(...binds)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function rewrapPending(
  db: D1Database,
  ring: Keyring,
  limit: number,
): Promise<RewrapResult> {
  const known = [...ring.keks.keys()];
  const stale = known.filter((kid) => kid !== ring.current);
  let rewrapped = 0;

  if (stale.length > 0 && limit > 0) {
    // Only wraps whose key the ring still holds are selected, so orphans cannot starve them.
    const marks = stale.map((_, index) => `?${index + 2}`).join(", ");
    const rows = await db
      .prepare(
        `SELECT message_id, key_ref, wrapped FROM message_key
          WHERE kind = 'kms' AND key_ref IN (${marks})
          ORDER BY message_id LIMIT ?1`,
      )
      .bind(limit, ...stale)
      .all<WrapRow>();
    for (const row of rows.results) {
      let next: KeyWrap;
      try {
        next = await rewrapKey(ring, row.message_id, {
          kind: "kms",
          keyRef: row.key_ref,
          wrapped: new Uint8Array(row.wrapped as ArrayBuffer | number[]),
        });
      } catch {
        // A wrap that does not open is left as it is and counted as remaining.
        continue;
      }
      try {
        await db.batch([
          db
            .prepare(
              `INSERT OR IGNORE INTO message_key (message_id, kind, key_ref, wrapped, created_at)
               SELECT ?1, 'kms', ?2, ?3, ?4
                WHERE EXISTS (SELECT 1 FROM message WHERE id = ?1)`,
            )
            .bind(row.message_id, next.keyRef, blob(next.wrapped), Date.now()),
          // The old wrap goes only when the new one is there: never a message without a wrap.
          db
            .prepare(
              `DELETE FROM message_key
                WHERE message_id = ?1 AND kind = 'kms' AND key_ref = ?2
                  AND EXISTS (
                    SELECT 1 FROM message_key
                     WHERE message_id = ?1 AND kind = 'kms' AND key_ref = ?3)`,
            )
            .bind(row.message_id, row.key_ref, next.keyRef),
        ]);
        rewrapped += 1;
      } catch {
        // The store is failing: stop here, the next run resumes (nothing was half written).
        break;
      }
    }
  }

  const marks = known.map((_, index) => `?${index + 1}`).join(", ");
  const orphaned = await count(db, `key_ref NOT IN (${marks})`, known);
  const remaining = await count(db, "key_ref <> ?1", [ring.current]);
  return { rewrapped, orphaned, remaining };
}

// Hourly entry point. Never throws, never logs anything but counts: a broken keyring or an
// unavailable database ends as a line without them and the next run tries again.
export async function runVaultMaintenance(
  env: Pick<Env, "DB" | "VAULT_KEYRING">,
): Promise<void> {
  try {
    const ring = await keyringFromEnv(env);
    const result = await rewrapPending(env.DB, ring, BATCH_LIMIT);
    logEvent({ event: "vault_rewrap", ...result });
  } catch {
    logEvent({ event: "vault_rewrap", rewrapped: 0 });
  }
}
