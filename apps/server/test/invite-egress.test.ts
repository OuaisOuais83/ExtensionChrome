// Taint first (plan 06-09, UI-SPEC D75, research Pitfall 1): a send to an address that is no
// contact, asked after a read of third-party content, writes no invitation and gives the model no
// link and no code. It is held for the human like any phase-4 send (invitation variant, the typed
// address only inside the Vault-sealed payload). Plus the 0014 rebuild of pending_send, proven on
// a populated scratch copy of the as-built table. Large strings are compared as booleans.
import { env } from "cloudflare:workers";
import {
  briefDigest,
  canonicalBriefMarkdown,
  validateBrief,
} from "@relay/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addressHmac, inviteKeys } from "../src/core/invite/crypto.ts";
import { holdSend, openPending } from "../src/core/policy/egress.ts";
import { invitationExistsWithheldText } from "../src/read/invite-text.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { pendingRows } from "./helpers/phase4.ts";
import {
  acceptInvitation,
  ageAccount,
  hintOf,
  inviteByTool,
  plainAccount,
  proveMailbox,
  scanAllTables,
  senderCounters,
  taintAccount,
} from "./helpers/phase6.ts";
import { freshEmail } from "./helpers/signin.ts";

const SITE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const LINK = /\/i\/[0-9a-f]{40}/;
const CODE =
  /\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/;

// Every text and structured content a tainted call returned, to prove the gate-9 rule at the end.
const seen: { text: string; structured: string }[] = [];

async function send(
  account: ClaudeAccount,
  address: string,
  canary: string,
): ReturnType<typeof callTool> {
  const call = await callTool(account.token, "send_message", {
    to: "Destinataire",
    to_email: address,
    ...sampleBrief(canary),
  });
  seen.push({ text: call.text, structured: JSON.stringify(call.structured) });
  return call;
}

async function untaint(userId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM read_taint WHERE user_id = ?1")
    .bind(userId)
    .run();
}

describe("a tainted session asks for an invitation", {
  timeout: 60_000,
}, () => {
  let alice: ClaudeAccount;

  beforeAll(async () => {
    alice = await accountWithClaude("egr-a", "Alice Gardée");
    await ageAccount(alice.id);
    await taintAccount(alice.id);
  });

  it("holds the send: five lines, status pending, no invitation, the address only sealed", async () => {
    const address = freshEmail("held-target");
    const before = await senderCounters(alice.id);
    const call = await send(alice, address, "CANARY-06-EGR-1");
    expect(call.isError).toBe(false);
    expect(call.structured?.status).toBe("pending");

    const lines = (call.blocks[0] ?? "").split("\n");
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe(
      "ENVOI NON EFFECTUÉ : en attente de confirmation par l'utilisateur.",
    );
    expect(lines[1]?.startsWith("Raison : un message reçu a été lu")).toBe(
      true,
    );
    expect(lines[2]).toBe(
      `Destinataire : adresse ${hintOf(address)}, qui n'est pas un contact de l'utilisateur ; une invitation contenant le brief sera créée après confirmation. Taille : ${call.structured?.sizeChars} caractères.`,
    );
    expect(
      lines[3]?.startsWith(
        "Pour que l'envoi parte, l'utilisateur doit ouvrir cette page et le confirmer : ",
      ),
    ).toBe(true);
    expect(lines[3]?.includes(`${SITE}/confirmer/`)).toBe(true);
    expect(
      lines[4]?.endsWith(
        "Après confirmation, le lien à transmettre s'affiche sur le site, pas ici.",
      ),
    ).toBe(true);
    expect(
      lines[4]?.startsWith("La demande est valable 30 minutes, jusqu'à "),
    ).toBe(true);

    // One pending row for an invitee, no recipient, no clear address anywhere at rest.
    const rows = await pendingRows(alice.id);
    expect(rows).toHaveLength(1);
    const row = rows[0] as Record<string, unknown>;
    const keys = await inviteKeys(env.INVITATION_SECRET);
    expect(row.recipient_id).toBeNull();
    expect(row.recipient_contact_id).toBeNull();
    expect(row.invitee_hmac).toBe(await addressHmac(keys.piiKey, address));
    expect(row.status).toBe("pending");
    expect(row.ciphertext).not.toBeNull();
    expect(
      await scanAllTables([address, "CANARY-06-EGR-1"]),
      "the address and the brief exist nowhere in clear",
    ).toEqual([]);
    // Positive control: the scan does see a value that is stored in clear.
    expect(
      (await scanAllTables([alice.email])).some(
        (hit) => hit.table === "user" && hit.column === "email",
      ),
    ).toBe(true);

    expect(
      await countRows("brief_invitation", "sender_id = ?1", [alice.id]),
    ).toBe(0);
    const after = await senderCounters(alice.id);
    expect(after.invitations).toBe(before.invitations);
    expect(after.ledger).toBe(before.ledger);
    expect(after.units).toBe(before.units);
    // No link, no code, no typed address, in the text or in the structured content.
    expect(LINK.test(call.text)).toBe(false);
    expect(CODE.test(call.text)).toBe(false);
    expect(call.text.includes(address)).toBe(false);
    expect(JSON.stringify(call.raw).includes(address)).toBe(false);
    expect(call.structured?.invitation).toBeUndefined();
    expect(typeof call.structured?.confirmationUrl).toBe("string");
  });

  it("answers the same call again with the same held request and no second row", async () => {
    const address = freshEmail("held-twice");
    const first = await send(alice, address, "CANARY-06-EGR-2");
    const second = await send(alice, address, "CANARY-06-EGR-2");
    expect(first.isError).toBe(false);
    expect(second.isError).toBe(false);
    expect(second.structured?.confirmationUrl).toBe(
      first.structured?.confirmationUrl,
    );
    expect(
      (second.blocks[0] ?? "").includes("déjà") ||
        (second.blocks[0] ?? "").split("\n").length === 6,
    ).toBe(true);
    const keys = await inviteKeys(env.INVITATION_SECRET);
    const hmac = await addressHmac(keys.piiKey, address);
    expect(await countRows("pending_send", "invitee_hmac = ?1", [hmac])).toBe(
      1,
    );
  });

  it("keeps the phase-4 caps of held sends for held invitations", async () => {
    const capped = await accountWithClaude("egr-cap", "Camille Plafonnée");
    await ageAccount(capped.id);
    await taintAccount(capped.id);
    for (const tag of ["a", "b", "c"]) {
      const held = await send(
        capped,
        freshEmail(`cap-${tag}`),
        `CANARY-CAP-${tag}`,
      );
      expect(held.structured?.status).toBe("pending");
    }
    const refused = await send(capped, freshEmail("cap-d"), "CANARY-CAP-d");
    expect(refused.isError).toBe(true);
    expect(refused.text.includes("limite_attentes")).toBe(true);
    expect(await countRows("pending_send", "user_id = ?1", [capped.id])).toBe(
      3,
    );
  });

  it("gives an existing invitation's link to nobody: the withheld text, nothing written", async () => {
    const sender = await accountWithClaude("egr-exists", "Eve Existante");
    await ageAccount(sender.id);
    const address = freshEmail("exists-target");
    const created = await inviteByTool(sender, address, "CANARY-06-EX-1");
    await taintAccount(sender.id);
    const before = await senderCounters(sender.id);
    const pendings = (await pendingRows(sender.id)).length;

    const other = await send(sender, address, "CANARY-06-EX-2");
    const same = await callTool(sender.token, "send_message", {
      to: "Destinataire",
      to_email: address,
      ...sampleBrief("CANARY-06-EX-1"),
    });
    seen.push({ text: same.text, structured: JSON.stringify(same.structured) });
    const expected = invitationExistsWithheldText(hintOf(address));
    for (const call of [other, same]) {
      expect(call.isError).toBe(false);
      expect(call.blocks[0]).toBe(expected);
      expect(call.text.includes(created.token)).toBe(false);
      expect(LINK.test(call.text)).toBe(false);
      expect(CODE.test(call.text)).toBe(false);
    }
    expect(await senderCounters(sender.id)).toEqual(before);
    expect((await pendingRows(sender.id)).length).toBe(pendings);
  });

  it("keeps the accepted-awaiting text, with no link and no code, for a claimed invitation", async () => {
    const sender = await accountWithClaude("egr-claimed", "Clara Réclamée");
    await ageAccount(sender.id);
    const address = freshEmail("claimed-target");
    const created = await inviteByTool(sender, address, "CANARY-06-CL-1");
    const cookie = await proveMailbox(
      created.token,
      address,
      "Personne Réclamée",
    );
    expect((await acceptInvitation(cookie, created.token)).status).toBe(303);
    await taintAccount(sender.id);
    const before = await senderCounters(sender.id);
    const call = await send(sender, address, "CANARY-06-CL-2");
    expect(call.isError).toBe(false);
    expect(call.structured?.invitation?.outcome).toBe("accepted_awaiting");
    expect(
      call.text.startsWith("Invitation acceptée par la personne invitée le "),
    ).toBe(true);
    expect(LINK.test(call.text)).toBe(false);
    expect(CODE.test(call.text)).toBe(false);
    expect(await senderCounters(sender.id)).toEqual(before);
  });

  it("never lets a link or a code reach a tainted session, on any path", () => {
    expect(seen.length).toBeGreaterThan(4);
    for (const entry of seen) {
      expect(LINK.test(entry.text)).toBe(false);
      expect(LINK.test(entry.structured)).toBe(false);
      expect(CODE.test(entry.text)).toBe(false);
      expect(CODE.test(entry.structured)).toBe(false);
    }
  });

  it("creates nothing for a phase-4 held send to a contact: it is held exactly as before", async () => {
    const friend = await accountWithClaude("egr-friend", "Félix Contact");
    const owner = await accountWithClaude("egr-owner", "Odile Propriétaire");
    await insertContactPair(owner.id, friend.id);
    await taintAccount(owner.id);
    const call = await callTool(owner.token, "send_message", {
      to: "Félix",
      ...sampleBrief("CANARY-06-EGR-C"),
    });
    expect(call.isError).toBe(false);
    expect(call.structured?.status).toBe("pending");
    expect(call.structured?.recipient?.email).toBe(friend.email);
    const rows = await pendingRows(owner.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.recipient_id).toBe(friend.id);
    expect(rows[0]?.invitee_hmac).toBeNull();
    await untaint(owner.id);
  });
});

describe("holdSend and openPending, invitation variant", () => {
  it("seals a versioned envelope under the pending id and opens it back to the exact address", async () => {
    const owner = await plainAccount("egr-hold", "Hugo Hold");
    const ring = await keyringFromEnv(env);
    const keys = await inviteKeys(env.INVITATION_SECRET);
    const address = freshEmail("hold-direct");
    const checked = validateBrief({
      title: "Titre direct",
      objective: "Objectif direct",
      context: "Contexte direct",
      decisions: "Décisions directes",
      constraints: "Contraintes directes",
      openQuestions: "Questions directes",
    });
    if (!checked.ok) {
      throw new Error("brief refused");
    }
    const digest = await briefDigest(canonicalBriefMarkdown(checked.brief));
    const inviteeHmac = await addressHmac(keys.piiKey, address);
    const held = await holdSend(
      env.DB,
      ring,
      {
        senderId: owner.id,
        inviteeHmac,
        address,
        brief: checked.brief,
        digest,
      },
      null,
      Date.now(),
    );
    expect(held.kind).toBe("held");
    if (held.kind !== "held") {
      return;
    }
    const row = (await pendingRows(owner.id))[0] as Record<string, unknown>;
    expect(row.id).toBe(held.pendingId);
    const opened = await openPending(ring, {
      id: String(row.id),
      ciphertext: row.ciphertext,
      wrapRef: row.wrap_ref as string,
      wrap: row.wrap,
      inviteeHmac,
    });
    expect(opened.ok).toBe(true);
    if (opened.ok) {
      expect(opened.address).toBe(address);
      expect(opened.sha256).toBe(digest.sha256);
    }
  });
});

// The 0014 rebuild, proven the way production meets it: the as-built table of 0007, populated with
// phase-4 rows, then the statements of the 0014 file. The scratch table carries another name (every
// « pending_send » of the statements becomes « scratch_ps »), so the live table is left alone.
describe("migration 0014_pending_send_invitee", () => {
  const migrations = (
    env as unknown as {
      TEST_MIGRATIONS: { name: string; queries: string[] }[];
    }
  ).TEST_MIGRATIONS;
  const scratch = (sql: string) => sql.replaceAll("pending_send", "scratch_ps");

  afterAll(async () => {
    await env.DB.prepare("DROP TABLE IF EXISTS scratch_ps").run();
  });
  const queriesOf = (prefix: string) =>
    migrations.find((entry) => entry.name.startsWith(prefix))?.queries ?? [];

  const COLUMNS =
    "id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars, idem_key, ciphertext, wrap_ref, wrap, created_at, expires_at, status, decided_at, message_id, source_sender_id";

  async function digestOfRows(table: string): Promise<string> {
    const result = await env.DB.prepare(
      `SELECT ${COLUMNS.split(", ")
        .map((column) => `quote(${column})`)
        .join(" || '|' || ")} AS line FROM ${table} ORDER BY id`,
    ).all<{ line: string }>();
    return result.results.map((row) => row.line).join("\n");
  }

  it("is the rebuild of the 0007 table: both recipient columns nullable, invitee_hmac, exactly-one check, the invitation dedupe index", async () => {
    const sql = (
      await env.DB.prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pending_send'",
      ).first<{ sql: string }>()
    )?.sql;
    expect(sql?.includes("recipient_id TEXT REFERENCES")).toBe(true);
    expect(sql?.includes("recipient_id TEXT NOT NULL")).toBe(false);
    expect(sql?.includes("recipient_contact_id TEXT,")).toBe(true);
    expect(sql?.includes("invitee_hmac TEXT")).toBe(true);
    const indexes = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'pending_send' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all<{ name: string }>();
    expect(indexes.results.map((row) => row.name)).toEqual([
      "pending_send_dedupe",
      "pending_send_invite_dedupe",
      "pending_send_list_dedupe",
      "pending_send_user",
    ]);
    const dedupe = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE name = 'pending_send_invite_dedupe'",
    ).first<{ sql: string }>();
    expect(
      dedupe?.sql
        .replace(/\s+/g, " ")
        .includes(
          "(user_id, invitee_hmac, content_sha256) WHERE status = 'pending' AND invitee_hmac IS NOT NULL",
        ),
    ).toBe(true);
  });

  it("keeps every row and every index of a populated phase-4 table, and refuses a row with both or neither recipient", async () => {
    const owner = await plainAccount("mig-owner", "Marc Migration");
    const target = await plainAccount("mig-target", "Nina Migration");
    // The as-built table of 0007 (its two indexes included), under the scratch name.
    for (const query of queriesOf("0007_read_guards")) {
      if (/CREATE (UNIQUE )?(TABLE|INDEX) pending_send/.test(query)) {
        await env.DB.prepare(scratch(query)).run();
      }
    }
    const insert = env.DB.prepare(
      `INSERT INTO scratch_ps (${COLUMNS})
       VALUES (?1, ?2, ?3, ?4, ?5, 321, ?6, ?7, ?8, ?9, 1700000000000, 1700001800000, ?10, ?11, ?12, ?13)`,
    );
    await env.DB.batch([
      insert.bind(
        "a".repeat(32),
        owner.id,
        target.id,
        "ct_one",
        "b".repeat(64),
        "key-one",
        new Uint8Array([1, 2, 3, 4]).buffer,
        "kms-1",
        new Uint8Array([9, 8, 7]).buffer,
        "pending",
        null,
        null,
        owner.id,
      ),
      insert.bind(
        "c".repeat(32),
        owner.id,
        target.id,
        "ct_two",
        "d".repeat(64),
        null,
        null,
        null,
        null,
        "confirmed",
        1700000100000,
        `msg_${"e".repeat(22)}`,
        null,
      ),
    ]);
    const before = await digestOfRows("scratch_ps");
    expect(before.split("\n")).toHaveLength(2);

    for (const query of queriesOf("0014_pending_send_invitee")) {
      await env.DB.prepare(scratch(query)).run();
    }

    expect(await digestOfRows("scratch_ps")).toBe(before);
    expect(await countRows("scratch_ps")).toBe(2);
    expect(
      (
        await env.DB.prepare(
          "SELECT invitee_hmac FROM scratch_ps WHERE invitee_hmac IS NOT NULL",
        ).all()
      ).results,
    ).toEqual([]);
    const names = (
      await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'scratch_ps' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      ).all<{ name: string }>()
    ).results.map((row) => row.name);
    expect(names).toEqual([
      "scratch_ps_dedupe",
      "scratch_ps_invite_dedupe",
      "scratch_ps_user",
    ]);
    // The foreign keys of the rebuilt table are the original ones.
    const keys = await env.DB.prepare(
      'SELECT "table" AS target, "from" AS col, on_delete FROM pragma_foreign_key_list(\'scratch_ps\') ORDER BY col',
    ).all<{ target: string; col: string; on_delete: string }>();
    expect(keys.results).toEqual([
      { target: "user", col: "recipient_id", on_delete: "CASCADE" },
      { target: "user", col: "user_id", on_delete: "CASCADE" },
    ]);

    // Exactly one of recipient_id and invitee_hmac (INSERT, not INSERT OR IGNORE: the error shows).
    const row = (
      recipient: string | null,
      contact: string | null,
      hmac: string | null,
    ) =>
      env.DB.prepare(
        `INSERT INTO scratch_ps
           (id, user_id, recipient_id, recipient_contact_id, invitee_hmac, content_sha256,
            size_chars, created_at, expires_at, status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 10, 1, 2, 'pending')`,
      )
        .bind(
          crypto.randomUUID().replaceAll("-", ""),
          owner.id,
          recipient,
          contact,
          hmac,
          "f".repeat(64),
        )
        .run();
    await expect(row(target.id, "ct_x", "1".repeat(64))).rejects.toThrow();
    await expect(row(null, null, null)).rejects.toThrow();
    await expect(row(null, null, "short")).rejects.toThrow();
    await expect(row(target.id, "ct_y", null)).resolves.toBeDefined();
    await expect(row(null, null, "2".repeat(64))).resolves.toBeDefined();
    // The invitation dedupe: one open row per user, invitee and text.
    const twin = () =>
      env.DB.prepare(
        `INSERT INTO scratch_ps
           (id, user_id, invitee_hmac, content_sha256, size_chars, created_at, expires_at, status)
         VALUES (?1, ?2, ?3, ?4, 10, 1, 2, 'pending')`,
      )
        .bind(
          crypto.randomUUID().replaceAll("-", ""),
          owner.id,
          "3".repeat(64),
          "9".repeat(64),
        )
        .run();
    await twin();
    await expect(twin()).rejects.toThrow();
  });
});
