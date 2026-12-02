// Tracer of phase 3 (plan 03-01): a brief sent by `send_message` is canonicalised, sealed with a
// per-message key, stored in one D1 batch, shown to the recipient on a metadata-only decision
// page, accepted by a same-origin POST and read back with the SHA-256 of the receipt.
import { env } from "cloudflare:workers";
import { briefDigest, canonicalBriefMarkdown } from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { open, parseKeyring, seal } from "../src/vault/vault.ts";
import {
  BASE,
  connectAndGetToken,
  mcpRpc,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import {
  addressHtml,
  decode,
  freshEmail,
  h1Of,
  page,
  post,
} from "./helpers/signin.ts";

const CANARY = "CANARY-03-TRACER";

const BRIEF = {
  title: `Lancement ${CANARY}`,
  objective: `Livrer la page d'accueil ${CANARY}`,
  context: `Ligne un ${CANARY}\r\nLigne deux avec <balise> & guillemets "doubles"`,
  decisions: `Aucune décision figée ${CANARY}`,
  constraints: `Budget serré ${CANARY}`,
  openQuestions: `Quel hébergeur ? ${CANARY}`,
};

function base64Url22(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

interface Account {
  email: string;
  id: string;
  cookie: string;
}

async function account(prefix: string): Promise<Account> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, "Personne Test");
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { email, id: row.id, cookie };
}

async function link(owner: Account, other: Account): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at)
     VALUES (?1, ?2, ?3, 'active', ?4)`,
  )
    .bind(`ct_${base64Url22()}`, owner.id, other.id, Date.now())
    .run();
}

interface SendResultBody {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown> & {
    status: string;
    messageId: string;
    recipient: { contactId: string; email: string };
    sizeChars: number;
    sizeBytes: number;
    sha256: string;
    sentAt: string;
  };
}

async function send(
  token: string,
  to: string,
  brief = BRIEF,
): Promise<SendResultBody> {
  const response = await mcpRpc(
    token,
    {
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "send_message",
        arguments: {
          to,
          title: brief.title,
          objective: brief.objective,
          context: brief.context,
          decisions: brief.decisions,
          constraints: brief.constraints,
          open_questions: brief.openQuestions,
        },
      },
    },
    { protocolVersion: "2025-06-18" },
  );
  expect(response.status).toBe(200);
  return response.body?.result as SendResultBody;
}

async function messageRows(senderId: string) {
  const rows = await env.DB.prepare(
    "SELECT * FROM message WHERE sender_id = ?1",
  )
    .bind(senderId)
    .all<Record<string, unknown>>();
  return rows.results;
}

function textareaOf(html: string): string {
  const match = /<textarea[^>]*id="copie"[^>]*>(.*?)<\/textarea>/s.exec(html);
  return decode(match?.[1] ?? "");
}

async function sha256Hex(text: string): Promise<string> {
  return (await briefDigest(text)).sha256;
}

describe("vault", () => {
  it("refuses a malformed keyring without echoing it", async () => {
    for (const raw of [
      undefined,
      "",
      "not json",
      '{"current":"a","keys":{}}',
      '{"current":"a","keys":{"a":"short"}}',
      '{"current":"b","keys":{"a":"q7n8jQNT7oN98TLQM6j_LF3x1wUUnGy0cfXuFUdMZTE"}}',
    ]) {
      const failure = await parseKeyring(raw).then(
        () => null,
        (error: Error) => error,
      );
      expect(failure?.message).toBe("vault_keyring_invalid");
    }
  });

  it("seals and opens with the same id, and only with it", async () => {
    const ring = await parseKeyring(env.VAULT_KEYRING);
    const first = await seal(ring, "msg_aaaaaaaaaaaaaaaaaaaaaa", `x ${CANARY}`);
    const second = await seal(ring, "msg_bbbbbbbbbbbbbbbbbbbbbb", "autre");
    expect(first.wraps).toHaveLength(1);
    expect(first.wraps[0]?.kind).toBe("kms");
    expect(first.wraps[0]?.wrapped.length).toBe(60);
    expect(
      await open(
        ring,
        "msg_aaaaaaaaaaaaaaaaaaaaaa",
        first.ciphertext,
        first.wraps,
      ),
    ).toBe(`x ${CANARY}`);
    await expect(
      open(ring, "msg_bbbbbbbbbbbbbbbbbbbbbb", first.ciphertext, first.wraps),
    ).rejects.toThrow();
    // A wrap taken from another message never opens this one.
    await expect(
      open(ring, "msg_aaaaaaaaaaaaaaaaaaaaaa", first.ciphertext, second.wraps),
    ).rejects.toThrow();
    await expect(
      open(ring, "msg_bbbbbbbbbbbbbbbbbbbbbb", first.ciphertext, second.wraps),
    ).rejects.toThrow();
    const clear = new TextEncoder().encode(CANARY);
    const text = new TextDecoder("latin1").decode(first.ciphertext);
    expect(text).not.toContain(CANARY);
    expect(first.ciphertext.length).toBeGreaterThan(clear.length);
  });
});

describe("send_message then the web decision", () => {
  let sender: Account;
  let recipient: Account;
  let stranger: Account;
  let token: string;
  let receipt: NonNullable<SendResultBody["structuredContent"]>;
  let receiptText: string;
  let canonical: string;
  let path: string;

  beforeAll(async () => {
    sender = await account("alice-tracer");
    recipient = await account("bruno-tracer");
    stranger = await account("carole-tracer");
    await link(sender, recipient);
    await link(recipient, sender);
    token = (await connectAndGetToken({ email: sender.email })).accessToken;
    canonical = canonicalBriefMarkdown(BRIEF);
  });

  it("answers a receipt carrying the id, the size and the SHA-256", async () => {
    const result = await send(token, recipient.email);
    expect(result.isError).toBeFalsy();
    const body = result.structuredContent;
    expect(body).toBeDefined();
    receipt = body as NonNullable<SendResultBody["structuredContent"]>;
    receiptText = result.content[0]?.text ?? "";
    path = `/messages/${receipt.messageId}`;
    expect(receipt.status).toBe("sent");
    expect(receipt.messageId).toMatch(/^msg_[A-Za-z0-9_-]{22}$/);
    expect(receipt.recipient.email).toBe(recipient.email);
    expect(receipt.recipient.contactId).toMatch(/^ct_/);
    expect(receipt.sha256).toBe(await sha256Hex(canonical));
    expect(receipt.sizeChars).toBe([...canonical].length);
    expect(receipt.sizeBytes).toBe(new TextEncoder().encode(canonical).length);
    expect(new Date(receipt.sentAt).toISOString()).toBe(receipt.sentAt);
    expect(result.content).toHaveLength(1);
    expect(receiptText).not.toContain("\n");
    expect(receiptText).toContain(receipt.messageId);
    expect(receiptText).toContain(receipt.sha256);
  });

  it("stores only ciphertext: the canary is in no column", async () => {
    const rows = await messageRows(sender.id);
    expect(rows).toHaveLength(1);
    const row = rows[0] as Record<string, unknown>;
    expect(row.id).toBe(receipt.messageId);
    expect(row.state).toBe("delivered");
    expect(row.recipient_id).toBe(recipient.id);
    expect(row.content_sha256).toBe(receipt.sha256);
    expect(Number(row.expires_at) - Number(row.created_at)).toBe(
      30 * 24 * 3600 * 1000,
    );

    // Positive control: the same instr query does find a clear BLOB.
    await env.DB.exec("CREATE TABLE canary_control (b BLOB)");
    await env.DB.prepare(
      "INSERT INTO canary_control (b) VALUES (CAST(?1 AS BLOB))",
    )
      .bind(`xx${CANARY}yy`)
      .run();
    const control = await env.DB.prepare(
      "SELECT instr(b, CAST(?1 AS BLOB)) AS p FROM canary_control",
    )
      .bind(CANARY)
      .first<{ p: number }>();
    expect(control?.p).toBeGreaterThan(0);
    await env.DB.exec("DROP TABLE canary_control");

    const probe = await env.DB.prepare(
      "SELECT instr(ciphertext, CAST(?1 AS BLOB)) AS p FROM message WHERE id = ?2",
    )
      .bind(CANARY, receipt.messageId)
      .first<{ p: number }>();
    expect(probe?.p).toBe(0);

    const keys = await env.DB.prepare(
      `SELECT kind, key_ref, length(wrapped) AS size,
              instr(wrapped, CAST(?1 AS BLOB)) AS p FROM message_key WHERE message_id = ?2`,
    )
      .bind(CANARY, receipt.messageId)
      .all<{ kind: string; key_ref: string; size: number; p: number }>();
    expect(keys.results).toEqual([
      { kind: "kms", key_ref: "t1", size: 60, p: 0 },
    ]);

    const everything = JSON.stringify([
      rows,
      (
        await env.DB.prepare("SELECT * FROM message_key WHERE message_id = ?1")
          .bind(receipt.messageId)
          .all()
      ).results,
    ]);
    expect(everything).not.toContain(CANARY);
    expect(everything).not.toContain("Lancement");
  });

  // The address of an existing account that is no contact is an invitation target since plan 06-07
  // (UI-SPEC D76); the refusal of a recipient that matches no contact is tested with a name.
  it("refuses a recipient that is not an active contact and writes nothing", async () => {
    const before = (await messageRows(sender.id)).length;
    const result = await send(token, `Carole ${stranger.email.slice(0, 4)}`);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(result.content).toHaveLength(1);
    expect((await messageRows(sender.id)).length).toBe(before);
  });

  it("sends the visitor without a session to the sign-in page", async () => {
    const { response } = await page(path);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      `/connexion?next=${encodeURIComponent(path)}`,
    );
  });

  it("shows the recipient metadata only before the decision", async () => {
    const { response, html, text } = await page(path, recipient.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Vous avez reçu un message");
    expect(text).toContain(addressHtml(sender.email));
    expect(text).toContain(`${receipt.sizeChars} caractères`);
    expect(text).toContain(
      "Le texte du message ne s'affiche pas avant votre décision.",
    );
    expect(text).toContain("Accepter ce message");
    expect(text).toContain("Refuser ce message");
    expect(html).toMatch(/btn--primary[^>]*>\s*Accepter ce message/);
    expect(html).toMatch(/btn--secondary[^>]*>\s*Refuser ce message/);
    expect(html).not.toContain(CANARY);
    // The only text area is the fixed phrase of "Ouvrir dans Claude", never a sender text.
    expect(
      html.replace(/<textarea[^>]*id="ouvrir-claude"[\s\S]*?<\/textarea>/, ""),
    ).not.toContain("<textarea");
    expect(html).not.toContain("Lancement");
  });

  it("never writes on GET", async () => {
    const snapshot = () =>
      env.DB.prepare(
        "SELECT state, accepted_at, refused_at, read_at FROM message WHERE id = ?1",
      )
        .bind(receipt.messageId)
        .first();
    const before = await snapshot();
    for (let index = 0; index < 10; index += 1) {
      const { response } = await page(path, recipient.cookie);
      expect(response.status).toBe(200);
    }
    expect(await snapshot()).toEqual(before);
  });

  it("answers the same 404 to the sender, a stranger and an unknown id", async () => {
    const unknown = `/messages/msg_${base64Url22()}`;
    const answers = [
      await page(path, sender.cookie),
      await page(path, stranger.cookie),
      await page(unknown, recipient.cookie),
    ];
    for (const answer of answers) {
      expect(answer.response.status).toBe(404);
      expect(answer.html).not.toContain(CANARY);
    }
    const headings = new Set(answers.map((answer) => h1Of(answer.html)));
    expect(headings.size).toBe(1);
  });

  it("refuses an accept without a same-origin proof, then accepts with it", async () => {
    const refused = await post(
      `${path}/accepter`,
      {},
      { cookie: recipient.cookie, withOrigin: false },
    );
    expect(refused.status).toBe(403);
    const crossSite = await post(
      `${path}/accepter`,
      {},
      {
        cookie: recipient.cookie,
        withOrigin: false,
        headers: { "Sec-Fetch-Site": "cross-site" },
      },
    );
    expect(crossSite.status).toBe(403);
    const state = () =>
      env.DB.prepare(
        "SELECT state, accepted_at, accepted_via FROM message WHERE id = ?1",
      )
        .bind(receipt.messageId)
        .first<{
          state: string;
          accepted_at: number | null;
          accepted_via: string | null;
        }>();
    expect((await state())?.state).toBe("delivered");

    const accepted = await post(
      `${path}/accepter`,
      {},
      { cookie: recipient.cookie },
    );
    expect(accepted.status).toBe(303);
    // Plan 03-08: a decision that changed the message says so on the reading page.
    expect(accepted.headers.get("Location")).toBe(`${path}?msg=accepte`);
    const row = await state();
    expect(row?.state).toBe("accepted");
    expect(row?.accepted_at).toBeGreaterThan(0);
    expect(row?.accepted_via).toBe("web");

    const again = await post(
      `${path}/accepter`,
      {},
      { cookie: recipient.cookie },
    );
    expect(again.status).toBe(303);
    expect(again.headers.get("Location")).toBe(`${path}?msg=deja-traite`);
    expect(await state()).toEqual(row);
  });

  it("shows the canonical text whose SHA-256 equals the receipt's", async () => {
    const { response, html } = await page(path, recipient.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Message reçu");
    expect(html).toMatch(/<textarea[^>]*id="copie"[^>]*readonly/);
    const shown = textareaOf(html);
    expect(shown).toBe(canonical);
    expect(await sha256Hex(shown)).toBe(receipt.sha256);
    expect(html).toContain(receipt.sha256);
    expect(decode(html)).toContain(sender.email);
    // The sender is still refused after the acceptance.
    expect((await page(path, sender.cookie)).response.status).toBe(404);
  });
});

describe("a broken keyring", () => {
  it("fails closed: an error answer and no row", async () => {
    const sender = await account("alice-ring");
    const recipient = await account("bruno-ring");
    await link(sender, recipient);
    const { accessToken } = await connectAndGetToken({ email: sender.email });
    const original = env.VAULT_KEYRING;
    const brief = { ...BRIEF, title: `Anneau ${CANARY}` };
    try {
      for (const broken of ["", "pas du json", '{"current":"x","keys":{}}']) {
        (env as { VAULT_KEYRING: string }).VAULT_KEYRING = broken;
        const result = await send(accessToken, recipient.email, brief);
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toBeUndefined();
        expect(JSON.stringify(result)).not.toContain(CANARY);
      }
    } finally {
      (env as { VAULT_KEYRING: string }).VAULT_KEYRING = original;
    }
    expect(await messageRows(sender.id)).toHaveLength(0);
    expect(BASE).toBe("http://localhost:8787");
  });
});
