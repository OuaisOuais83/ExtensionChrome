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
import { afterAll, describe, expect, it } from "vitest";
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
import { CAP_NUMBER, LIMITS } from "../src/core/policy/limits.ts";
import {
  type BriefOptions,
  commitSend,
  DEFAULT_BRIEF_OPTIONS,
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
import {
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  pendingRows,
  readerPair,
  seededBrief,
} from "./helpers/phase4.ts";
import { plainAccount } from "./helpers/phase6.ts";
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

  it("the built server maps send_message and send_brief_version to after-read and send_to_list to always", () => {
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
    expect(policies.get("send_brief_version")).toBe("after-read");
    expect(policies.get("send_to_list")).toBe("always");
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

// ---------------------------------------------------------------------------------------------
// Migration 0017 (plan 10-02, decisions G9, G13, G16, G18, G20, G28): send_list and
// send_list_member, the option columns of message, and the rebuild of pending_send (canon_v 4, a
// list target, the supersedes link, read-once and template). The tests read the live schema from
// sqlite_master / pragma and prove the rebuild on a populated scratch copy.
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
// are dropped, so a statement is recognised by its first words and never by a mention.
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

// A statement that creates, drops, renames, fills or alters the pending_send table or one of its
// indexes (their names start with pending_send): decided on the leading tokens only, so a comment
// or a column that mentions the table never selects a statement (I1).
const PENDING_SEND_STATEMENT =
  /^(CREATE (UNIQUE )?(TABLE|INDEX)|DROP TABLE|ALTER TABLE|INSERT INTO) pending_send/;

const squash = (sql: string): string => sql.replace(/\s+/g, " ").trim();

const sqlOf = async (type: "table" | "index", name: string): Promise<string> =>
  (
    await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = ?1 AND name = ?2",
    )
      .bind(type, name)
      .first<{ sql: string }>()
  )?.sql ?? "";

interface ColumnShape {
  type: string;
  notnull: number;
  dflt: string | null;
}

async function columnsOf(table: string): Promise<Map<string, ColumnShape>> {
  const rows = (
    await env.DB.prepare(
      `SELECT name, type, "notnull" AS not_null, dflt_value AS dflt FROM pragma_table_info('${table}')`,
    ).all<{
      name: string;
      type: string;
      not_null: number;
      dflt: string | null;
    }>()
  ).results;
  return new Map(
    rows.map((row) => [
      row.name,
      { type: row.type, notnull: row.not_null, dflt: row.dflt },
    ]),
  );
}

const LS_ID = (n: number) => `ls_${String(n).padStart(22, "a")}`;
const MSG_ID = (n: number) => `msg_${String(n).padStart(22, "c")}`;
const HEX32 = (n: number) =>
  String(n)
    .padStart(32, "0")
    .replace(/[^0-9]/g, "0");

describe("migration 0017_brief_comfort: numbering", () => {
  it("is the seventeenth and highest migration, after 0016_skills", () => {
    const names = migrationFiles().map((entry) => entry.name);
    expect(names.at(-1)).toMatch(/^0017_brief_comfort/);
    expect(names.at(-2)).toMatch(/^0016_skills/);
    expect(names).toHaveLength(17);
  });
});

describe("migration 0017_brief_comfort: send_list and send_list_member", () => {
  it("creates both tables STRICT with the columns of G13, from pragma_table_info", async () => {
    const list = await columnsOf("send_list");
    expect([...list.keys()]).toEqual([
      "id",
      "owner_id",
      "name",
      "name_key",
      "created_at",
      "updated_at",
    ]);
    for (const name of [
      "owner_id",
      "name",
      "name_key",
      "created_at",
      "updated_at",
    ]) {
      expect(list.get(name)?.notnull, name).toBe(1);
    }
    expect(list.get("name")?.type).toBe("TEXT");
    const member = await columnsOf("send_list_member");
    expect([...member.keys()]).toEqual(["list_id", "contact_id", "added_at"]);
    for (const name of ["list_id", "contact_id", "added_at"]) {
      expect(member.get(name)?.notnull, name).toBe(1);
    }
    for (const table of ["send_list", "send_list_member"]) {
      const row = await env.DB.prepare(
        "SELECT strict FROM pragma_table_list WHERE name = ?1",
      )
        .bind(table)
        .first<{ strict: number }>();
      expect(row?.strict, table).toBe(1);
    }
  });

  it("refuses a malformed id, an empty or over-long name, and a twin name key of one owner", async () => {
    const owner = await plainAccount("ls-own", "Odile Liste");
    const other = await plainAccount("ls-oth", "Odon Liste");
    const insert = (id: string, ownerId: string, name: string, key: string) =>
      env.DB.prepare(
        `INSERT INTO send_list (id, owner_id, name, name_key, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 1, 1)`,
      )
        .bind(id, ownerId, name, key)
        .run();
    await expect(
      insert(LS_ID(1), owner.id, "Equipe", "equipe"),
    ).resolves.toBeDefined();
    await expect(
      insert(LS_ID(2), owner.id, "EQUIPE", "equipe"),
    ).rejects.toThrow();
    await expect(
      insert(LS_ID(3), other.id, "Equipe", "equipe"),
    ).resolves.toBeDefined();
    await expect(
      insert(`lx_${"a".repeat(22)}`, owner.id, "A", "a"),
    ).rejects.toThrow();
    await expect(
      insert(`ls_${"a".repeat(21)}`, owner.id, "B", "b"),
    ).rejects.toThrow();
    await expect(insert(LS_ID(4), owner.id, "", "c")).rejects.toThrow();
    await expect(
      insert(LS_ID(5), owner.id, "n".repeat(61), "d"),
    ).rejects.toThrow();
    await expect(
      insert(LS_ID(6), owner.id, "n".repeat(60), "e"),
    ).resolves.toBeDefined();
    await expect(insert(LS_ID(7), owner.id, "F", "")).rejects.toThrow();
  });

  it("cascades a membership with its contact row and with its list, and a list with its owner", async () => {
    const owner = await plainAccount("ls-cas", "Cora Cascade");
    const first = await plainAccount("ls-cas-1", "Dan Cascade");
    const second = await plainAccount("ls-cas-2", "Eva Cascade");
    const one = await insertContactPair(owner.id, first.id);
    const two = await insertContactPair(owner.id, second.id);
    await env.DB.prepare(
      `INSERT INTO send_list (id, owner_id, name, name_key, created_at, updated_at)
       VALUES (?1, ?2, 'Cascade', 'cascade', 1, 1)`,
    )
      .bind(LS_ID(11), owner.id)
      .run();
    const add = (contactId: string) =>
      env.DB.prepare(
        "INSERT INTO send_list_member (list_id, contact_id, added_at) VALUES (?1, ?2, 1)",
      )
        .bind(LS_ID(11), contactId)
        .run();
    await add(one.aToB);
    await add(two.aToB);
    await expect(add(one.aToB)).rejects.toThrow();
    // A contact id that exists nowhere is refused (the foreign key to contact(id)).
    await expect(add(`ct_${"z".repeat(22)}`)).rejects.toThrow();
    const keys = (
      await env.DB.prepare(
        `SELECT "table" AS target, "from" AS col, on_delete FROM pragma_foreign_key_list('send_list_member') ORDER BY col`,
      ).all<{ target: string; col: string; on_delete: string }>()
    ).results;
    expect(keys).toEqual([
      { target: "contact", col: "contact_id", on_delete: "CASCADE" },
      { target: "send_list", col: "list_id", on_delete: "CASCADE" },
    ]);
    expect(
      await countRows("send_list_member", "list_id = ?1", [LS_ID(11)]),
    ).toBe(2);
    await env.DB.prepare("DELETE FROM contact WHERE id = ?1")
      .bind(one.aToB)
      .run();
    expect(
      await countRows("send_list_member", "list_id = ?1", [LS_ID(11)]),
    ).toBe(1);
    await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?1')
      .bind(owner.id)
      .run();
    expect(await countRows("send_list", "id = ?1", [LS_ID(11)])).toBe(0);
    expect(
      await countRows("send_list_member", "list_id = ?1", [LS_ID(11)]),
    ).toBe(0);
  });
});

describe("migration 0017_brief_comfort: the option columns of message", () => {
  it("adds the ten columns with the types, nullability and defaults of G9, G18 and G20", async () => {
    const columns = await columnsOf("message");
    const expected: Record<string, ColumnShape> = {
      version_of: { type: "TEXT", notnull: 0, dflt: null },
      version_no: { type: "INTEGER", notnull: 0, dflt: null },
      superseded_at: { type: "INTEGER", notnull: 0, dflt: null },
      list_send_id: { type: "TEXT", notnull: 0, dflt: null },
      progress_shared_at: { type: "INTEGER", notnull: 0, dflt: null },
      progress_updated_at: { type: "INTEGER", notnull: 0, dflt: null },
      template: { type: "TEXT", notnull: 0, dflt: null },
      read_once: { type: "INTEGER", notnull: 1, dflt: "0" },
      action_count: { type: "INTEGER", notnull: 1, dflt: "0" },
      actions_done: { type: "INTEGER", notnull: 1, dflt: "0" },
    };
    for (const [name, shape] of Object.entries(expected)) {
      expect(columns.get(name), name).toEqual(shape);
    }
  });

  it("creates the partial version index, from sqlite_master", async () => {
    const sql = squash(await sqlOf("index", "message_version_idx"));
    expect(sql).toContain("ON message(version_of)");
    expect(sql).toContain("WHERE version_of IS NOT NULL");
  });

  it("keeps a message written without the options at their defaults and refuses a value outside the CHECKs", async () => {
    const sender = await plainAccount("mo-s", "Sacha Option");
    const recipient = await plainAccount("mo-r", "Rémi Option");
    let counter = 0;
    const insert = (extra: Record<string, string | number | null> = {}) => {
      counter += 1;
      const names = Object.keys(extra);
      return env.DB.prepare(
        `INSERT INTO message (id, sender_id, recipient_id, idem_key, state, content_sha256, size_chars, size_bytes, canon_v, created_at, expires_at${names
          .map((name) => `, ${name}`)
          .join("")})
         VALUES (?1, ?2, ?3, ?4, 'delivered', ?5, 10, 10, 1, 1, 2${names
           .map((_, index) => `, ?${index + 6}`)
           .join("")})`,
      )
        .bind(
          MSG_ID(counter),
          sender.id,
          recipient.id,
          `opt-${counter}`,
          "a".repeat(64),
          ...Object.values(extra),
        )
        .run();
    };
    await insert();
    expect(
      await env.DB.prepare(
        "SELECT read_once, action_count, actions_done, template, version_of, version_no FROM message WHERE id = ?1",
      )
        .bind(MSG_ID(1))
        .first(),
    ).toEqual({
      read_once: 0,
      action_count: 0,
      actions_done: 0,
      template: null,
      version_of: null,
      version_no: null,
    });
    await expect(insert({ read_once: 1 })).resolves.toBeDefined();
    await expect(insert({ read_once: 2 })).rejects.toThrow();
    await expect(insert({ read_once: -1 })).rejects.toThrow();
    await expect(insert({ template: "passation" })).resolves.toBeDefined();
    await expect(insert({ template: "freelance" })).resolves.toBeDefined();
    await expect(insert({ template: "integration" })).resolves.toBeDefined();
    await expect(insert({ template: "autre" })).rejects.toThrow();
    await expect(insert({ action_count: 10 })).resolves.toBeDefined();
    await expect(insert({ action_count: 11 })).rejects.toThrow();
    await expect(insert({ action_count: -1 })).rejects.toThrow();
    await expect(insert({ actions_done: 1023 })).resolves.toBeDefined();
    await expect(insert({ actions_done: -1 })).rejects.toThrow();
    await expect(
      insert({ version_no: 2, version_of: MSG_ID(1) }),
    ).resolves.toBeDefined();
    await expect(
      insert({ version_no: 1, version_of: MSG_ID(1) }),
    ).rejects.toThrow();
    await expect(insert({ version_no: 0 })).rejects.toThrow();
    await expect(insert({ version_of: "msg_short" })).rejects.toThrow();
    await expect(
      insert({ list_send_id: "f".repeat(32) }),
    ).resolves.toBeDefined();
    await expect(insert({ list_send_id: "F".repeat(32) })).rejects.toThrow();
    await expect(insert({ list_send_id: "g".repeat(32) })).rejects.toThrow();
    await expect(insert({ list_send_id: "f".repeat(31) })).rejects.toThrow();
    await expect(
      insert({
        superseded_at: 5,
        progress_shared_at: 6,
        progress_updated_at: 7,
      }),
    ).resolves.toBeDefined();
  });
});

describe("migration 0017_brief_comfort: the rebuilt pending_send", () => {
  it("keeps the 0014 substrings, the 0016 clause widened to 4, and the new columns", async () => {
    const sql = squash(await sqlOf("table", "pending_send"));
    expect(
      sql.includes(
        'recipient_id TEXT REFERENCES "user"("id") ON DELETE CASCADE',
      ),
    ).toBe(true);
    expect(sql.includes("recipient_id TEXT NOT NULL")).toBe(false);
    expect(sql.includes("recipient_contact_id TEXT,")).toBe(true);
    expect(sql.includes("invitee_hmac TEXT CHECK (")).toBe(true);
    expect(
      sql.includes(
        "canon_v INTEGER CHECK (canon_v IS NULL OR canon_v IN (1, 2, 3, 4))",
      ),
    ).toBe(true);
    expect(sql.includes("canon_v IN (1, 2, 3))")).toBe(false);
    expect(sql.endsWith("STRICT")).toBe(true);
    const columns = await columnsOf("pending_send");
    expect(columns.get("list_id")).toEqual({
      type: "TEXT",
      notnull: 0,
      dflt: null,
    });
    expect(columns.get("supersedes_id")).toEqual({
      type: "TEXT",
      notnull: 0,
      dflt: null,
    });
    expect(columns.get("template")).toEqual({
      type: "TEXT",
      notnull: 0,
      dflt: null,
    });
    expect(columns.get("read_once")).toEqual({
      type: "INTEGER",
      notnull: 1,
      dflt: "0",
    });
    expect(columns.get("reply_to_id")).toEqual({
      type: "TEXT",
      notnull: 0,
      dflt: null,
    });
    expect(columns.get("canon_v")).toEqual({
      type: "INTEGER",
      notnull: 0,
      dflt: null,
    });
    expect(columns.get("recipient_id")?.notnull).toBe(0);
    expect(columns.get("recipient_contact_id")?.notnull).toBe(0);
    expect(columns.get("invitee_hmac")?.notnull).toBe(0);
    // Plan 10-09 (W4): the counts of a confirmed list send, nullable, never negative.
    for (const name of ["sent_count", "not_sent_count"]) {
      expect(columns.get(name), name).toEqual({
        type: "INTEGER",
        notnull: 0,
        dflt: null,
      });
      expect(
        sql.includes(`${name} INTEGER CHECK (${name} IS NULL OR ${name} >= 0)`),
      ).toBe(true);
    }
  });

  it("has the four indexes under their names and the foreign keys of 0014", async () => {
    const indexes = (
      await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'pending_send' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      ).all<{ name: string }>()
    ).results.map((row) => row.name);
    expect(indexes).toEqual([
      "pending_send_dedupe",
      "pending_send_invite_dedupe",
      "pending_send_list_dedupe",
      "pending_send_user",
    ]);
    expect(squash(await sqlOf("index", "pending_send_dedupe"))).toContain(
      "pending_send(user_id, recipient_id, content_sha256) WHERE status = 'pending'",
    );
    expect(squash(await sqlOf("index", "pending_send_user"))).toContain(
      "pending_send(user_id, status, created_at)",
    );
    expect(
      squash(await sqlOf("index", "pending_send_invite_dedupe")),
    ).toContain(
      "(user_id, invitee_hmac, content_sha256) WHERE status = 'pending' AND invitee_hmac IS NOT NULL",
    );
    expect(squash(await sqlOf("index", "pending_send_list_dedupe"))).toContain(
      "UNIQUE INDEX pending_send_list_dedupe ON pending_send(user_id, list_id, content_sha256) WHERE status = 'pending' AND list_id IS NOT NULL",
    );
    const keys = (
      await env.DB.prepare(
        `SELECT "table" AS target, "from" AS col, on_delete FROM pragma_foreign_key_list('pending_send') ORDER BY col`,
      ).all<{ target: string; col: string; on_delete: string }>()
    ).results;
    expect(keys).toEqual([
      { target: "user", col: "recipient_id", on_delete: "CASCADE" },
      { target: "user", col: "user_id", on_delete: "CASCADE" },
    ]);
  });

  it("has no table that declares a foreign key to it", async () => {
    const tables = (
      await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
      ).all<{ name: string }>()
    ).results;
    const inbound: string[] = [];
    for (const { name } of tables) {
      const keys = (
        await env.DB.prepare(
          `SELECT "table" AS target FROM pragma_foreign_key_list('${name}')`,
        ).all<{ target: string }>()
      ).results;
      if (keys.some((key) => key.target === "pending_send")) {
        inbound.push(name);
      }
    }
    expect(inbound).toEqual([]);
  });

  it("refuses a row with two targets or none, canon_v 5, and a value outside the option CHECKs", async () => {
    const owner = await plainAccount("ps-own", "Pia Attente");
    const target = await plainAccount("ps-tgt", "Théo Attente");
    let counter = 0;
    const insert = (extra: Record<string, string | number | null>) => {
      counter += 1;
      const base: Record<string, string | number | null> = {
        id: HEX32(counter + 100),
        user_id: owner.id,
        content_sha256: String(counter).repeat(64).slice(0, 64),
        size_chars: 10,
        created_at: 1,
        expires_at: 2,
        status: "pending",
        ...extra,
      };
      const names = Object.keys(base);
      return env.DB.prepare(
        `INSERT INTO pending_send (${names.join(", ")}) VALUES (${names
          .map((_, index) => `?${index + 1}`)
          .join(", ")})`,
      )
        .bind(...Object.values(base))
        .run();
    };
    const recipient = {
      recipient_id: target.id,
      recipient_contact_id: "ct_one",
    };
    const invitee = { invitee_hmac: "9".repeat(64) };
    const list = (n: number) => ({ list_id: LS_ID(n) });
    await expect(insert(recipient)).resolves.toBeDefined();
    await expect(insert(invitee)).resolves.toBeDefined();
    await expect(insert(list(1))).resolves.toBeDefined();
    // Two targets, or none.
    await expect(insert({ ...recipient, ...list(2) })).rejects.toThrow();
    await expect(insert({ ...invitee, ...list(2) })).rejects.toThrow();
    await expect(insert({ ...recipient, ...invitee })).rejects.toThrow();
    await expect(insert({})).rejects.toThrow();
    // The contact id travels with the recipient (kept from 0014).
    await expect(insert({ recipient_id: target.id })).rejects.toThrow();
    // canon_v: 1 to 4 and NULL accepted, 0, 5 and -1 refused.
    for (const canon of [1, 2, 3, 4]) {
      await expect(
        insert({ ...list(10 + canon), canon_v: canon }),
      ).resolves.toBeDefined();
    }
    for (const canon of [0, 5, -1]) {
      await expect(insert({ ...list(20), canon_v: canon })).rejects.toThrow();
    }
    // The option columns.
    await expect(insert({ ...list(30), read_once: 1 })).resolves.toBeDefined();
    await expect(insert({ ...list(31), read_once: 2 })).rejects.toThrow();
    await expect(
      insert({ ...list(32), template: "passation" }),
    ).resolves.toBeDefined();
    await expect(insert({ ...list(33), template: "autre" })).rejects.toThrow();
    await expect(
      insert({ ...recipient, supersedes_id: MSG_ID(9) }),
    ).resolves.toBeDefined();
    await expect(
      insert({ ...list(34), supersedes_id: "msg_short" }),
    ).rejects.toThrow();
    await expect(insert({ list_id: "ls_short" })).rejects.toThrow();
    await expect(insert({ list_id: `lx_${"a".repeat(22)}` })).rejects.toThrow();
    const stored = await env.DB.prepare(
      "SELECT read_once, template, supersedes_id FROM pending_send WHERE list_id = ?1",
    )
      .bind(LS_ID(1))
      .first();
    expect(stored).toEqual({
      read_once: 0,
      template: null,
      supersedes_id: null,
    });
  });

  it("dedupes one open request per user, list and text, and lets a decided one coexist", async () => {
    const owner = await plainAccount("ps-dd", "Dora Dedupe");
    const insert = (id: string, listId: string, sha: string, status: string) =>
      env.DB.prepare(
        `INSERT INTO pending_send (id, user_id, list_id, content_sha256, size_chars, created_at, expires_at, status)
         VALUES (?1, ?2, ?3, ?4, 10, 1, 2, ?5)`,
      )
        .bind(id, owner.id, listId, sha, status)
        .run();
    await insert(HEX32(201), LS_ID(41), "a".repeat(64), "pending");
    await expect(
      insert(HEX32(202), LS_ID(41), "a".repeat(64), "pending"),
    ).rejects.toThrow();
    await expect(
      insert(HEX32(203), LS_ID(42), "a".repeat(64), "pending"),
    ).resolves.toBeDefined();
    await expect(
      insert(HEX32(204), LS_ID(41), "b".repeat(64), "pending"),
    ).resolves.toBeDefined();
    await expect(
      insert(HEX32(205), LS_ID(41), "a".repeat(64), "confirmed"),
    ).resolves.toBeDefined();
  });
});

describe("migration 0017_brief_comfort: the pending_send rebuild preserves a populated table", () => {
  const SCRATCH = "scratch_ps";
  const scratch = (sql: string) => sql.replaceAll("pending_send", SCRATCH);
  const COLUMNS = [
    "id",
    "user_id",
    "recipient_id",
    "recipient_contact_id",
    "content_sha256",
    "size_chars",
    "idem_key",
    "ciphertext",
    "wrap_ref",
    "wrap",
    "created_at",
    "expires_at",
    "status",
    "decided_at",
    "message_id",
    "source_sender_id",
    "invitee_hmac",
    "reply_to_id",
    "canon_v",
  ];

  afterAll(async () => {
    await env.DB.prepare(`DROP TABLE IF EXISTS ${SCRATCH}`).run();
    await env.DB.prepare(`DROP TABLE IF EXISTS ${SCRATCH}_v2`).run();
  });

  const digest = async (): Promise<string[]> =>
    (
      await env.DB.prepare(
        `SELECT ${COLUMNS.map((column) => `quote(${column})`).join(" || '|' || ")} AS line FROM ${SCRATCH} ORDER BY id`,
      ).all<{ line: string }>()
    ).results.map((row) => row.line);

  const indexNames = async (): Promise<string[]> =>
    (
      await env.DB.prepare(
        `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = '${SCRATCH}' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
      ).all<{ name: string }>()
    ).results.map((row) => row.name);

  it("selects the pending_send statements of 0017 on their leading tokens, in file order", () => {
    const statements = statementsOf("0017_brief_comfort").filter((query) =>
      PENDING_SEND_STATEMENT.test(query),
    );
    expect(statements.map((query) => query.split("\n")[0])).toEqual([
      "CREATE TABLE pending_send_v2 (",
      "INSERT INTO pending_send_v2",
      "DROP TABLE pending_send",
      "ALTER TABLE pending_send_v2 RENAME TO pending_send",
      "CREATE UNIQUE INDEX pending_send_dedupe",
      "CREATE INDEX pending_send_user ON pending_send(user_id, status, created_at)",
      "CREATE UNIQUE INDEX pending_send_invite_dedupe",
      "CREATE UNIQUE INDEX pending_send_list_dedupe",
    ]);
  });

  it("keeps every row byte for byte, its foreign keys and its indexes, and takes the new columns", async () => {
    const owner = await plainAccount("scr-own", "Marc Scratch");
    const target = await plainAccount("scr-tgt", "Nina Scratch");
    // The as-built table of 0016, from the 0007 table, the 0014 rebuild and the two ALTERs.
    for (const query of statementsOf("0007_read_guards")) {
      if (PENDING_SEND_STATEMENT.test(query)) {
        await env.DB.prepare(scratch(query)).run();
      }
    }
    for (const query of statementsOf("0014_pending_send_invitee")) {
      await env.DB.prepare(scratch(query)).run();
    }
    for (const prefix of ["0015_reply_thread", "0016_skills"]) {
      for (const query of statementsOf(prefix).filter((entry) =>
        PENDING_SEND_STATEMENT.test(entry),
      )) {
        await env.DB.prepare(scratch(query)).run();
      }
    }
    const insert = env.DB.prepare(
      `INSERT INTO ${SCRATCH} (${COLUMNS.join(", ")})
       VALUES (?1, ?2, ?3, ?4, ?5, 321, ?6, ?7, ?8, ?9, 1700000000000, 1700001800000, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
    );
    const blob = (...bytes: number[]) => new Uint8Array(bytes).buffer;
    await env.DB.batch([
      // A brief: no reply link, no canon_v (written before 0015).
      insert.bind(
        HEX32(301),
        owner.id,
        target.id,
        "ct_one",
        "b".repeat(64),
        "key-one",
        blob(1, 2, 3, 4),
        "kms-1",
        blob(9, 8, 7),
        "pending",
        null,
        null,
        owner.id,
        null,
        null,
        null,
      ),
      // A reply (0015, canon_v 2).
      insert.bind(
        HEX32(302),
        owner.id,
        target.id,
        "ct_one",
        "c".repeat(64),
        null,
        blob(5, 6),
        "kms-1",
        blob(4, 4),
        "pending",
        null,
        null,
        owner.id,
        null,
        MSG_ID(3),
        2,
      ),
      // A skill (0016, canon_v 3), decided.
      insert.bind(
        HEX32(303),
        owner.id,
        target.id,
        "ct_one",
        "d".repeat(64),
        "key-skill",
        null,
        null,
        null,
        "confirmed",
        1700000100000,
        MSG_ID(4),
        null,
        null,
        null,
        3,
      ),
      // Invitations, open and confirmed.
      insert.bind(
        HEX32(304),
        owner.id,
        null,
        null,
        "e".repeat(64),
        null,
        blob(7),
        "kms-2",
        blob(1),
        "pending",
        null,
        null,
        owner.id,
        "8".repeat(64),
        null,
        null,
      ),
      insert.bind(
        HEX32(305),
        owner.id,
        null,
        null,
        "f".repeat(64),
        "key-inv",
        null,
        null,
        null,
        "confirmed",
        1700000200000,
        MSG_ID(5),
        null,
        "7".repeat(64),
        null,
        1,
      ),
      // A refused and an expired contact request.
      insert.bind(
        HEX32(306),
        owner.id,
        target.id,
        "ct_two",
        "1".repeat(64),
        null,
        null,
        null,
        null,
        "refused",
        1700000300000,
        null,
        null,
        null,
        null,
        null,
      ),
      insert.bind(
        HEX32(307),
        owner.id,
        target.id,
        "ct_two",
        "2".repeat(64),
        null,
        null,
        null,
        null,
        "expired",
        1700000400000,
        null,
        null,
        null,
        null,
        null,
      ),
    ]);
    const before = await digest();
    expect(before).toHaveLength(7);
    expect(await indexNames()).toEqual([
      `${SCRATCH}_dedupe`,
      `${SCRATCH}_invite_dedupe`,
      `${SCRATCH}_user`,
    ]);

    // The pending_send statements of 0017, in file order, on the scratch table.
    const statements = statementsOf("0017_brief_comfort").filter((query) =>
      PENDING_SEND_STATEMENT.test(query),
    );
    expect(statements.length).toBeGreaterThanOrEqual(8);
    for (const statement of statements) {
      await env.DB.prepare(scratch(statement)).run();
    }

    expect(await digest()).toEqual(before);
    expect(await countRows(SCRATCH)).toBe(7);
    expect(await indexNames()).toEqual([
      `${SCRATCH}_dedupe`,
      `${SCRATCH}_invite_dedupe`,
      `${SCRATCH}_list_dedupe`,
      `${SCRATCH}_user`,
    ]);
    const keys = (
      await env.DB.prepare(
        `SELECT "table" AS target, "from" AS col, on_delete FROM pragma_foreign_key_list('${SCRATCH}') ORDER BY col`,
      ).all<{ target: string; col: string; on_delete: string }>()
    ).results;
    expect(keys).toEqual([
      { target: "user", col: "recipient_id", on_delete: "CASCADE" },
      { target: "user", col: "user_id", on_delete: "CASCADE" },
    ]);
    const strict = await env.DB.prepare(
      "SELECT strict FROM pragma_table_list WHERE name = ?1",
    )
      .bind(SCRATCH)
      .first<{ strict: number }>();
    expect(strict?.strict).toBe(1);
    // The new columns hold their defaults on every copied row.
    expect(
      await env.DB.prepare(
        `SELECT count(*) AS n FROM ${SCRATCH} WHERE read_once = 0 AND template IS NULL AND list_id IS NULL AND supersedes_id IS NULL`,
      ).first<{ n: number }>(),
    ).toEqual({ n: 7 });
    // The rebuilt copy takes canon_v 4 and a list target, and refuses canon_v 5 and a double target.
    await expect(
      env.DB.prepare(
        `INSERT INTO ${SCRATCH} (id, user_id, list_id, content_sha256, size_chars, created_at, expires_at, status, canon_v)
         VALUES (?1, ?2, ?3, ?4, 1, 1, 2, 'pending', 4)`,
      )
        .bind(HEX32(311), owner.id, LS_ID(51), "3".repeat(64))
        .run(),
    ).resolves.toBeDefined();
    await expect(
      env.DB.prepare(
        `INSERT INTO ${SCRATCH} (id, user_id, list_id, invitee_hmac, content_sha256, size_chars, created_at, expires_at, status, canon_v)
         VALUES (?1, ?2, ?3, ?4, ?5, 1, 1, 2, 'pending', 4)`,
      )
        .bind(HEX32(313), owner.id, LS_ID(52), "6".repeat(64), "4".repeat(64))
        .run(),
    ).rejects.toThrow();
    await expect(
      env.DB.prepare(
        `INSERT INTO ${SCRATCH} (id, user_id, list_id, content_sha256, size_chars, created_at, expires_at, status, canon_v)
         VALUES (?1, ?2, ?3, ?4, 1, 1, 2, 'pending', 5)`,
      )
        .bind(HEX32(314), owner.id, LS_ID(53), "5".repeat(64))
        .run(),
    ).rejects.toThrow();
  });
});

describe("the caps of lists and versions (plan 10-02, decisions G13 and G30)", () => {
  it("adds listsPerUser, listMembers and versionsPerChain and leaves the send caps alone", () => {
    expect(LIMITS.listsPerUser).toBe(20);
    expect(LIMITS.listMembers).toBe(10);
    expect(LIMITS.versionsPerChain).toBe(20);
    expect(LIMITS.sendsPerHour).toBe(10);
    expect(LIMITS.sendsPerDay).toBe(30);
    expect(LIMITS.sendsPerRecipientPerDay).toBe(10);
  });

  it("sizes a full list so that it can be confirmed in one day", () => {
    expect(LIMITS.listMembers).toBe(LIMITS.distinctRecipientsPerDay);
  });

  it("states no send code for the new caps", () => {
    expect(Object.keys(CAP_NUMBER).sort()).toEqual([
      "limite_destinataire",
      "limite_destinataires_jour",
      "limite_en_attente_destinataire",
      "limite_envois_heure",
      "limite_envois_jour",
    ]);
  });
});

describe("the options of a brief through the send core (plan 10-03, decisions G1 and G19)", () => {
  it("exports the defaults and carries them on a prepared send, a reply and a skill alike", async () => {
    const options: BriefOptions = DEFAULT_BRIEF_OPTIONS;
    expect(options).toEqual({ readOnce: false, template: null });
    const { a, b } = await readerPair("p10-opt-seam");
    const prepared = await prepareResolved(
      { db: env.DB, ring: await ringOf(), senderId: a.id },
      await candidateOf(a, b),
      { kind: "skill", skill: { text: "---\nname: x\n---\nCorps\n" } },
      undefined,
      null,
    );
    if (!prepared.ok) {
      throw new Error("refused");
    }
    expect(prepared.prepared.options).toEqual(DEFAULT_BRIEF_OPTIONS);
  });
});
