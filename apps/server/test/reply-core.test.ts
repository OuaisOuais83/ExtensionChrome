// The core of a reply (plan 08-02): the content union through the send core (seal, commit, hold,
// open, read) and, in the second half of the file, prepareReply with its eligibility matrix and the
// confirmation of a held reply on the web. Briefs are proven unchanged by the whole v1 suite, which
// is not edited; this file only adds the reply side.
import { env } from "cloudflare:workers";
import {
  canonicalReplyMarkdown,
  type MessageContent,
  REPLY_CANON_VERSION,
  sealedPayloadOf,
} from "@relay/shared";
import { describe, expect, it } from "vitest";
import { readAccepted } from "../src/core/messages.ts";
import {
  getPendingView,
  holdSend,
  openPending,
} from "../src/core/policy/egress.ts";
import { prepareReply } from "../src/core/reply.ts";
import {
  commitSend,
  type PreparedSend,
  prepareResolved,
} from "../src/core/send-message.ts";
import { seal } from "../src/vault/vault.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import { pendingRows, seedAcceptedMessage } from "./helpers/phase4.ts";
import {
  candidateOf,
  messageThreadRow,
  replyPair,
  ringOf,
} from "./helpers/phase8.ts";
import { post } from "./helpers/signin.ts";

function replyContent(parentId: string, text: string): MessageContent {
  return { kind: "reply", reply: { replyTo: parentId, text } };
}

async function preparedReply(
  from: ClaudeAccount,
  to: ClaudeAccount,
  parentId: string,
  text: string,
): Promise<PreparedSend> {
  const result = await prepareResolved(
    { db: env.DB, ring: await ringOf(), senderId: from.id },
    await candidateOf(from, to),
    replyContent(parentId, text),
    undefined,
    { parentId, threadId: parentId },
  );
  if (!result.ok) {
    throw new Error(`prepareResolved refused: ${result.reason}`);
  }
  return result.prepared;
}

function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

describe("content model", () => {
  it("commits a prepared reply with canon_v 2, the parent link and one key, ledger and notification", async () => {
    const { a, b, parentId } = await replyPair("rc-commit");
    const prepared = await preparedReply(b, a, parentId, "Merci, c'est reçu.");
    expect(prepared.content.kind).toBe("reply");
    expect(prepared.replyTo).toEqual({ parentId, threadId: parentId });
    const result = await commitSend(
      { db: env.DB, ring: await ringOf(), senderId: b.id },
      prepared,
    );
    expect(result.ok && result.status).toBe("sent");
    const row = await messageThreadRow(prepared.messageId);
    expect(row).toEqual({
      reply_to_id: parentId,
      thread_id: parentId,
      canon_v: REPLY_CANON_VERSION,
    });
    expect(
      await countRows("message_key", "message_id = ?1", [prepared.messageId]),
    ).toBe(1);
    expect(
      await countRows("credit_ledger", "ref_id = ?1", [prepared.messageId]),
    ).toBe(1);
    expect(
      await countRows(
        "notification",
        "ref_id = ?1 AND kind = 'message_received'",
        [prepared.messageId],
      ),
    ).toBe(1);
  });

  it("reads a stored reply back with its canonical form and its stored hash", async () => {
    const { a, b, parentId } = await replyPair("rc-read");
    const prepared = await preparedReply(b, a, parentId, "Réponse lisible.");
    await commitSend(
      { db: env.DB, ring: await ringOf(), senderId: b.id },
      prepared,
    );
    const opened = await readAccepted(
      env.DB,
      await ringOf(),
      prepared.messageId,
    );
    expect(opened.ok).toBe(true);
    if (!opened.ok) {
      return;
    }
    expect(opened.content.kind).toBe("reply");
    if (opened.content.kind === "reply") {
      expect(opened.content.reply.text).toBe("Réponse lisible.");
      expect(opened.content.reply.replyTo).toBe(parentId);
    }
    expect(opened.canonical).toBe(
      canonicalReplyMarkdown({ replyTo: parentId, text: "Réponse lisible." }),
    );
    expect(opened.recomputedSha256).toBe(prepared.digest.sha256);
  });

  it("fails closed when the sealed replyTo is not the stored reply_to_id", async () => {
    const { a, b, parentId } = await replyPair("rc-tamper");
    const prepared = await preparedReply(
      b,
      a,
      parentId,
      "Texte à ne pas relire.",
    );
    await commitSend(
      { db: env.DB, ring: await ringOf(), senderId: b.id },
      prepared,
    );
    const other = `msg_${"A".repeat(22)}`;
    const sealed = await seal(
      await ringOf(),
      prepared.messageId,
      JSON.stringify({ v: 2, replyTo: other, text: "Texte à ne pas relire." }),
    );
    const wrap = sealed.wraps[0];
    if (!wrap) {
      throw new Error("no wrap");
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE message SET ciphertext = ?1 WHERE id = ?2").bind(
        blob(sealed.ciphertext),
        prepared.messageId,
      ),
      env.DB.prepare(
        "UPDATE message_key SET key_ref = ?1, wrapped = ?2 WHERE message_id = ?3",
      ).bind(wrap.keyRef, blob(wrap.wrapped), prepared.messageId),
    ]);
    const opened = await readAccepted(
      env.DB,
      await ringOf(),
      prepared.messageId,
    );
    expect(opened.ok).toBe(false);
  });

  it("holds a reply, seals the v2 payload, opens it again and shows its parent", async () => {
    const { a, b, parentId } = await replyPair("rc-hold");
    const prepared = await preparedReply(b, a, parentId, "Réponse retenue.");
    const ring = await ringOf();
    const held = await holdSend(env.DB, ring, prepared, null, Date.now());
    expect(held.kind).toBe("held");
    if (held.kind !== "held") {
      return;
    }
    const [row] = await pendingRows(b.id);
    expect(row?.reply_to_id).toBe(parentId);
    const opened = await openPending(ring, {
      id: String(row?.id),
      ciphertext: row?.ciphertext,
      wrapRef: row?.wrap_ref as string,
      wrap: row?.wrap,
      replyToId: parentId,
    });
    expect(opened.ok).toBe(true);
    if (opened.ok) {
      expect(opened.content.kind).toBe("reply");
      expect(opened.sha256).toBe(prepared.digest.sha256);
    }
    // A payload whose replyTo is not the stored column is not opened.
    const wrongRow = await openPending(ring, {
      id: String(row?.id),
      ciphertext: row?.ciphertext,
      wrapRef: row?.wrap_ref as string,
      wrap: row?.wrap,
      replyToId: `msg_${"B".repeat(22)}`,
    });
    expect(wrongRow.ok).toBe(false);
    const view = await getPendingView(
      env.DB,
      ring,
      held.pendingId,
      b.id,
      Date.now(),
    );
    expect(view.kind).toBe("pending");
    if (view.kind !== "pending") {
      return;
    }
    expect(view.content.kind).toBe("reply");
    expect(view.reply?.parentId).toBe(parentId);
    expect(view.reply?.parentSenderEmail).toBe(a.email);
    expect(typeof view.reply?.parentReceivedAt).toBe("number");
  });

  it("keeps two held replies of the same text to two parents apart", async () => {
    const { a, b, parentId } = await replyPair("rc-two");
    // Two replies of the same text from b to a, for two different parent ids.
    const secondParent = `msg_${"C".repeat(22)}`;
    const ring = await ringOf();
    const one = await holdSend(
      env.DB,
      ring,
      await preparedReply(b, a, parentId, "Même texte."),
      null,
      Date.now(),
    );
    const two = await holdSend(
      env.DB,
      ring,
      await preparedReply(b, a, secondParent, "Même texte."),
      null,
      Date.now(),
    );
    expect(one.kind).toBe("held");
    expect(two.kind).toBe("held");
    if (one.kind === "held" && two.kind === "held") {
      expect(one.pendingId).not.toBe(two.pendingId);
      expect(one.existing || two.existing).toBe(false);
    }
    expect((await pendingRows(b.id)).length).toBe(2);
  });

  it("seals exactly the payload sealedPayloadOf names", async () => {
    expect(sealedPayloadOf(replyContent(`msg_${"D".repeat(22)}`, "x"))).toBe(
      JSON.stringify({ v: 2, replyTo: `msg_${"D".repeat(22)}`, text: "x" }),
    );
  });
});

const DAY = 24 * 3600 * 1000;

function replyDeps(
  from: ClaudeAccount,
  ring: Awaited<ReturnType<typeof ringOf>>,
  now?: number,
) {
  return {
    db: env.DB,
    ring,
    senderId: from.id,
    ...(now === undefined ? {} : { now: () => now }),
  };
}

async function setContact(
  owner: ClaudeAccount,
  other: ClaudeAccount,
  status: "active" | "blocked" | "removed",
): Promise<void> {
  await env.DB.prepare(
    "UPDATE contact SET status = ?1 WHERE owner_id = ?2 AND contact_user_id = ?3",
  )
    .bind(status, owner.id, other.id)
    .run();
}

describe("prepareReply", () => {
  it("prepares a reply to an accepted parent, sends it once and recognises the repeat", async () => {
    const { a, b, parentId } = await replyPair("pr-ok");
    const ring = await ringOf();
    const first = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "Bien reçu, merci.",
    });
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(first.prepared.recipient.userId).toBe(a.id);
    expect(first.prepared.content.kind).toBe("reply");
    expect(first.prepared.replyTo).toEqual({ parentId, threadId: parentId });
    const sent = await commitSend(replyDeps(b, ring), first.prepared);
    expect(sent.ok && sent.status).toBe("sent");
    const again = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "Bien reçu, merci.",
    });
    expect(again.ok && again.prepared.existing !== null).toBe(true);
  });

  it("answers not_accepted for a parent still waiting for the decision", async () => {
    const { a, b } = await replyPair("pr-delivered");
    const waiting = await seedAcceptedMessage(a.id, b.id, {
      title: "En attente",
      body: "x",
      state: "delivered",
    });
    const result = await prepareReply(replyDeps(b, await ringOf()), {
      parentId: waiting,
      text: "Trop tôt",
    });
    expect(result).toEqual({ ok: false, reason: "not_accepted" });
  });

  describe("unavailable", () => {
    it("is one answer for an unknown id, a malformed id, a foreign message and a sent one", async () => {
      const { a, b } = await replyPair("pr-un-1");
      const c = await accountWithClaude("pr-un-1-c", "Clara Tierce");
      await insertContactPair(a.id, c.id);
      const ring = await ringOf();
      const toC = await seedAcceptedMessage(a.id, c.id, {
        title: "Pour Clara",
        body: "x",
      });
      const ownSent = await seedAcceptedMessage(b.id, a.id, {
        title: "Envoyé par Bruno",
        body: "x",
      });
      const cases: [string, string][] = [
        ["unavailable: unknown id", `msg_${"Z".repeat(22)}`],
        ["unavailable: malformed id", "msg_trop-court"],
        ["unavailable: not an id", "pas un id"],
        ["unavailable: message a sent to someone else", toC],
        ["unavailable: message the replier sent", ownSent],
      ];
      for (const [label, parentId] of cases) {
        const result = await prepareReply(replyDeps(b, ring), {
          parentId,
          text: "Réponse",
        });
        expect(result, label).toEqual({ ok: false, reason: "unavailable" });
      }
    });

    it("is one answer for a refused, recalled, expired or purged parent", async () => {
      const { a, b } = await replyPair("pr-un-2");
      const ring = await ringOf();
      const refused = await seedAcceptedMessage(a.id, b.id, {
        title: "Refusé",
        body: "x",
        state: "refused",
      });
      const recalled = await seedAcceptedMessage(a.id, b.id, {
        title: "Rappelé",
        body: "x",
      });
      await env.DB.prepare(
        "UPDATE message SET state = 'recalled', recalled_at = ?1 WHERE id = ?2",
      )
        .bind(Date.now(), recalled)
        .run();
      const purged = await seedAcceptedMessage(a.id, b.id, {
        title: "Purgé",
        body: "x",
      });
      await env.DB.prepare(
        "UPDATE message SET ciphertext = NULL, purged_at = ?1 WHERE id = ?2",
      )
        .bind(Date.now(), purged)
        .run();
      const old = await seedAcceptedMessage(a.id, b.id, {
        title: "Ancien",
        body: "x",
      });
      const cases: [string, string, number | undefined][] = [
        ["unavailable: parent refused", refused, undefined],
        ["unavailable: parent recalled", recalled, undefined],
        ["unavailable: parent purged", purged, undefined],
        ["unavailable: parent expired", old, Date.now() + 31 * DAY],
      ];
      for (const [label, parentId, now] of cases) {
        const result = await prepareReply(replyDeps(b, ring, now), {
          parentId,
          text: "Réponse",
        });
        expect(result, label).toEqual({ ok: false, reason: "unavailable" });
      }
    });

    it("is one answer when either side removed or blocked the other", async () => {
      const { a, b, parentId } = await replyPair("pr-un-3");
      const ring = await ringOf();
      const cases: [
        string,
        ClaudeAccount,
        ClaudeAccount,
        "blocked" | "removed",
      ][] = [
        ["unavailable: replier removed the sender", b, a, "removed"],
        ["unavailable: replier blocked the sender", b, a, "blocked"],
        ["unavailable: sender blocked the replier", a, b, "blocked"],
        ["unavailable: sender removed the replier", a, b, "removed"],
      ];
      for (const [label, owner, other, status] of cases) {
        await setContact(owner, other, status);
        const result = await prepareReply(replyDeps(b, ring), {
          parentId,
          text: "Réponse",
        });
        expect(result, label).toEqual({ ok: false, reason: "unavailable" });
        await setContact(owner, other, "active");
      }
      const restored = await prepareReply(replyDeps(b, ring), {
        parentId,
        text: "Réponse",
      });
      expect(restored.ok).toBe(true);
    });
  });

  it("refuses an empty text and a text of 8001 code points", async () => {
    const { b, parentId } = await replyPair("pr-invalid");
    const ring = await ringOf();
    const empty = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "",
    });
    expect(empty).toEqual({
      ok: false,
      reason: "invalid",
      refusal: { reason: "empty" },
    });
    const long = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "é".repeat(8001),
    });
    expect(long).toEqual({
      ok: false,
      reason: "invalid",
      refusal: { reason: "too_long" },
    });
    const limit = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "é".repeat(8000),
    });
    expect(limit.ok).toBe(true);
  });

  it("keeps the root of the thread when a reply is answered", async () => {
    const { a, b, parentId } = await replyPair("pr-thread");
    const ring = await ringOf();
    const first = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "Première réponse",
    });
    if (!first.ok) {
      throw new Error("first reply refused");
    }
    await commitSend(replyDeps(b, ring), first.prepared);
    const accepted = await post(
      `/messages/${first.prepared.messageId}/accepter`,
      {},
      { cookie: a.cookie },
    );
    expect(accepted.status).toBe(303);
    const second = await prepareReply(replyDeps(a, ring), {
      parentId: first.prepared.messageId,
      text: "Deuxième réponse",
    });
    expect(second.ok).toBe(true);
    if (!second.ok) {
      return;
    }
    expect(second.prepared.recipient.userId).toBe(b.id);
    expect(second.prepared.replyTo).toEqual({
      parentId: first.prepared.messageId,
      threadId: parentId,
    });
    await commitSend(replyDeps(a, ring), second.prepared);
    expect(await messageThreadRow(second.prepared.messageId)).toEqual({
      reply_to_id: first.prepared.messageId,
      thread_id: parentId,
      canon_v: REPLY_CANON_VERSION,
    });
  });

  it("writes nothing when the parent is recalled between the preparation and the commit", async () => {
    const { b, parentId } = await replyPair("pr-race");
    const ring = await ringOf();
    const prepared = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "Trop tard",
    });
    if (!prepared.ok) {
      throw new Error("not prepared");
    }
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = ?1 WHERE id = ?2",
    )
      .bind(Date.now(), parentId)
      .run();
    const result = await commitSend(replyDeps(b, ring), prepared.prepared);
    expect(result).toEqual({ ok: false, reason: "reply_unavailable" });
    const id = prepared.prepared.messageId;
    expect(await countRows("message", "id = ?1", [id])).toBe(0);
    expect(await countRows("message_key", "message_id = ?1", [id])).toBe(0);
    expect(await countRows("credit_ledger", "ref_id = ?1", [id])).toBe(0);
    expect(await countRows("notification", "ref_id = ?1", [id])).toBe(0);
  });
});

describe("held reply on the web", () => {
  it("is released by the confirmation with the same hash proof as a brief", async () => {
    const { a, b, parentId } = await replyPair("hw-ok");
    const ring = await ringOf();
    const prepared = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "Réponse confirmée sur le site.",
    });
    if (!prepared.ok) {
      throw new Error("not prepared");
    }
    const held = await holdSend(
      env.DB,
      ring,
      prepared.prepared,
      a.id,
      Date.now(),
    );
    if (held.kind !== "held") {
      throw new Error("not held");
    }
    const response = await post(
      `/confirmer/${held.pendingId}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/envois-en-attente?msg=envoye",
    );
    const stored = await env.DB.prepare(
      "SELECT id, sender_id, recipient_id, reply_to_id, thread_id FROM message WHERE reply_to_id = ?1",
    )
      .bind(parentId)
      .first<Record<string, string>>();
    expect(stored).toMatchObject({
      sender_id: b.id,
      recipient_id: a.id,
      reply_to_id: parentId,
      thread_id: parentId,
    });
    const [pending] = await pendingRows(b.id);
    expect(pending?.status).toBe("confirmed");
    expect(pending?.ciphertext).toBeNull();
    expect(pending?.wrap).toBeNull();
    expect(pending?.message_id).toBe(stored?.id);
  });

  it("closes the request and sends nothing when the parent is no longer available", async () => {
    const { a, b, parentId } = await replyPair("hw-gone");
    const ring = await ringOf();
    const prepared = await prepareReply(replyDeps(b, ring), {
      parentId,
      text: "Réponse qui ne partira pas.",
    });
    if (!prepared.ok) {
      throw new Error("not prepared");
    }
    const held = await holdSend(
      env.DB,
      ring,
      prepared.prepared,
      a.id,
      Date.now(),
    );
    if (held.kind !== "held") {
      throw new Error("not held");
    }
    await setContact(a, b, "blocked");
    const response = await post(
      `/confirmer/${held.pendingId}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(response.status).toBe(409);
    expect(await countRows("message", "reply_to_id = ?1", [parentId])).toBe(0);
    const [pending] = await pendingRows(b.id);
    expect(pending?.status).toBe("refused");
    expect(pending?.ciphertext).toBeNull();
  });
});
