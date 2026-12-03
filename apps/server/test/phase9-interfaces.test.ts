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
import { afterAll, describe, expect, it } from "vitest";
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
import { callTool, countRows, sampleBrief } from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  readerPair,
  seededBrief,
} from "./helpers/phase4.ts";
import { plainAccount } from "./helpers/phase6.ts";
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
      cause: null,
    });
    await markTainted(env.DB, b.id, a.id, now);
    expect(await readTaint(env.DB, b.id, now)).toEqual({
      tainted: true,
      sourceSenderId: a.id,
      cause: "read",
    });
    // The window closes by itself after TAINT_TTL_MS (2 h): the cause « read » phase 9 extends.
    expect(await readTaint(env.DB, b.id, now + TAINT_TTL_MS + 1)).toEqual({
      tainted: false,
      sourceSenderId: null,
      cause: null,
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

describe("the notification table as 0016 rebuilt it (migration 0010 precedent)", () => {
  it("lists the four kinds of 0010 and the kind of 0016 in its CHECK, from sqlite_master", async () => {
    const row = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notification'",
    ).first<{ sql: string }>();
    expect(row?.sql).toContain(
      "kind IN ('message_received', 'contact_request', 'contact_confirmed', 'send_pending', 'skill_withdrawn')",
    );
    // The TypeScript union still holds the four kinds of 0010: 09-09 adds the fifth with the
    // withdrawal e-mail seam.
    const kinds: NotificationKind[] = [
      "message_received",
      "contact_request",
      "contact_confirmed",
      "send_pending",
    ];
    expect(kinds).toHaveLength(4);
  });

  it("holds the indexes of notification the rebuild kept (recorded in the 09-01 SUMMARY)", async () => {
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

// ---------------------------------------------------------------------------------------------
// Migration 0016 (plan 09-02, decision S8): skill_install, pending_send.canon_v, the notification
// kind skill_withdrawn (table rebuild, pattern of 0010), message_skill_idx.
// ---------------------------------------------------------------------------------------------

interface MigrationFile {
  name: string;
  queries: string[];
}

function migrationFiles(): MigrationFile[] {
  return (
    env as unknown as { TEST_MIGRATIONS: MigrationFile[] }
  ).TEST_MIGRATIONS.slice().sort((a, b) => a.name.localeCompare(b.name));
}

// A query as the migration reader hands it over carries the comment lines written above it: they
// are dropped, so a statement can be recognised by its first words.
function statementOf(query: string): string {
  return query
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n")
    .trim();
}

function statementsOf(prefix: string): string[] {
  const file = migrationFiles().find((entry) => entry.name.startsWith(prefix));
  return (file?.queries ?? []).map(statementOf).filter((query) => query !== "");
}

const sqlOf = async (type: "table" | "index", name: string): Promise<string> =>
  (
    await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = ?1 AND name = ?2",
    )
      .bind(type, name)
      .first<{ sql: string }>()
  )?.sql ?? "";

const squash = (sql: string): string => sql.replace(/\s+/g, " ").trim();

const SK_ID = (n: number) => `sk_${String(n).padStart(22, "a")}`;
const MSG_ID = (n: number) => `msg_${String(n).padStart(22, "b")}`;

describe("migration 0016_skills: numbering", () => {
  it("is the sixteenth migration, after 0015_reply_thread and followed by 0017_brief_comfort of phase 10", () => {
    const names = migrationFiles().map((entry) => entry.name);
    expect(names.at(-2)).toMatch(/^0016_skills/);
    expect(names.at(-1)).toMatch(/^0017_brief_comfort/);
    expect(names.at(-3)).toMatch(/^0015_reply_thread/);
    expect(names).toHaveLength(17);
  });

  it("keeps the notification table as 0010 left it until 0016 (no migration in between touches it)", () => {
    for (const file of migrationFiles()) {
      if (file.name < "0011" || file.name >= "0016") {
        continue;
      }
      for (const query of file.queries.map(statementOf)) {
        expect(
          /\bnotification\b/.test(query),
          `${file.name}: ${query.slice(0, 60)}`,
        ).toBe(false);
      }
    }
  });
});

describe("migration 0016_skills: skill_install", () => {
  it("is a STRICT table with the columns of S8 and no plaintext column", async () => {
    const sql = await sqlOf("table", "skill_install");
    expect(sql.includes("STRICT")).toBe(true);
    const columns = (
      await env.DB.prepare(
        `SELECT name, type, "notnull" AS not_null, dflt_value AS dflt, pk
           FROM pragma_table_info('skill_install') ORDER BY cid`,
      ).all<{
        name: string;
        type: string;
        not_null: number;
        dflt: string | null;
        pk: number;
      }>()
    ).results;
    expect(
      columns.map((column) => [column.name, column.type, column.not_null]),
    ).toEqual([
      // A STRICT table makes its primary key NOT NULL.
      ["id", "TEXT", 1],
      ["user_id", "TEXT", 1],
      ["sender_id", "TEXT", 0],
      ["message_id", "TEXT", 1],
      ["content_sha256", "TEXT", 1],
      ["size_bytes", "INTEGER", 1],
      ["ciphertext", "BLOB", 0],
      ["wrap_ref", "TEXT", 0],
      ["wrap", "BLOB", 0],
      ["installed_at", "INTEGER", 1],
      ["removed_at", "INTEGER", 0],
      ["replaced_at", "INTEGER", 0],
      ["withdrawn_at", "INTEGER", 0],
      ["purged_at", "INTEGER", 0],
    ]);
    expect(
      columns.filter((column) => column.pk === 1).map((column) => column.name),
    ).toEqual(["id"]);
    expect(columns.every((column) => column.dflt === null)).toBe(true);
    // No name, text or e-mail column: the sealed copy is the only place the text lives.
    for (const forbidden of [
      "name",
      "text",
      "title",
      "email",
      "description",
      "body",
      "content",
    ]) {
      expect(columns.some((column) => column.name === forbidden)).toBe(false);
    }
  });

  it("has the foreign keys of S8: recipient CASCADE, sender SET NULL, none on the message", async () => {
    const keys = (
      await env.DB.prepare(
        `SELECT "table" AS target, "from" AS col, on_delete FROM pragma_foreign_key_list('skill_install') ORDER BY col`,
      ).all<{ target: string; col: string; on_delete: string }>()
    ).results;
    expect(keys).toEqual([
      { target: "user", col: "sender_id", on_delete: "SET NULL" },
      { target: "user", col: "user_id", on_delete: "CASCADE" },
    ]);
  });

  it("creates the partial index of active installs and the sender index, from sqlite_master", async () => {
    const active = squash(await sqlOf("index", "skill_install_active"));
    expect(active).toContain("ON skill_install(user_id)");
    expect(active).toContain(
      "WHERE removed_at IS NULL AND replaced_at IS NULL",
    );
    const activeColumns = (
      await env.DB.prepare(
        "SELECT name FROM pragma_index_info('skill_install_active') ORDER BY seqno",
      ).all<{ name: string }>()
    ).results.map((entry) => entry.name);
    expect(activeColumns).toEqual(["user_id"]);
    const sender = (
      await env.DB.prepare(
        "SELECT name FROM pragma_index_info('skill_install_sender') ORDER BY seqno",
      ).all<{ name: string }>()
    ).results.map((entry) => entry.name);
    expect(sender).toEqual(["user_id", "sender_id"]);
    expect(squash(await sqlOf("index", "skill_install_sender"))).not.toContain(
      "WHERE",
    );
  });

  it("inserts and reads back one row, and refuses what the CHECKs forbid", async () => {
    const recipient = await plainAccount("sk-mig-r", "Rita Migration");
    const sender = await plainAccount("sk-mig-s", "Sam Migration");
    const insert = (
      overrides: Partial<{
        id: string;
        message: string;
        sha: string;
        size: number;
        ciphertext: ArrayBuffer | null;
        wrapRef: string | null;
        wrap: ArrayBuffer | null;
        removed: number | null;
        replaced: number | null;
      }> = {},
    ) => {
      const sealed = new Uint8Array([1, 2, 3]).buffer;
      return env.DB.prepare(
        `INSERT INTO skill_install
           (id, user_id, sender_id, message_id, content_sha256, size_bytes, ciphertext, wrap_ref, wrap,
            installed_at, removed_at, replaced_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1700000000000, ?10, ?11)`,
      )
        .bind(
          overrides.id ?? SK_ID(1),
          recipient.id,
          sender.id,
          overrides.message ?? MSG_ID(1),
          overrides.sha ?? "a".repeat(64),
          overrides.size ?? 321,
          overrides.ciphertext === undefined ? sealed : overrides.ciphertext,
          overrides.wrapRef === undefined ? "kms-1" : overrides.wrapRef,
          overrides.wrap === undefined ? sealed : overrides.wrap,
          overrides.removed ?? null,
          overrides.replaced ?? null,
        )
        .run();
    };
    await insert();
    const row = await env.DB.prepare(
      `SELECT id, user_id, sender_id, message_id, size_bytes, wrap_ref, installed_at,
              removed_at, replaced_at, withdrawn_at, purged_at, length(ciphertext) AS sealed
         FROM skill_install WHERE id = ?1`,
    )
      .bind(SK_ID(1))
      .first();
    expect(row).toEqual({
      id: SK_ID(1),
      user_id: recipient.id,
      sender_id: sender.id,
      message_id: MSG_ID(1),
      size_bytes: 321,
      wrap_ref: "kms-1",
      installed_at: 1700000000000,
      removed_at: null,
      replaced_at: null,
      withdrawn_at: null,
      purged_at: null,
      sealed: 3,
    });

    // A partial wrap: the sealed copy, its key reference and its wrap are all present or all absent.
    await expect(
      insert({ id: SK_ID(2), message: MSG_ID(2), ciphertext: null }),
    ).rejects.toThrow();
    await expect(
      insert({ id: SK_ID(3), message: MSG_ID(3), wrapRef: null }),
    ).rejects.toThrow();
    await expect(
      insert({ id: SK_ID(4), message: MSG_ID(4), wrap: null }),
    ).rejects.toThrow();
    await expect(
      insert({ id: SK_ID(5), message: MSG_ID(5), wrap: null, wrapRef: null }),
    ).rejects.toThrow();
    // A purged copy holds none of the three.
    await expect(
      insert({
        id: SK_ID(6),
        message: MSG_ID(6),
        ciphertext: null,
        wrapRef: null,
        wrap: null,
      }),
    ).resolves.toBeDefined();
    // Removed by the person and replaced by a newer install: never both.
    await expect(
      insert({ id: SK_ID(7), message: MSG_ID(7), removed: 1, replaced: 2 }),
    ).rejects.toThrow();
    await expect(
      insert({ id: SK_ID(8), message: MSG_ID(8), removed: 1 }),
    ).resolves.toBeDefined();
    await expect(
      insert({ id: SK_ID(9), message: MSG_ID(9), replaced: 2 }),
    ).resolves.toBeDefined();
    // Shapes: id, message id, digest, size.
    await expect(
      insert({ id: "sk_short", message: MSG_ID(10) }),
    ).rejects.toThrow();
    await expect(
      insert({ id: `xx_${"a".repeat(22)}`, message: MSG_ID(11) }),
    ).rejects.toThrow();
    await expect(
      insert({ id: SK_ID(12), message: "msg_short" }),
    ).rejects.toThrow();
    await expect(
      insert({ id: SK_ID(13), message: `xxx_${"b".repeat(22)}` }),
    ).rejects.toThrow();
    await expect(
      insert({ id: SK_ID(14), message: MSG_ID(14), sha: "a".repeat(63) }),
    ).rejects.toThrow();
    await expect(
      insert({ id: SK_ID(15), message: MSG_ID(15), size: 0 }),
    ).rejects.toThrow();
    // One install per message.
    await expect(
      insert({ id: SK_ID(16), message: MSG_ID(1) }),
    ).rejects.toThrow();
  });

  it("deletes the install with its recipient and detaches it from a deleted sender", async () => {
    const recipient = await plainAccount("sk-del-r", "Rita Suppression");
    const sender = await plainAccount("sk-del-s", "Sam Suppression");
    const insert = (id: string, message: string) =>
      env.DB.prepare(
        `INSERT INTO skill_install (id, user_id, sender_id, message_id, content_sha256, size_bytes, installed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 10, 1700000000000)`,
      )
        .bind(id, recipient.id, sender.id, message, "c".repeat(64))
        .run();
    await insert(SK_ID(21), MSG_ID(21));
    await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?1')
      .bind(sender.id)
      .run();
    expect(
      (
        await env.DB.prepare(
          "SELECT sender_id FROM skill_install WHERE id = ?1",
        )
          .bind(SK_ID(21))
          .first<{ sender_id: string | null }>()
      )?.sender_id,
    ).toBeNull();
    await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?1')
      .bind(recipient.id)
      .run();
    expect(await countRows("skill_install", "id = ?1", [SK_ID(21)])).toBe(0);
  });
});

describe("migration 0016_skills: pending_send.canon_v and the skill message index", () => {
  it("adds a nullable canon_v with no default: 0016 restricts it to 1, 2 and 3, 0017 widens it to 4", async () => {
    const column = await env.DB.prepare(
      `SELECT type, "notnull" AS not_null, dflt_value AS dflt FROM pragma_table_info('pending_send') WHERE name = 'canon_v'`,
    ).first<{ type: string; not_null: number; dflt: string | null }>();
    expect(column).toEqual({ type: "INTEGER", not_null: 0, dflt: null });
    // The 0016 statement still reads (1, 2, 3); the live table was rebuilt by 0017 (phase 10, plan
    // 10-02) and now reads (1, 2, 3, 4): a brief with actions is canon_v 4.
    expect(
      statementsOf("0016_skills").some((query) =>
        squash(query).includes(
          "ALTER TABLE pending_send ADD COLUMN canon_v INTEGER CHECK (canon_v IS NULL OR canon_v IN (1, 2, 3))",
        ),
      ),
    ).toBe(true);
    const liveSql = squash(await sqlOf("table", "pending_send"));
    expect(
      liveSql.includes(
        "canon_v INTEGER CHECK (canon_v IS NULL OR canon_v IN (1, 2, 3, 4))",
      ),
    ).toBe(true);
    expect(liveSql.includes("canon_v IN (1, 2, 3))")).toBe(false);
    const owner = await plainAccount("sk-ps", "Paule Attente");
    const insert = (id: string, canon: number | null | "absent") =>
      env.DB.prepare(
        canon === "absent"
          ? `INSERT INTO pending_send (id, user_id, invitee_hmac, content_sha256, size_chars, created_at, expires_at, status)
             VALUES (?1, ?2, ?3, ?4, 10, 1, 2, 'pending')`
          : `INSERT INTO pending_send (id, user_id, invitee_hmac, content_sha256, size_chars, created_at, expires_at, status, canon_v)
             VALUES (?1, ?2, ?3, ?4, 10, 1, 2, 'pending', ${canon === null ? "NULL" : canon})`,
      )
        .bind(id, owner.id, id.repeat(2).slice(0, 64), "d".repeat(64))
        .run();
    // A row written without the column keeps NULL, as every row written before 0016 does.
    await insert("1".repeat(32), "absent");
    expect(
      (
        await env.DB.prepare("SELECT canon_v FROM pending_send WHERE id = ?1")
          .bind("1".repeat(32))
          .first<{ canon_v: number | null }>()
      )?.canon_v,
    ).toBeNull();
    await expect(insert("2".repeat(32), null)).resolves.toBeDefined();
    for (const [index, canon] of [1, 2, 3, 4].entries()) {
      await expect(
        insert(`${index + 3}`.repeat(32), canon),
      ).resolves.toBeDefined();
    }
    for (const [index, canon] of [0, 5, -1].entries()) {
      await expect(insert(`${index + 7}`.repeat(32), canon)).rejects.toThrow();
    }
  });

  it("creates the partial index of skill messages, from sqlite_master", async () => {
    const sql = squash(await sqlOf("index", "message_skill_idx"));
    expect(sql).toContain("ON message(recipient_id, sender_id)");
    expect(sql).toContain("WHERE canon_v = 3");
    const columns = (
      await env.DB.prepare(
        "SELECT name FROM pragma_index_info('message_skill_idx') ORDER BY seqno",
      ).all<{ name: string }>()
    ).results.map((entry) => entry.name);
    expect(columns).toEqual(["recipient_id", "sender_id"]);
  });
});

describe("migration 0016_skills: the notification rebuild", () => {
  it("accepts skill_withdrawn and the four older kinds, and refuses any other kind", async () => {
    const owner = await plainAccount("sk-ntf", "Nora Notification");
    const insert = (kind: string, ref: string) =>
      env.DB.prepare(
        `INSERT INTO notification (id, kind, ref_id, user_id, state, created_at)
         VALUES (?1, ?2, ?3, ?4, 'pending', 1700000000000)`,
      )
        .bind(`ntf_${kind}_${ref}`, kind, ref, owner.id)
        .run();
    for (const kind of [
      "message_received",
      "contact_request",
      "contact_confirmed",
      "send_pending",
      "skill_withdrawn",
    ]) {
      await expect(insert(kind, "ref-ok")).resolves.toBeDefined();
    }
    await expect(insert("skill_installed", "ref-bad")).rejects.toThrow();
    await expect(insert("", "ref-bad")).rejects.toThrow();
    // UNIQUE (kind, ref_id) is kept.
    await expect(insert("skill_withdrawn", "ref-ok")).rejects.toThrow();
  });

  it("keeps the three indexes of the table, by name and definition", async () => {
    const pair = squash(await sqlOf("index", "notification_pair_idx"));
    expect(pair).toBe(
      "CREATE INDEX notification_pair_idx ON notification(user_id, actor_id, created_at)",
    );
    const names = (
      await env.DB.prepare(
        "SELECT name FROM pragma_index_list('notification') ORDER BY name",
      ).all<{
        name: string;
      }>()
    ).results.map((entry) => entry.name);
    expect(names).toHaveLength(3);
    expect(names).toContain("notification_pair_idx");
  });
});

// W5: the rebuild applied, statement by statement, to a scratch copy of the table holding a row
// in every state of every kind. The as-built table is the one of 0010 (proved untouched since).
describe("migration 0016_skills: the notification rebuild preserves a populated table", () => {
  const SCRATCH = "scratch_ntf";
  // The 0010 statements build the base copy (notification_new becomes the scratch table itself);
  // the 0016 statements are replayed as they are, notification_new becoming scratch_ntf_new.
  const renameBase = (sql: string) =>
    sql
      .replaceAll("notification_new", SCRATCH)
      .replaceAll("notification", SCRATCH);
  const renameRebuild = (sql: string) =>
    sql
      .replaceAll("notification_new", `${SCRATCH}_new`)
      .replaceAll("notification", SCRATCH);
  const COLUMNS = [
    "id",
    "kind",
    "ref_id",
    "user_id",
    "actor_id",
    "state",
    "attempts",
    "created_at",
    "sent_at",
    "error_class",
  ];

  afterAll(async () => {
    await env.DB.prepare(`DROP TABLE IF EXISTS ${SCRATCH}`).run();
    await env.DB.prepare(`DROP TABLE IF EXISTS ${SCRATCH}_new`).run();
  });

  async function digest(): Promise<string[]> {
    const result = await env.DB.prepare(
      `SELECT ${COLUMNS.map((column) => `quote(${column})`).join(" || '|' || ")} AS line
         FROM ${SCRATCH} ORDER BY id`,
    ).all<{ line: string }>();
    return result.results.map((entry) => entry.line);
  }

  async function shape() {
    const indexes = (
      await env.DB.prepare(
        `SELECT name, "unique" AS uniq, origin, partial FROM pragma_index_list('${SCRATCH}') ORDER BY origin, name`,
      ).all<{ name: string; uniq: number; origin: string; partial: number }>()
    ).results;
    const described = [];
    for (const index of indexes) {
      const columns = (
        await env.DB.prepare(
          `SELECT name FROM pragma_index_info('${index.name}') ORDER BY seqno`,
        ).all<{ name: string }>()
      ).results.map((entry) => entry.name);
      const sql =
        index.origin === "c" ? await sqlOf("index", index.name) : null;
      described.push({
        origin: index.origin,
        uniq: index.uniq,
        partial: index.partial,
        columns,
        sql,
      });
    }
    return {
      indexes: described,
      columns: (
        await env.DB.prepare(
          `SELECT name, type, "notnull" AS not_null, dflt_value AS dflt, pk FROM pragma_table_info('${SCRATCH}') ORDER BY cid`,
        ).all()
      ).results,
      keys: (
        await env.DB.prepare(
          `SELECT "table" AS target, "from" AS col, "to" AS ref, on_delete, on_update FROM pragma_foreign_key_list('${SCRATCH}') ORDER BY col`,
        ).all()
      ).results,
      strict: (
        await env.DB.prepare(
          `SELECT strict FROM pragma_table_list('${SCRATCH}')`,
        ).first<{
          strict: number;
        }>()
      )?.strict,
    };
  }

  it("keeps every row of every state and kind, every index, the UNIQUE pair, the foreign keys and STRICT", async () => {
    const owner = await plainAccount("sk-scratch-o", "Olga Copie");
    const other = await plainAccount("sk-scratch-a", "Axel Copie");

    // The as-built table and its index, from 0010, under the scratch name.
    const before0010 = statementsOf("0010_notification_send_pending");
    const create = before0010.find((query) =>
      query.startsWith("CREATE TABLE notification_new"),
    );
    const index = before0010.find((query) =>
      query.startsWith("CREATE INDEX notification_pair_idx"),
    );
    expect(create).toBeDefined();
    expect(index).toBeDefined();
    await env.DB.prepare(renameBase(create as string)).run();
    await env.DB.prepare(renameBase(index as string)).run();

    const kinds = [
      "message_received",
      "contact_request",
      "contact_confirmed",
      "send_pending",
    ];
    const states = ["pending", "sending", "sent", "failed", "suppressed"];
    const insert = env.DB.prepare(
      `INSERT INTO ${SCRATCH} (${COLUMNS.join(", ")}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
    );
    const rows: D1PreparedStatement[] = [];
    let counter = 0;
    for (const kind of kinds) {
      for (const state of states) {
        counter += 1;
        rows.push(
          insert.bind(
            `ntf_scratch_${counter}`,
            kind,
            `ref-${counter}`,
            counter % 2 === 0 ? owner.id : other.id,
            counter % 3 === 0 ? null : other.id,
            state,
            counter % 4,
            1700000000000 + counter * 1000,
            state === "sent" ? 1700000500000 + counter : null,
            state === "failed" ? "smtp_timeout" : null,
          ),
        );
      }
    }
    // The same ref_id under two kinds is legal (UNIQUE is on the pair).
    rows.push(
      insert.bind(
        "ntf_scratch_twin_a",
        "message_received",
        "ref-shared",
        owner.id,
        null,
        "sent",
        1,
        1700000000001,
        1700000000002,
        null,
      ),
      insert.bind(
        "ntf_scratch_twin_b",
        "send_pending",
        "ref-shared",
        owner.id,
        null,
        "pending",
        0,
        1700000000003,
        null,
        null,
      ),
    );
    await env.DB.batch(rows);

    const rowsBefore = await digest();
    expect(rowsBefore).toHaveLength(22);
    const shapeBefore = await shape();
    expect(shapeBefore.strict).toBe(1);
    expect(
      shapeBefore.indexes.filter((entry) => entry.origin === "u"),
    ).toHaveLength(1);
    const sqlBefore = squash(await sqlOf("table", SCRATCH));

    // The notification statements of 0016, in file order, on the scratch table.
    const statements = statementsOf("0016_skills").filter((query) =>
      /\bnotification(_new)?\b/.test(query),
    );
    expect(statements.map((query) => query.split("\n")[0])).toEqual([
      "CREATE TABLE notification_new (",
      "INSERT INTO notification_new",
      "DROP TABLE notification",
      "ALTER TABLE notification_new RENAME TO notification",
      "CREATE INDEX notification_pair_idx ON notification(user_id, actor_id, created_at)",
    ]);
    for (const statement of statements) {
      await env.DB.prepare(renameRebuild(statement)).run();
    }

    expect(await digest()).toEqual(rowsBefore);
    expect(await countRows(SCRATCH)).toBe(22);
    expect(await shape()).toEqual(shapeBefore);

    // The only change is the kind list.
    const normalise = (sql: string) =>
      squash(sql)
        .replace(/CREATE TABLE "?scratch_ntf(_new)?"?/, "CREATE TABLE T")
        .replace(/ \(/, " (");
    expect(normalise(await sqlOf("table", SCRATCH))).toBe(
      normalise(sqlBefore).replace(
        "'send_pending'",
        "'send_pending', 'skill_withdrawn'",
      ),
    );

    // The rebuilt copy takes the new kind, still refuses another one and a repeated pair.
    const add = (id: string, kind: string, ref: string) =>
      env.DB.prepare(
        `INSERT INTO ${SCRATCH} (id, kind, ref_id, user_id, state, created_at) VALUES (?1, ?2, ?3, ?4, 'pending', 1)`,
      )
        .bind(id, kind, ref, owner.id)
        .run();
    await expect(
      add("ntf_new_1", "skill_withdrawn", "ref-1"),
    ).resolves.toBeDefined();
    await expect(
      add("ntf_new_2", "skill_withdrawn", "ref-1"),
    ).rejects.toThrow();
    await expect(
      add("ntf_new_3", "skill_installed", "ref-9"),
    ).rejects.toThrow();
    await expect(
      add("ntf_scratch_1", "skill_withdrawn", "ref-9"),
    ).rejects.toThrow();
  });
});
