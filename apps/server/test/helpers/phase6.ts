// Shared helpers of the phase-6 suites (plan 06-03): an invitation created through the real tool,
// the proof of the invited mailbox through the real routes, the acceptance POST, a row reader and
// a scan of every column of every table for secrets. Test-only: nothing here is imported by src/.
import { env } from "cloudflare:workers";
import { addressHmac, inviteKeys } from "../../src/core/invite/crypto.ts";
import { testOutbox } from "../../src/email/sender.ts";
import { signInTestUser } from "./oauth-flow.ts";
import {
  type ClaudeAccount,
  callTool,
  sampleBrief,
  sha256Hex,
  type ToolCall,
} from "./phase3.ts";
import { codeSentTo, cookieJar, freshEmail, freshIp, post } from "./signin.ts";

const LINK_PATTERN = /\/i\/([0-9a-f]{40})/;
const CODE_PATTERN =
  /\b([0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4})\b/;

export interface InvitedByTool {
  token: string;
  // The code as shown (XXXX-XXXX-XXXX).
  code: string;
  text: string;
  call: ToolCall;
  invitationId: string;
  messageId: string;
}

// send_message to an address that is no contact, through the real /mcp endpoint. Throws when the
// answer is not an « Invitation créée » one, so a test never goes on without an invitation.
export async function inviteByTool(
  sender: ClaudeAccount,
  address: string,
  canary = "",
): Promise<InvitedByTool> {
  const call = await callTool(sender.token, "send_message", {
    to: address,
    ...sampleBrief(canary),
  });
  const token = LINK_PATTERN.exec(call.text)?.[1];
  const code = CODE_PATTERN.exec(call.text)?.[1];
  if (call.isError || !token || !code) {
    throw new Error(`no invitation was created: ${call.text}`);
  }
  const row = await env.DB.prepare(
    "SELECT id, message_id FROM brief_invitation WHERE token_hash = ?1",
  )
    .bind(await sha256Hex(token))
    .first<{ id: string; message_id: string }>();
  if (!row) {
    throw new Error("the link of the answer matches no invitation row");
  }
  return {
    token,
    code,
    text: call.text,
    call,
    invitationId: row.id,
    messageId: row.message_id,
  };
}

// The invited person proves the mailbox: the code request on the link page, the code read from the
// test outbox and verified through the phase-2 route, then the name of the new account. Returns
// the session cookie.
export async function proveMailbox(
  token: string,
  address: string,
  name = "Personne Invitée",
): Promise<string> {
  const next = `/i/${token}`;
  const requested = await post(`${next}/code`, { email: address });
  if (requested.status !== 200) {
    throw new Error(`the code request answered ${requested.status}`);
  }
  const code = codeSentTo(address);
  if (code === "") {
    throw new Error("no sign-in code was sent to the invited address");
  }
  const verified = await post(
    "/connexion/code",
    { email: address, code, next },
    { ip: freshIp() },
  );
  const cookie = cookieJar(verified);
  if (cookie === "") {
    throw new Error(`the code was refused: ${verified.status}`);
  }
  const named = await post("/bienvenue", { name, next }, { cookie });
  if (named.status !== 302) {
    throw new Error(`the name step answered ${named.status}`);
  }
  return cookie;
}

// POST /i/:token/accepter with the cookie of the invited person. Never follows the redirect.
export function acceptInvitation(
  cookie: string,
  token: string,
): Promise<Response> {
  return post(`/i/${token}/accepter`, {}, { cookie });
}

export interface ClaimedByTool extends InvitedByTool {
  address: string;
  // The session of the invited person once the mailbox is proven and the name given.
  cookie: string;
  inviteeId: string;
  // The phase-3 contact request born from the acceptance (the sender's confirmation page).
  requestId: string;
}

// The whole path up to the sender's confirmation, through the real tool and the real routes: the
// sender's Claude invites an address, the person proves the mailbox, names the account and
// accepts. The brief is still held and no contact exists. Test-only.
export async function claimByTool(
  sender: ClaudeAccount,
  options: { canary?: string; name?: string; address?: string } = {},
): Promise<ClaimedByTool> {
  const address = options.address ?? freshEmail("claim-invitee");
  const invited = await inviteByTool(sender, address, options.canary ?? "");
  const cookie = await proveMailbox(invited.token, address, options.name);
  const accepted = await acceptInvitation(cookie, invited.token);
  if (accepted.status !== 303) {
    throw new Error(`the acceptance answered ${accepted.status}`);
  }
  const row = await invitationRow(invited.invitationId);
  if (!row?.claimed_by || !row.request_id) {
    throw new Error("the acceptance wrote no claim");
  }
  return {
    ...invited,
    address,
    cookie,
    inviteeId: row.claimed_by,
    requestId: row.request_id,
  };
}

export interface BriefInvitationRow {
  id: string;
  sender_id: string;
  message_id: string;
  invitee_hmac: string | null;
  invitee_hint: string | null;
  token_hash: string;
  code_hash: string;
  link_epoch: number;
  state: string;
  inert: number;
  content_sha256: string;
  size_chars: number;
  size_bytes: number;
  canon_v: number;
  ciphertext: ArrayBuffer | number[] | null;
  wrap_ref: string | null;
  wrap: ArrayBuffer | number[] | null;
  otp_sends: number;
  request_id: string | null;
  claimed_by: string | null;
  created_at: number;
  expires_at: number;
  claimed_at: number | null;
  resolved_at: number | null;
  erased_at: number | null;
}

export function invitationRow(id: string): Promise<BriefInvitationRow | null> {
  return env.DB.prepare("SELECT * FROM brief_invitation WHERE id = ?1")
    .bind(id)
    .first<BriefInvitationRow>();
}

// Every table of the schema (the migrations table and the SQLite internals left out).
export async function allTables(): Promise<string[]> {
  const result = await env.DB.prepare(
    `SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'
        AND name <> 'd1_migrations'
      ORDER BY name`,
  ).all<{ name: string }>();
  return result.results.map((row) => row.name);
}

export interface ScanHit {
  table: string;
  column: string;
}

// The table and column of every cell that contains one of the needles, compared byte for byte
// (text and BLOB alike). A needle is a string (its UTF-8 bytes) or raw bytes (a sealed brief or a
// wrap). One query per table. Test-only: the names come from sqlite_master, never from a user.
export async function scanAllTables(
  needles: Array<string | Uint8Array>,
): Promise<ScanHit[]> {
  const hits: ScanHit[] = [];
  const binds = needles.map((needle) =>
    typeof needle === "string"
      ? needle
      : needle.buffer.slice(
          needle.byteOffset,
          needle.byteOffset + needle.byteLength,
        ),
  );
  for (const table of await allTables()) {
    const info = await env.DB.prepare(`PRAGMA table_info("${table}")`).all<{
      name: string;
    }>();
    const test = (column: string) =>
      needles
        .map(
          (_, index) =>
            `instr(CAST("${column}" AS BLOB), CAST(?${index + 1} AS BLOB)) > 0`,
        )
        .join(" OR ");
    // One aggregate per column: a single query per table (D1 limits compound selects).
    const sql = `SELECT ${info.results
      .map(
        (row) =>
          `max(CASE WHEN ${test(row.name)} THEN 1 ELSE 0 END) AS "${row.name}"`,
      )
      .join(", ")} FROM "${table}"`;
    const found = await env.DB.prepare(sql)
      .bind(...binds)
      .first<Record<string, number | null>>();
    for (const [column, flag] of Object.entries(found ?? {})) {
      if (flag === 1) {
        hits.push({ table, column });
      }
    }
  }
  return hits;
}

// The mails the test transport received for an address (the platform must send none to an
// invitee other than the sign-in code the person asks for).
export function mailsTo(address: string): number {
  return testOutbox().filter((message) => message.to === address).length;
}

export interface SeedOptions {
  senderId: string;
  address?: string;
  state?: string;
  inert?: 0 | 1;
  claimedBy?: string | null;
  createdAt?: number;
  expiresAt?: number;
}

function randomHex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// A brief_invitation row written straight to D1 with a link token of the test's own: the sender
// caps of the real tool (three a day for a young account) are out of the way when a suite needs
// many invitations in every state. The row holds no ciphertext (an erased brief), which no page
// under test reads. Test-only.
export async function seedInvitation(
  options: SeedOptions,
): Promise<{ id: string; token: string; address: string }> {
  const address = options.address ?? freshEmail("seed-invitee");
  const keys = await inviteKeys(env.INVITATION_SECRET);
  const token = randomHex(20);
  const id = randomHex(16);
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO brief_invitation
       (id, sender_id, message_id, invitee_hmac, invitee_hint, token_hash, code_hash, state,
        inert, content_sha256, size_chars, size_bytes, canon_v, claimed_by, created_at,
        expires_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 321, 400, 1, ?11, ?12, ?13)`,
  )
    .bind(
      id,
      options.senderId,
      `msg_${randomHex(11)}`,
      await addressHmac(keys.piiKey, address),
      `${address.slice(0, 1)}***@relay.invalid`,
      await sha256Hex(token),
      await sha256Hex(randomHex(12)),
      options.state ?? "pending",
      options.inert ?? 0,
      randomHex(32),
      options.claimedBy ?? null,
      options.createdAt ?? now,
      options.expiresAt ?? now + 14 * 24 * 3600 * 1000,
    )
    .run();
  return { id, token, address };
}

function randomBase64Url(bytes: number): string {
  return btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export interface SeedClaimOptions
  extends Omit<SeedOptions, "state" | "claimedBy"> {
  // The account that claimed the invitation (the invited person).
  inviteeId: string;
  // The sender had blocked the claimer: the phase-3 request is stored silenced (UI-SPEC D76).
  silenced?: boolean;
  claimedAt?: number;
}

// A claimed invitation with its phase-3 request, written straight to D1: the row the claim route
// would have written, without the proof of the mailbox. Test-only.
export async function seedClaimedInvitation(
  options: SeedClaimOptions,
): Promise<{
  id: string;
  token: string;
  address: string;
  requestId: string;
}> {
  const seeded = await seedInvitation({
    ...options,
    state: "claimed",
    claimedBy: options.inviteeId,
  });
  const requestId = `inv_${randomBase64Url(16)}`;
  const claimedAt = options.claimedAt ?? Date.now();
  const expiresAt = options.expiresAt ?? Date.now() + 14 * 24 * 3600 * 1000;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO contact_invitation
         (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at, claimed_at,
          silenced_at)
       VALUES (?1, ?2, ?3, 'claimed', ?4, ?5, ?6, ?5, ?7)`,
    ).bind(
      requestId,
      options.senderId,
      await sha256Hex(randomHex(16)),
      options.inviteeId,
      claimedAt,
      expiresAt,
      options.silenced ? claimedAt : null,
    ),
    env.DB.prepare(
      "UPDATE brief_invitation SET request_id = ?2, claimed_at = ?3 WHERE id = ?1",
    ).bind(seeded.id, requestId, claimedAt),
  ]);
  return { ...seeded, requestId };
}

const DAY_MS = 24 * 3600 * 1000;

// An account that is older than the young-account window of the invitation caps (UI-SPEC D62):
// the sender of a suite that creates many invitations. Better Auth stores createdAt as ISO text.
export async function ageAccount(
  userId: string,
  ageMs = 3 * DAY_MS,
): Promise<void> {
  await env.DB.prepare('UPDATE "user" SET "createdAt" = ?2 WHERE "id" = ?1')
    .bind(userId, new Date(Date.now() - ageMs).toISOString())
    .run();
}

// A signed-in account without a connected Claude (no OAuth flow): an existing person who is no
// contact of anybody.
export async function plainAccount(
  prefix: string,
  name = "Personne Existante",
): Promise<{ id: string; email: string; cookie: string }> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, cookie };
}

// The user has just read a received message: every send asked in the next hour is held (phase 4).
export async function taintAccount(userId: string): Promise<void> {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT OR REPLACE INTO read_taint (user_id, tainted_until, set_at, source_sender_id)
     VALUES (?1, ?2, ?3, NULL)`,
  )
    .bind(userId, now + 3600 * 1000, now)
    .run();
}

// What a sender could count from their side after a call: their invitations, their ledger lines,
// the send units taken, and the mails and notices written anywhere.
export async function senderCounters(userId: string): Promise<{
  invitations: number;
  ledger: number;
  units: number;
  mails: number;
  notifications: number;
}> {
  const one = async (sql: string, ...binds: unknown[]): Promise<number> =>
    Number(
      (
        await env.DB.prepare(sql)
          .bind(...binds)
          .first<{ n: number | null }>()
      )?.n ?? 0,
    );
  return {
    invitations: await one(
      "SELECT count(*) AS n FROM brief_invitation WHERE sender_id = ?1",
      userId,
    ),
    ledger: await one(
      "SELECT count(*) AS n FROM credit_ledger WHERE user_id = ?1",
      userId,
    ),
    units: await one(
      "SELECT sum(count) AS n FROM rate_bucket WHERE key LIKE ?1",
      `u:${userId}:send:%`,
    ),
    mails: testOutbox().length,
    notifications: await one("SELECT count(*) AS n FROM notification"),
  };
}

const CODE_SHAPE =
  /\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/g;

// The masked hint the tool shows for an address.
export function hintOf(address: string): string {
  return `${address.slice(0, 1)}***@${address.split("@")[1]}`;
}

// The text of a tool result with everything that legitimately differs between two addresses
// replaced by a marker: the hint, the link token, the backup code and the ISO dates. Two results
// that are equal after this are the same answer to the sender.
export function addressShape(text: string, address: string): string {
  return (
    text
      .replaceAll(hintOf(address), "{HINT}")
      .replace(/\/i\/[0-9a-f]{40}/g, "/i/{TOKEN}")
      .replace(CODE_SHAPE, "{CODE}")
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/g, "{ISO}")
      // A held send (a tainted session, plan 06-09) names its request: a random id and a time.
      .replace(/\/confirmer\/[0-9a-f]{32}\b/g, "/confirmer/{PENDING}")
      .replace(/jusqu'à \d{2}:\d{2} UTC/g, "jusqu'à {HHMM} UTC")
  );
}
