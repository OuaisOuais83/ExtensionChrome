// Send lists (plan 10-08, BRIEF-02 first half; decisions F4, F5, G13, G14 of phase 10): named lists of
// the owner's confirmed contacts. A list is a set of contact rows of its owner; what a send to it
// reaches is computed at that moment (eligibleMembers), never stored.
//
// Owner in every WHERE (G13). A list id is only ever looked up together with its owner, so another
// person's list, an unknown id and a malformed id are the same « not found »: no function here is an
// oracle on list ids, and no statement can read or change a list that is not the caller's.
//
// The list name is the owner's own label, stored in clear like a contact's chosen name: it is shown
// on its owner's pages and nowhere else. It never reaches a log line, an e-mail, a tool answer or
// another person's page; the log events of this module carry a closed outcome and nothing more (F12).
// No tool lists the lists or their members (F5): Claude names a list, the server resolves it.
//
// A member whose contact ended (removed, or blocked, on either side) stays in the list until its
// owner saves the members again, and is never part of eligibleMembers (F4): the two directed contact
// rows must both be active at the moment of the send.
import { listNameKey, validateListName } from "@relay/shared";
import { logEvent } from "../log.ts";
import { CONTACT_ID_PATTERN } from "./contacts.ts";
import { LIMITS } from "./policy/limits.ts";
import { safeLabel } from "./resolve-contact.ts";

export const LIST_ID_PATTERN = /^ls_[A-Za-z0-9_-]{22}$/;

// How many active mutual contacts the member form offers (the same bound as the skill recipients).
const CANDIDATES_MAX = 200;
// A name typed in a tool is at most 60 characters; anything past this is no name of ours.
const LOOKUP_MAX_LENGTH = 200;

type ListOutcome = NonNullable<Parameters<typeof logEvent>[0]["listOutcome"]>;

function logList(outcome: ListOutcome): void {
  logEvent({ event: "list_change", listOutcome: outcome });
}

function newListId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return `ls_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

// The contact row `c` (an owner's row) is a member that can receive: its own row is active and so is
// the other person's row back to the owner. Both directed rows, as the send core checks them.
export const MUTUAL_ACTIVE = `c.status = 'active'
  AND EXISTS (
    SELECT 1 FROM contact r
     WHERE r.owner_id = c.contact_user_id AND r.contact_user_id = c.owner_id
       AND r.status = 'active')`;

export type CreateListResult =
  | { ok: true; id: string }
  | { ok: false; reason: "name" | "name_taken" | "cap" };

// One statement: the cap and the row are decided together, so parallel requests never exceed
// LIMITS.listsPerUser, and a twin name (same key) changes nothing.
export async function createList(
  db: D1Database,
  ownerId: string,
  rawName: string,
  now: number,
): Promise<CreateListResult> {
  const name = validateListName(rawName);
  if (!name.ok) {
    logList("refused_name");
    return { ok: false, reason: "name" };
  }
  const key = listNameKey(name.name);
  const id = newListId();
  const written = await db
    .prepare(
      `INSERT INTO send_list (id, owner_id, name, name_key, created_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?5
        WHERE (SELECT count(*) FROM send_list WHERE owner_id = ?2) < ?6
       ON CONFLICT (owner_id, name_key) DO NOTHING`,
    )
    .bind(id, ownerId, name.name, key, now, LIMITS.listsPerUser)
    .run();
  if (written.meta.changes === 1) {
    logList("created");
    return { ok: true, id };
  }
  // Nothing was written. One read only chooses which sentence to show.
  const twin = await db
    .prepare(
      "SELECT 1 AS one FROM send_list WHERE owner_id = ?1 AND name_key = ?2",
    )
    .bind(ownerId, key)
    .first();
  logList(twin ? "refused_name" : "refused_cap");
  return { ok: false, reason: twin ? "name_taken" : "cap" };
}

export type RenameListResult =
  | { ok: true }
  | { ok: false; reason: "name" | "name_taken" | "not_found" };

// The members stay. Renaming to the same key (only the case or the spaces change) is the list itself.
export async function renameList(
  db: D1Database,
  ownerId: string,
  listId: string,
  rawName: string,
  now: number,
): Promise<RenameListResult> {
  if (!LIST_ID_PATTERN.test(listId)) {
    return { ok: false, reason: "not_found" };
  }
  const name = validateListName(rawName);
  if (!name.ok) {
    logList("refused_name");
    return { ok: false, reason: "name" };
  }
  const key = listNameKey(name.name);
  let changes = 0;
  try {
    const written = await db
      .prepare(
        `UPDATE send_list SET name = ?3, name_key = ?4, updated_at = ?5
          WHERE id = ?1 AND owner_id = ?2
            AND NOT EXISTS (
              SELECT 1 FROM send_list o
               WHERE o.owner_id = ?2 AND o.name_key = ?4 AND o.id <> ?1)`,
      )
      .bind(listId, ownerId, name.name, key, now)
      .run();
    changes = written.meta.changes ?? 0;
  } catch (error) {
    // A twin created between the test and the write: the unique key refuses it.
    if (!String(error).includes("UNIQUE")) {
      throw error;
    }
    logList("refused_name");
    return { ok: false, reason: "name_taken" };
  }
  if (changes === 1) {
    logList("renamed");
    return { ok: true };
  }
  const own = await db
    .prepare("SELECT 1 AS one FROM send_list WHERE id = ?1 AND owner_id = ?2")
    .bind(listId, ownerId)
    .first();
  if (!own) {
    return { ok: false, reason: "not_found" };
  }
  logList("refused_name");
  return { ok: false, reason: "name_taken" };
}

export type SetMembersResult =
  | { ok: true }
  | { ok: false; reason: "member" | "cap" | "not_found" };

// Replaces the set of members, in one batch. Only contact ids of the owner whose row is active at
// that moment are accepted; one other id (another person's contact, a removed or blocked contact, a
// malformed id) refuses the whole change and nothing is written. The INSERT repeats the rule in its
// own WHERE, so a contact that ends between the check and the batch is simply not added. A member
// that stays keeps its added_at.
export async function setMembers(
  db: D1Database,
  ownerId: string,
  listId: string,
  contactIds: readonly string[],
  now: number,
): Promise<SetMembersResult> {
  if (!LIST_ID_PATTERN.test(listId)) {
    return { ok: false, reason: "not_found" };
  }
  const own = await db
    .prepare("SELECT 1 AS one FROM send_list WHERE id = ?1 AND owner_id = ?2")
    .bind(listId, ownerId)
    .first();
  if (!own) {
    return { ok: false, reason: "not_found" };
  }
  const ids = [...new Set(contactIds)];
  if (ids.length > LIMITS.listMembers) {
    logList("refused_cap");
    return { ok: false, reason: "cap" };
  }
  if (!ids.every((id) => CONTACT_ID_PATTERN.test(id))) {
    logList("refused_member");
    return { ok: false, reason: "member" };
  }
  const marks = ids.map((_, index) => `?${index + 4}`).join(", ");
  if (ids.length > 0) {
    const valid = await db
      .prepare(
        `SELECT count(*) AS n FROM contact
          WHERE owner_id = ?1 AND status = 'active' AND id IN (${marks})`,
      )
      .bind(ownerId, listId, now, ...ids)
      .first<{ n: number }>();
    if (valid?.n !== ids.length) {
      logList("refused_member");
      return { ok: false, reason: "member" };
    }
  }
  const stillOwned =
    "EXISTS (SELECT 1 FROM send_list WHERE id = ?2 AND owner_id = ?1)";
  await db.batch([
    db
      .prepare(
        `DELETE FROM send_list_member
          WHERE list_id = ?2 AND ${stillOwned}
            ${ids.length === 0 ? "" : `AND contact_id NOT IN (${marks})`}`,
      )
      .bind(ownerId, listId, ...(ids.length === 0 ? [] : [now, ...ids])),
    ...(ids.length === 0
      ? []
      : [
          db
            .prepare(
              `INSERT OR IGNORE INTO send_list_member (list_id, contact_id, added_at)
               SELECT ?2, c.id, ?3 FROM contact c
                WHERE c.owner_id = ?1 AND c.status = 'active' AND c.id IN (${marks})
                  AND ${stillOwned}`,
            )
            .bind(ownerId, listId, now, ...ids),
        ]),
    db
      .prepare(
        "UPDATE send_list SET updated_at = ?3 WHERE id = ?2 AND owner_id = ?1",
      )
      .bind(ownerId, listId, now),
  ]);
  logList("members_set");
  return { ok: true };
}

export type DeleteListResult =
  | { ok: true }
  | { ok: false; reason: "not_found" };

// One batch: the owner's open held requests of the list are closed (refused, their sealed payload
// purged, the way cancelPending does it), the members go, then the list. The held request has no
// foreign key to the list, so this is the only place that closes it; the confirmation also refuses
// a request whose list is gone. Messages already sent keep their list_send_id and do not change.
export async function deleteList(
  db: D1Database,
  ownerId: string,
  listId: string,
  now: number,
): Promise<DeleteListResult> {
  if (!LIST_ID_PATTERN.test(listId)) {
    return { ok: false, reason: "not_found" };
  }
  const owned =
    "EXISTS (SELECT 1 FROM send_list WHERE id = ?1 AND owner_id = ?2)";
  const results = await db.batch([
    db
      .prepare(
        `UPDATE pending_send
            SET status = 'refused', decided_at = ?3, ciphertext = NULL, wrap = NULL, wrap_ref = NULL
          WHERE list_id = ?1 AND user_id = ?2 AND status = 'pending' AND ${owned}`,
      )
      .bind(listId, ownerId, now),
    db
      .prepare(`DELETE FROM send_list_member WHERE list_id = ?1 AND ${owned}`)
      .bind(listId, ownerId),
    db
      .prepare("DELETE FROM send_list WHERE id = ?1 AND owner_id = ?2")
      .bind(listId, ownerId),
  ]);
  if (results[2]?.meta.changes !== 1) {
    return { ok: false, reason: "not_found" };
  }
  logList("deleted");
  return { ok: true };
}

export interface ListSummary {
  id: string;
  name: string;
  createdAt: number;
  // Members of the list, whatever the state of their contact.
  memberCount: number;
  // Members who would receive a brief now (both directed rows active).
  eligibleCount: number;
}

// The owner's lists by name, with the two counts the page states. Bounded by the cap on lists.
export async function listLists(
  db: D1Database,
  ownerId: string,
): Promise<ListSummary[]> {
  const rows = await db
    .prepare(
      `SELECT l.id, l.name, l.created_at,
              (SELECT count(*) FROM send_list_member m WHERE m.list_id = l.id) AS member_count,
              (SELECT count(*) FROM send_list_member m
                 JOIN contact c ON c.id = m.contact_id AND c.owner_id = l.owner_id
                WHERE m.list_id = l.id AND ${MUTUAL_ACTIVE}) AS eligible_count
         FROM send_list l
        WHERE l.owner_id = ?1
        ORDER BY l.name_key, l.id
        LIMIT ?2`,
    )
    .bind(ownerId, LIMITS.listsPerUser)
    .all<{
      id: string;
      name: string;
      created_at: number;
      member_count: number;
      eligible_count: number;
    }>();
  return rows.results.map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    memberCount: row.member_count,
    eligibleCount: row.eligible_count,
  }));
}

export interface ListMember {
  contactId: string;
  userId: string;
  email: string;
  // Already passed through safeLabel: absent when the display name is not a safe human name.
  name?: string;
  // Both directed rows active now: the member would receive a brief.
  eligible: boolean;
}

export interface ListView {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  members: ListMember[];
}

interface MemberRow {
  contact_id: string;
  user_id: string;
  email: string;
  name: string | null;
  eligible: number;
}

function toMember(row: MemberRow): ListMember {
  const name = safeLabel(row.name);
  return {
    contactId: row.contact_id,
    userId: row.user_id,
    email: row.email,
    ...(name === undefined ? {} : { name }),
    eligible: row.eligible === 1,
  };
}

// One list of the owner with its members, by the e-mail order; null for a list that is not theirs.
export async function getListForOwner(
  db: D1Database,
  ownerId: string,
  listId: string,
): Promise<ListView | null> {
  if (!LIST_ID_PATTERN.test(listId)) {
    return null;
  }
  const list = await db
    .prepare(
      `SELECT id, name, created_at, updated_at FROM send_list
        WHERE id = ?1 AND owner_id = ?2`,
    )
    .bind(listId, ownerId)
    .first<{
      id: string;
      name: string;
      created_at: number;
      updated_at: number;
    }>();
  if (!list) {
    return null;
  }
  const rows = await db
    .prepare(
      `SELECT c.id AS contact_id, c.contact_user_id AS user_id, u."email" AS email,
              u."name" AS name, (${MUTUAL_ACTIVE}) AS eligible
         FROM send_list_member m
         JOIN send_list l ON l.id = m.list_id
         JOIN contact c ON c.id = m.contact_id AND c.owner_id = l.owner_id
         JOIN "user" u ON u."id" = c.contact_user_id
        WHERE l.id = ?1 AND l.owner_id = ?2
        ORDER BY lower(u."email"), c.id`,
    )
    .bind(listId, ownerId)
    .all<MemberRow>();
  return {
    id: list.id,
    name: list.name,
    createdAt: list.created_at,
    updatedAt: list.updated_at,
    members: rows.results.map(toMember),
  };
}

export type EligibleMember = Omit<ListMember, "eligible">;

// Who would receive a brief sent to this list right now: the members whose two directed contact
// rows are active, by the order of their verified e-mails. The owner is in the WHERE, so the
// members of a list that is not the caller's are never resolved.
export async function eligibleMembers(
  db: D1Database,
  ownerId: string,
  listId: string,
): Promise<EligibleMember[]> {
  if (!LIST_ID_PATTERN.test(listId)) {
    return [];
  }
  const rows = await db
    .prepare(
      `SELECT c.id AS contact_id, c.contact_user_id AS user_id, u."email" AS email,
              u."name" AS name, 1 AS eligible
         FROM send_list_member m
         JOIN send_list l ON l.id = m.list_id
         JOIN contact c ON c.id = m.contact_id AND c.owner_id = l.owner_id
         JOIN "user" u ON u."id" = c.contact_user_id
        WHERE l.id = ?1 AND l.owner_id = ?2 AND ${MUTUAL_ACTIVE}
        ORDER BY lower(u."email"), c.id`,
    )
    .bind(listId, ownerId)
    .all<MemberRow>();
  return rows.results.map((row) => {
    const { eligible: _eligible, ...member } = toMember(row);
    return member;
  });
}

// The members the form offers: every active mutual contact of the owner, by e-mail. A contact that
// is not in this set can never be added by a forged post (setMembers checks the owner's active rows).
export async function listCandidates(
  db: D1Database,
  ownerId: string,
): Promise<EligibleMember[]> {
  const rows = await db
    .prepare(
      `SELECT c.id AS contact_id, c.contact_user_id AS user_id, u."email" AS email,
              u."name" AS name, 1 AS eligible
         FROM contact c JOIN "user" u ON u."id" = c.contact_user_id
        WHERE c.owner_id = ?1 AND ${MUTUAL_ACTIVE}
        ORDER BY lower(u."email"), c.id
        LIMIT ?2`,
    )
    .bind(ownerId, CANDIDATES_MAX)
    .all<MemberRow>();
  return rows.results.map((row) => {
    const { eligible: _eligible, ...member } = toMember(row);
    return member;
  });
}

// SHA-256 (hex) of the sorted member user ids joined by LF: what the confirmation page carries so
// that the confirmation can tell the members changed between the display and the click (G17). The
// digest follows the set, never the order they were listed in.
export async function membersDigest(
  userIds: readonly string[],
): Promise<string> {
  const text = [...userIds].sort().join("\n");
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
  let hex = "";
  for (const byte of digest) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

// A list named by the owner (in a tool, say) resolved by its name key, among their own lists only.
// Unknown, another owner's and unusable names are all null: the caller refuses without naming any.
export async function resolveListByName(
  db: D1Database,
  ownerId: string,
  name: string,
): Promise<{ id: string; name: string } | null> {
  if (name.length === 0 || name.length > LOOKUP_MAX_LENGTH) {
    return null;
  }
  const key = listNameKey(name);
  if (key === "") {
    return null;
  }
  return db
    .prepare(
      `SELECT id, name FROM send_list WHERE owner_id = ?1 AND name_key = ?2`,
    )
    .bind(ownerId, key)
    .first<{ id: string; name: string }>();
}
