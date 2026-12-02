// Shared helpers of the phase-9 suites (plan 09-03): a skill pair (two confirmed contacts with a
// connected Claude each), a valid SKILL.md, and a skill taken through the real send core: committed
// or held. Test-only: nothing here is imported by src/. Escape every invisible character of a test
// text as \uXXXX: the edit tool may write the raw character.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { canonicalSkillMarkdown } from "@relay/shared";
import { holdSend } from "../../src/core/policy/egress.ts";
import {
  commitSend,
  type PreparedSend,
  prepareResolved,
} from "../../src/core/send-message.ts";
import { BASE } from "./oauth-flow.ts";
import { type ClaudeAccount, callTool, sha256Hex } from "./phase3.ts";
import { readerPair } from "./phase4.ts";
import { candidateOf, ringOf } from "./phase8.ts";
import { freshIp, post } from "./signin.ts";

// A valid skill of the standard subset (name, description, one body line). The name is the only
// thing a suite usually varies; the text is otherwise stable so its hash is predictable.
export function sampleSkill(name = "relance-clients"): string {
  return [
    "---",
    `name: ${name}`,
    "description: Relance les clients dont la facture est en retard, sur un ton courtois.",
    "---",
    "",
    "# Relance de facture",
    "",
    "Quand l'utilisateur demande une relance, rédige un court message poli.",
    "",
  ].join("\n");
}

// Two accounts with a connected Claude and an active contact pair: a is the sender, b the reader.
export { readerPair as skillPair };

// A skill prepared by the send core for `to`, with nothing written (the content kind alone: the
// rule checks and the recipient resolution of prepareSkill are exercised by their own tests).
export async function preparedSkill(
  from: ClaudeAccount,
  to: ClaudeAccount,
  text: string,
  idempotencyKey?: string,
): Promise<PreparedSend> {
  const result = await prepareResolved(
    { db: env.DB, ring: await ringOf(), senderId: from.id },
    await candidateOf(from, to),
    { kind: "skill", skill: { text } },
    idempotencyKey,
    null,
  );
  if (!result.ok) {
    throw new Error(`prepareResolved refused: ${result.reason}`);
  }
  return result.prepared;
}

// A skill that left: committed straight through commitSend. Returns the prepared send (its
// message id and digest) and the commit result.
export async function commitSkill(
  from: ClaudeAccount,
  to: ClaudeAccount,
  text: string = sampleSkill(),
): Promise<{ prepared: PreparedSend; messageId: string; sha256: string }> {
  const prepared = await preparedSkill(from, to, text);
  const result = await commitSend(
    { db: env.DB, ring: await ringOf(), senderId: from.id },
    prepared,
  );
  if (!result.ok) {
    throw new Error(`commitSend refused: ${result.reason}`);
  }
  return {
    prepared,
    messageId: prepared.messageId,
    sha256: prepared.digest.sha256,
  };
}

// A skill held for the web: the request id of the held send.
export async function heldSkill(
  from: ClaudeAccount,
  to: ClaudeAccount,
  text: string = sampleSkill(),
): Promise<{ prepared: PreparedSend; pendingId: string }> {
  const prepared = await preparedSkill(from, to, text);
  const held = await holdSend(
    env.DB,
    await ringOf(),
    prepared,
    null,
    Date.now(),
  );
  if (held.kind !== "held") {
    throw new Error(`skill not held: ${held.code}`);
  }
  return { prepared, pendingId: held.pendingId };
}

// A multipart POST of the deposit page (plan 09-05): the body is serialised once so that the request
// carries an exact Content-Length, like a browser form. `file` is the one file field; `fields` are
// the plain text fields. The Origin is the public base unless the caller overrides it.
export async function postMultipart(
  path: string,
  parts: {
    fields?: Record<string, string>;
    file?: { field: string; name: string; bytes: string | Uint8Array };
  },
  options: { cookie?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const form = new FormData();
  for (const [key, value] of Object.entries(parts.fields ?? {})) {
    form.set(key, value);
  }
  if (parts.file) {
    form.set(
      parts.file.field,
      new File([parts.file.bytes], parts.file.name, {
        type: "application/octet-stream",
      }),
    );
  }
  const serial = new Response(form);
  const body = new Uint8Array(await serial.arrayBuffer());
  const headers: Record<string, string> = {
    "Content-Type": serial.headers.get("content-type") ?? "",
    "CF-Connecting-IP": freshIp(),
    Origin: BASE,
    ...options.headers,
  };
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  return SELF.fetch(`${BASE}${path}`, {
    method: "POST",
    redirect: "manual",
    headers,
    body,
  });
}

// A skill that reached the recipient through the real path (plan 09-06): a's Claude asks for
// share_skill, the request is held, a confirms it on /confirmer/:id, the message lands « delivered ».
// Nothing is accepted: b still has to examine and install it on the web.
export async function deliveredSkill(
  pair: { a: ClaudeAccount; b: ClaudeAccount },
  text: string = sampleSkill(),
): Promise<{
  messageId: string;
  pendingId: string;
  canonical: string;
  sha256: string;
}> {
  const call = await callTool(pair.a.token, "share_skill", {
    to: pair.b.email,
    skill_md: text,
  });
  if (call.structured?.status !== "pending") {
    throw new Error(`skill not held: ${call.text}`);
  }
  const pendingId = String(
    String(call.structured?.confirmationUrl).split("/").pop(),
  );
  const confirmed = await post(
    `/confirmer/${pendingId}/envoyer`,
    {},
    { cookie: pair.a.cookie },
  );
  if (confirmed.status !== 303) {
    throw new Error(`confirmation answered ${confirmed.status}`);
  }
  const row = await env.DB.prepare(
    "SELECT status, message_id FROM pending_send WHERE id = ?1",
  )
    .bind(pendingId)
    .first<{ status: string; message_id: string | null }>();
  if (row?.status !== "confirmed" || !row.message_id) {
    throw new Error(`skill not sent: ${row?.status}`);
  }
  const canonical = canonicalSkillMarkdown(text);
  return {
    messageId: row.message_id,
    pendingId,
    canonical,
    sha256: await sha256Hex(canonical),
  };
}

// The install row of a message, as stored (test-only reader).
export function installOf(
  messageId: string,
): Promise<Record<string, unknown> | null> {
  return env.DB.prepare("SELECT * FROM skill_install WHERE message_id = ?1")
    .bind(messageId)
    .first<Record<string, unknown>>();
}

// The install of a delivered skill by its recipient on the web: the same-origin POST of the page.
export function installOnWeb(
  who: { cookie: string },
  messageId: string,
): Promise<Response> {
  return post(`/messages/${messageId}/installer`, {}, { cookie: who.cookie });
}

// A skill taken through the whole real path (plan 09-06): shared by a, confirmed by a on the web,
// installed by b on the web. Returns the pair, the message id, the install id and the exact text.
export async function installedSkillPair(
  prefix: string,
  text: string = sampleSkill(),
): Promise<{
  a: ClaudeAccount;
  b: ClaudeAccount;
  messageId: string;
  installId: string;
  canonical: string;
  sha256: string;
}> {
  const pair = await readerPair(prefix);
  const delivered = await deliveredSkill(pair, text);
  const answer = await installOnWeb(pair.b, delivered.messageId);
  if (answer.status !== 303) {
    throw new Error(`install answered ${answer.status}`);
  }
  const row = await installOf(delivered.messageId);
  return {
    ...pair,
    messageId: delivered.messageId,
    installId: String(row?.id),
    canonical: delivered.canonical,
    sha256: delivered.sha256,
  };
}
