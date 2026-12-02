// The core of a skill (plan 09-03): the third message content kind through the send core (seal,
// commit, hold, open, read), then prepareSkill, the web confirmation of a held skill and the
// acceptance closed to skills. Briefs and replies are proven unchanged by the v1 and phase-8
// suites, which are not edited; this file only adds the skill side.
import { env } from "cloudflare:workers";
import {
  briefDigest,
  canonicalContent,
  canonicalSkillMarkdown,
  canonVersionOf,
  type MessageContent,
  sealedPayloadOf,
} from "@relay/shared";
import { describe, expect, it } from "vitest";
import { listInbox, readAccepted } from "../src/core/messages.ts";
import {
  getPendingView,
  holdSend,
  listOpenPendings,
  openPending,
} from "../src/core/policy/egress.ts";
import { prepareReply } from "../src/core/reply.ts";
import { commitSend, prepareSend } from "../src/core/send-message.ts";
import { seal } from "../src/vault/vault.ts";
import { countRows } from "./helpers/phase3.ts";
import { openMessage, pendingRows } from "./helpers/phase4.ts";
import { messageThreadRow, replyPair, ringOf } from "./helpers/phase8.ts";
import {
  commitSkill,
  heldSkill,
  preparedSkill,
  sampleSkill,
  skillPair,
} from "./helpers/phase9.ts";

const encoder = new TextEncoder();

function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

function skillContent(text: string): MessageContent {
  return { kind: "skill", skill: { text } };
}

describe("content kind: the shared union", () => {
  it("canonicalises a skill as its own normalised text, version 3, sealed as { v: 3, text }", () => {
    const text = "---\r\nname: a\r\n---\r\nCorps";
    const content = skillContent(text);
    expect(canonicalContent(content)).toBe(canonicalSkillMarkdown(text));
    expect(canonicalContent(content)).toBe("---\nname: a\n---\nCorps\n");
    expect(canonVersionOf(content)).toBe(3);
    expect(sealedPayloadOf(content)).toBe(JSON.stringify({ v: 3, text }));
  });

  it("leaves the brief and the reply forms as they were", () => {
    const reply: MessageContent = {
      kind: "reply",
      reply: { replyTo: `msg_${"A".repeat(22)}`, text: "Merci." },
    };
    expect(canonVersionOf(reply)).toBe(2);
    expect(canonicalContent(reply)).toBe(
      `# Réponse au message msg_${"A".repeat(22)}\n\nMerci.\n`,
    );
  });
});

describe("content kind: commit and read", () => {
  it("commits a skill with canon_v 3, no reply link, its size and the hash of its canonical text", async () => {
    const { a, b } = await skillPair("sc-commit");
    const text = sampleSkill("commit-skill");
    const { messageId, sha256 } = await commitSkill(a, b, text);
    expect(await messageThreadRow(messageId)).toEqual({
      reply_to_id: null,
      thread_id: null,
      canon_v: 3,
    });
    const row = await env.DB.prepare(
      "SELECT size_bytes, content_sha256 FROM message WHERE id = ?1",
    )
      .bind(messageId)
      .first<{ size_bytes: number; content_sha256: string }>();
    const canonical = canonicalSkillMarkdown(text);
    expect(row?.size_bytes).toBe(encoder.encode(canonical).length);
    expect(row?.content_sha256).toBe((await briefDigest(canonical)).sha256);
    expect(row?.content_sha256).toBe(sha256);
    expect(await countRows("message_key", "message_id = ?1", [messageId])).toBe(
      1,
    );
    expect(await countRows("credit_ledger", "ref_id = ?1", [messageId])).toBe(
      1,
    );
  });

  it("reads a stored skill back as a skill with the same hash", async () => {
    const { a, b } = await skillPair("sc-read");
    const text = sampleSkill("read-skill");
    const { messageId, sha256 } = await commitSkill(a, b, text);
    const opened = await readAccepted(env.DB, await ringOf(), messageId);
    expect(opened.ok).toBe(true);
    if (!opened.ok) {
      return;
    }
    expect(opened.content).toEqual(skillContent(canonicalSkillMarkdown(text)));
    expect(opened.canonical).toBe(canonicalSkillMarkdown(text));
    expect(opened.recomputedSha256).toBe(sha256);
  });

  async function reseal(messageId: string, payload: string): Promise<void> {
    const sealed = await seal(await ringOf(), messageId, payload);
    const wrap = sealed.wraps[0];
    if (!wrap) {
      throw new Error("no wrap");
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE message SET ciphertext = ?1 WHERE id = ?2").bind(
        blob(sealed.ciphertext),
        messageId,
      ),
      env.DB.prepare(
        "UPDATE message_key SET key_ref = ?1, wrapped = ?2 WHERE message_id = ?3",
      ).bind(wrap.keyRef, blob(wrap.wrapped), messageId),
    ]);
  }

  it("fails closed when the stored version and the sealed version disagree", async () => {
    const { a, b } = await skillPair("sc-mismatch");
    const ring = await ringOf();
    // canon_v 1 over a sealed v 3 payload.
    const one = await commitSkill(a, b, sampleSkill("mismatch-one"));
    await env.DB.prepare("UPDATE message SET canon_v = 1 WHERE id = ?1")
      .bind(one.messageId)
      .run();
    expect((await readAccepted(env.DB, ring, one.messageId)).ok).toBe(false);
    // canon_v 3 over a sealed v 1 brief payload.
    const two = await commitSkill(a, b, sampleSkill("mismatch-two"));
    await reseal(
      two.messageId,
      JSON.stringify({
        v: 1,
        title: "t",
        objective: "o",
        context: "c",
        decisions: "d",
        constraints: "k",
        openQuestions: "q",
      }),
    );
    expect((await readAccepted(env.DB, ring, two.messageId)).ok).toBe(false);
    // canon_v 3 and a sealed v 3 payload, but a reply link on the row.
    const { parentId } = await replyPair("sc-mismatch-link");
    const three = await commitSkill(a, b, sampleSkill("mismatch-three"));
    await env.DB.prepare("UPDATE message SET reply_to_id = ?1 WHERE id = ?2")
      .bind(parentId, three.messageId)
      .run();
    expect((await readAccepted(env.DB, ring, three.messageId)).ok).toBe(false);
  });

  it("does not open a brief or a reply row as a skill", async () => {
    const { a, b } = await skillPair("sc-notskill");
    const ring = await ringOf();
    const brief = await prepareSend(
      { db: env.DB, ring, senderId: a.id },
      {
        to: b.email,
        brief: {
          title: "Titre",
          objective: "Objectif",
          context: "Contexte",
          decisions: "Décisions",
          constraints: "Contraintes",
          openQuestions: "Questions",
        },
      },
    );
    if (!brief.ok) {
      throw new Error("brief refused");
    }
    await commitSend({ db: env.DB, ring, senderId: a.id }, brief.prepared);
    const asBrief = await readAccepted(env.DB, ring, brief.prepared.messageId);
    expect(asBrief.ok && asBrief.content.kind).toBe("brief");
    await env.DB.prepare("UPDATE message SET canon_v = 3 WHERE id = ?1")
      .bind(brief.prepared.messageId)
      .run();
    expect(
      (await readAccepted(env.DB, ring, brief.prepared.messageId)).ok,
    ).toBe(false);
  });
});

describe("content kind: the hold", () => {
  it("writes canon_v 3 for a held skill, 1 for a brief and 2 for a reply", async () => {
    const { a, b } = await skillPair("sh-canon");
    await heldSkill(a, b, sampleSkill("held-canon"));
    const [skillRow] = await pendingRows(a.id);
    expect(skillRow?.canon_v).toBe(3);
    expect(skillRow?.reply_to_id).toBeNull();

    const ring = await ringOf();
    const brief = await prepareSend(
      { db: env.DB, ring, senderId: b.id },
      {
        to: a.email,
        brief: {
          title: "Titre",
          objective: "Objectif",
          context: "Contexte",
          decisions: "Décisions",
          constraints: "Contraintes",
          openQuestions: "Questions",
        },
      },
    );
    if (!brief.ok) {
      throw new Error("brief refused");
    }
    await holdSend(env.DB, ring, brief.prepared, null, Date.now());
    const [briefRow] = await pendingRows(b.id);
    expect(briefRow?.canon_v).toBe(1);

    const pair = await replyPair("sh-canon-reply");
    const reply = await prepareReply(
      { db: env.DB, ring, senderId: pair.b.id },
      { parentId: pair.parentId, text: "Une réponse." },
    );
    if (!reply.ok) {
      throw new Error("reply refused");
    }
    await holdSend(env.DB, ring, reply.prepared, null, Date.now());
    const [replyRow] = await pendingRows(pair.b.id);
    expect(replyRow?.canon_v).toBe(2);
  });

  it("opens a held skill only for canon_v 3, a sealed v 3 and no reply link; old rows open as before", async () => {
    const { a, b } = await skillPair("sh-open");
    const ring = await ringOf();
    const { prepared, pendingId } = await heldSkill(
      a,
      b,
      sampleSkill("held-open"),
    );
    const [row] = await pendingRows(a.id);
    const base = {
      id: pendingId,
      ciphertext: row?.ciphertext,
      wrapRef: row?.wrap_ref as string,
      wrap: row?.wrap,
    };
    const opened = await openPending(ring, { ...base, canonV: 3 });
    expect(opened.ok).toBe(true);
    if (opened.ok) {
      expect(opened.content.kind).toBe("skill");
      expect(opened.sha256).toBe(prepared.digest.sha256);
    }
    // A skill payload under another stored version, or with a reply link, or as an invitation.
    expect((await openPending(ring, { ...base, canonV: 1 })).ok).toBe(false);
    expect((await openPending(ring, { ...base, canonV: 2 })).ok).toBe(false);
    expect((await openPending(ring, { ...base })).ok).toBe(false);
    expect(
      (
        await openPending(ring, {
          ...base,
          canonV: 3,
          replyToId: `msg_${"B".repeat(22)}`,
        })
      ).ok,
    ).toBe(false);
  });

  it("refuses to open a sealed brief as a skill and keeps NULL canon_v rows opening as before", async () => {
    const { a, b } = await skillPair("sh-brief");
    const ring = await ringOf();
    const sent = await prepareSend(
      { db: env.DB, ring, senderId: a.id },
      {
        to: b.email,
        brief: {
          title: "Titre",
          objective: "Objectif",
          context: "Contexte",
          decisions: "Décisions",
          constraints: "Contraintes",
          openQuestions: "Questions",
        },
      },
    );
    if (!sent.ok) {
      throw new Error("brief refused");
    }
    await holdSend(env.DB, ring, sent.prepared, null, Date.now());
    const [row] = await pendingRows(a.id);
    const base = {
      id: String(row?.id),
      ciphertext: row?.ciphertext,
      wrapRef: row?.wrap_ref as string,
      wrap: row?.wrap,
    };
    expect((await openPending(ring, { ...base, canonV: 3 })).ok).toBe(false);
    expect((await openPending(ring, { ...base, canonV: 1 })).ok).toBe(true);
    // An old row has no canon_v: it opens as a brief, as it did before the column existed.
    expect((await openPending(ring, base)).ok).toBe(true);
  });

  it("lists a held skill as kind skill and shows it in the confirmation view", async () => {
    const { a, b } = await skillPair("sh-list");
    const ring = await ringOf();
    const text = sampleSkill("held-list");
    const { pendingId, prepared } = await heldSkill(a, b, text);
    const listed = await listOpenPendings(env.DB, a.id, Date.now(), ring);
    expect(listed.map((row) => row.kind)).toEqual(["skill"]);
    const view = await getPendingView(
      env.DB,
      ring,
      pendingId,
      a.id,
      Date.now(),
    );
    expect(view.kind).toBe("pending");
    if (view.kind !== "pending") {
      return;
    }
    expect(view.content).toEqual(skillContent(canonicalSkillMarkdown(text)));
    expect(view.sha256).toBe(prepared.digest.sha256);
  });

  it("shows a delivered skill in the recipient's inbox without reading its content", async () => {
    const { a, b } = await skillPair("sh-inbox");
    await commitSkill(a, b, sampleSkill("inbox-skill"));
    const inbox = await listInbox(env.DB, b.id, Date.now());
    expect(inbox.pendingCount).toBe(1);
  });
});

// The preparation of a skill alone writes nothing.
describe("content kind: preparation", () => {
  it("prepares a skill with the digest of its canonical text and writes nothing", async () => {
    const { a, b } = await skillPair("sp-none");
    const before = await countRows("message");
    const prepared = await preparedSkill(a, b, sampleSkill("prep-none"));
    expect(prepared.content.kind).toBe("skill");
    expect(prepared.replyTo).toBeNull();
    expect(prepared.canonical).toBe(
      canonicalSkillMarkdown(sampleSkill("prep-none")),
    );
    expect(await countRows("message")).toBe(before);
  });
});

describe("content kind: open_message", () => {
  it("never hands a skill to Claude, even when its row is forced into an accepted state", async () => {
    const { a, b } = await skillPair("so-forced");
    const { messageId } = await commitSkill(a, b, sampleSkill("forced-open"));
    await env.DB.prepare(
      "UPDATE message SET state = 'accepted', accepted_at = ?1 WHERE id = ?2",
    )
      .bind(Date.now(), messageId)
      .run();
    const call = await openMessage(b.token, messageId);
    expect(call.isError).toBe(true);
    expect(call.text).not.toContain("relance-clients");
    expect(call.text).not.toContain("Relance de facture");
    const row = await env.DB.prepare(
      "SELECT read_at FROM message WHERE id = ?1",
    )
      .bind(messageId)
      .first<{ read_at: number | null }>();
    expect(row?.read_at).toBeNull();
  });
});
