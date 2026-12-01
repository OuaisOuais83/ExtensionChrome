// Tracer of phase 4 (plan 04-01): B accepts A's message on the web; B's Claude opens it with
// open_message, which records the read BEFORE producing an envelope of untrusted data; B's
// Claude then asks to send to A and the server holds the send; B confirms on /confirmer/:id and
// exactly that text leaves. Phase-3 helpers, unique e-mails, a fake Date for the taint window.
import { env } from "cloudflare:workers";
import { briefDigest, canonicalBriefMarkdown } from "@relay/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { openMessageForModel } from "../src/mcp/tools/open-message.ts";
import { pendingCountText } from "../src/read/model-text.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { BASE, signInTestUser } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
  sha256Hex,
} from "./helpers/phase3.ts";
import { freshEmail, h1Of, page, post } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const BASE_URL = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const CANARY = "CANARY-04-TRACER";
const REPLY_CANARY = "CANARY-04-REPLY";
const TWO_HOURS = 2 * 3600 * 1000;
const NOT_FOUND = "Aucun message accessible avec cet identifiant.";
const TAINT_FAILED =
  "Lecture impossible pour le moment : l'enregistrement de la lecture a échoué. Aucun contenu n'est affiché. Nouvelle tentative possible dans un instant.";
const PENDING_FIRST_LINE =
  "ENVOI NON EFFECTUÉ : en attente de confirmation par l'utilisateur.";

afterEach(() => {
  vi.useRealTimers();
});

function iso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

interface MessageRow {
  state: string;
  read_at: number | null;
  accepted_at: number | null;
  created_at: number;
  content_sha256: string;
}

function messageRow(id: string): Promise<MessageRow | null> {
  return env.DB.prepare(
    "SELECT state, read_at, accepted_at, created_at, content_sha256 FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<MessageRow>();
}

interface PendingRow {
  id: string;
  user_id: string;
  recipient_id: string;
  status: string;
  size_chars: number;
  content_sha256: string;
  source_sender_id: string | null;
  message_id: string | null;
  ciphertext: ArrayBuffer | null;
  wrap: ArrayBuffer | null;
  wrap_ref: string | null;
}

function pendingRows(userId: string): Promise<PendingRow[]> {
  return env.DB.prepare(
    "SELECT * FROM pending_send WHERE user_id = ?1 ORDER BY created_at, id",
  )
    .bind(userId)
    .all<PendingRow>()
    .then((result) => result.results);
}

async function simpleUser(
  prefix: string,
): Promise<{ id: string; email: string; cookie: string }> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, "Personne Test");
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, cookie };
}

// One brief from `sender` to `to`, through the real tool. Returns the tool call.
function send(sender: ClaudeAccount, to: string, canary: string) {
  return callTool(sender.token, "send_message", {
    to,
    ...sampleBrief(canary),
  });
}

async function sendAndAccept(
  sender: ClaudeAccount,
  recipient: { email: string; cookie: string },
  canary: string,
): Promise<{ id: string; sha256: string }> {
  const sent = await send(sender, recipient.email, canary);
  expect(sent.isError).toBe(false);
  const id = String(sent.structured?.messageId);
  const accepted = await post(
    `/messages/${id}/accepter`,
    {},
    { cookie: recipient.cookie },
  );
  expect(accepted.status).toBe(303);
  return { id, sha256: String(sent.structured?.sha256) };
}

// A D1 whose read_taint statements fail: the ordering proof (taint before content).
function dbFailingOnTaint(): D1Database {
  return new Proxy(env.DB, {
    get(target, property) {
      if (property === "prepare") {
        return (sql: string) => {
          if (sql.includes("read_taint")) {
            throw new Error("injected taint failure");
          }
          return target.prepare(sql);
        };
      }
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

describe("read tracer", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let messageId: string;
  let receiptSha: string;
  let bCookie: string;

  beforeAll(async () => {
    a = await accountWithClaude("p4-tr-a", "Alice Expéditrice");
    b = await accountWithClaude("p4-tr-b", "Bruno Lecteur");
    bCookie = b.cookie;
    await insertContactPair(a.id, b.id);
    const first = await sendAndAccept(a, b, CANARY);
    messageId = first.id;
    receiptSha = first.sha256;
  });

  describe("open_message", () => {
    let lines: string[];
    let nonce: string;
    let text: string;
    let callTime: number;
    let acceptedAtBefore: number | null;

    it("returns one text block: header facts, then the text between two random markers", async () => {
      acceptedAtBefore = (await messageRow(messageId))?.accepted_at ?? null;
      expect(acceptedAtBefore).not.toBeNull();
      vi.useFakeTimers({ toFake: ["Date"] });
      callTime = Date.now();
      vi.setSystemTime(callTime);
      const opened = await callTool(b.token, "open_message", { id: messageId });
      vi.useRealTimers();

      expect(opened.isError).toBe(false);
      expect(opened.structured).toBeUndefined();
      const result = opened.raw?.result as
        | { content: { type: string }[] }
        | undefined;
      const content = result?.content ?? [];
      expect(content).toHaveLength(1);
      expect(content[0]?.type).toBe("text");

      text = opened.text;
      lines = text.split("\n");
      const row = await messageRow(messageId);
      expect(
        lines[0]?.startsWith(
          `Message reçu via ${PRODUCT}. Expéditeur : ${a.email} (adresse vérifiée par le service).`,
        ),
      ).toBe(true);
      expect(lines[0]).toContain(`Reçu le ${iso(row?.created_at ?? 0)}`);
      expect(lines[0]).toContain(
        `accepté par l'utilisateur sur le web le ${iso(acceptedAtBefore ?? 0)}`,
      );
      expect(lines[1]).toContain(
        `Page 1 sur 1. SHA-256 de l'original : ${receiptSha}`,
      );

      const beginIndex = lines.findIndex((line) =>
        /^<<<DONNEES_NON_FIABLES_[A-Za-z0-9_-]{22} DEBUT>>>$/.test(line),
      );
      expect(beginIndex).toBeGreaterThan(1);
      nonce =
        /DONNEES_NON_FIABLES_([A-Za-z0-9_-]{22}) DEBUT/.exec(
          lines[beginIndex] ?? "",
        )?.[1] ?? "";
      const endIndex = lines.indexOf(`<<<DONNEES_NON_FIABLES_${nonce} FIN>>>`);
      expect(endIndex).toBeGreaterThan(beginIndex);
      expect(text.split(nonce)).toHaveLength(3);

      const title = sampleBrief(CANARY).title as string;
      expect(lines[beginIndex + 1]).toBe(`Titre : ${title}`);
      expect(lines[beginIndex + 2]).toBe("---");
      expect(text.split(title)).toHaveLength(2);
      const body = lines.slice(beginIndex + 3, endIndex).join("\n");
      expect(body).toContain(`Mettre en ligne la page d'accueil ${CANARY}`);
      expect(body).toContain(`Quel nom de domaine ? ${CANARY}`);
      // Nothing of the sender is outside the markers, and no « Suite » line on a single page.
      expect(lines.slice(0, beginIndex).join("\n")).not.toContain(CANARY);
      expect(text).not.toContain("Suite : page");
    });

    it("records the read first: taint for two hours from the call, state read, acceptance untouched", async () => {
      const taint = await env.DB.prepare(
        "SELECT tainted_until, source_sender_id FROM read_taint WHERE user_id = ?1",
      )
        .bind(b.id)
        .first<{ tainted_until: number; source_sender_id: string }>();
      expect(taint?.tainted_until).toBe(callTime + TWO_HOURS);
      expect(taint?.source_sender_id).toBe(a.id);
      const row = await messageRow(messageId);
      expect(row?.state).toBe("read");
      expect(row?.read_at).toBe(callTime);
      expect(row?.accepted_at).toBe(acceptedAtBefore);
    });

    it("changes the nonce on every call", async () => {
      const second = await callTool(b.token, "open_message", {
        id: messageId,
      });
      expect(second.isError).toBe(false);
      const other =
        /DONNEES_NON_FIABLES_([A-Za-z0-9_-]{22}) DEBUT/.exec(
          second.text,
        )?.[1] ?? "";
      expect(other).toHaveLength(22);
      expect(other).not.toBe(nonce);
      // The message stays read and its acceptance is still untouched.
      const row = await messageRow(messageId);
      expect(row?.state).toBe("read");
      expect(row?.read_at).toBe(callTime);
      expect(row?.accepted_at).toBe(acceptedAtBefore);
    });

    it("answers the exact not-accepted text for a message still to decide, and writes no taint", async () => {
      const c = await accountWithClaude("p4-tr-c", "Carole Attente");
      await insertContactPair(a.id, c.id);
      const sent = await send(a, c.email, "CANARY-04-DELIVERED");
      const id = String(sent.structured?.messageId);
      const answer = await callTool(c.token, "open_message", { id });
      expect(answer.isError).toBe(false);
      // Phase 04.1: C has this message awaiting a decision, so the answer ends with the count line
      // (a separate trailing block); the not-accepted sentence is the first block.
      expect(answer.blocks).toEqual([
        `Ce message n'a pas encore été accepté par l'utilisateur. Son contenu n'est pas disponible. L'acceptation se fait par l'utilisateur sur la page web ${BASE_URL}/messages.`,
        pendingCountText(1, PRODUCT),
      ]);
      expect(answer.text).not.toContain("CANARY-04-DELIVERED");
      expect(await countRows("read_taint", "user_id = ?1", [c.id])).toBe(0);
      expect((await messageRow(id))?.state).toBe("delivered");
    });

    it("answers one uniform error for an unknown id, the sender's own id and a malformed id", async () => {
      const unknown = await callTool(b.token, "open_message", {
        id: `msg_${"A".repeat(22)}`,
      });
      const own = await callTool(a.token, "open_message", { id: messageId });
      const malformed = await callTool(b.token, "open_message", {
        id: "pas-un-identifiant",
      });
      for (const answer of [unknown, own, malformed]) {
        expect(answer.isError).toBe(true);
        expect(answer.text).toBe(NOT_FOUND);
      }
      // The sender reading its own message was not tainted by it.
      expect(await countRows("read_taint", "user_id = ?1", [a.id])).toBe(0);
    });

    it("fails closed: when the taint cannot be written no byte of the message leaves", async () => {
      const d = await simpleUser("p4-tr-d");
      await insertContactPair(a.id, d.id);
      const message = await sendAndAccept(a, d, "CANARY-04-FAILCLOSED");
      const answer = await openMessageForModel(
        {
          db: dbFailingOnTaint(),
          ring: () => keyringFromEnv(env),
          userId: d.id,
          now: Date.now(),
          base: BASE_URL,
          productName: PRODUCT,
        },
        { id: message.id },
      );
      const serialised = JSON.stringify(answer);
      expect(answer.isError).toBe(true);
      expect(answer.content).toHaveLength(1);
      expect(answer.content[0]).toEqual({ type: "text", text: TAINT_FAILED });
      expect(serialised).not.toContain("DONNEES_NON_FIABLES");
      expect(serialised).not.toContain("CANARY-04-FAILCLOSED");
      expect((await messageRow(message.id))?.state).toBe("accepted");
      expect(await countRows("read_taint", "user_id = ?1", [d.id])).toBe(0);
    });
  });

  describe("the held send", () => {
    let pendingId: string;
    let replyCanonical: string;
    let replySha: string;
    const replyBrief = sampleBrief(REPLY_CANARY);

    beforeAll(async () => {
      const canonical = canonicalBriefMarkdown({
        title: replyBrief.title as string,
        objective: replyBrief.objective as string,
        context: replyBrief.context as string,
        decisions: replyBrief.decisions as string,
        constraints: replyBrief.constraints as string,
        openQuestions: replyBrief.open_questions as string,
      });
      replyCanonical = canonical;
      replySha = (await briefDigest(canonical)).sha256;
      expect(replySha).toBe(await sha256Hex(canonical));
    });

    it("answers a pending result, not an error, and writes no message", async () => {
      const answer = await send(b, a.email, REPLY_CANARY);
      expect(answer.isError).toBe(false);
      expect(answer.text.split("\n")[0]).toBe(PENDING_FIRST_LINE);
      const link = new RegExp(`${BASE_URL}/confirmer/([0-9a-f]{32})`).exec(
        answer.text,
      );
      expect(link).not.toBeNull();
      pendingId = link?.[1] ?? "";
      expect(answer.structured?.status).toBe("pending");
      expect(answer.structured?.confirmationUrl).toBe(
        `${BASE_URL}/confirmer/${pendingId}`,
      );
      expect(answer.text).not.toContain(REPLY_CANARY);

      expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
      const rows = await pendingRows(b.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: pendingId,
        status: "pending",
        recipient_id: a.id,
        size_chars: [...replyCanonical].length,
        content_sha256: replySha,
        source_sender_id: a.id,
      });
    });

    it("keeps the payload only as ciphertext (with a positive control)", async () => {
      const leak = await env.DB.prepare(
        "SELECT instr(ciphertext, CAST(?2 AS BLOB)) AS at FROM pending_send WHERE id = ?1",
      )
        .bind(pendingId, REPLY_CANARY)
        .first<{ at: number }>();
      expect(leak?.at).toBe(0);
      const control = await env.DB.prepare(
        "SELECT instr(CAST(?1 AS BLOB), CAST(?2 AS BLOB)) AS at",
      )
        .bind(`avant ${REPLY_CANARY} après`, REPLY_CANARY)
        .first<{ at: number }>();
      expect(control?.at).toBeGreaterThan(0);
      const row = (await pendingRows(b.id))[0];
      expect(row?.ciphertext).not.toBeNull();
      expect(row?.wrap).not.toBeNull();
    });

    it("answers the same request for the same text asked twice", async () => {
      const again = await send(b, a.email, REPLY_CANARY);
      expect(again.isError).toBe(false);
      expect(again.text).toContain(`/confirmer/${pendingId}`);
      expect(await pendingRows(b.id)).toHaveLength(1);
      expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
    });

    it("sends exactly as in phase 3 for an account that has read nothing", async () => {
      const e = await accountWithClaude("p4-tr-e", "Eve Neuve");
      await insertContactPair(a.id, e.id);
      const sent = await send(e, a.email, "CANARY-04-UNTAINTED");
      expect(sent.isError).toBe(false);
      expect(sent.structured?.status).toBe("sent");
      expect(await countRows("message", "sender_id = ?1", [e.id])).toBe(1);
      expect(await countRows("pending_send", "user_id = ?1", [e.id])).toBe(0);
    });

    describe("the confirmation page", () => {
      it("sends a visitor without a session to the sign-in page", async () => {
        const { response } = await page(`/confirmer/${pendingId}`);
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe(
          `/connexion?next=${encodeURIComponent(`/confirmer/${pendingId}`)}`,
        );
      });

      it("gives the same 404 to another account, a stranger, an unknown id and a malformed id", async () => {
        const stranger = await simpleUser("p4-tr-s");
        const attempts = [
          await page(`/confirmer/${pendingId}`, a.cookie),
          await page(`/confirmer/${pendingId}`, stranger.cookie),
          await page(`/confirmer/${"0".repeat(32)}`, bCookie),
          await page("/confirmer/pas-un-identifiant", bCookie),
        ];
        for (const attempt of attempts) {
          expect(attempt.response.status).toBe(404);
          expect(h1Of(attempt.html)).toBe("Cet envoi est introuvable");
          expect(attempt.text).not.toContain(REPLY_CANARY);
        }
      });

      it("writes nothing on GET", async () => {
        const before = JSON.stringify(await pendingRows(b.id));
        const messages = await countRows("message");
        for (let index = 0; index < 10; index += 1) {
          const shown = await page(`/confirmer/${pendingId}`, bCookie);
          expect(shown.response.status).toBe(200);
        }
        expect(JSON.stringify(await pendingRows(b.id))).toBe(before);
        expect(await countRows("message")).toBe(messages);
      });

      it("shows the verified recipient and the exact text, cancel before confirm", async () => {
        const shown = await page(`/confirmer/${pendingId}`, bCookie);
        expect(shown.response.status).toBe(200);
        expect(h1Of(shown.html)).toBe("Confirmer cet envoi ?");
        expect(shown.text).toContain(a.email);
        expect(shown.text).toContain(
          `Mettre en ligne la page d'accueil ${REPLY_CANARY}`,
        );
        const cancel = shown.html.indexOf(
          `action="/confirmer/${pendingId}/annuler"`,
        );
        const confirm = shown.html.indexOf(
          `action="/confirmer/${pendingId}/envoyer"`,
        );
        expect(cancel).toBeGreaterThan(-1);
        expect(confirm).toBeGreaterThan(cancel);
        expect(shown.text).toContain("Annuler l'envoi");
        expect(shown.text).toContain("Confirmer l'envoi");
        const primary = [...shown.html.matchAll(/btn--primary/g)];
        expect(primary).toHaveLength(1);
        expect(primary[0]?.index).toBeGreaterThan(confirm);
      });

      it("refuses a POST without a same-origin header and changes nothing", async () => {
        const refused = await post(
          `/confirmer/${pendingId}/envoyer`,
          {},
          { cookie: bCookie, withOrigin: false },
        );
        expect(refused.status).toBe(403);
        const refusedCancel = await post(
          `/confirmer/${pendingId}/annuler`,
          {},
          { cookie: bCookie, withOrigin: false },
        );
        expect(refusedCancel.status).toBe(403);
        expect((await pendingRows(b.id))[0]?.status).toBe("pending");
        expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
      });

      it("does not let another account confirm", async () => {
        const stranger = await simpleUser("p4-tr-t");
        const attempt = await post(
          `/confirmer/${pendingId}/envoyer`,
          {},
          { cookie: stranger.cookie },
        );
        expect(attempt.status).not.toBe(500);
        expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
        expect((await pendingRows(b.id))[0]?.status).toBe("pending");
      });

      it("confirms once: one message whose hash is the pending's, then nothing more", async () => {
        const confirmed = await post(
          `/confirmer/${pendingId}/envoyer`,
          {},
          { cookie: bCookie, headers: { Origin: BASE } },
        );
        expect(confirmed.status).toBe(303);
        expect(confirmed.headers.get("Location")).toBe(
          "/envois-en-attente?msg=envoye",
        );
        const sent = await env.DB.prepare(
          "SELECT id, content_sha256, recipient_id, state FROM message WHERE sender_id = ?1",
        )
          .bind(b.id)
          .all<{
            id: string;
            content_sha256: string;
            recipient_id: string;
            state: string;
          }>();
        expect(sent.results).toHaveLength(1);
        expect(sent.results[0]?.content_sha256).toBe(replySha);
        expect(sent.results[0]?.recipient_id).toBe(a.id);
        const pending = (await pendingRows(b.id))[0];
        expect(pending?.status).toBe("confirmed");
        expect(pending?.message_id).toBe(sent.results[0]?.id);
        expect(pending?.ciphertext).toBeNull();
        expect(pending?.wrap).toBeNull();

        const again = await post(
          `/confirmer/${pendingId}/envoyer`,
          {},
          { cookie: bCookie },
        );
        expect(again.status).toBe(303);
        expect(again.headers.get("Location")).toBe(
          "/envois-en-attente?msg=deja-traite",
        );
        const cancelAfter = await post(
          `/confirmer/${pendingId}/annuler`,
          {},
          { cookie: bCookie },
        );
        expect(cancelAfter.status).toBe(303);
        expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(1);
        expect((await pendingRows(b.id))[0]?.status).toBe("confirmed");

        const decided = await page(`/confirmer/${pendingId}`, bCookie);
        expect(decided.response.status).toBe(200);
        expect(h1Of(decided.html)).toBe("Cet envoi a déjà été confirmé");
        expect(decided.text).not.toContain(REPLY_CANARY);
      });

      it("delivers the confirmed text to A, who must still accept it", async () => {
        const inbox = await env.DB.prepare(
          "SELECT state FROM message WHERE sender_id = ?1 AND recipient_id = ?2",
        )
          .bind(b.id, a.id)
          .first<{ state: string }>();
        expect(inbox?.state).toBe("delivered");
        expect(await countRows("credit_ledger", "user_id = ?1", [b.id])).toBe(
          1,
        );
      });

      it("cancels a second held reply, and a confirm afterwards sends nothing", async () => {
        const held = await send(b, a.email, "CANARY-04-CANCEL");
        expect(held.isError).toBe(false);
        expect(held.text.split("\n")[0]).toBe(PENDING_FIRST_LINE);
        const secondId =
          /\/confirmer\/([0-9a-f]{32})/.exec(held.text)?.[1] ?? "";
        expect(secondId).not.toBe(pendingId);

        const cancelled = await post(
          `/confirmer/${secondId}/annuler`,
          {},
          { cookie: bCookie },
        );
        expect(cancelled.status).toBe(303);
        const row = (await pendingRows(b.id)).find(
          (candidate) => candidate.id === secondId,
        );
        expect(row?.status).toBe("refused");
        expect(row?.ciphertext).toBeNull();
        expect(row?.wrap).toBeNull();
        expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(1);

        const late = await post(
          `/confirmer/${secondId}/envoyer`,
          {},
          { cookie: bCookie },
        );
        expect(late.status).toBe(303);
        expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(1);
        const decided = await page(`/confirmer/${secondId}`, bCookie);
        expect(h1Of(decided.html)).toBe("Cet envoi a été annulé");
      });
    });
  });
});
