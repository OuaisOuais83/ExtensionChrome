// The credit ledger (plan 03-03, CRED-01): one row per created message, append-only while the
// account exists, removable once the account is gone, and a counter that counts sends once.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { countSends } from "../src/core/credits.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";

describe("credit ledger", () => {
  let sender: ClaudeAccount;
  let recipient: ClaudeAccount;
  let messageId: string;

  beforeAll(async () => {
    sender = await accountWithClaude("alice-ledger");
    recipient = await accountWithClaude("bruno-ledger");
    await insertContactPair(sender.id, recipient.id);
    const result = await callTool(sender.token, "send_message", {
      to: recipient.email,
      ...sampleBrief("LEDGER"),
    });
    expect(result.isError).toBe(false);
    messageId = result.structured?.messageId;
  });

  it("writes one send row of -1 for the created message, pointing at its id", async () => {
    const rows = await env.DB.prepare(
      "SELECT user_id, kind, delta, ref_id, created_at FROM credit_ledger WHERE user_id = ?1",
    )
      .bind(sender.id)
      .all<Record<string, unknown>>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]).toMatchObject({
      user_id: sender.id,
      kind: "send",
      delta: -1,
      ref_id: messageId,
    });
    expect(typeof rows.results[0]?.created_at).toBe("number");
  });

  it("refuses a second row for the same (kind, ref_id)", async () => {
    await expect(
      env.DB.prepare(
        `INSERT INTO credit_ledger (user_id, kind, delta, ref_id, created_at)
         VALUES (?1, 'send', -1, ?2, 0)`,
      )
        .bind(sender.id, messageId)
        .run(),
    ).rejects.toThrow();
  });

  it("refuses a zero delta and an unknown kind", async () => {
    for (const [kind, delta] of [
      ["send", 0],
      ["gift", -1],
    ] as const) {
      await expect(
        env.DB.prepare(
          `INSERT INTO credit_ledger (user_id, kind, delta, ref_id, created_at)
           VALUES (?1, ?2, ?3, 'ref-check', 0)`,
        )
          .bind(sender.id, kind, delta)
          .run(),
      ).rejects.toThrow();
    }
  });

  it("is append-only while the account exists: UPDATE and DELETE fail", async () => {
    await expect(
      env.DB.prepare("UPDATE credit_ledger SET delta = -9 WHERE ref_id = ?1")
        .bind(messageId)
        .run(),
    ).rejects.toThrow(/ledger_append_only/);
    await expect(
      env.DB.prepare("DELETE FROM credit_ledger WHERE ref_id = ?1")
        .bind(messageId)
        .run(),
    ).rejects.toThrow(/ledger_append_only/);
    const row = await env.DB.prepare(
      "SELECT delta FROM credit_ledger WHERE ref_id = ?1",
    )
      .bind(messageId)
      .first<{ delta: number }>();
    expect(row?.delta).toBe(-1);
  });

  it("counts sends: zero for a user who never sent, N after N distinct sends", async () => {
    expect(await countSends(env.DB, recipient.id)).toBe(0);
    expect(await countSends(env.DB, "usr_nobody")).toBe(0);
    expect(await countSends(env.DB, sender.id)).toBe(1);
    for (const tag of ["N-TWO", "N-THREE"]) {
      const result = await callTool(sender.token, "send_message", {
        to: recipient.email,
        ...sampleBrief(tag),
      });
      expect(result.isError).toBe(false);
    }
    expect(await countSends(env.DB, sender.id)).toBe(3);
    // Another kind of row never counts as a send.
    expect(
      await countRows("credit_ledger", "user_id = ?1 AND kind = 'send'", [
        sender.id,
      ]),
    ).toBe(3);
  });

  it("lets the orphan rows go once the account is removed, and not before", async () => {
    const leaver = await accountWithClaude("carole-ledger");
    await insertContactPair(leaver.id, recipient.id);
    const result = await callTool(leaver.token, "send_message", {
      to: recipient.email,
      ...sampleBrief("LEAVER"),
    });
    expect(result.isError).toBe(false);
    expect(await countRows("credit_ledger", "user_id = ?1", [leaver.id])).toBe(
      1,
    );

    await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?1')
      .bind(leaver.id)
      .run();
    // Account deletion neither is blocked by the ledger nor rewrites it.
    expect(await countRows("credit_ledger", "user_id = ?1", [leaver.id])).toBe(
      1,
    );
    expect(await countRows("message", "sender_id = ?1", [leaver.id])).toBe(0);

    await env.DB.prepare("DELETE FROM credit_ledger WHERE user_id = ?1")
      .bind(leaver.id)
      .run();
    expect(await countRows("credit_ledger", "user_id = ?1", [leaver.id])).toBe(
      0,
    );
  });
});
