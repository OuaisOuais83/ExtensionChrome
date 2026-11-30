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

export interface InvitationView {
  id: string;
  inviterEmail: string;
  inviterName: string;
  createdAt: number;
  expiresAt: number;
}

export type InvitationForViewer =
  | { kind: "invalid" }
  | { kind: "own" }
  | { kind: "already_contacts" }
  | { kind: "already_accepted" }
  | { kind: "open"; invitation: InvitationView };

interface InvitationLookup {
  id: string;
  inviter_id: string;
  invitee_id: string | null;
  state: string;
  created_at: number;
  expires_at: number;
  inviter_email: string;
  inviter_name: string;
}

async function hasActiveContact(
  db: D1Database,
  ownerId: string,
  otherId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found FROM contact
        WHERE owner_id = ?1 AND contact_user_id = ?2 AND status = 'active'`,
    )
    .bind(ownerId, otherId)
    .first<{ found: number }>();
  return row !== null;
}

// What the signed-in viewer may learn about the link. Reads only: GET never writes (mail
// scanners and link previews fetch it). An unknown, malformed, expired, declined or foreign
// link is one answer, so the page is no oracle on tokens.
export async function getInvitationForViewer(
  db: D1Database,
  token: string,
  viewerId: string,
  now: number,
): Promise<InvitationForViewer> {
  if (!TOKEN_PATTERN.test(token)) {
    return { kind: "invalid" };
  }
  const row = await db
    .prepare(
      `SELECT ci.id, ci.inviter_id, ci.invitee_id, ci.state, ci.created_at, ci.expires_at,
              u."email" AS inviter_email, u."name" AS inviter_name
         FROM contact_invitation ci JOIN "user" u ON u."id" = ci.inviter_id
        WHERE ci.token_hash = ?1`,
    )
    .bind(await hashToken(token))
    .first<InvitationLookup>();
  if (!row) {
    return { kind: "invalid" };
  }
  const live =
    row.state === "open" ? row.expires_at > now : row.state === "claimed";
  if (live && row.inviter_id === viewerId) {
    return { kind: "own" };
  }
  if (row.state === "claimed" && row.invitee_id === viewerId) {
    return { kind: "already_accepted" };
  }
  if (row.state === "confirmed" && row.invitee_id === viewerId) {
    return (await hasActiveContact(db, viewerId, row.inviter_id))
      ? { kind: "already_contacts" }
      : { kind: "invalid" };
  }
  if (row.state !== "open" || !live) {
    return { kind: "invalid" };
  }
  if (await hasActiveContact(db, viewerId, row.inviter_id)) {
    return { kind: "already_contacts" };
  }
  return {
    kind: "open",
    invitation: {
      id: row.id,
      inviterEmail: row.inviter_email,
      inviterName: row.inviter_name,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    },
  };
}

// Single use: of any number of concurrent posts exactly one changes the row. The viewer is not
// the inviter and is not already in contact with them. Acceptance creates NO contact (owner
// decision O1): the inviter still has to confirm (03-07).
export async function acceptInvitation(
  db: D1Database,
  tokenHash: string,
  viewerId: string,
  now: number,
): Promise<{ changed: boolean }> {
  const result = await db
    .prepare(
      `UPDATE contact_invitation
          SET state = 'claimed', invitee_id = ?2, claimed_at = ?3
        WHERE token_hash = ?1 AND state = 'open' AND expires_at > ?3
          AND inviter_id <> ?2
          AND NOT EXISTS (
            SELECT 1 FROM contact c
             WHERE c.owner_id = contact_invitation.inviter_id
               AND c.contact_user_id = ?2 AND c.status = 'active')`,
    )
    .bind(tokenHash, viewerId, now)
    .run();
  return { changed: result.meta.changes === 1 };
}

// The decliner becomes the invitee of the closed invitation; the link is dead from then on.
export async function declineInvitation(
  db: D1Database,
  tokenHash: string,
  viewerId: string,
  now: number,
): Promise<{ changed: boolean }> {
  const result = await db
    .prepare(
      `UPDATE contact_invitation
          SET state = 'declined', invitee_id = ?2, resolved_at = ?3
        WHERE token_hash = ?1 AND state = 'open' AND expires_at > ?3
          AND inviter_id <> ?2
          AND NOT EXISTS (
            SELECT 1 FROM contact c
             WHERE c.owner_id = contact_invitation.inviter_id
               AND c.contact_user_id = ?2 AND c.status = 'active')`,
    )
    .bind(tokenHash, viewerId, now)
    .run();
  return { changed: result.meta.changes === 1 };
}

export const LIST_LIMIT = 50;

export interface Section<T> {
  rows: T[];
  // True when more than LIST_LIMIT exist: the page says so instead of paging.
  more: boolean;
}

export interface ContactRow {
  id: string;
  email: string;
  name: string;
  since: number;
}

export interface PendingLinkRow {
  id: string;
  createdAt: number;
  expiresAt: number;
}

export interface AcceptedRow {
  id: string;
  inviterEmail: string;
  claimedAt: number;
}

export interface ContactsPageData {
  contacts: Section<ContactRow>;
  pendingLinks: Section<PendingLinkRow>;
  acceptedByMe: Section<AcceptedRow>;
}

function capped<T>(rows: readonly T[]): Section<T> {
  return { rows: rows.slice(0, LIST_LIMIT), more: rows.length > LIST_LIMIT };
}

// Three lists, newest first, one more row than shown so the page can say there are more.
// Requests to confirm (inviter side) come in 03-07.
export async function listContactsPage(
  db: D1Database,
  userId: string,
  now: number,
): Promise<ContactsPageData> {
  const take = LIST_LIMIT + 1;
  const [contacts, pending, accepted] = await db.batch<Record<string, unknown>>(
    [
      db
        .prepare(
          `SELECT c.id, c.created_at, u."email" AS email, u."name" AS name
           FROM contact c JOIN "user" u ON u."id" = c.contact_user_id
          WHERE c.owner_id = ?1 AND c.status = 'active'
          ORDER BY c.created_at DESC, c.id LIMIT ?2`,
        )
        .bind(userId, take),
      db
        .prepare(
          `SELECT id, created_at, expires_at FROM contact_invitation
          WHERE inviter_id = ?1 AND state = 'open' AND expires_at > ?2
          ORDER BY created_at DESC, id LIMIT ?3`,
        )
        .bind(userId, now, take),
      db
        .prepare(
          `SELECT ci.id, ci.claimed_at, u."email" AS email
           FROM contact_invitation ci JOIN "user" u ON u."id" = ci.inviter_id
          WHERE ci.invitee_id = ?1 AND ci.state = 'claimed'
          ORDER BY ci.claimed_at DESC, ci.id LIMIT ?2`,
        )
        .bind(userId, take),
    ],
  );
  return {
    contacts: capped(
      (contacts?.results ?? []).map((row) => ({
        id: String(row.id),
        email: String(row.email),
        name: String(row.name ?? ""),
        since: Number(row.created_at),
      })),
    ),
    pendingLinks: capped(
      (pending?.results ?? []).map((row) => ({
        id: String(row.id),
        createdAt: Number(row.created_at),
        expiresAt: Number(row.expires_at),
      })),
    ),
    acceptedByMe: capped(
      (accepted?.results ?? []).map((row) => ({
        id: String(row.id),
        inviterEmail: String(row.email),
        claimedAt: Number(row.claimed_at),
      })),
    ),
  };
}
