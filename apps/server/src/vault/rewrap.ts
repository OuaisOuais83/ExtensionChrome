// Key rotation job (plan 03-09, SEC-01): wraps every data key under the current master key so an
// old key can be removed from the keyring. Only wraps are rewritten (message_key rows, and, since
// plan 06-11, the wrap a held invitation brief keeps on its own row, and, since plan 09-09, the wrap
// of the sealed copy of an installed skill, and, since plan 10-12, the wrap a held request keeps on its
// own row); a ciphertext is never read or written here. The job is idempotent and resumable: each message is one D1 batch that adds the new
// wrap and removes the old one only if the new one exists, and each invitation is one conditional
// UPDATE that replaces the wrap in place, so a message or an invitation always keeps a usable
// wrap, whatever fails and whenever the job stops.
import { pendingSubject } from "../core/policy/egress.ts";
import { installSubject } from "../core/skill-install.ts";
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

async function countInvitations(
  db: D1Database,
  where: string,
  binds: readonly unknown[],
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM brief_invitation WHERE wrap IS NOT NULL AND ${where}`,
    )
    .bind(...binds)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

interface InvitationWrapRow {
  id: string;
  message_id: string;
  wrap_ref: string;
  wrap: unknown;
}

// The wrap of every held invitation brief (plan 06-11, decision P9). A held brief keeps its one
// wrap on its own row (wrap_ref, wrap) until the sender's confirmation copies it into message_key,
// so the message_key walk above never sees it, and a key removed from the ring while a brief is
// still held would strand that brief. Same rules as the walk above:
//   - only rows that still hold a wrap (an erased brief has none and is left alone) under a key
//     the ring still holds are selected, so unknown keys cannot starve the others;
//   - the new wrap binds the message id the brief will carry (the invitation's message_id), the
//     same AAD the release batch relies on;
//   - the replacement is ONE statement that acts only while the row still holds the old wrap: if
//     the invitation was closed or released in between, nothing changes; there is no moment at
//     which the row holds no wrap;
//   - a wrap whose key is not in the ring is counted as orphaned and never deleted.
async function rewrapInvitations(
  db: D1Database,
  ring: Keyring,
  limit: number,
): Promise<RewrapResult> {
  const known = [...ring.keks.keys()];
  const stale = known.filter((kid) => kid !== ring.current);
  let rewrapped = 0;

  if (stale.length > 0 && limit > 0) {
    const marks = stale.map((_, index) => `?${index + 2}`).join(", ");
    const rows = await db
      .prepare(
        `SELECT id, message_id, wrap_ref, wrap FROM brief_invitation
          WHERE wrap IS NOT NULL AND wrap_ref IN (${marks})
          ORDER BY id LIMIT ?1`,
      )
      .bind(limit, ...stale)
      .all<InvitationWrapRow>();
    for (const row of rows.results) {
      let next: KeyWrap;
      try {
        next = await rewrapKey(ring, row.message_id, {
          kind: "kms",
          keyRef: row.wrap_ref,
          wrapped: new Uint8Array(row.wrap as ArrayBuffer | number[]),
        });
      } catch {
        // A wrap that does not open is left as it is and counted as remaining.
        continue;
      }
      try {
        const result = await db
          .prepare(
            `UPDATE brief_invitation
                SET wrap = ?3, wrap_ref = ?4
              WHERE id = ?1 AND wrap_ref = ?2 AND wrap IS NOT NULL`,
          )
          .bind(row.id, row.wrap_ref, blob(next.wrapped), next.keyRef)
          .run();
        rewrapped += result.meta.changes ?? 0;
      } catch {
        // The store is failing: stop here, the next run resumes (the old wrap is still in place).
        break;
      }
    }
  }

  const marks = known.map((_, index) => `?${index + 1}`).join(", ");
  const orphaned = await countInvitations(
    db,
    `wrap_ref NOT IN (${marks})`,
    known,
  );
  const remaining = await countInvitations(db, "wrap_ref <> ?1", [
    ring.current,
  ]);
  return { rewrapped, orphaned, remaining };
}

async function countHeld(
  db: D1Database,
  where: string,
  binds: readonly unknown[],
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM pending_send WHERE status = 'pending' AND wrap IS NOT NULL AND ${where}`,
    )
    .bind(...binds)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

interface HeldWrapRow {
  id: string;
  wrap_ref: string;
  wrap: unknown;
}

// The wrap of every held request (plan 10-12, decision G29): a request waiting for the web
// confirmation (a brief, a reply, a skill, a version, an invitation brief or a list send) keeps its
// sealed text and its one wrap on its own row, bound to the request id, until it is confirmed,
// refused or expired, so the message_key walk never sees it. The request lives at most thirty
// minutes, but a key removed from the ring in that window would strand it. Same rules as the held
// invitation briefs above: only pending rows that still hold a wrap under a key the ring still
// holds are selected, the replacement is one statement that acts only while the row still holds the
// old wrap, and a wrap under an unknown key is counted as orphaned and never deleted.
async function rewrapHeldRequests(
  db: D1Database,
  ring: Keyring,
  limit: number,
): Promise<RewrapResult> {
  const known = [...ring.keks.keys()];
  const stale = known.filter((kid) => kid !== ring.current);
  let rewrapped = 0;

  if (stale.length > 0 && limit > 0) {
    const marks = stale.map((_, index) => `?${index + 2}`).join(", ");
    const rows = await db
      .prepare(
        `SELECT id, wrap_ref, wrap FROM pending_send
          WHERE status = 'pending' AND wrap IS NOT NULL AND wrap_ref IN (${marks})
          ORDER BY id LIMIT ?1`,
      )
      .bind(limit, ...stale)
      .all<HeldWrapRow>();
    for (const row of rows.results) {
      let next: KeyWrap;
      try {
        next = await rewrapKey(ring, pendingSubject(row.id), {
          kind: "kms",
          keyRef: row.wrap_ref,
          wrapped: new Uint8Array(row.wrap as ArrayBuffer | number[]),
        });
      } catch {
        // A wrap that does not open is left as it is and counted as remaining.
        continue;
      }
      try {
        const result = await db
          .prepare(
            `UPDATE pending_send
                SET wrap = ?3, wrap_ref = ?4
              WHERE id = ?1 AND wrap_ref = ?2 AND wrap IS NOT NULL AND status = 'pending'`,
          )
          .bind(row.id, row.wrap_ref, blob(next.wrapped), next.keyRef)
          .run();
        rewrapped += result.meta.changes ?? 0;
      } catch {
        // The store is failing: stop here, the next run resumes (the old wrap is still in place).
        break;
      }
    }
  }

  const marks = known.map((_, index) => `?${index + 1}`).join(", ");
  const orphaned = await countHeld(db, `wrap_ref NOT IN (${marks})`, known);
  const remaining = await countHeld(db, "wrap_ref <> ?1", [ring.current]);
  return { rewrapped, orphaned, remaining };
}

async function countInstalls(
  db: D1Database,
  where: string,
  binds: readonly unknown[],
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM skill_install WHERE wrap IS NOT NULL AND ${where}`,
    )
    .bind(...binds)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

interface InstallWrapRow {
  id: string;
  wrap_ref: string;
  wrap: unknown;
}

// The wrap of every installed skill copy (plan 09-09, decision I1, threat T-09-47). An install keeps
// its own wrap on its own row, bound to the subject skl_<install id>, so the message_key walk never
// sees it, and a key removed from the ring while an install still holds its copy would strand the
// archive and the version diff. The rules are the ones of the held invitations above: only rows that
// still hold a wrap (a purged copy has none) under a key the ring still holds are selected; the new
// wrap binds the install's subject; the replacement is ONE conditional in-place UPDATE that acts only
// while the row still holds the old wrap (a copy purged or replaced in between changes nothing); a
// wrap whose key is not in the ring is counted as orphaned and never deleted.
async function rewrapInstalls(
  db: D1Database,
  ring: Keyring,
  limit: number,
): Promise<RewrapResult> {
  const known = [...ring.keks.keys()];
  const stale = known.filter((kid) => kid !== ring.current);
  let rewrapped = 0;

  if (stale.length > 0 && limit > 0) {
    const marks = stale.map((_, index) => `?${index + 2}`).join(", ");
    const rows = await db
      .prepare(
        `SELECT id, wrap_ref, wrap FROM skill_install
          WHERE wrap IS NOT NULL AND wrap_ref IN (${marks})
          ORDER BY id LIMIT ?1`,
      )
      .bind(limit, ...stale)
      .all<InstallWrapRow>();
    for (const row of rows.results) {
      let next: KeyWrap;
      try {
        next = await rewrapKey(ring, installSubject(row.id), {
          kind: "kms",
          keyRef: row.wrap_ref,
          wrapped: new Uint8Array(row.wrap as ArrayBuffer | number[]),
        });
      } catch {
        // A wrap that does not open is left as it is and counted as remaining.
        continue;
      }
      try {
        const result = await db
          .prepare(
            `UPDATE skill_install
                SET wrap = ?3, wrap_ref = ?4
              WHERE id = ?1 AND wrap_ref = ?2 AND wrap IS NOT NULL`,
          )
          .bind(row.id, row.wrap_ref, blob(next.wrapped), next.keyRef)
          .run();
        rewrapped += result.meta.changes ?? 0;
      } catch {
        // The store is failing: stop here, the next run resumes (the old wrap is still in place).
        break;
      }
    }
  }

  const marks = known.map((_, index) => `?${index + 1}`).join(", ");
  const orphaned = await countInstalls(db, `wrap_ref NOT IN (${marks})`, known);
  const remaining = await countInstalls(db, "wrap_ref <> ?1", [ring.current]);
  return { rewrapped, orphaned, remaining };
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

  // The held invitation briefs, after the messages, with a budget of their own so that a long
  // backlog of messages cannot starve them. A failure here never undoes or hides the messages above:
  // wraps that could not be looked at keep the removal of the old key blocked (remaining is not
  // zero), exactly as an unreadable wrap does.
  let held: RewrapResult;
  try {
    held = await rewrapInvitations(db, ring, limit);
  } catch {
    held = { rewrapped: 0, orphaned: 0, remaining: 1 };
  }
  // The installed skill copies, with a budget of their own and the same failure rule.
  let installs: RewrapResult;
  try {
    installs = await rewrapInstalls(db, ring, limit);
  } catch {
    installs = { rewrapped: 0, orphaned: 0, remaining: 1 };
  }
  // The requests waiting for the web confirmation, with a budget of their own and the same rule.
  let requests: RewrapResult;
  try {
    requests = await rewrapHeldRequests(db, ring, limit);
  } catch {
    requests = { rewrapped: 0, orphaned: 0, remaining: 1 };
  }
  return {
    rewrapped:
      rewrapped + held.rewrapped + installs.rewrapped + requests.rewrapped,
    orphaned: orphaned + held.orphaned + installs.orphaned + requests.orphaned,
    remaining:
      remaining + held.remaining + installs.remaining + requests.remaining,
  };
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
