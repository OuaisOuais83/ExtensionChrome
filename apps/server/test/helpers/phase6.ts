// Shared helpers of the phase-6 suites (plan 06-03): an invitation created through the real tool,
// the proof of the invited mailbox through the real routes, the acceptance POST, a row reader and
// a scan of every column of every table for secrets. Test-only: nothing here is imported by src/.
import { env } from "cloudflare:workers";
import { addressHmac, inviteKeys } from "../../src/core/invite/crypto.ts";
import { testOutbox } from "../../src/email/sender.ts";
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
// (text and BLOB alike). One query per table. Test-only: the names come from sqlite_master, never
// from a user.
export async function scanAllTables(needles: string[]): Promise<ScanHit[]> {
  const hits: ScanHit[] = [];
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
      .bind(...needles)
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
