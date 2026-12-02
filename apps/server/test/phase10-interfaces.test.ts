// Wave 0 of phase 10 (plan 10-01): a typed, running proof that every seam the phase keeps exists
// under the name and signature recorded in the « Interface reconciliation » table of
// 10-01-SUMMARY.md (10-RESEARCH.md §1). Imports are by actual path: typecheck fails if one
// disappears. It documents, it does not drive: nothing here asserts a phase-10 behaviour, and
// nothing pins what a later plan of the phase adds (the 0017 schema, the new tools, the new LIMITS
// keys, the hold-policy entries), so those plans only extend it. No `any`.
import { env } from "cloudflare:workers";
import {
  type DiffResult,
  diffLines,
  type MessageContent,
  sealedPayloadOf,
} from "@relay/shared";
import { describe, expect, it } from "vitest";
import {
  decideMessage,
  getRecipientView,
  listInbox,
  markTransmitted,
  readAccepted,
} from "../src/core/messages.ts";
import {
  expirePendings,
  getPendingView,
  holdSend,
  listOpenPendings,
  openPending,
} from "../src/core/policy/egress.ts";
import { LIMITS } from "../src/core/policy/limits.ts";
import {
  commitSend,
  type PreparedSend,
  prepareResolved,
  type ReplyLink,
  type SendDeps,
} from "../src/core/send-message.ts";
import { recallMessage } from "../src/core/sent.ts";
import { threadFor } from "../src/core/thread.ts";
import { relayEgressHoldPolicies } from "../src/mcp/register.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import { SkillDiff } from "../src/ui/components.tsx";
import { callTool, countRows, sampleBrief } from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  pendingRows,
  readerPair,
  seededBrief,
} from "./helpers/phase4.ts";
import {
  candidateOf,
  messageThreadRow,
  replyPair,
  ringOf,
  sentReply,
} from "./helpers/phase8.ts";

// A brief prepared by the real send core for `to`, nothing written yet.
async function preparedBrief(
  from: { id: string },
  candidate: Awaited<ReturnType<typeof candidateOf>>,
  title: string,
  body: string,
): Promise<{ prepared: PreparedSend; deps: SendDeps }> {
  const deps: SendDeps = {
    db: env.DB,
    ring: await ringOf(),
    senderId: from.id,
  };
  const content: MessageContent = {
    kind: "brief",
    brief: seededBrief(title, body),
  };
  const result = await prepareResolved(
    deps,
    candidate,
    content,
    undefined,
    null,
  );
  if (!("prepared" in result)) {
    throw new Error("brief not prepared");
  }
  return { prepared: result.prepared, deps };
}

describe("the send core (send-message.ts)", () => {
  it("prepareResolved writes nothing; commitSend writes one message whose canon_v and link come from the content; an identical second commit is a duplicate", async () => {
    const { a, b, parentId } = await replyPair("p10-core");
    const { prepared, deps } = await preparedBrief(
      a,
      await candidateOf(a, b),
      "Brief du test phase 10",
      "Corps du brief de test.",
    );
    // Prepared, not written: no row with this deterministic id exists yet.
    expect(prepared.existing).toBeNull();
    expect(await countRows("message", "id = ?1", [prepared.messageId])).toBe(0);

    const first = await commitSend(deps, prepared);
    expect(first.ok && first.status).toBe("sent");
    expect(await messageThreadRow(prepared.messageId)).toEqual({
      reply_to_id: null,
      thread_id: null,
      canon_v: 1,
    });

    // The second commit of the very same prepared send writes nothing: duplicate.
    const second = await commitSend(deps, prepared);
    expect(second.ok && second.status).toBe("duplicate");
    expect(
      await countRows("message", "sender_id = ?1 AND content_sha256 = ?2", [
        a.id,
        prepared.digest.sha256,
      ]),
    ).toBe(1);
    // A fresh preparation of the same text now reports the stored receipt.
    const again = await prepareResolved(
      deps,
      await candidateOf(a, b),
      prepared.content,
      undefined,
      null,
    );
    expect("prepared" in again && again.prepared.existing).not.toBeNull();
    expect("prepared" in again && again.prepared.messageId).toBe(
      prepared.messageId,
    );

    // A reply: canon_v 2 and the thread id of the link (what a version will reuse as its thread).
    const replyDeps: SendDeps = { db: env.DB, ring: deps.ring, senderId: b.id };
    const link: ReplyLink = { parentId, threadId: parentId };
    const reply = await prepareResolved(
      replyDeps,
      await candidateOf(b, a),
      { kind: "reply", reply: { replyTo: parentId, text: "Réponse du test." } },
      undefined,
      link,
    );
    if (!("prepared" in reply)) {
      throw new Error("reply not prepared");
    }
    expect((await commitSend(replyDeps, reply.prepared)).ok).toBe(true);
    expect(await messageThreadRow(reply.prepared.messageId)).toEqual({
      reply_to_id: parentId,
      thread_id: parentId,
      canon_v: 2,
    });
  });
});

describe("the held request (egress.ts)", () => {
  it("holdSend takes a PreparedSend: one open request per (user, recipient, text), the identical repeat takes no slot", async () => {
    const { a, b } = await readerPair("p10-hold");
    const ring = await ringOf();
    const { prepared } = await preparedBrief(
      a,
      await candidateOf(a, b),
      "Brief retenu phase 10",
      "Corps du brief retenu.",
    );
    const held = await holdSend(env.DB, ring, prepared, null, Date.now());
    expect(held.kind).toBe("held");
    if (held.kind !== "held") {
      return;
    }
    expect(held.existing).toBe(false);
    const repeat = await holdSend(env.DB, ring, prepared, null, Date.now());
    expect(repeat.kind === "held" && repeat.pendingId).toBe(held.pendingId);
    expect(repeat.kind === "held" && repeat.existing).toBe(true);
    const rows = await pendingRows(a.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.recipient_id).toBe(b.id);
    expect(rows[0]?.canon_v).toBe(1);

    // The open list names it, with the verified e-mail of the recipient.
    const open = await listOpenPendings(env.DB, a.id, Date.now(), ring);
    expect(open.map((entry) => [entry.id, entry.kind])).toEqual([
      [held.pendingId, "contact"],
    ]);
    expect(open[0]?.recipientEmail).toBe(b.email);
    expect(typeof expirePendings).toBe("function");
  });

  it("openPending opens the sealed payload and proves its hash, and refuses a row whose canon_v disagrees with its link", async () => {
    const { a, b } = await readerPair("p10-open");
    const ring = await ringOf();
    const { prepared } = await preparedBrief(
      a,
      await candidateOf(a, b),
      "Brief ouvert phase 10",
      "Corps du brief ouvert.",
    );
    const held = await holdSend(env.DB, ring, prepared, null, Date.now());
    expect(held.kind).toBe("held");
    const row = (await pendingRows(a.id))[0] as Record<string, unknown>;
    const base = {
      id: String(row.id),
      ciphertext: row.ciphertext,
      wrapRef: row.wrap_ref as string,
      wrap: row.wrap,
    };
    const agreed = await openPending(ring, {
      ...base,
      replyToId: null,
      canonV: 1,
    });
    expect(agreed.ok).toBe(true);
    if (agreed.ok) {
      expect(agreed.sha256).toBe(prepared.digest.sha256);
      expect(agreed.canonical).toBe(prepared.canonical);
      expect(sealedPayloadOf(agreed.content)).toBe(
        sealedPayloadOf(prepared.content),
      );
    }
    // A reply version on a row without a reply link, and a link on a brief version: fail closed.
    expect(
      (await openPending(ring, { ...base, replyToId: null, canonV: 2 })).ok,
    ).toBe(false);
    expect(
      (
        await openPending(ring, {
          ...base,
          replyToId: `msg_${"A".repeat(22)}`,
          canonV: 1,
        })
      ).ok,
    ).toBe(false);
  });

  it("getPendingView answers not_found for another user's id and pending for the owner, with the text proven against its hash", async () => {
    const { a, b } = await readerPair("p10-view");
    const ring = await ringOf();
    const { prepared } = await preparedBrief(
      a,
      await candidateOf(a, b),
      "Brief vu phase 10",
      "Corps du brief vu.",
    );
    const held = await holdSend(env.DB, ring, prepared, null, Date.now());
    if (held.kind !== "held") {
      throw new Error("not held");
    }
    const mine = await getPendingView(
      env.DB,
      ring,
      held.pendingId,
      a.id,
      Date.now(),
    );
    expect(mine.kind).toBe("pending");
    if (mine.kind === "pending") {
      expect(mine.sha256).toBe(prepared.digest.sha256);
      expect(mine.content.kind).toBe("brief");
      expect(mine.recipient.email).toBe(b.email);
    }
    expect(
      (await getPendingView(env.DB, ring, held.pendingId, b.id, Date.now()))
        .kind,
    ).toBe("not_found");
    expect(
      (await getPendingView(env.DB, ring, "not-an-id", a.id, Date.now())).kind,
    ).toBe("not_found");
  });
});

describe("the read gate and the recipient side (messages.ts, sent.ts, thread.ts)", () => {
  it("markTransmitted changes one row for an accepted brief and none for a delivered one; readAccepted decides the kind from (canon_v, link) before parsing", async () => {
    const { a, b } = await readerPair("p10-gate");
    const now = Date.now();
    // A delivered brief: not transmitted.
    const delivered = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief(),
    });
    expect(delivered.isError).toBe(false);
    const deliveredId = String(delivered.structured?.messageId);
    expect(await markTransmitted(env.DB, deliveredId, b.id, now)).toBe(false);
    expect((await getRecipientView(env.DB, deliveredId, b.id, now)).kind).toBe(
      "delivered",
    );

    // An accepted one: transmitted, read_at set by the same statement.
    const { id } = await acceptedMessage(a, b, {
      ...sampleBrief("second"),
    });
    expect(await markTransmitted(env.DB, id, b.id, now)).toBe(true);
    expect(await markTransmitted(env.DB, id, a.id, now)).toBe(false);
    const stored = await env.DB.prepare(
      "SELECT read_at, ciphertext IS NOT NULL AS has_text, purged_at FROM message WHERE id = ?1",
    )
      .bind(id)
      .first<{
        read_at: number | null;
        has_text: number;
        purged_at: number | null;
      }>();
    expect(stored?.read_at).not.toBeNull();
    expect(stored?.has_text).toBe(1);
    expect(stored?.purged_at).toBeNull();

    const ring = await ringOf();
    const opened = await readAccepted(env.DB, ring, id);
    expect(opened.ok).toBe(true);
    if (opened.ok) {
      expect(opened.content.kind).toBe("brief");
    }
    // canon_v 2 on a message without a reply link is refused before anything is parsed.
    await env.DB.prepare("UPDATE message SET canon_v = 2 WHERE id = ?1")
      .bind(id)
      .run();
    expect((await readAccepted(env.DB, ring, id)).ok).toBe(false);
    await env.DB.prepare("UPDATE message SET canon_v = 1 WHERE id = ?1")
      .bind(id)
      .run();
    expect((await readAccepted(env.DB, ring, id)).ok).toBe(true);
  });

  it("decideMessage moves a delivered message once; listInbox lists it under « à décider » then under the treated ones", async () => {
    const { a, b } = await readerPair("p10-inbox");
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief(),
    });
    const id = String(sent.structured?.messageId);
    const before = await listInbox(env.DB, b.id, Date.now());
    expect(before.pending.map((row) => [row.id, row.tag])).toEqual([
      [id, "decide"],
    ]);
    expect(before.done).toHaveLength(0);
    expect(
      await decideMessage(env.DB, id, b.id, "accepted", Date.now()),
    ).toEqual({
      changed: true,
      alreadyDecided: false,
    });
    const after = await listInbox(env.DB, b.id, Date.now());
    expect(after.pending).toHaveLength(0);
    expect(after.done.map((row) => [row.id, row.tag])).toEqual([
      [id, "accepted"],
    ]);
  });

  it("recallMessage refuses once read_at is set (too_late), and recalls an unread brief", async () => {
    const { a, b } = await readerPair("p10-recall");
    const unread = await acceptedMessage(a, b, sampleBrief("unread"));
    const read = await acceptedMessage(a, b, sampleBrief("read"));
    expect((await openMessage(b.token, read.id)).isError).toBe(false);
    expect(await recallMessage(env.DB, read.id, a.id, Date.now())).toEqual({
      changed: false,
      outcome: "too_late",
    });
    expect(await recallMessage(env.DB, unread.id, a.id, Date.now())).toEqual({
      changed: true,
      outcome: "recalled",
    });
  });

  it("threadFor returns the root and its replies, oldest first, from either person's side", async () => {
    const { a, b, parentId } = await replyPair("p10-thread");
    const reply = await sentReply(b, parentId, "Réponse dans le fil.");
    const now = Date.now();
    const fromRoot = await threadFor(env.DB, parentId, a.id, now);
    expect(fromRoot.map((item) => item.id)).toEqual([
      parentId,
      reply.messageId,
    ]);
    expect(fromRoot.map((item) => item.mine)).toEqual([true, false]);
    const fromReply = await threadFor(env.DB, reply.messageId, b.id, now);
    expect(fromReply.map((item) => item.id)).toEqual([
      parentId,
      reply.messageId,
    ]);
    expect(await threadFor(env.DB, parentId, "u-nobody-at-all", now)).toEqual(
      [],
    );
  });
});

describe("the line diff and its component (line-diff.ts, components.tsx)", () => {
  it("diffLines gives same, del then add for a changed line, and SkillDiff renders a labelled group with signs", async () => {
    const result: DiffResult = diffLines("a\nb\n", "a\nc\n");
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.ops.map((op) => [op.op, op.text])).toEqual([
      ["same", "a"],
      ["del", "b"],
      ["add", "c"],
    ]);
    const html = String(
      await Promise.resolve(
        SkillDiff({
          result,
          label: "Ce qui change entre deux versions",
        }).toString(),
      ),
    );
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Ce qui change entre deux versions"');
    expect(html).toContain('<ol class="skill-diff">');
    expect(html).toContain('<span aria-hidden="true">+ </span>');
    expect(html).toContain('<span aria-hidden="true">− </span>');
    expect(html).toContain("(ajoutée)");
    expect(html).toContain("(retirée)");
  });
});

describe("the caps and the hold policy map (limits.ts, register.ts)", () => {
  it("LIMITS holds distinctRecipientsPerDay 10 and openPendings 3", () => {
    expect(LIMITS.distinctRecipientsPerDay).toBe(10);
    expect(LIMITS.openPendings).toBe(3);
  });

  it("the built server maps send_message to after-read (the entries of later tools are 10-06 and 10-09)", () => {
    const server = buildMcpServer({
      props: { userId: "u-p10", authorizedAt: new Date().toISOString() },
      env,
      meta: { era: undefined, clientCaps: undefined },
      waitUntil: () => {},
      grantId: "AbCdEfGhIjKlMnOp",
    });
    const policies = relayEgressHoldPolicies(server);
    expect(policies.get("send_message")).toBe("after-read");
    expect(policies.get("reply_to_message")).toBe("always");
    expect(policies.get("share_skill")).toBe("always");
  });
});

describe("the stored columns this phase builds on", () => {
  it("message has canon_v, thread_id, reply_to_id, read_at, ciphertext and purged_at", async () => {
    const columns = (
      await env.DB.prepare(
        "SELECT name FROM pragma_table_info('message')",
      ).all<{
        name: string;
      }>()
    ).results.map((column) => column.name);
    for (const name of [
      "canon_v",
      "thread_id",
      "reply_to_id",
      "read_at",
      "ciphertext",
      "purged_at",
    ]) {
      expect(columns, name).toContain(name);
    }
  });

  it("pending_send has a nullable recipient_id, reply_to_id and canon_v (names only: 10-02 rebuilds the table)", async () => {
    const columns = (
      await env.DB.prepare(
        `SELECT name, "notnull" AS not_null FROM pragma_table_info('pending_send')`,
      ).all<{ name: string; not_null: number }>()
    ).results;
    const byName = new Map(columns.map((column) => [column.name, column]));
    expect(byName.get("recipient_id")?.not_null).toBe(0);
    expect(byName.has("reply_to_id")).toBe(true);
    expect(byName.has("canon_v")).toBe(true);
  });
});
