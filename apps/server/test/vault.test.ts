// Key rotation of the Vault (plan 03-09, SEC-01 « enveloppes de clés multiples »): the data key
// of a message is wrapped again under the current master key by a resumable job, without ever
// touching a ciphertext. Rings are built from literal JSON with keys generated here.
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { briefDigest } from "@relay/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { prepareListSend } from "../src/core/list-send.ts";
import { holdSend, openPending } from "../src/core/policy/egress.ts";
import {
  commitSend,
  DEFAULT_BRIEF_OPTIONS,
  prepareSend,
  sendMessage,
} from "../src/core/send-message.ts";
import {
  installSubject,
  openInstalledCopy,
} from "../src/core/skill-install.ts";
import { prepareVersion } from "../src/core/version.ts";
import worker from "../src/index.ts";
import { rewrapPending, runVaultMaintenance } from "../src/vault/rewrap.ts";
import {
  type Keyring,
  type KeyWrap,
  open,
  parseKeyring,
  rewrapKey,
  seal,
} from "../src/vault/vault.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import { insertContactPair, sampleBrief } from "./helpers/phase3.ts";
import { listOf, plainBrief } from "./helpers/phase10.ts";
import { freshEmail } from "./helpers/signin.ts";

function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

const K1 = newKey();
const K2 = newKey();

function ringJson(current: string, keys: Record<string, string>): string {
  return JSON.stringify({ current, keys });
}

function ringOf(current: string, ...kids: string[]): Promise<Keyring> {
  const all: Record<string, string> = { k1: K1, k2: K2 };
  return parseKeyring(
    ringJson(
      current,
      Object.fromEntries(kids.map((kid) => [kid, all[kid] as string])),
    ),
  );
}

async function plainUser(
  prefix: string,
): Promise<{ id: string; email: string }> {
  const id = `u_${crypto.randomUUID().replaceAll("-", "")}`;
  const email = freshEmail(prefix);
  await env.DB.prepare(
    `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
     VALUES (?1, ?2, ?3, 1, ?4, ?4)`,
  )
    .bind(id, "Personne Test", email, new Date().toISOString())
    .run();
  return { id, email };
}

// Messages really sent through the use case, sealed under the given ring.
async function seed(ring: Keyring, count: number): Promise<string[]> {
  const sender = await plainUser("vault-a");
  const recipient = await plainUser("vault-b");
  await insertContactPair(sender.id, recipient.id);
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const brief = sampleBrief(`VAULT-ROTATION-${index}`);
    const result = await sendMessage(
      { db: env.DB, ring, senderId: sender.id },
      {
        to: recipient.email,
        brief: {
          title: brief.title ?? "",
          objective: brief.objective ?? "",
          context: brief.context ?? "",
          decisions: brief.decisions ?? "",
          constraints: brief.constraints ?? "",
          openQuestions: brief.open_questions ?? "",
        },
      },
    );
    if (!result.ok) {
      throw new Error(`send refused: ${result.reason}`);
    }
    ids.push(result.receipt.messageId);
  }
  return ids;
}

function bytes(value: unknown): Uint8Array {
  return new Uint8Array(value as ArrayBuffer | number[]);
}

async function wrapsOf(id: string): Promise<KeyWrap[]> {
  const rows = await env.DB.prepare(
    "SELECT kind, key_ref, wrapped FROM message_key WHERE message_id = ?1 ORDER BY key_ref",
  )
    .bind(id)
    .all<{ kind: string; key_ref: string; wrapped: unknown }>();
  return rows.results.map((row) => ({
    kind: "kms",
    keyRef: row.key_ref,
    wrapped: bytes(row.wrapped),
  }));
}

async function ciphertextOf(id: string): Promise<string> {
  const row = await env.DB.prepare(
    "SELECT ciphertext FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{ ciphertext: unknown }>();
  return [...bytes(row?.ciphertext)].join(",");
}

async function opens(
  ring: Keyring,
  id: string,
  needle = "VAULT-ROTATION",
): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT ciphertext FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{ ciphertext: unknown }>();
  try {
    const clear = await open(
      ring,
      id,
      bytes(row?.ciphertext),
      await wrapsOf(id),
    );
    return clear.includes(needle);
  } catch {
    return false;
  }
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM message").run();
  await env.DB.prepare("DELETE FROM pending_send").run();
});

describe("rewrapKey", () => {
  it("wraps the data key again under the current key, bound to the id and the new key", async () => {
    const ring1 = await ringOf("k1", "k1");
    const ring2 = await ringOf("k2", "k1", "k2");
    const sealed = await seal(ring1, "msg_AAAAAAAAAAAAAAAAAAAAAA", "contenu");
    const wrap = sealed.wraps[0] as KeyWrap;
    const rewrapped = await rewrapKey(
      ring2,
      "msg_AAAAAAAAAAAAAAAAAAAAAA",
      wrap,
    );
    expect(rewrapped.kind).toBe("kms");
    expect(rewrapped.keyRef).toBe("k2");
    expect(rewrapped.wrapped).not.toEqual(wrap.wrapped);
    await expect(
      open(ring2, "msg_AAAAAAAAAAAAAAAAAAAAAA", sealed.ciphertext, [rewrapped]),
    ).resolves.toBe("contenu");
    // Another message id: the additional data does not match.
    await expect(
      open(ring2, "msg_BBBBBBBBBBBBBBBBBBBBBB", sealed.ciphertext, [rewrapped]),
    ).rejects.toThrow("vault_open_failed");
    // The key reference is bound too: relabelling the wrap as the old key does not open it.
    await expect(
      open(ring2, "msg_AAAAAAAAAAAAAAAAAAAAAA", sealed.ciphertext, [
        { ...rewrapped, keyRef: "k1" },
      ]),
    ).rejects.toThrow("vault_open_failed");
  });

  it("refuses a wrap whose key is no longer in the ring", async () => {
    const ring1 = await ringOf("k1", "k1");
    const ring3 = await ringOf("k2", "k2");
    const sealed = await seal(ring1, "msg_AAAAAAAAAAAAAAAAAAAAAA", "contenu");
    await expect(
      rewrapKey(
        ring3,
        "msg_AAAAAAAAAAAAAAAAAAAAAA",
        sealed.wraps[0] as KeyWrap,
      ),
    ).rejects.toThrow("vault_no_usable_wrap");
  });
});

describe("rewrapPending", () => {
  it("rotates in resumable batches, never touching a ciphertext, and the old key can then go", async () => {
    const ring1 = await ringOf("k1", "k1");
    const ring2 = await ringOf("k2", "k1", "k2");
    const ring3 = await ringOf("k2", "k2");
    const ids = await seed(ring1, 3);
    const before = await Promise.all(ids.map(ciphertextOf));
    for (const id of ids) {
      expect(await opens(ring2, id)).toBe(true);
    }

    expect(await rewrapPending(env.DB, ring2, 2)).toEqual({
      rewrapped: 2,
      orphaned: 0,
      remaining: 1,
    });
    expect(await rewrapPending(env.DB, ring2, 2)).toEqual({
      rewrapped: 1,
      orphaned: 0,
      remaining: 0,
    });
    expect(await rewrapPending(env.DB, ring2, 2)).toEqual({
      rewrapped: 0,
      orphaned: 0,
      remaining: 0,
    });

    for (const [index, id] of ids.entries()) {
      const wraps = await wrapsOf(id);
      expect(wraps).toHaveLength(1);
      expect(wraps[0]?.keyRef).toBe("k2");
      expect(await ciphertextOf(id)).toBe(before[index]);
      expect(await opens(ring3, id)).toBe(true);
    }
  });

  it("counts the wraps of a removed key as orphaned, changes nothing and fails closed", async () => {
    const ring1 = await ringOf("k1", "k1");
    const ring3 = await ringOf("k2", "k2");
    const ids = await seed(ring1, 3);
    for (const id of ids) {
      const row = await env.DB.prepare(
        "SELECT ciphertext FROM message WHERE id = ?1",
      )
        .bind(id)
        .first<{ ciphertext: unknown }>();
      await expect(
        open(ring3, id, bytes(row?.ciphertext), await wrapsOf(id)),
      ).rejects.toThrow("vault_no_usable_wrap");
    }
    expect(await rewrapPending(env.DB, ring3, 10)).toEqual({
      rewrapped: 0,
      orphaned: 3,
      remaining: 3,
    });
    for (const id of ids) {
      const wraps = await wrapsOf(id);
      expect(wraps).toHaveLength(1);
      expect(wraps[0]?.keyRef).toBe("k1");
    }
  });

  it("does not let orphans starve the wraps it can rotate", async () => {
    const ring1 = await ringOf("k1", "k1");
    const ring2 = await ringOf("k2", "k1", "k2");
    const ids = await seed(ring1, 2);
    // A wrap under a kid the ring does not know, ahead of the real ones in any ordering.
    await env.DB.prepare(
      "UPDATE message_key SET key_ref = 'gone' WHERE message_id = ?1",
    )
      .bind(ids[0])
      .run();
    expect(await rewrapPending(env.DB, ring2, 1)).toEqual({
      rewrapped: 1,
      orphaned: 1,
      remaining: 1,
    });
    expect((await wrapsOf(ids[1] as string))[0]?.keyRef).toBe("k2");
  });

  it("is resumable: a failing batch leaves the old wrap readable and the next run finishes", async () => {
    const ring1 = await ringOf("k1", "k1");
    const ring2 = await ringOf("k2", "k1", "k2");
    const ids = await seed(ring1, 3);
    let calls = 0;
    const flaky = new Proxy(env.DB, {
      get(target, property) {
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            calls += 1;
            if (calls === 2) {
              throw new Error("D1_ERROR: simulated failure");
            }
            return target.batch(statements);
          };
        }
        const member = Reflect.get(target, property) as unknown;
        return typeof member === "function" ? member.bind(target) : member;
      },
    }) as D1Database;
    const first = await rewrapPending(flaky, ring2, 10);
    expect(first.rewrapped).toBe(1);
    expect(first.remaining).toBe(2);
    // Whatever happened, every message still has a wrap and still opens.
    for (const id of ids) {
      expect((await wrapsOf(id)).length).toBeGreaterThanOrEqual(1);
      expect(await opens(ring2, id)).toBe(true);
    }
    expect(await rewrapPending(env.DB, ring2, 10)).toEqual({
      rewrapped: 2,
      orphaned: 0,
      remaining: 0,
    });
    for (const id of ids) {
      expect(await wrapsOf(id)).toHaveLength(1);
    }
  });
});

describe("the hourly maintenance", () => {
  it("runs from the scheduled handler and logs integer counts only", async () => {
    const ring1 = await ringOf("k1", "k1");
    const ids = await seed(ring1, 2);
    const capture = captureConsole();
    try {
      const ctx = createExecutionContext();
      await worker.scheduled(
        {
          scheduledTime: Date.now(),
          cron: "17 * * * *",
          noRetry() {},
        } as ScheduledController,
        { ...env, VAULT_KEYRING: ringJson("k2", { k1: K1, k2: K2 }) },
        ctx,
      );
      await waitOnExecutionContext(ctx);
      const lines = capture.lines
        .filter((line) => line.includes("vault_rewrap"))
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(lines).toEqual([
        { event: "vault_rewrap", rewrapped: 2, remaining: 0, orphaned: 0 },
      ]);
      expect(capture.text()).not.toContain("msg_");
    } finally {
      capture.restore();
    }
    for (const id of ids) {
      expect((await wrapsOf(id))[0]?.keyRef).toBe("k2");
    }
  });

  it("never throws on a broken keyring and echoes nothing of it", async () => {
    const capture = captureConsole();
    try {
      await expect(
        runVaultMaintenance({
          ...env,
          VAULT_KEYRING: '{"current":"zz-SECRET-zz"',
        }),
      ).resolves.toBeUndefined();
      expect(capture.text()).not.toContain("SECRET");
      expect(capture.text()).not.toContain("msg_");
    } finally {
      capture.restore();
    }
  });
});

// The installed copy of a received skill (plan 09-09, decision I1, threat T-09-47): its wrap lives on its
// own row, bound to the subject skl_<install id>, so the message_key walk never sees it. The job moves
// it to the current key in one conditional in-place UPDATE, and counts it in remaining and orphaned
// like the other tables, so an old key cannot be removed while a copy is still under it.
describe("rewrap of the installed copies", () => {
  const TEXT = [
    "---",
    "name: copie-installee",
    "description: Une skill dont la copie doit survivre à la rotation des clés.",
    "---",
    "",
    "# Corps",
    "",
  ].join("\n");

  async function installedCopy(ring: Keyring): Promise<{
    id: string;
    userId: string;
  }> {
    const user = await plainUser("vault-skill");
    const id = `sk_${btoa(
      String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "")}`;
    const sealed = await seal(ring, installSubject(id), TEXT);
    const wrap = sealed.wraps[0] as KeyWrap;
    const digest = await briefDigest(TEXT);
    const messageId = `msg_${id.slice(3)}9999`.slice(0, 26);
    await env.DB.prepare(
      `INSERT INTO skill_install
         (id, user_id, sender_id, message_id, content_sha256, size_bytes, ciphertext, wrap_ref, wrap,
          installed_at)
       VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
    )
      .bind(
        id,
        user.id,
        messageId,
        digest.sha256,
        digest.sizeBytes,
        sealed.ciphertext.buffer.slice(
          sealed.ciphertext.byteOffset,
          sealed.ciphertext.byteOffset + sealed.ciphertext.byteLength,
        ),
        wrap.keyRef,
        wrap.wrapped.buffer.slice(
          wrap.wrapped.byteOffset,
          wrap.wrapped.byteOffset + wrap.wrapped.byteLength,
        ),
        Date.now(),
      )
      .run();
    return { id, userId: user.id };
  }

  async function copyRow(id: string) {
    const row = await env.DB.prepare(
      "SELECT id, content_sha256, size_bytes, ciphertext, wrap_ref, wrap FROM skill_install WHERE id = ?1",
    )
      .bind(id)
      .first<{
        id: string;
        content_sha256: string;
        size_bytes: number;
        ciphertext: unknown;
        wrap_ref: string;
        wrap: unknown;
      }>();
    if (!row) {
      throw new Error("no install row");
    }
    return {
      id: row.id,
      contentSha256: row.content_sha256,
      sizeBytes: row.size_bytes,
      ciphertext: bytes(row.ciphertext),
      wrapRef: row.wrap_ref,
      wrap: bytes(row.wrap),
    };
  }

  it("moves the wrap to the current key, keeps the bytes, and the archive source still opens once the old key is removed", async () => {
    const ring1 = await ringOf("k1", "k1");
    const copy = await installedCopy(ring1);
    const before = await copyRow(copy.id);
    expect(before.wrapRef).toBe("k1");

    const ring2 = await ringOf("k2", "k1", "k2");
    const first = await rewrapPending(env.DB, ring2, 10);
    expect(first).toEqual({ rewrapped: 1, orphaned: 0, remaining: 0 });
    const after = await copyRow(copy.id);
    expect(after.wrapRef).toBe("k2");
    expect([...after.ciphertext]).toEqual([...before.ciphertext]);
    expect([...after.wrap]).not.toEqual([...before.wrap]);

    // The old key is gone from the ring: the copy still opens, with the same bytes.
    const ring3 = await ringOf("k2", "k2");
    const opened = await openInstalledCopy(ring3, after);
    expect(opened).toEqual({ ok: true, text: TEXT });
    // A second run has nothing left to do.
    expect(await rewrapPending(env.DB, ring3, 10)).toEqual({
      rewrapped: 0,
      orphaned: 0,
      remaining: 0,
    });
  });

  it("counts a copy under an unknown key as orphaned and a copy under an old key as remaining, and leaves a purged install alone", async () => {
    const ring1 = await ringOf("k1", "k1");
    const stranded = await installedCopy(ring1);
    // The ring no longer holds k1: the copy fails closed and is counted, never deleted.
    const ring2only = await ringOf("k2", "k2");
    const orphan = await rewrapPending(env.DB, ring2only, 10);
    expect(orphan.rewrapped).toBe(0);
    expect(orphan.orphaned).toBe(1);
    expect(orphan.remaining).toBe(1);
    expect((await copyRow(stranded.id)).wrapRef).toBe("k1");

    // A purged install (marked removed) holds no wrap: it is not counted.
    await env.DB.prepare(
      `UPDATE skill_install SET removed_at = ?2, purged_at = ?2, ciphertext = NULL, wrap = NULL,
              wrap_ref = NULL WHERE id = ?1`,
    )
      .bind(stranded.id, Date.now())
      .run();
    const ring2 = await ringOf("k2", "k1", "k2");
    expect(await rewrapPending(env.DB, ring2, 10)).toEqual({
      rewrapped: 0,
      orphaned: 0,
      remaining: 0,
    });
  });

  it("does not move a copy whose install was purged between the read and the write", async () => {
    const ring1 = await ringOf("k1", "k1");
    const copy = await installedCopy(ring1);
    await env.DB.prepare(
      `UPDATE skill_install SET replaced_at = ?2, purged_at = ?2, ciphertext = NULL, wrap = NULL,
              wrap_ref = NULL WHERE id = ?1`,
    )
      .bind(copy.id, Date.now())
      .run();
    const ring2 = await ringOf("k2", "k1", "k2");
    expect((await rewrapPending(env.DB, ring2, 10)).rewrapped).toBe(0);
    const row = await env.DB.prepare(
      "SELECT wrap, wrap_ref, ciphertext FROM skill_install WHERE id = ?1",
    )
      .bind(copy.id)
      .first<{ wrap: unknown; wrap_ref: unknown; ciphertext: unknown }>();
    expect(row?.wrap).toBeNull();
    expect(row?.wrap_ref).toBeNull();
    expect(row?.ciphertext).toBeNull();
  });
});

// Phase 10 (plan 10-12, decision G29, threat T-10-56): the content the phase adds sits under the same
// wraps as the rest, so the job that rotates the key moves it too and no old key is left behind. A
// brief with actions (canonical version 4), a new version and a held list request all open under the
// new key once the old one is gone.
describe("rewrap of the content of phase 10", () => {
  const TAG = "VAULT-ROTATION-P10";

  it("moves a brief with actions, a version and a held list request to the current key, and each opens once the old key is gone", async () => {
    const ring1 = await ringOf("k1", "k1");
    const owner = await plainUser("vault-p10-o");
    const member = await plainUser("vault-p10-m");
    const other = await plainUser("vault-p10-n");
    await insertContactPair(owner.id, member.id);
    const deps = { db: env.DB, ring: ring1, senderId: owner.id };

    // 1. A brief with actions (canon_v 4), sent through the real core.
    const sent = await prepareSend(deps, {
      to: member.email,
      brief: plainBrief(TAG),
      actions: ["Relire le contrat", "Appeler le client"],
      options: DEFAULT_BRIEF_OPTIONS,
    });
    if (!sent.ok) {
      throw new Error(`prepareSend refused: ${sent.reason}`);
    }
    expect((await commitSend(deps, sent.prepared)).ok).toBe(true);
    const briefId = sent.prepared.messageId;

    // 2. A new version of it.
    const version = await prepareVersion(deps, {
      previousId: briefId,
      brief: { ...plainBrief(TAG), context: `Contexte revu ${TAG}` },
      actions: ["Relire le contrat", "Appeler le client", "Prévenir Paul"],
    });
    if (!version.ok) {
      throw new Error(`prepareVersion refused: ${version.reason}`);
    }
    expect((await commitSend(deps, version.prepared)).ok).toBe(true);
    const versionId = version.prepared.messageId;
    const stored = await env.DB.prepare(
      "SELECT id, canon_v, version_of FROM message WHERE id IN (?1, ?2) ORDER BY id",
    )
      .bind(briefId, versionId)
      .all<{ id: string; canon_v: number; version_of: string | null }>();
    expect(stored.results.map((row) => row.canon_v)).toEqual([4, 4]);
    expect(
      stored.results.find((row) => row.id === versionId)?.version_of,
    ).not.toBeNull();

    // 3. A held list request: its sealed text and its wrap sit on the request.
    await insertContactPair(owner.id, other.id);
    await listOf(owner, [member, other], "équipe rotation");
    const listPrepared = await prepareListSend(deps, {
      listName: "équipe rotation",
      brief: plainBrief(TAG),
      actions: ["Une action de liste"],
      options: DEFAULT_BRIEF_OPTIONS,
    });
    if (!listPrepared.ok) {
      throw new Error(`prepareListSend refused: ${listPrepared.reason}`);
    }
    const held = await holdSend(
      env.DB,
      ring1,
      listPrepared.list,
      null,
      Date.now(),
    );
    if (held.kind !== "held") {
      throw new Error(`not held: ${held.code}`);
    }
    const heldRow = async () =>
      env.DB.prepare(
        `SELECT id, ciphertext, wrap_ref, wrap, canon_v, list_id FROM pending_send WHERE id = ?1`,
      )
        .bind(held.pendingId)
        .first<{
          id: string;
          ciphertext: unknown;
          wrap_ref: string;
          wrap: unknown;
          canon_v: number;
          list_id: string;
        }>();
    const before = await heldRow();
    expect(before?.wrap_ref).toBe("k1");
    const heldCiphertext = [...bytes(before?.ciphertext)].join(",");

    // Rotation: the new key joins, the job runs.
    const ring2 = await ringOf("k2", "k1", "k2");
    expect(await rewrapPending(env.DB, ring2, 10)).toEqual({
      rewrapped: 3,
      orphaned: 0,
      remaining: 0,
    });
    for (const id of [briefId, versionId]) {
      const wraps = await wrapsOf(id);
      expect(wraps).toHaveLength(1);
      expect(wraps[0]?.keyRef).toBe("k2");
    }
    const after = await heldRow();
    expect(after?.wrap_ref).toBe("k2");
    // Only the wrap moved: the sealed text is the same bytes.
    expect([...bytes(after?.ciphertext)].join(",")).toBe(heldCiphertext);

    // The old key leaves the ring: all three still open.
    const ring3 = await ringOf("k2", "k2");
    expect(await opens(ring3, briefId, TAG)).toBe(true);
    expect(await opens(ring3, versionId, TAG)).toBe(true);
    const reopened = await openPending(ring3, {
      id: String(after?.id),
      ciphertext: after?.ciphertext as ArrayBuffer,
      wrapRef: String(after?.wrap_ref),
      wrap: after?.wrap as ArrayBuffer,
      canonV: after?.canon_v ?? null,
    });
    expect(reopened.ok).toBe(true);
    if (reopened.ok) {
      expect(reopened.canonical).toContain(TAG);
      expect(reopened.canonical).toContain("Une action de liste");
    }
    // A second run has nothing left to do.
    expect(await rewrapPending(env.DB, ring3, 10)).toEqual({
      rewrapped: 0,
      orphaned: 0,
      remaining: 0,
    });
  });

  it("counts a held request under a key the ring no longer holds as orphaned, and leaves a decided one alone", async () => {
    const ring1 = await ringOf("k1", "k1");
    const owner = await plainUser("vault-p10-so");
    const member = await plainUser("vault-p10-sm");
    await listOf(owner, [member], "équipe orpheline");
    const deps = { db: env.DB, ring: ring1, senderId: owner.id };
    const prepared = await prepareListSend(deps, {
      listName: "équipe orpheline",
      brief: plainBrief(TAG),
      options: DEFAULT_BRIEF_OPTIONS,
    });
    if (!prepared.ok) {
      throw new Error(`prepareListSend refused: ${prepared.reason}`);
    }
    const held = await holdSend(env.DB, ring1, prepared.list, null, Date.now());
    if (held.kind !== "held") {
      throw new Error(`not held: ${held.code}`);
    }
    const ring2only = await ringOf("k2", "k2");
    const orphan = await rewrapPending(env.DB, ring2only, 10);
    expect(orphan.rewrapped).toBe(0);
    expect(orphan.orphaned).toBe(1);
    expect(orphan.remaining).toBe(1);

    // Decided: no wrap, not counted.
    await env.DB.prepare(
      `UPDATE pending_send SET status = 'refused', decided_at = ?2, ciphertext = NULL, wrap = NULL,
              wrap_ref = NULL WHERE id = ?1`,
    )
      .bind(held.pendingId, Date.now())
      .run();
    const ring2 = await ringOf("k2", "k1", "k2");
    expect(await rewrapPending(env.DB, ring2, 10)).toEqual({
      rewrapped: 0,
      orphaned: 0,
      remaining: 0,
    });
  });
});
