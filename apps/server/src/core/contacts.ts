// Contacts by invitation (plan 03-06, CONT-01 first half): the inviter's link, shown once, and
// the invitee's decision. Owner decision O1: acceptance creates no contact, the inviter still
// has to confirm (03-07). The raw link is a bearer secret: only its SHA-256 is stored, the raw
// value travels between the POST and its single display inside a sealed, bound, short-lived
// ticket, and nothing here logs it.
import { z } from "zod";
import { type Keyring, openTicket, sealTicket } from "../vault/vault.ts";

export const INVITATION_TTL_DAYS = 7;
export const INVITATION_OPEN_MAX = 10;
export const INVITATION_CREATE_PER_MINUTE = 5;
export const INVITATION_DISPLAY_TTL_MINUTES = 10;

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const INVITATION_ID_PATTERN = /^inv_[A-Za-z0-9_-]{22}$/;

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const DISPLAY_PURPOSE = "invite-display";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// A 256-bit token needs no slow hash: it cannot be guessed, only the lookup must be exact.
export async function hashToken(token: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  );
  let hex = "";
  for (const byte of digest) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

// How many links of this user can still be used: the number the cap counts.
export async function openInvitationsCount(
  db: D1Database,
  userId: string,
  now: number,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT count(*) AS n FROM contact_invitation
        WHERE inviter_id = ?1 AND state = 'open' AND expires_at > ?2`,
    )
    .bind(userId, now)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export type CreateInvitationResult =
  | { ok: true; ticket: string; expiresAt: number }
  | { ok: false; reason: "cap" | "rate" };

// The two limits and the row are one statement: D1 serialises writes, so the counts and the
// insert are one atomic step and parallel requests can never exceed either limit. A count read
// followed by a separate insert would let a burst through.
export async function createInvitation(
  db: D1Database,
  ring: Keyring,
  inviterId: string,
  now: number,
): Promise<CreateInvitationResult> {
  const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const id = `inv_${toBase64Url(crypto.getRandomValues(new Uint8Array(16)))}`;
  const expiresAt = now + INVITATION_TTL_DAYS * DAY_MS;
  const written = await db
    .prepare(
      `INSERT INTO contact_invitation (id, inviter_id, token_hash, state, created_at, expires_at)
       SELECT ?1, ?2, ?3, 'open', ?4, ?5
        WHERE (SELECT count(*) FROM contact_invitation
                WHERE inviter_id = ?2 AND state = 'open' AND expires_at > ?4) < ?6
          AND (SELECT count(*) FROM contact_invitation
                WHERE inviter_id = ?2 AND created_at > ?7) < ?8`,
    )
    .bind(
      id,
      inviterId,
      await hashToken(token),
      now,
      expiresAt,
      INVITATION_OPEN_MAX,
      now - MINUTE_MS,
      INVITATION_CREATE_PER_MINUTE,
    )
    .run();
  if (written.meta.changes !== 1) {
    // Nothing was written. One read only chooses which sentence to show.
    const open = await openInvitationsCount(db, inviterId, now);
    return { ok: false, reason: open >= INVITATION_OPEN_MAX ? "cap" : "rate" };
  }
  const ticket = await sealTicket(
    ring,
    DISPLAY_PURPOSE,
    inviterId,
    JSON.stringify({
      i: id,
      t: token,
      e: now + INVITATION_DISPLAY_TTL_MINUTES * MINUTE_MS,
    }),
  );
  return { ok: true, ticket, expiresAt };
}

const DisplayPayload = z.strictObject({
  i: z.string().regex(INVITATION_ID_PATTERN),
  t: z.string().regex(TOKEN_PATTERN),
  e: z.number().int(),
});

export type ConsumeDisplayResult =
  | { ok: true; token: string; expiresAt: number }
  | { ok: false };

// The one documented exception to « GET never writes »: the ticket URL only ever travels in the
// inviter's own redirect, and consuming it is what makes a refresh harmless. The conditional
// UPDATE is the consumption: of several concurrent opens exactly one changes the row.
export async function consumeDisplay(
  db: D1Database,
  ring: Keyring,
  viewerId: string,
  ticket: string,
  now: number,
): Promise<ConsumeDisplayResult> {
  const clear = await openTicket(ring, DISPLAY_PURPOSE, viewerId, ticket);
  if (clear === null) {
    return { ok: false };
  }
  let payload: z.infer<typeof DisplayPayload>;
  try {
    payload = DisplayPayload.parse(JSON.parse(clear));
  } catch {
    return { ok: false };
  }
  if (payload.e <= now) {
    return { ok: false };
  }
  const row = await db
    .prepare(
      `UPDATE contact_invitation SET displayed_at = ?1
        WHERE id = ?2 AND inviter_id = ?3 AND token_hash = ?4
          AND displayed_at IS NULL AND state = 'open' AND expires_at > ?1
        RETURNING expires_at`,
    )
    .bind(now, payload.i, viewerId, await hashToken(payload.t))
    .first<{ expires_at: number }>();
  return row
    ? { ok: true, token: payload.t, expiresAt: row.expires_at }
    : { ok: false };
}
