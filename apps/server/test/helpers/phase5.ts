// Shared helpers of the phase-5 suites (plan 05-01): a brief sent through the real tool, a recall
// posted like the browser posts it, and the row readers the recall and expiry tests compare.
// The phase-3 and phase-4 helpers are reused, not duplicated (callTool, sampleBrief, the account
// and journey helpers). Test-only: nothing here is imported by src/.
import { env } from "cloudflare:workers";
import { hashToken } from "../../src/core/contacts.ts";
import { type ClaudeAccount, callTool, sampleBrief } from "./phase3.ts";
import { invitationOf, type Person } from "./phase3-journey.ts";
import { page, post } from "./signin.ts";

export interface SentBrief {
  id: string;
  sha256: string;
}

// One brief from `from` to the contact `toEmail`, through the real send_message tool. Throws when
// the tool refuses, so a test never goes on with a send that did not happen.
export async function sendBrief(
  from: ClaudeAccount,
  toEmail: string,
  canary = "",
): Promise<SentBrief> {
  const sent = await callTool(from.token, "send_message", {
    to: toEmail,
    ...sampleBrief(canary),
  });
  if (sent.isError) {
    throw new Error(`send_message refused: ${sent.text}`);
  }
  return {
    id: String(sent.structured?.messageId),
    sha256: String(sent.structured?.sha256),
  };
}

export interface RecallInit {
  // undefined: the public origin, like a browser form of this site. null: no Origin header at all
  // (and no Sec-Fetch-Site), like a forged request. A string: that origin.
  origin?: string | null;
  // Sec-Fetch-Site, when a test needs the header a real browser sends.
  fetchSite?: string;
}

// POST /envois/:id/rappeler with the cookie of `user`. Never follows the redirect.
export function recallOnWeb(
  user: { cookie: string },
  id: string,
  init: RecallInit = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (typeof init.origin === "string") {
    headers.Origin = init.origin;
  }
  if (init.fetchSite !== undefined) {
    headers["Sec-Fetch-Site"] = init.fetchSite;
  }
  return post(
    `/envois/${id}/rappeler`,
    {},
    { cookie: user.cookie, headers, withOrigin: init.origin === undefined },
  );
}

export interface MessageRow {
  id: string;
  sender_id: string;
  recipient_id: string;
  state: string;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  refused_at: number | null;
  read_at: number | null;
  recalled_at: number | null;
  purged_at: number | null;
  // The stored bytes, or null once erased: a test compares presence, never the bytes.
  ciphertext: ArrayBuffer | null;
}

export function messageRow(id: string): Promise<MessageRow | null> {
  return env.DB.prepare(
    `SELECT id, sender_id, recipient_id, state, created_at, expires_at, accepted_at, refused_at,
            read_at, recalled_at, purged_at, ciphertext
       FROM message WHERE id = ?1`,
  )
    .bind(id)
    .first<MessageRow>();
}

export async function keyCount(id: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM message_key WHERE message_id = ?1",
  )
    .bind(id)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function notificationState(
  kind: string,
  refId: string,
): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT state FROM notification WHERE kind = ?1 AND ref_id = ?2",
  )
    .bind(kind, refId)
    .first<{ state: string }>();
  return row?.state ?? null;
}

// Forces the arrival notification of a message back to « pending », the state it has between the
// send batch and the moment the mailer claims it, so that a recall can be seen to suppress it.
export async function forceNotificationPending(
  kind: string,
  refId: string,
): Promise<void> {
  await env.DB.prepare(
    "UPDATE notification SET state = 'pending', sent_at = NULL WHERE kind = ?1 AND ref_id = ?2",
  )
    .bind(kind, refId)
    .run();
}

// The id of the contact row that `ownerId` holds for `otherId`, whatever its status.
export async function contactIdOf(
  ownerId: string,
  otherId: string,
): Promise<string> {
  const row = await env.DB.prepare(
    "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
  )
    .bind(ownerId, otherId)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("no contact row for this pair");
  }
  return row.id;
}

export type ContactAction = "supprimer" | "bloquer" | "debloquer";

// POST /contacts/:id/<action> with the cookie of `user`, the same shape as recallOnWeb. Never
// follows the redirect.
export function endContactOnWeb(
  user: { cookie: string },
  ctId: string,
  action: ContactAction,
  init: RecallInit = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (typeof init.origin === "string") {
    headers.Origin = init.origin;
  }
  if (init.fetchSite !== undefined) {
    headers["Sec-Fetch-Site"] = init.fetchSite;
  }
  return post(
    `/contacts/${ctId}/${action}`,
    {},
    { cookie: user.cookie, headers, withOrigin: init.origin === undefined },
  );
}

// Text (or the JSON of a row set) with what differs between two runs of the same scenario replaced
// by stable tokens: the listed strings first (e-mails, ids), then any remaining prefixed id and
// any epoch-millisecond value. Two runs compare equal only if they differ by nothing else.
export function normaliseForCompare(
  text: string,
  replacements: Record<string, string> = {},
): string {
  let out = text;
  const ordered = Object.entries(replacements).sort(
    (a, b) => b[0].length - a[0].length,
  );
  for (const [needle, token] of ordered) {
    out = out.replaceAll(needle, token);
  }
  return (
    out
      // An id may end with "-" or "_": a word boundary would miss it, so the end is a lookahead.
      .replace(/\b(msg|ct|inv|psh)_[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])/g, "{$1}")
      // A held send to an address (plan 06-09) names its request: a random id and a validity time.
      .replace(/\/confirmer\/[0-9a-f]{32}\b/g, "/confirmer/{pending}")
      .replace(/jusqu'à [0-9]{2}:[0-9]{2} UTC/g, "jusqu'à {hhmm} UTC")
      .replace(/\b20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z/g, "{iso}")
      .replace(/\b1[0-9]{12}\b/g, "{epoch}")
  );
}

// The rows (<li class="row card">) of the section of a /contacts page that carries `heading`, as
// text with every <time> element reduced to its tag: two rows of two runs compare equal when only
// their moments differ. Empty when the page has no such section.
export function sectionRows(html: string, heading: string): string[] {
  const start = html.indexOf(`>${heading}</h2>`);
  if (start === -1) {
    return [];
  }
  const rest = html.slice(start);
  const end = rest.indexOf("</section>");
  const section = end === -1 ? rest : rest.slice(0, end);
  return (section.match(/<li class="row card">[\s\S]*?<\/li>/g) ?? []).map(
    (row) => row.replace(/<time[^>]*>[^<]*<\/time>/g, "<time/>"),
  );
}

export interface Invite {
  id: string;
  path: string;
}

// A link of `inviter`, created and read through the real pages; its invitation id is read back.
export async function invitationFor(inviter: Person): Promise<Invite> {
  const { invitationPath } = await invitationOf(inviter);
  const token = invitationPath.slice("/invitations/".length);
  const row = await env.DB.prepare(
    "SELECT id FROM contact_invitation WHERE token_hash = ?1",
  )
    .bind(await hashToken(token))
    .first<{ id: string }>();
  if (!row) {
    throw new Error("no invitation row for the created link");
  }
  return { id: row.id, path: invitationPath };
}

// POST /invitations/:token/accepter with the cookie of `invitee`. Never follows the redirect.
export function claim(
  invitee: { cookie: string },
  path: string,
): Promise<Response> {
  return post(`${path}/accepter`, {}, { cookie: invitee.cookie });
}

// POST /contacts/demandes/:id/confirmer with the cookie of `inviter`.
export function confirmOnWeb(
  inviter: { cookie: string },
  invitationId: string,
): Promise<Response> {
  return post(
    `/contacts/demandes/${invitationId}/confirmer`,
    {},
    { cookie: inviter.cookie },
  );
}

// Two people become contacts through the real flow: a creates a link, b accepts it, a confirms.
// Throws when a step does not end where it should, so a test never goes on without the contact.
export async function becomeContacts(a: Person, b: Person): Promise<Invite> {
  const link = await invitationFor(a);
  const claimed = await claim(b, link.path);
  if (claimed.headers.get("Location") !== "/contacts?msg=invitation-acceptee") {
    throw new Error("the invitation was not accepted");
  }
  const confirmed = await confirmOnWeb(a, link.id);
  if (confirmed.headers.get("Location") !== "/contacts?msg=contact-confirme") {
    throw new Error("the request was not confirmed");
  }
  return link;
}

export interface InvitationDbRow {
  id: string;
  inviter_id: string;
  invitee_id: string | null;
  state: string;
  created_at: number;
  expires_at: number;
  claimed_at: number | null;
  resolved_at: number | null;
  silenced_at: number | null;
}

export function invitationRow(id: string): Promise<InvitationDbRow | null> {
  return env.DB.prepare(
    `SELECT id, inviter_id, invitee_id, state, created_at, expires_at, claimed_at, resolved_at,
            silenced_at
       FROM contact_invitation WHERE id = ?1`,
  )
    .bind(id)
    .first<InvitationDbRow>();
}

export interface ContactDbRow {
  id: string;
  status: string;
  status_at: number | null;
  created_at: number;
  invitation_id: string | null;
}

export function contactRowOf(
  ownerId: string,
  otherId: string,
): Promise<ContactDbRow | null> {
  return env.DB.prepare(
    `SELECT id, status, status_at, created_at, invitation_id FROM contact
      WHERE owner_id = ?1 AND contact_user_id = ?2`,
  )
    .bind(ownerId, otherId)
    .first<ContactDbRow>();
}

// The number of notification rows that refer to `refId`, whatever their kind.
export async function notificationCount(refId: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM notification WHERE ref_id = ?1",
  )
    .bind(refId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

// The text of GET `path` for `user`, with its status: a page reduced to what a test compares.
export async function fetchPage(
  path: string,
  user: { cookie: string },
): Promise<{ status: number; html: string; text: string }> {
  const { response, html, text } = await page(path, user.cookie);
  return { status: response.status, html, text };
}

function relativeTo(at: number, value: number | null): string | null {
  if (value === null) {
    return null;
  }
  return value === at ? "ACTION" : value > at ? "AFTER" : "BEFORE";
}

// A page as the person sees it, reduced to what two runs of the same scenario must share: every
// <time> element is dropped to its tag (its moment is compared elsewhere, relative to the action),
// then the listed strings and the generated ids and moments are replaced by stable tokens.
function canonicalPage(
  html: string,
  replacements: Record<string, string>,
): string {
  return normaliseForCompare(
    html
      .replace(/<time[^>]*>[^<]*<\/time>/g, "<time/>")
      .replace(/\b[0-9a-f]{64}\b/g, "{sha}"),
    replacements,
  );
}

// Everything the OTHER person of a delete or a block can read about the viewer, collected in one
// string so that two scenarios compare with one equality (UI-SPEC gate 6, « block oracle »): their
// contact, message, invitation and notification rows (by role and relative to the action time,
// never by id), the HTML of /contacts, /envois, each of their /envois/:id and /messages, and the
// answers of list_sent, find_contacts and send_message. `at` is the time of the action;
// `replacements` maps what differs between two runs (the scenario's canary prefix) to a token. Call
// it only once the two are no longer contacts: it asks send_message to write to the viewer, which
// the unknown-recipient refusal answers without writing. The silenced_at column is not read: the
// other person cannot read it, and it is the one thing that differs on purpose.
export async function otherPersonView(
  person: ClaudeAccount,
  viewer: { id: string; email: string; name: string },
  at: number,
  replacements: Record<string, string> = {},
): Promise<string> {
  const tokens: Record<string, string> = {
    ...replacements,
    [viewer.email]: "{viewer}",
    [person.email]: "{other}",
    [viewer.name]: "{viewerName}",
    [person.name]: "{otherName}",
    [viewer.id]: "{viewerId}",
    [person.id]: "{otherId}",
  };
  const contacts = await env.DB.prepare(
    `SELECT status, status_at FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2`,
  )
    .bind(person.id, viewer.id)
    .all<{ status: string; status_at: number | null }>();
  const messages = await env.DB.prepare(
    `SELECT id, sender_id, state, expires_at, purged_at, accepted_at, refused_at, read_at,
            recalled_at, ciphertext IS NOT NULL AS bytes
       FROM message
      WHERE (sender_id = ?1 AND recipient_id = ?2) OR (sender_id = ?2 AND recipient_id = ?1)
      ORDER BY created_at, id`,
  )
    .bind(person.id, viewer.id)
    .all<Record<string, number | string | null>>();
  const messageRows = await Promise.all(
    messages.results.map(async (row) => ({
      from: row.sender_id === person.id ? "other" : "viewer",
      state: row.state,
      expiresAt: relativeTo(at, Number(row.expires_at)),
      purgedAt: relativeTo(
        at,
        row.purged_at === null ? null : Number(row.purged_at),
      ),
      decided: [
        row.accepted_at,
        row.refused_at,
        row.read_at,
        row.recalled_at,
      ].map((value) => value !== null),
      bytes: Number(row.bytes) === 1,
      keys: await keyCount(String(row.id)),
    })),
  );
  const invitations = await env.DB.prepare(
    `SELECT inviter_id, invitee_id, state, resolved_at FROM contact_invitation
      WHERE inviter_id = ?1 OR invitee_id = ?1 ORDER BY created_at, id`,
  )
    .bind(person.id)
    .all<{
      inviter_id: string;
      invitee_id: string | null;
      state: string;
      resolved_at: number | null;
    }>();
  const notifications = await env.DB.prepare(
    `SELECT kind, state, actor_id FROM notification WHERE user_id = ?1 ORDER BY created_at, id`,
  )
    .bind(person.id)
    .all<{ kind: string; state: string; actor_id: string | null }>();

  const sentIds = messages.results
    .filter((row) => row.sender_id === person.id)
    .map((row) => String(row.id));
  const pages: Record<string, string> = {};
  for (const path of ["/contacts", "/envois", "/messages"]) {
    const got = await page(path, person.cookie);
    pages[path] = `${got.response.status} ${canonicalPage(got.html, tokens)}`;
  }
  // Each message the person sent has its own page, in the order of the messages.
  const sentPages = await Promise.all(
    sentIds.map(async (id) => {
      const got = await page(`/envois/${id}`, person.cookie);
      return `${got.response.status} ${canonicalPage(got.html, { ...tokens, [id]: "{msg}" })}`;
    }),
  );
  const listSent = await callTool(person.token, "list_sent", {});
  const found = [];
  for (const query of [viewer.name, viewer.email]) {
    const answer = await callTool(person.token, "find_contacts", { query });
    found.push({
      isError: answer.isError,
      text: answer.text,
      candidates: answer.structured?.candidates ?? null,
    });
  }
  const sends = [];
  for (const target of [viewer.name, viewer.email]) {
    const refused = await callTool(person.token, "send_message", {
      to: target,
      ...sampleBrief("oracle"),
    });
    // The first block is the refusal; the last is the caller's own pending-count line.
    sends.push({ isError: refused.isError, text: refused.blocks[0] });
  }
  return normaliseForCompare(
    JSON.stringify({
      contacts: contacts.results.map((row) => ({
        status: row.status,
        statusAt: relativeTo(at, row.status_at),
      })),
      messages: messageRows,
      invitations: invitations.results.map((row) => ({
        role: row.inviter_id === person.id ? "inviter" : "invitee",
        other:
          row.invitee_id === null
            ? null
            : row.inviter_id === person.id
              ? row.invitee_id === viewer.id
                ? "viewer"
                : "someone"
              : row.inviter_id === viewer.id
                ? "viewer"
                : "someone",
        state: row.state,
        resolvedAt: relativeTo(at, row.resolved_at),
      })),
      notifications: notifications.results.map((row) => ({
        kind: row.kind,
        state: row.state,
        about: row.actor_id === viewer.id ? "viewer" : "someone",
      })),
      pages,
      sentPages,
      listSent: listSent.text,
      found,
      sends,
    }),
    tokens,
  );
}
