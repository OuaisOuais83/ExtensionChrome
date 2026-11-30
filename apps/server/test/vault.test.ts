// Key rotation of the Vault (plan 03-09, SEC-01 « enveloppes de clés multiples »): the data key
// of a message is wrapped again under the current master key by a resumable job, without ever
// touching a ciphertext. Rings are built from literal JSON with keys generated here.
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sendMessage } from "../src/core/send-message.ts";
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

async function opens(ring: Keyring, id: string): Promise<boolean> {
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
    return clear.includes("VAULT-ROTATION");
  } catch {
    return false;
  }
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM message").run();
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
