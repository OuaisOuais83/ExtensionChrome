// Tracer of phase 6 (plan 06-03): one brief addressed to a stranger travels every layer of the
// invitation path: the tool seals it under a pre-derived message id and returns the link and the
// backup code, the invited person opens a read-only landing, proves the mailbox with the phase-2
// sign-in code, accepts, the sender confirms on the web, and the brief is read on the web with the
// SHA-256 of the canonical text the sender's Claude sent. Unique e-mails, expected copy built from
// env.PRODUCT_NAME and env.PUBLIC_BASE_URL, never hardcoded.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { canonicalBriefMarkdown } from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { testOutbox } from "../src/email/sender.ts";
import { callInProcess } from "./helpers/in-process.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  sampleBrief,
  sha256Hex,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  readerPair,
  tableSnapshot,
} from "./helpers/phase4.ts";
import {
  acceptInvitation,
  allTables,
  type InvitedByTool,
  invitationRow,
  inviteByTool,
  mailsTo,
  scanAllTables,
} from "./helpers/phase6.ts";
import {
  codeSentTo,
  decode,
  freshEmail,
  h1Of,
  page,
  post,
} from "./helpers/signin.ts";

const CANARY = "CANARY-06-TRACE";
const PRODUCT = env.PRODUCT_NAME;
const SITE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

describe("the invitation tracer", { timeout: 30_000 }, () => {
  let alice: ClaudeAccount;
  let address: string;
  let invited: InvitedByTool;
  let outboxBefore: number;
  let bobCookie: string;
  let bobId: string;
  let requestId: string;
  let contentSha: string;

  beforeAll(async () => {
    alice = await accountWithClaude("tracer-a", "Alice Tracer");
    address = freshEmail("invitee");
    outboxBefore = testOutbox().length;
    invited = await inviteByTool(alice, address, CANARY);
  });

  it("seals a held brief under the pre-derived id and returns the link and the code, writing nothing to the address", async () => {
    const { text } = invited;
    expect(text.startsWith("Invitation créée.")).toBe(true);
    const links = text.match(new RegExp(`${SITE}/i/[0-9a-f]{40}`, "g")) ?? [];
    expect(links).toHaveLength(2);
    expect(new Set(links).size).toBe(1);
    expect(invited.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(text).toContain(`${SITE}/invitation`);
    expect(testOutbox()).toHaveLength(outboxBefore);
    expect(mailsTo(address)).toBe(0);

    const rows = await env.DB.prepare(
      "SELECT * FROM brief_invitation WHERE sender_id = ?1",
    )
      .bind(alice.id)
      .all<Record<string, unknown>>();
    expect(rows.results).toHaveLength(1);
    const row = await invitationRow(invited.invitationId);
    expect(row?.state).toBe("pending");
    expect(row?.inert).toBe(0);
    expect(row?.invitee_hmac).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.message_id).toMatch(/^msg_[A-Za-z0-9_-]{22}$/);
    contentSha = String(row?.content_sha256);

    // The positive control: the same search finds the canary in a plaintext blob.
    const control = await env.DB.prepare(
      "SELECT instr(CAST(?1 AS BLOB), CAST(?2 AS BLOB)) AS pos",
    )
      .bind(new TextEncoder().encode(`xx${CANARY}yy`).buffer, CANARY)
      .first<{ pos: number }>();
    expect(control?.pos).toBeGreaterThan(0);
    const sealed = await env.DB.prepare(
      `SELECT instr(ciphertext, CAST(?2 AS BLOB)) AS pos, length(ciphertext) AS size
         FROM brief_invitation WHERE id = ?1`,
    )
      .bind(invited.invitationId, CANARY)
      .first<{ pos: number; size: number }>();
    expect(sealed?.size).toBeGreaterThan(0);
    expect(sealed?.pos).toBe(0);

    const ledger = await env.DB.prepare(
      "SELECT ref_id FROM credit_ledger WHERE user_id = ?1 AND kind = 'send'",
    )
      .bind(alice.id)
      .all<{ ref_id: string }>();
    expect(ledger.results.map((entry) => entry.ref_id)).toEqual([
      invited.messageId,
    ]);
    expect(await countRows("message", "sender_id = ?1", [alice.id])).toBe(0);
  });

  it("keeps the address, the token and the code out of every column of every table", async () => {
    const normalised = invited.code.replaceAll("-", "");
    expect(
      await scanAllTables([address, invited.token, invited.code, normalised]),
    ).toEqual([]);
    // The scan is not blind: a value that is stored is found, in the right table.
    const control = await scanAllTables(["Alice Tracer"]);
    expect(control).toContainEqual({ table: "user", column: "name" });
  });

  it("answers a repeated call byte for byte and adds no row and no ledger line", async () => {
    const again = await callTool(alice.token, "send_message", {
      to: address,
      ...sampleBrief(CANARY),
    });
    expect(again.isError).toBe(false);
    expect(again.text).toBe(invited.text);
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [alice.id]),
    ).toBe(1);
    expect(
      await countRows("credit_ledger", "user_id = ?1 AND kind = 'send'", [
        alice.id,
      ]),
    ).toBe(1);
    expect(testOutbox()).toHaveLength(outboxBefore);
  });

  it("shows a read-only landing with the sender's chosen name only inside the untrusted box", async () => {
    const tables = await allTables();
    const before = await tableSnapshot(tables);
    const { response, html, text } = await page(`/i/${invited.token}`);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Un message vous attend");
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain(alice.email);
    // « Alice Tracer » appears once, inside the inline untrusted element.
    const outside = html.replace(
      /<span class="untrusted untrusted--inline"[^>]*>[\s\S]*?<\/span>/g,
      "",
    );
    expect(decode(html)).toContain("Alice Tracer");
    expect(decode(outside)).not.toContain("Alice Tracer");
    expect(html).toContain(`action="/i/${invited.token}/code"`);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("sends the sign-in code only to the address whose HMAC matches, with the same answer either way", async () => {
    const wrong = await post(`/i/${invited.token}/code`, {
      email: `other-${address}`,
    });
    const wrongBody = await wrong.text();
    expect(wrong.status).toBe(200);
    expect(mailsTo(`other-${address}`)).toBe(0);
    expect(mailsTo(address)).toBe(0);

    const right = await post(`/i/${invited.token}/code`, { email: address });
    const rightBody = await right.text();
    expect(right.status).toBe(200);
    expect(mailsTo(address)).toBe(1);
    const row = await invitationRow(invited.invitationId);
    expect(row?.otp_sends).toBe(1);

    // The two bodies differ only by the typed address (plain and URL-encoded).
    const mask = (body: string, typed: string) =>
      decode(body)
        .replaceAll(typed, "{typed}")
        .replaceAll(encodeURIComponent(typed), "{typed}");
    const sameBody =
      mask(wrongBody, `other-${address}`) === mask(rightBody, address);
    expect(sameBody).toBe(true);
  });

  it("proves the mailbox, names the account and shows the decision page without the brief", async () => {
    const verified = await post("/connexion/code", {
      email: address,
      code: codeSentTo(address),
      next: `/i/${invited.token}`,
    });
    expect(verified.status).toBe(302);
    expect(verified.headers.get("Location")).toBe(
      `/bienvenue?next=${encodeURIComponent(`/i/${invited.token}`)}`,
    );
    bobCookie = verified.headers
      .getSetCookie()
      .map((line) => line.split(";")[0])
      .join("; ");
    const named = await post(
      "/bienvenue",
      { name: "Bruno Tracer", next: `/i/${invited.token}` },
      { cookie: bobCookie },
    );
    expect(named.status).toBe(302);
    expect(named.headers.get("Location")).toBe(`/i/${invited.token}`);

    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(address)
      .first<{ id: string }>();
    bobId = String(row?.id);

    const { response, html, text } = await page(
      `/i/${invited.token}`,
      bobCookie,
    );
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Vous avez reçu un message et une invitation");
    expect(text).toContain(alice.email);
    expect(text).not.toContain(CANARY);
    expect(html).toContain(`action="/i/${invited.token}/accepter"`);
  });

  it("claims on a same-origin POST only: a contact request exists, no contact and no message yet", async () => {
    const refused = await post(
      `/i/${invited.token}/accepter`,
      {},
      { cookie: bobCookie, withOrigin: false },
    );
    expect(refused.status).toBe(403);
    expect((await invitationRow(invited.invitationId))?.state).toBe("pending");

    const accepted = await acceptInvitation(bobCookie, invited.token);
    expect(accepted.status).toBe(303);
    expect(accepted.headers.get("Location")).toBe(
      `/premiers-pas/${invited.invitationId}`,
    );
    const row = await invitationRow(invited.invitationId);
    expect(row?.state).toBe("claimed");
    expect(row?.claimed_by).toBe(bobId);
    expect(row?.request_id).toMatch(/^inv_[A-Za-z0-9_-]{22}$/);
    requestId = String(row?.request_id);

    const request = await env.DB.prepare(
      `SELECT state, inviter_id, invitee_id, expires_at, silenced_at
         FROM contact_invitation WHERE id = ?1`,
    )
      .bind(requestId)
      .first<Record<string, unknown>>();
    expect(request).toMatchObject({
      state: "claimed",
      inviter_id: alice.id,
      invitee_id: bobId,
      expires_at: row?.expires_at,
      silenced_at: null,
    });
    expect(
      await countRows(
        "notification",
        "kind = 'contact_request' AND ref_id = ?1 AND user_id = ?2",
        [requestId, alice.id],
      ),
    ).toBe(1);
    expect(
      await countRows(
        "contact",
        "(owner_id = ?1 AND contact_user_id = ?2) OR (owner_id = ?2 AND contact_user_id = ?1)",
        [alice.id, bobId],
      ),
    ).toBe(0);
    expect(await countRows("message", "id = ?1", [invited.messageId])).toBe(0);
    const early = await page(`/messages/${invited.messageId}`, bobCookie);
    expect(early.response.status).toBe(404);
  });

  it("answers the same acceptance again with the same redirect and writes nothing", async () => {
    const tables = await allTables();
    const before = await tableSnapshot(tables);
    const again = await acceptInvitation(bobCookie, invited.token);
    expect(again.status).toBe(303);
    expect(again.headers.get("Location")).toBe(
      `/premiers-pas/${invited.invitationId}`,
    );
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("releases the brief in one batch when the sender confirms, with no arrival notice", async () => {
    const confirmed = await post(
      `/contacts/demandes/${requestId}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    expect(confirmed.status).toBe(303);

    const pair = await env.DB.prepare(
      `SELECT owner_id, contact_user_id, status FROM contact
        WHERE (owner_id = ?1 AND contact_user_id = ?2)
           OR (owner_id = ?2 AND contact_user_id = ?1)`,
    )
      .bind(alice.id, bobId)
      .all<{ owner_id: string; contact_user_id: string; status: string }>();
    expect(pair.results).toHaveLength(2);
    expect(pair.results.every((entry) => entry.status === "active")).toBe(true);

    const message = await env.DB.prepare(
      `SELECT sender_id, recipient_id, state, accepted_via, content_sha256, idem_key
         FROM message WHERE id = ?1`,
    )
      .bind(invited.messageId)
      .first<Record<string, unknown>>();
    expect(message).toMatchObject({
      sender_id: alice.id,
      recipient_id: bobId,
      state: "accepted",
      accepted_via: "web",
      content_sha256: contentSha,
    });
    expect(
      await countRows("message_key", "message_id = ?1", [invited.messageId]),
    ).toBe(1);

    const row = await invitationRow(invited.invitationId);
    expect(row?.state).toBe("confirmed");
    expect(row?.ciphertext).toBeNull();
    expect(row?.wrap).toBeNull();
    expect(row?.wrap_ref).toBeNull();
    expect(row?.invitee_hmac).toBeNull();
    expect(row?.erased_at).not.toBeNull();

    expect(
      await countRows(
        "notification",
        "kind = 'contact_confirmed' AND ref_id = ?1 AND user_id = ?2",
        [requestId, bobId],
      ),
    ).toBe(1);
    expect(
      await countRows(
        "notification",
        "kind = 'message_received' AND ref_id = ?1",
        [invited.messageId],
      ),
    ).toBe(0);
  });

  it("lets the invited person read the brief on the web with the SHA-256 of the canonical text", async () => {
    const read = await page(`/messages/${invited.messageId}`, bobCookie);
    expect(read.response.status).toBe(200);
    // The text sits only inside the labelled untrusted box and the read-only copy field of the
    // reading page (phase 3): it is shown as data, never as markup.
    const untrusted = /<section class="untrusted"[\s\S]*?<\/section>/.exec(
      read.html,
    );
    const copyField =
      /<textarea[^>]*class="copyfield"[\s\S]*?<\/textarea>/.exec(read.html);
    expect(untrusted?.[0]).toContain(CANARY);
    expect(copyField?.[0]).toContain(CANARY);
    const outside = read.html
      .replace(untrusted?.[0] ?? "", "")
      .replace(copyField?.[0] ?? "", "");
    expect(outside.includes(CANARY)).toBe(false);

    const original = await fetchOriginal(invited.messageId, bobCookie);
    expect(original.status).toBe(200);
    const body = await original.text();
    const brief = sampleBrief(CANARY);
    const canonical = canonicalBriefMarkdown({
      title: String(brief.title),
      objective: String(brief.objective),
      context: String(brief.context),
      decisions: String(brief.decisions),
      constraints: String(brief.constraints),
      openQuestions: String(brief.open_questions),
    });
    expect(body).toBe(canonical);
    expect(await sha256Hex(body)).toBe(contentSha);
    expect(await sha256Hex(canonical)).toBe(contentSha);
  });

  it("answers a second confirmation with a redirect to /contacts and changes nothing", async () => {
    const tables = await allTables();
    const before = await tableSnapshot(tables);
    const again = await post(
      `/contacts/demandes/${requestId}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    expect(again.status).toBe(303);
    expect(again.headers.get("Location")).toBe("/contacts");
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("never gives a link or a code to a tainted session and creates nothing", async () => {
    const { a: author, b: reader } = await readerPair("tracer-taint");
    const message = await acceptedMessage(author, reader);
    expect((await openMessage(reader.token, message.id)).isError).toBe(false);

    const target = freshEmail("tainted-target");
    const call = await callTool(reader.token, "send_message", {
      to: target,
      ...sampleBrief("CANARY-06-TAINT"),
    });
    // Held for the human (plan 06-09): not an error, no invitation, no link and no code.
    expect(call.isError).toBe(false);
    expect(call.structured?.status).toBe("pending");
    expect(call.text).not.toMatch(/\/i\/[0-9a-f]{40}/);
    expect(call.text).not.toMatch(
      /\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/,
    );
    expect(call.text).toContain("ENVOI NON EFFECTUÉ");
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [reader.id]),
    ).toBe(0);
  });

  it("answers the flag-off text and creates nothing while invitations are closed", async () => {
    const before = await countRows("brief_invitation");
    const closed = await callInProcess(
      { ...env, INVITATIONS_ENABLED: "false" },
      alice.id,
      "send_message",
      { to: freshEmail("closed-target"), ...sampleBrief("CANARY-06-CLOSED") },
    );
    expect(closed.isError).toBe(true);
    expect(closed.blocks[0]).toBe(
      `Invitation non créée (invitations_pas_ouvertes) : les invitations par lien ne sont pas encore ouvertes sur ${PRODUCT}. Aucun message n'est parti. Un lien d'invitation à devenir contact peut être créé sur ${SITE}/contacts ; une fois le contact confirmé des deux côtés, l'envoi devient possible.`,
    );
    expect(await countRows("brief_invitation")).toBe(before);
  });
});

function fetchOriginal(id: string, cookie: string): Promise<Response> {
  return SELF.fetch(`${SITE}/messages/${id}/original.md`, {
    headers: { Cookie: cookie },
  });
}
