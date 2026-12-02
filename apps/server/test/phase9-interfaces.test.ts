// Wave 0 of phase 9 (plan 09-01): a typed, running proof that every v1 / phase-8 seam the skill
// content kind builds on exists under the name and signature recorded in the « Interface
// reconciliation » table of 09-01-SUMMARY.md (09-RESEARCH.md §1). Imports are by actual path:
// typecheck fails if one disappears. It documents, it does not drive: nothing here asserts a phase-9
// behaviour, and nothing pins what a later plan of the phase adds (the 0016 schema, the new tool,
// the new routes), so those plans only extend it. No `any`.
import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import {
  CANON_VERSION,
  canonVersionOf,
  type MessageContent,
  REPLY_CANON_VERSION,
} from "@relay/shared";
import { describe, expect, it } from "vitest";
import { MESSAGE_ID_PATTERN } from "../src/core/message-state.ts";
import {
  decideMessage,
  getRecipientView,
  readAccepted,
} from "../src/core/messages.ts";
import type { NotificationKind } from "../src/core/notify.ts";
import {
  getPendingView,
  holdSend,
  listOpenPendings,
  markTainted,
  openPending,
  readTaint,
  TAINT_TTL_MS,
} from "../src/core/policy/egress.ts";
import {
  commitSend,
  prepareResolved,
  type ReplyLink,
  type SendDeps,
} from "../src/core/send-message.ts";
import { getSentView, recallMessage } from "../src/core/sent.ts";
import {
  type EgressHoldPolicy,
  type RelayToolContext,
  registerRelayTool,
  relayEgressHoldPolicies,
  relayToolEffects,
} from "../src/mcp/register.ts";
import {
  countInvisible,
  markInvisible,
  Steps,
  UntrustedBlock,
  UntrustedInline,
} from "../src/ui/components.tsx";
import { NAV_ITEMS, renderPage } from "../src/ui/page.tsx";
import { rewrapPending, runVaultMaintenance } from "../src/vault/rewrap.ts";
import { open, seal } from "../src/vault/vault.ts";
import {
  assertServerAuthoredText,
  CONNECTOR_TOOL_NAMES,
} from "./helpers/compromised-model.ts";
import { callTool, sampleBrief } from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  readerPair,
  seededBrief,
} from "./helpers/phase4.ts";
import {
  candidateOf,
  messageThreadRow,
  replyPair,
  ringOf,
} from "./helpers/phase8.ts";
import { page } from "./helpers/signin.ts";

function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

describe("the egress hold policy of a tool (register.ts)", () => {
  const ctx = {
    props: { userId: "u-p9", authorizedAt: new Date().toISOString() },
    env,
    meta: { era: undefined, clientCaps: undefined },
    waitUntil: () => undefined,
    grantId: "AbCdEfGhIjKlMnOp",
  } as RelayToolContext;

  it("registers an egress tool that declares holdPolicy always and reads it back", () => {
    const server = new McpServer({ name: "t", version: "0" });
    const policy: EgressHoldPolicy = "always";
    registerRelayTool(server, ctx, {
      name: "share_probe",
      title: "T",
      description: "d",
      failureText: "f",
      effect: "egress",
      holdPolicy: policy,
      annotations: {
        title: "T",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      prepare: async () => ({
        refusal: { outcome: "refused", result: { content: [] } },
      }),
      replay: async () => ({ content: [] }),
      held: async () => ({ content: [] }),
      commit: async () => ({ outcome: "ok", result: { content: [] } }),
    });
    expect(Object.fromEntries(relayEgressHoldPolicies(server))).toEqual({
      share_probe: "always",
    });
    expect(relayToolEffects(server).get("share_probe")).toBe("egress");
  });

  it("exports the held-request functions a skill hold reuses", () => {
    for (const fn of [
      holdSend,
      openPending,
      getPendingView,
      listOpenPendings,
    ]) {
      expect(typeof fn).toBe("function");
    }
  });
});

describe("the taint read (egress.ts)", () => {
  it("is not tainted on a fresh user, and returns the source sender after markTainted", async () => {
    const { a, b } = await readerPair("p9-taint");
    const now = Date.now();
    expect(await readTaint(env.DB, b.id, now)).toEqual({
      tainted: false,
      sourceSenderId: null,
    });
    await markTainted(env.DB, b.id, a.id, now);
    expect(await readTaint(env.DB, b.id, now)).toEqual({
      tainted: true,
      sourceSenderId: a.id,
    });
    // The window closes by itself after TAINT_TTL_MS (2 h): the cause « read » phase 9 extends.
    expect(await readTaint(env.DB, b.id, now + TAINT_TTL_MS + 1)).toEqual({
      tainted: false,
      sourceSenderId: null,
    });
  });
});

describe("the send core (send-message.ts)", () => {
  it("prepareResolved takes a candidate, a content and an optional reply link; commitSend writes canon_v from canonVersionOf", async () => {
    const { a, b, parentId } = await replyPair("p9-core");
    const ring = await ringOf();

    // A brief: no reply link, canon_v 1.
    const briefDeps: SendDeps = { db: env.DB, ring, senderId: a.id };
    const brief: MessageContent = {
      kind: "brief",
      brief: seededBrief("Brief du test phase 9", "Corps du brief de test."),
    };
    expect(canonVersionOf(brief)).toBe(CANON_VERSION);
    const briefPrepared = await prepareResolved(
      briefDeps,
      await candidateOf(a, b),
      brief,
      undefined,
      null,
    );
    if (!("prepared" in briefPrepared)) {
      throw new Error("brief not prepared");
    }
    expect(briefPrepared.prepared.existing).toBeNull();
    const briefSent = await commitSend(briefDeps, briefPrepared.prepared);
    expect(briefSent.ok).toBe(true);
    expect(
      (await messageThreadRow(briefPrepared.prepared.messageId))?.canon_v,
    ).toBe(CANON_VERSION);

    // A reply: the parent link, canon_v 2.
    const replyDeps: SendDeps = { db: env.DB, ring, senderId: b.id };
    const reply: MessageContent = {
      kind: "reply",
      reply: { replyTo: parentId, text: "Réponse du test phase 9." },
    };
    expect(canonVersionOf(reply)).toBe(REPLY_CANON_VERSION);
    const link: ReplyLink = { parentId, threadId: parentId };
    const replyPrepared = await prepareResolved(
      replyDeps,
      await candidateOf(b, a),
      reply,
      undefined,
      link,
    );
    if (!("prepared" in replyPrepared)) {
      throw new Error("reply not prepared");
    }
    expect((await commitSend(replyDeps, replyPrepared.prepared)).ok).toBe(true);
    expect(await messageThreadRow(replyPrepared.prepared.messageId)).toEqual({
      reply_to_id: parentId,
      thread_id: parentId,
      canon_v: 2,
    });
  });

  it("holds the id pattern a message and an installed skill both use", () => {
    expect(MESSAGE_ID_PATTERN.test(`msg_${"A".repeat(22)}`)).toBe(true);
  });
});

describe("accept, recall and the read guard (messages.ts, sent.ts)", () => {
  it("decideMessage accepted moves a delivered message once", async () => {
    const { a, b } = await readerPair("p9-decide");
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief(),
    });
    expect(sent.isError).toBe(false);
    const id = String(sent.structured?.messageId);
    const first = await decideMessage(env.DB, id, b.id, "accepted", Date.now());
    expect(first).toEqual({ changed: true, alreadyDecided: false });
    const second = await decideMessage(
      env.DB,
      id,
      b.id,
      "accepted",
      Date.now(),
    );
    expect(second).toEqual({ changed: false, alreadyDecided: true });
    // The recipient view of an accepted message is the one the reading page builds on.
    const view = await getRecipientView(env.DB, id, b.id, Date.now());
    expect(view.kind).toBe("accepted");
  });

  it("recallMessage refuses once the message was read (too_late): the rule S10 and S15 work around", async () => {
    const { a, b } = await readerPair("p9-recall");
    const { id } = await acceptedMessage(a, b);
    expect((await openMessage(b.token, id)).isError).toBe(false);
    const row = await env.DB.prepare(
      "SELECT read_at FROM message WHERE id = ?1",
    )
      .bind(id)
      .first<{ read_at: number | null }>();
    expect(row?.read_at).not.toBeNull();
    expect(await recallMessage(env.DB, id, a.id, Date.now())).toEqual({
      changed: false,
      outcome: "too_late",
    });
    expect(typeof getSentView).toBe("function");
  });

  it("readAccepted opens a brief only while canon_v and the link agree (fail closed otherwise)", async () => {
    const { a, b } = await readerPair("p9-agree");
    const { id } = await acceptedMessage(a, b);
    const ring = await ringOf();
    const opened = await readAccepted(env.DB, ring, id);
    expect(opened.ok).toBe(true);
    // A canon_v that disagrees with the (absent) reply link is refused.
    await env.DB.prepare("UPDATE message SET canon_v = 3 WHERE id = ?1")
      .bind(id)
      .run();
    expect((await readAccepted(env.DB, ring, id)).ok).toBe(false);
    await env.DB.prepare("UPDATE message SET canon_v = 1 WHERE id = ?1")
      .bind(id)
      .run();
    expect((await readAccepted(env.DB, ring, id)).ok).toBe(true);
  });

  it("serves the download of a brief with the headers the skill archive will reuse", async () => {
    const { a, b } = await readerPair("p9-download");
    const { id } = await acceptedMessage(a, b);
    const shown = await page(`/messages/${id}/original.md`, b.cookie);
    expect(shown.response.status).toBe(200);
    expect(shown.response.headers.get("X-Content-Type-Options")).toBe(
      "nosniff",
    );
    expect(shown.response.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(shown.response.headers.get("Cache-Control")).toBe("no-store");
    expect(shown.response.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename=/,
    );
  });
});

describe("the Vault (vault.ts, rewrap.ts)", () => {
  it("round-trips an arbitrary subject such as skl_<id> and refuses another subject", async () => {
    const ring = await ringOf();
    const subject = "skl_AbCdEfGhIjKlMnOpQrStUv";
    const text = `---\nname: ton\n---\n${"é€😀 ".repeat(5000)}\n`;
    const sealed = await seal(ring, subject, JSON.stringify({ v: 3, text }));
    const clear = await open(ring, subject, sealed.ciphertext, sealed.wraps);
    expect(JSON.parse(clear)).toEqual({ v: 3, text });
    await expect(
      open(ring, "skl_ZZZZZZZZZZZZZZZZZZZZZZ", sealed.ciphertext, sealed.wraps),
    ).rejects.toThrow();
    // The wrap is what an installed copy stores on its own row.
    expect(sealed.wraps).toHaveLength(1);
    expect(blob(sealed.ciphertext).byteLength).toBeGreaterThan(0);
  });

  it("exports the rewrap job whose loops an installed copy joins", () => {
    expect(typeof rewrapPending).toBe("function");
    expect(typeof runVaultMaintenance).toBe("function");
  });
});

describe("the notification table 0016 will rebuild (migration 0010 precedent)", () => {
  it("lists exactly the four kinds of 0010 in its CHECK, from sqlite_master", async () => {
    const row = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notification'",
    ).first<{ sql: string }>();
    expect(row?.sql).toContain(
      "kind IN ('message_received', 'contact_request', 'contact_confirmed', 'send_pending')",
    );
    const kinds: NotificationKind[] = [
      "message_received",
      "contact_request",
      "contact_confirmed",
      "send_pending",
    ];
    expect(kinds).toHaveLength(4);
  });

  it("holds the indexes of notification a rebuild must keep (recorded in the SUMMARY)", async () => {
    const indexes = await env.DB.prepare(
      `SELECT name FROM pragma_index_list('notification') ORDER BY name`,
    ).all<{ name: string }>();
    const names = indexes.results.map((entry) => entry.name);
    expect(names).toContain("notification_pair_idx");
    // Two automatic indexes: the TEXT primary key of the STRICT table and UNIQUE (kind, ref_id).
    expect(
      names.filter((name) => name.startsWith("sqlite_autoindex")),
    ).toHaveLength(2);
    expect(names).toHaveLength(3);
    const pair = await env.DB.prepare(
      `SELECT name FROM pragma_index_info('notification_pair_idx') ORDER BY seqno`,
    ).all<{ name: string }>();
    expect(pair.results.map((entry) => entry.name)).toEqual([
      "user_id",
      "actor_id",
      "created_at",
    ]);
  });
});

describe("the page components and navigation a skill page reuses", () => {
  it("markInvisible marks U+200B and U+202E, and countInvisible counts them", () => {
    const text = "a​b‮c";
    expect(countInvisible(text)).toBe(2);
    const parts = markInvisible(text);
    expect(parts.map((part) => String(part))).toEqual([
      "a",
      expect.stringContaining("[U+200B]"),
      "b",
      expect.stringContaining("[U+202E]"),
      "c",
    ]);
  });

  it("exports the untrusted and step components and the page shell", () => {
    for (const component of [
      UntrustedBlock,
      UntrustedInline,
      Steps,
      renderPage,
    ]) {
      expect(typeof component).toBe("function");
    }
  });

  it("keeps the phase-6 navigation: the phase adds no nav item", () => {
    expect(NAV_ITEMS.map((item) => item.key)).toEqual([
      "messages",
      "envoyes",
      "contacts",
      "installer",
      "appareils",
      "securite",
      "connexion",
      "deconnexion",
    ]);
  });
});

describe("the model-text helpers a skill answer is checked with", () => {
  it("lists the connector tool names and checks a server-authored line", () => {
    expect(CONNECTOR_TOOL_NAMES).toContain("send_message");
    expect(typeof assertServerAuthoredText).toBe("function");
  });
});
