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
import {
  commitSend,
  type PreparedSend,
  prepareResolved,
} from "../src/core/send-message.ts";
import { seal } from "../src/vault/vault.ts";
import type { ClaudeAccount } from "./helpers/phase3.ts";
import { countRows } from "./helpers/phase3.ts";
import { pendingRows } from "./helpers/phase4.ts";
import {
  candidateOf,
  messageThreadRow,
  replyPair,
  ringOf,
} from "./helpers/phase8.ts";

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
