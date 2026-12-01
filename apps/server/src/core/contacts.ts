// Contacts by invitation (plan 03-06, CONT-01 first half): the inviter's link, shown once, and
// the invitee's decision. Owner decision O1: acceptance creates no contact, the inviter still
// has to confirm (03-07). The raw link is a bearer secret: only its SHA-256 is stored, the raw
// value travels between the POST and its single display inside a sealed, bound, short-lived
// ticket, and nothing here logs it.
import { z } from "zod";
import { type Keyring, openTicket, sealTicket } from "../vault/vault.ts";
import {
  notificationId,
  notificationStatement,
  readNotification,
} from "./notify.ts";

export const INVITATION_TTL_DAYS = 7;
export const INVITATION_OPEN_MAX = 10;
export const INVITATION_CREATE_PER_MINUTE = 5;
export const INVITATION_DISPLAY_TTL_MINUTES = 10;

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const INVITATION_ID_PATTERN = /^inv_[A-Za-z0-9_-]{22}$/;
export const CONTACT_ID_PATTERN = /^ct_[A-Za-z0-9_-]{22}$/;

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

// A link that still counts as a link of its creator, and is listed as « Pas encore utilisé »: an
// open one, or a claim recorded silenced because the claimer was blocked by the creator (UI-SPEC
// D44, decision P4). The creator cannot tell the two apart anywhere: both are listed, both count
// toward the cap, both disappear at expires_at. The caller still tests expires_at.
//
// A request born from an invitation that holds a brief (plan 06-05, brief_invitation.request_id)
// is never a link of its creator, whether or not the claim was silenced: it was not made on the
// links page and must neither be listed there nor count toward the cap.
const PENDING_LINK = `(state = 'open' OR (state = 'claimed' AND silenced_at IS NOT NULL))
  AND NOT EXISTS (SELECT 1 FROM brief_invitation bi WHERE bi.request_id = contact_invitation.id)`;

// A claim the viewer has a block on, either side of the pair: an owner row of the given status.
const BLOCKED_ROW = (ownerCol: string, contactCol: string): string =>
  `EXISTS (SELECT 1 FROM contact c WHERE c.owner_id = ${ownerCol}
                AND c.contact_user_id = ${contactCol} AND c.status = 'blocked')`;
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
        WHERE inviter_id = ?1 AND ${PENDING_LINK} AND expires_at > ?2`,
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
                WHERE inviter_id = ?2 AND ${PENDING_LINK} AND expires_at > ?4) < ?6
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
  // The viewer blocked the inviter: nothing can be accepted until they unblock them (D44).
  | { kind: "blocked_by_viewer"; inviterEmail: string }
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

async function contactStatusOf(
  db: D1Database,
  ownerId: string,
  otherId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT status FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2`,
    )
    .bind(ownerId, otherId)
    .first<{ status: string }>();
  return row?.status ?? null;
}

async function hasActiveContact(
  db: D1Database,
  ownerId: string,
  otherId: string,
): Promise<boolean> {
  return (await contactStatusOf(db, ownerId, otherId)) === "active";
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
  // An unconfirmed claim ends where an unused link ends (decision P5): at expires_at.
  const live =
    (row.state === "open" || row.state === "claimed") && row.expires_at > now;
  if (live && row.inviter_id === viewerId) {
    return { kind: "own" };
  }
  if (live && row.state === "claimed" && row.invitee_id === viewerId) {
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
  const status = await contactStatusOf(db, viewerId, row.inviter_id);
  if (status === "blocked") {
    return { kind: "blocked_by_viewer", inviterEmail: row.inviter_email };
  }
  if (status === "active") {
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
// decision O1): the inviter still has to confirm (03-07). The notice to the inviter is written
// by the same batch and only if the UPDATE took effect (its WHERE reads the claimed row), so an
// e-mail never announces an acceptance that did not happen. The id is returned only on a change:
// that is the caller's cue to dispatch.
export async function acceptInvitation(
  db: D1Database,
  tokenHash: string,
  viewerId: string,
  now: number,
): Promise<{ changed: boolean; notificationId: string | null }> {
  const invitation = await db
    .prepare(
      "SELECT id, inviter_id FROM contact_invitation WHERE token_hash = ?1",
    )
    .bind(tokenHash)
    .first<{ id: string; inviter_id: string }>();
  if (!invitation) {
    return { changed: false, notificationId: null };
  }
  const id = await notificationId("contact_request", invitation.id);
  const [update] = await db.batch([
    // Blocker side: a viewer who blocked the inviter claims nothing. Blocked side: a claim by a
    // person the inviter blocked is recorded silenced (decision P4); the notification statement
    // below then writes nothing, so the inviter is never told.
    db
      .prepare(
        `UPDATE contact_invitation
            SET state = 'claimed', invitee_id = ?2, claimed_at = ?3,
                silenced_at = CASE
                  WHEN ${BLOCKED_ROW("contact_invitation.inviter_id", "?2")} THEN ?3
                  ELSE NULL END
          WHERE token_hash = ?1 AND state = 'open' AND expires_at > ?3
            AND inviter_id <> ?2
            AND NOT EXISTS (
              SELECT 1 FROM contact c
               WHERE c.owner_id = contact_invitation.inviter_id
                 AND c.contact_user_id = ?2 AND c.status = 'active')
            AND NOT ${BLOCKED_ROW("?2", "contact_invitation.inviter_id")}`,
      )
      .bind(tokenHash, viewerId, now),
    notificationStatement(db, {
      id,
      kind: "contact_request",
      refId: invitation.id,
      userId: invitation.inviter_id,
      actorId: viewerId,
      now,
    }),
  ]);
  const changed = update?.meta.changes === 1;
  if (!changed) {
    return { changed: false, notificationId: null };
  }
  // A silenced claim has no notification row: the caller has nothing to dispatch.
  const written = await readNotification(db, "contact_request", invitation.id);
  return { changed, notificationId: written ? id : null };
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
               AND c.contact_user_id = ?2 AND c.status = 'active')
          AND NOT ${BLOCKED_ROW("?2", "contact_invitation.inviter_id")}`,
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

export interface RequestRow {
  id: string;
  inviteeEmail: string;
  inviteeName: string;
  claimedAt: number;
  // Set when the request was born from an invitation that holds a brief (plan 06-08, UI-SPEC D56):
  // the size of the brief that waits for the inviter's confirmation. Absent for a plain phase-3 request.
  fromInvitation?: { sizeChars: number };
}

// A blocked person: the verified e-mail and the time of the block, never a name (UI-SPEC D51).
export interface BlockedRow {
  id: string;
  email: string;
  blockedAt: number;
}

export interface ContactsPageData {
  requests: Section<RequestRow>;
  contacts: Section<ContactRow>;
  pendingLinks: Section<PendingLinkRow>;
  acceptedByMe: Section<AcceptedRow>;
  blocked: Section<BlockedRow>;
}

function capped<T>(rows: readonly T[]): Section<T> {
  return { rows: rows.slice(0, LIST_LIMIT), more: rows.length > LIST_LIMIT };
}

// Five lists, newest first, one more row than shown so the page can say there are more. The
// requests are the invitations other people accepted and the user, as inviter, still has to
// confirm; the blocked list is the user's own blocked rows by time of the block.
export async function listContactsPage(
  db: D1Database,
  userId: string,
  now: number,
): Promise<ContactsPageData> {
  const take = LIST_LIMIT + 1;
  const [requests, contacts, pending, accepted, blocked] = await db.batch<
    Record<string, unknown>
  >([
    db
      .prepare(
        `SELECT ci.id, ci.claimed_at, u."email" AS email, u."name" AS name,
                bi.size_chars AS brief_chars
           FROM contact_invitation ci JOIN "user" u ON u."id" = ci.invitee_id
           LEFT JOIN brief_invitation bi ON bi.request_id = ci.id AND bi.state = 'claimed'
          WHERE ci.inviter_id = ?1 AND ci.state = 'claimed'
            AND ci.silenced_at IS NULL AND ci.expires_at > ?3
          ORDER BY ci.claimed_at DESC, ci.id LIMIT ?2`,
      )
      .bind(userId, take, now),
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
          WHERE inviter_id = ?1 AND ${PENDING_LINK} AND expires_at > ?2
          ORDER BY created_at DESC, id LIMIT ?3`,
      )
      .bind(userId, now, take),
    db
      .prepare(
        `SELECT ci.id, ci.claimed_at, u."email" AS email
           FROM contact_invitation ci JOIN "user" u ON u."id" = ci.inviter_id
          WHERE ci.invitee_id = ?1 AND ci.state = 'claimed' AND ci.expires_at > ?3
          ORDER BY ci.claimed_at DESC, ci.id LIMIT ?2`,
      )
      .bind(userId, take, now),
    // No name is selected: a blocked person is shown by the verified address alone.
    db
      .prepare(
        `SELECT c.id, COALESCE(c.status_at, c.created_at) AS blocked_at, u."email" AS email
           FROM contact c JOIN "user" u ON u."id" = c.contact_user_id
          WHERE c.owner_id = ?1 AND c.status = 'blocked'
          ORDER BY blocked_at DESC, c.id LIMIT ?2`,
      )
      .bind(userId, take),
  ]);
  return {
    requests: capped(
      (requests?.results ?? []).map((row) => ({
        id: String(row.id),
        inviteeEmail: String(row.email),
        inviteeName: String(row.name ?? ""),
        claimedAt: Number(row.claimed_at),
        ...(row.brief_chars === null || row.brief_chars === undefined
          ? {}
          : { fromInvitation: { sizeChars: Number(row.brief_chars) } }),
      })),
    ),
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
    blocked: capped(
      (blocked?.results ?? []).map((row) => ({
        id: String(row.id),
        email: String(row.email),
        blockedAt: Number(row.blocked_at),
      })),
    ),
  };
}

// The request the inviter has to decide: a claimed invitation of theirs, nothing else. Reads
// only. An unknown, malformed, foreign, open, confirmed or refused id is one answer (null).
export async function getRequestForInviter(
  db: D1Database,
  id: string,
  inviterId: string,
  now: number,
): Promise<RequestRow | null> {
  if (!INVITATION_ID_PATTERN.test(id)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT ci.id, ci.claimed_at, u."email" AS email, u."name" AS name
         FROM contact_invitation ci JOIN "user" u ON u."id" = ci.invitee_id
        WHERE ci.id = ?1 AND ci.inviter_id = ?2 AND ci.state = 'claimed'
          AND ci.silenced_at IS NULL AND ci.expires_at > ?3`,
    )
    .bind(id, inviterId, now)
    .first<{
      id: string;
      claimed_at: number;
      email: string;
      name: string | null;
    }>();
  return row
    ? {
        id: row.id,
        inviteeEmail: row.email,
        inviteeName: row.name ?? "",
        claimedAt: Number(row.claimed_at),
      }
    : null;
}

function newContactId(): string {
  return `ct_${toBase64Url(crypto.getRandomValues(new Uint8Array(16)))}`;
}

// One contact row of the pair, read from the invitation itself. It exists only if THIS batch
// already moved the invitation to 'confirmed' (same resolved_at), so no row can appear for a
// request that was refused, repeated later or never claimed. The key is (owner, contact) and the
// row stays after a delete or an unblock, so a new confirmation meets it (owner decision O2): a
// 'removed' row is reactivated with a fresh id and the dates and invitation of this confirmation;
// an 'active' row is left as it is (a repeat adds nothing); a 'blocked' row is never touched, by
// any confirmation. The WHERE of the DO UPDATE is what makes that last rule.
export function contactFromInvitation(
  db: D1Database,
  direction: "inviter_to_invitee" | "invitee_to_inviter",
  contactId: string,
  invitationId: string,
  inviterId: string,
  now: number,
): D1PreparedStatement {
  const [owner, other] =
    direction === "inviter_to_invitee"
      ? ["inviter_id", "invitee_id"]
      : ["invitee_id", "inviter_id"];
  return db
    .prepare(
      `INSERT INTO contact
         (id, owner_id, contact_user_id, status, invitation_id, created_at, status_at)
       SELECT ?1, ${owner}, ${other}, 'active', id, ?4, ?4
         FROM contact_invitation
        WHERE id = ?2 AND inviter_id = ?3 AND state = 'confirmed' AND resolved_at = ?4
          AND invitee_id IS NOT NULL
       ON CONFLICT (owner_id, contact_user_id) DO UPDATE
          SET id = excluded.id, status = 'active', invitation_id = excluded.invitation_id,
              created_at = excluded.created_at, status_at = excluded.status_at
        WHERE contact.status = 'removed'`,
    )
    .bind(contactId, invitationId, inviterId, now);
}

// The statements of a confirmation, in the order they run: the state change (the first one, whose
// change count says whether it applied), both directed contact rows and the notice to the invitee.
// Exported so that a confirmation that releases something more (an invitation's held brief, plan
// 06-03) runs exactly these statements first, in the same batch. The caller has read the claimed
// request and passes its invitee; every condition is still inside the statements.
export function confirmRequestStatements(
  db: D1Database,
  id: string,
  inviterId: string,
  inviteeId: string,
  now: number,
): Promise<{ statements: D1PreparedStatement[]; notificationId: string }> {
  return notificationId("contact_confirmed", id).then((notice) => ({
    notificationId: notice,
    statements: [
      db
        .prepare(
          `UPDATE contact_invitation SET state = 'confirmed', resolved_at = ?3
            WHERE id = ?1 AND inviter_id = ?2 AND state = 'claimed'
              AND silenced_at IS NULL AND expires_at > ?3
              AND NOT ${BLOCKED_ROW("contact_invitation.inviter_id", "contact_invitation.invitee_id")}
              AND NOT ${BLOCKED_ROW("contact_invitation.invitee_id", "contact_invitation.inviter_id")}`,
        )
        .bind(id, inviterId, now),
      contactFromInvitation(
        db,
        "inviter_to_invitee",
        newContactId(),
        id,
        inviterId,
        now,
      ),
      contactFromInvitation(
        db,
        "invitee_to_inviter",
        newContactId(),
        id,
        inviterId,
        now,
      ),
      notificationStatement(db, {
        id: notice,
        kind: "contact_confirmed",
        refId: id,
        userId: inviteeId,
        actorId: inviterId,
        now,
      }),
    ],
  }));
}

// The inviter says yes. The state change, both directed contact rows and the notice to the
// invitee are one batch (one D1 transaction): either the contact exists on both sides and the
// invitee is told, or nothing happened. Only the inviter's own claimed invitation can change;
// anything else changes nothing. The id is returned only on a change: the caller's cue to send.
export async function confirmRequest(
  db: D1Database,
  id: string,
  inviterId: string,
  now: number,
): Promise<{ changed: boolean; notificationId: string | null }> {
  if (!INVITATION_ID_PATTERN.test(id)) {
    return { changed: false, notificationId: null };
  }
  const claimed = await db
    .prepare(
      `SELECT invitee_id FROM contact_invitation
        WHERE id = ?1 AND inviter_id = ?2 AND state = 'claimed'
          AND silenced_at IS NULL AND expires_at > ?3
          AND NOT ${BLOCKED_ROW("contact_invitation.inviter_id", "contact_invitation.invitee_id")}
          AND NOT ${BLOCKED_ROW("contact_invitation.invitee_id", "contact_invitation.inviter_id")}`,
    )
    .bind(id, inviterId, now)
    .first<{ invitee_id: string }>();
  if (!claimed) {
    return { changed: false, notificationId: null };
  }
  const { statements, notificationId: notice } = await confirmRequestStatements(
    db,
    id,
    inviterId,
    claimed.invitee_id,
    now,
  );
  const [update] = await db.batch(statements);
  const changed = update?.meta.changes === 1;
  return { changed, notificationId: changed ? notice : null };
}

// The statement of a refusal, exported so that a refusal that ends more than the request (an
// invitation's held brief, plan 06-10) runs exactly this one first, in the same batch. Its change
// count says whether the refusal applied.
export function rejectRequestStatement(
  db: D1Database,
  id: string,
  inviterId: string,
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE contact_invitation SET state = 'rejected', resolved_at = ?3
        WHERE id = ?1 AND inviter_id = ?2 AND state = 'claimed'
          AND silenced_at IS NULL AND expires_at > ?3`,
    )
    .bind(id, inviterId, now);
}

// The inviter says no: the request is closed and nothing else is written.
export async function rejectRequest(
  db: D1Database,
  id: string,
  inviterId: string,
  now: number,
): Promise<{ changed: boolean }> {
  if (!INVITATION_ID_PATTERN.test(id)) {
    return { changed: false };
  }
  const result = await rejectRequestStatement(db, id, inviterId, now).run();
  return { changed: result.meta.changes === 1 };
}

export interface ContactView {
  id: string;
  otherUserId: string;
  email: string;
  // The name the other person chose, only for an active contact: a blocked person is shown by the
  // verified address alone (UI-SPEC P25).
  name: string;
  status: "active" | "blocked";
  since: number;
  statusAt: number;
}

// One contact row of the viewer, active or blocked. Reads only. The id format is checked first and
// the owner sits in the WHERE: a removed, unknown, malformed or foreign id is one answer (null).
export async function getContactForOwner(
  db: D1Database,
  id: string,
  ownerId: string,
): Promise<ContactView | null> {
  if (!CONTACT_ID_PATTERN.test(id)) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT c.id, c.contact_user_id, c.status, c.created_at,
              COALESCE(c.status_at, c.created_at) AS status_at,
              u."email" AS email, u."name" AS name
         FROM contact c JOIN "user" u ON u."id" = c.contact_user_id
        WHERE c.id = ?1 AND c.owner_id = ?2 AND c.status IN ('active', 'blocked')`,
    )
    .bind(id, ownerId)
    .first<{
      id: string;
      contact_user_id: string;
      status: "active" | "blocked";
      created_at: number;
      status_at: number;
      email: string;
      name: string | null;
    }>();
  return row
    ? {
        id: row.id,
        otherUserId: row.contact_user_id,
        email: row.email,
        name: row.status === "active" ? (row.name ?? "") : "",
        status: row.status,
        since: Number(row.created_at),
        statusAt: Number(row.status_at),
      }
    : null;
}

// The viewer's row, read as it stands once the first statement of the batch has taken effect:
// every other statement is conditioned on it, so none of them can run for an end that did not
// happen (a second tab, a double submit, a row changed in between).
const VIEWER_ENDED = `EXISTS (SELECT 1 FROM contact
                       WHERE owner_id = ?1 AND contact_user_id = ?2 AND status = ?3
                         AND status_at = ?4)`;

const PAIR = `((inviter_id = ?1 AND invitee_id = ?2) OR (inviter_id = ?2 AND invitee_id = ?1))`;

// The other person's undecided messages to the viewer, as the batch has just closed them.
const CLOSED_HERE = `SELECT id FROM message
                      WHERE sender_id = ?2 AND recipient_id = ?1 AND state = 'expired'
                        AND purged_at = ?4 AND expires_at = ?4`;

// Delete and block (UI-SPEC D44, P26, P27): ONE batch, and the same statements on the other
// person's data whichever mode is asked. The only thing that depends on the mode is the status
// written on the viewer's own row, which nobody else can read. Nothing here names the read-window
// or held-send tables (D52), the viewer's sent messages or accepted messages, or any e-mail:
// nobody is told (D53). The pending arrival e-mail and push of an erased message die with it:
// the notification row is suppressed, and the mailer and the push dispatch re-read the message
// (state, validity, ciphertext) before sending.
export async function endContact(
  db: D1Database,
  viewerId: string,
  contactId: string,
  mode: "removed" | "blocked",
  now: number,
): Promise<{ changed: boolean }> {
  if (!CONTACT_ID_PATTERN.test(contactId)) {
    return { changed: false };
  }
  const row = await db
    .prepare(
      `SELECT contact_user_id FROM contact
        WHERE id = ?1 AND owner_id = ?2 AND status = 'active'`,
    )
    .bind(contactId, viewerId)
    .first<{ contact_user_id: string }>();
  if (!row) {
    return { changed: false };
  }
  const otherId = row.contact_user_id;
  const [ended] = await db.batch([
    // (1) The viewer's row leaves « active »: the decision every other statement hangs on.
    db
      .prepare(
        `UPDATE contact SET status = ?3, status_at = ?4
          WHERE id = ?5 AND owner_id = ?1 AND contact_user_id = ?2 AND status = 'active'`,
      )
      .bind(viewerId, otherId, mode, now, contactId),
    // (2) The other person's row: removed, whichever mode was asked.
    db
      .prepare(
        `UPDATE contact SET status = 'removed', status_at = ?4
          WHERE owner_id = ?2 AND contact_user_id = ?1 AND status = 'active'
            AND ${VIEWER_ENDED}`,
      )
      .bind(viewerId, otherId, mode, now),
    // (3) Their messages to the viewer that wait for a decision: closed and erased, the outcome a
    // message that ran out already shows.
    db
      .prepare(
        `UPDATE message
            SET state = 'expired', expires_at = ?4, ciphertext = NULL, purged_at = ?4
          WHERE sender_id = ?2 AND recipient_id = ?1 AND state = 'delivered' AND expires_at > ?4
            AND ${VIEWER_ENDED}`,
      )
      .bind(viewerId, otherId, mode, now),
    // (4) Their key wraps, with the text.
    db
      .prepare(
        `DELETE FROM message_key WHERE message_id IN (${CLOSED_HERE})
            AND ${VIEWER_ENDED}`,
      )
      .bind(viewerId, otherId, mode, now),
    // (5) Their arrival notice, not yet sent (e-mail and push alike).
    db
      .prepare(
        `UPDATE notification SET state = 'suppressed'
          WHERE kind = 'message_received' AND state = 'pending'
            AND ref_id IN (${CLOSED_HERE})
            AND ${VIEWER_ENDED}`,
      )
      .bind(viewerId, otherId, mode, now),
    // (6) A request waiting for confirmation between the two, either direction.
    db
      .prepare(
        `UPDATE contact_invitation SET state = 'expired', resolved_at = ?4
          WHERE state = 'claimed' AND ${PAIR}
            AND ${VIEWER_ENDED}`,
      )
      .bind(viewerId, otherId, mode, now),
    // (7) The notice of those requests, not yet sent.
    db
      .prepare(
        `UPDATE notification SET state = 'suppressed'
          WHERE kind = 'contact_request' AND state = 'pending'
            AND ref_id IN (SELECT id FROM contact_invitation
                            WHERE state = 'expired' AND resolved_at = ?4 AND ${PAIR})
            AND ${VIEWER_ENDED}`,
      )
      .bind(viewerId, otherId, mode, now),
  ]);
  return { changed: ended?.meta.changes === 1 };
}

// Unblocking (UI-SPEC D45): the blocked row becomes « removed ». It restores no contact: a new
// invitation accepted on both sides is the only way back.
export async function unblockContact(
  db: D1Database,
  viewerId: string,
  contactId: string,
  now: number,
): Promise<{ changed: boolean }> {
  if (!CONTACT_ID_PATTERN.test(contactId)) {
    return { changed: false };
  }
  const result = await db
    .prepare(
      `UPDATE contact SET status = 'removed', status_at = ?3
        WHERE id = ?1 AND owner_id = ?2 AND status = 'blocked'`,
    )
    .bind(contactId, viewerId, now)
    .run();
  return { changed: result.meta.changes === 1 };
}
