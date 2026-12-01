// send_message through the real /mcp endpoint (plan 03-03): validation refusals of Task 1, then
// the receipt, duplicate and conflict rules of Task 2.
import { env } from "cloudflare:workers";
import { canonicalBriefMarkdown } from "@relay/shared";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decideMessage } from "../src/core/messages.ts";
import { sendMessage } from "../src/core/send-message.ts";
import { open, parseKeyring } from "../src/vault/vault.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
  sha256Hex,
} from "./helpers/phase3.ts";

const CANARY = "CANARY-03-03-REFUSAL";

describe("send_message refuses a malformed brief", () => {
  let sender: ClaudeAccount;
  let recipient: ClaudeAccount;

  beforeAll(async () => {
    sender = await accountWithClaude("alice-validation");
    recipient = await accountWithClaude("bruno-validation");
    await insertContactPair(sender.id, recipient.id);
  });

  async function refused(overrides: Record<string, unknown>) {
    const before = await countRows("message", "sender_id = ?1", [sender.id]);
    const args: Record<string, unknown> = {
      to: recipient.email,
      ...sampleBrief(CANARY),
      ...overrides,
    };
    for (const key of Object.keys(args)) {
      if (args[key] === undefined) {
        delete args[key];
      }
    }
    const result = await callTool(sender.token, "send_message", args);
    expect(result.isError).toBe(true);
    expect(result.structured).toBeUndefined();
    expect(await countRows("message", "sender_id = ?1", [sender.id])).toBe(
      before,
    );
    // Nothing the sender submitted is echoed back.
    expect(result.text).not.toContain(CANARY);
    expect(result.text).not.toContain(recipient.email);
    return result;
  }

  it("names the missing field and echoes no other value", async () => {
    const result = await refused({ open_questions: undefined });
    expect(result.text).toMatch(/open_questions|questions ouvertes/);
    expect(result.text).not.toContain("Lancement");
  });

  it("refuses a two-line title with the fixed sentence", async () => {
    const result = await refused({
      title: `Première ligne ${CANARY}\nSeconde ligne`,
    });
    expect(result.text).toBe(
      "Brief refusé : le champ titre doit tenir sur une ligne. Rien n'a été envoyé.",
    );
  });

  it("refuses a control character and names « contexte »", async () => {
    const result = await refused({ context: `avant ${CANARY}\u0000après` });
    expect(result.text).toBe(
      "Brief refusé : le champ contexte contient un caractère de contrôle. Rien n'a été envoyé.",
    );
  });

  it("refuses a whitespace-only field as empty", async () => {
    const result = await refused({ constraints: " \n\t " });
    expect(result.text).toBe(
      "Brief refusé : le champ contraintes est vide. Rien n'a été envoyé.",
    );
  });

  it("refuses a lone surrogate", async () => {
    const result = await refused({ decisions: `fin ${CANARY} \ud800` });
    expect(result.text).toBe(
      "Brief refusé : le champ décisions contient un caractère Unicode invalide. Rien n'a été envoyé.",
    );
  });

  it("refuses an objective above 2 000 characters", async () => {
    const tooLong = await refused({ objective: "o".repeat(2001) });
    expect(tooLong.text).toBe(
      "Brief refusé : le champ objectif dépasse 2 000 caractères. Rien n'a été envoyé.",
    );
  });

  it("refuses a body above 20 000 code points as a whole", async () => {
    const result = await refused({
      objective: "o".repeat(1000),
      context: "c".repeat(12000),
      decisions: "d".repeat(4000),
      constraints: "k".repeat(3000),
      open_questions: "q",
    });
    expect(result.text).toBe(
      "Brief refusé : l'ensemble dépasse 20 000 caractères. Rien n'a été envoyé.",
    );
  });
});

function briefOf(args: Record<string, string>) {
  return {
    title: args.title ?? "",
    objective: args.objective ?? "",
    context: args.context ?? "",
    decisions: args.decisions ?? "",
    constraints: args.constraints ?? "",
    openQuestions: args.open_questions ?? "",
  };
}

function bytesOf(value: unknown): Uint8Array {
  return value instanceof ArrayBuffer
    ? new Uint8Array(value)
    : new Uint8Array(value as number[]);
}

async function logged(capture: ReturnType<typeof captureConsole>) {
  return capture.lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line.event === "message_send");
}

describe("send_message receipt, duplicates and conflicts", () => {
  let sender: ClaudeAccount;
  let recipient: ClaudeAccount;
  let other: ClaudeAccount;

  beforeAll(async () => {
    sender = await accountWithClaude("alice-receipt");
    recipient = await accountWithClaude("bruno-receipt");
    other = await accountWithClaude("carole-receipt");
    await insertContactPair(sender.id, recipient.id);
    await insertContactPair(sender.id, other.id);
  });

  // The recipients process their mail: the cap on messages waiting at one recipient (04-08) is a
  // rule of its own, tested in limits.test.ts, and these tests send more than it allows.
  beforeEach(async () => {
    for (const person of [recipient, other]) {
      const waiting = await env.DB.prepare(
        "SELECT id FROM message WHERE recipient_id = ?1 AND state = 'delivered'",
      )
        .bind(person.id)
        .all<{ id: string }>();
      for (const row of waiting.results) {
        await decideMessage(env.DB, row.id, person.id, "accepted", Date.now());
      }
    }
  });

  function send(args: Record<string, unknown>, to = recipient.email) {
    return callTool(sender.token, "send_message", { to, ...args });
  }

  const rowsFor = async (id: string) => ({
    messages: await countRows("message", "id = ?1", [id]),
    keys: await countRows("message_key", "message_id = ?1", [id]),
    ledger: await countRows("credit_ledger", "ref_id = ?1", [id]),
  });

  it("answers a created send with the full receipt and the send count", async () => {
    const args = sampleBrief("RECEIPT-ONE");
    const result = await send(args);
    expect(result.isError).toBe(false);
    const body = result.structured ?? {};
    const canonical = canonicalBriefMarkdown(briefOf(args));
    expect(body.status).toBe("sent");
    expect(body.messageId).toMatch(/^msg_[A-Za-z0-9_-]{22}$/);
    expect(body.recipient.email).toBe(recipient.email);
    expect(body.sha256).toBe(await sha256Hex(canonical));
    expect(body.sizeChars).toBe([...canonical].length);
    expect(body.sizeBytes).toBe(new TextEncoder().encode(canonical).length);
    expect(new Date(body.sentAt).toISOString()).toBe(body.sentAt);
    expect(body.sendsTotal).toBe(1);
    expect(result.text.endsWith(" Envois effectués : 1.")).toBe(true);
    expect(await rowsFor(body.messageId)).toEqual({
      messages: 1,
      keys: 1,
      ledger: 1,
    });
  });

  it("never blocks a send for lack of credit", async () => {
    expect(
      await countRows("credit_ledger", "user_id = ?1 AND kind <> 'send'", [
        sender.id,
      ]),
    ).toBe(0);
    const result = await send(sampleBrief("NO-BALANCE"));
    expect(result.isError).toBe(false);
  });

  it("does not cut an emoji-heavy brief that is within the code-point bound", async () => {
    const args = {
      ...sampleBrief("EMOJI"),
      objective: "\u{1F600}".repeat(2000),
    };
    const result = await send(args);
    expect(result.isError).toBe(false);
    expect(result.structured?.status).toBe("sent");
  });

  it("answers duplicate for an identical second call: one message, one wrap, one ledger row", async () => {
    const args = sampleBrief("DUPLICATE-AUTO");
    const first = await send(args);
    const second = await send(args);
    expect(first.structured?.status).toBe("sent");
    expect(second.isError).toBe(false);
    expect(second.structured?.status).toBe("duplicate");
    expect(second.structured?.messageId).toBe(first.structured?.messageId);
    expect(second.structured?.sha256).toBe(first.structured?.sha256);
    expect(second.structured?.sentAt).toBe(first.structured?.sentAt);
    expect(await rowsFor(first.structured?.messageId)).toEqual({
      messages: 1,
      keys: 1,
      ledger: 1,
    });
    expect(second.structured?.sendsTotal).toBe(first.structured?.sendsTotal);
  });

  it("answers duplicate when the model changes its idempotency key for the same content", async () => {
    const args = sampleBrief("DUPLICATE-KEYS");
    const first = await send({ ...args, idempotency_key: "key-one-aaaa" });
    const second = await send({ ...args, idempotency_key: "key-two-bbbb" });
    const third = await send(args);
    expect(first.structured?.status).toBe("sent");
    expect(second.structured?.status).toBe("duplicate");
    expect(third.structured?.status).toBe("duplicate");
    const id = first.structured?.messageId;
    expect(second.structured?.messageId).toBe(id);
    expect(third.structured?.messageId).toBe(id);
    expect(await rowsFor(id)).toEqual({ messages: 1, keys: 1, ledger: 1 });
    expect(third.structured?.sendsTotal).toBe(first.structured?.sendsTotal);
  });

  it("answers duplicate when the same key and content are sent again", async () => {
    const args = {
      ...sampleBrief("SAME-KEY"),
      idempotency_key: "retry-key-1234",
    };
    const first = await send(args);
    const second = await send(args);
    expect(first.structured?.status).toBe("sent");
    expect(second.structured?.status).toBe("duplicate");
    expect(second.structured?.messageId).toBe(first.structured?.messageId);
    expect(await rowsFor(first.structured?.messageId)).toEqual({
      messages: 1,
      keys: 1,
      ledger: 1,
    });
  });

  it("refuses a reused idempotency key with another brief and writes nothing", async () => {
    const key = "conflict-key-1";
    const first = await send({
      ...sampleBrief("CONFLICT-A"),
      idempotency_key: key,
    });
    expect(first.structured?.status).toBe("sent");
    const messages = await countRows("message", "sender_id = ?1", [sender.id]);
    const ledger = await countRows("credit_ledger", "user_id = ?1", [
      sender.id,
    ]);
    const capture = captureConsole();
    try {
      const second = await send({
        ...sampleBrief("CONFLICT-A"),
        objective: "Un tout autre objectif",
        idempotency_key: key,
      });
      expect(second.isError).toBe(true);
      expect(second.structured).toBeUndefined();
      expect(second.text).toBe(
        "Cette clé d'idempotence a déjà servi pour un autre brief : rien n'a été envoyé.",
      );
      expect(await logged(capture)).toContainEqual({
        event: "message_send",
        sendOutcome: "refused_conflict",
      });
    } finally {
      capture.restore();
    }
    expect(await countRows("message", "sender_id = ?1", [sender.id])).toBe(
      messages,
    );
    expect(await countRows("credit_ledger", "user_id = ?1", [sender.id])).toBe(
      ledger,
    );
  });

  it("refuses a reused key for the same brief sent to another contact", async () => {
    const key = "conflict-key-2";
    const args = { ...sampleBrief("CONFLICT-B"), idempotency_key: key };
    const first = await send(args);
    expect(first.structured?.status).toBe("sent");
    const second = await send(args, other.email);
    expect(second.isError).toBe(true);
    expect(second.text).toContain("clé d'idempotence");
    expect(
      await countRows("message", "sender_id = ?1 AND recipient_id = ?2", [
        sender.id,
        other.id,
      ]),
    ).toBe(0);
  });

  it("logs sent, duplicate and unknown recipient as enums, never a value", async () => {
    const args = sampleBrief("LOGGED");
    const capture = captureConsole();
    try {
      await send(args);
      await send(args);
      // A name, not an address: an unknown address takes the invitation path since phase 6.
      await send(args, "Inconnu Introuvable");
      expect((await logged(capture)).map((line) => line.sendOutcome)).toEqual([
        "sent",
        "duplicate",
        "refused_unknown",
      ]);
      expect(capture.text()).not.toContain("LOGGED");
      expect(capture.text()).not.toContain("msg_");
    } finally {
      capture.restore();
    }
  });

  it("keeps the first call's ciphertext and wrap readable after duplicates", async () => {
    const args = sampleBrief("STILL-READABLE");
    const first = await send(args);
    await send(args);
    await send({ ...args, idempotency_key: "other-key-9999" });
    const id = first.structured?.messageId as string;
    const stored = await env.DB.prepare(
      "SELECT ciphertext FROM message WHERE id = ?1",
    )
      .bind(id)
      .first<{ ciphertext: unknown }>();
    const keys = await env.DB.prepare(
      "SELECT kind, key_ref, wrapped FROM message_key WHERE message_id = ?1",
    )
      .bind(id)
      .all<{ kind: string; key_ref: string; wrapped: unknown }>();
    const ring = await parseKeyring(env.VAULT_KEYRING);
    const clear = await open(
      ring,
      id,
      bytesOf(stored?.ciphertext),
      keys.results.map((key) => ({
        kind: "kms" as const,
        keyRef: key.key_ref,
        wrapped: bytesOf(key.wrapped),
      })),
    );
    expect(JSON.parse(clear)).toEqual({ v: 1, ...briefOf(args) });
  });

  it("is atomic: a failing statement in the batch leaves no message, wrap or ledger row", async () => {
    // The proxy forwards every call; when `failing` is set, its batch() appends a statement that
    // fails, so the three inserts of the send run first and must be rolled back.
    let failing = false;
    const proxy = new Proxy(env.DB, {
      get(target, property) {
        if (property === "batch") {
          return (statements: D1PreparedStatement[]) =>
            target.batch(
              failing
                ? [
                    ...statements,
                    target.prepare(
                      "INSERT INTO table_that_does_not_exist VALUES (1)",
                    ),
                  ]
                : statements,
            );
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const ring = await parseKeyring(env.VAULT_KEYRING);
    const counts = async () => ({
      messages: await countRows("message", "sender_id = ?1", [sender.id]),
      keys: await countRows(
        "message_key",
        "message_id IN (SELECT id FROM message WHERE sender_id = ?1)",
        [sender.id],
      ),
      ledger: await countRows("credit_ledger", "user_id = ?1", [sender.id]),
    });
    const deps = { db: proxy, ring, senderId: sender.id };
    const before = await counts();

    // Control: through the proxy without the failing statement, the send writes its three rows.
    const control = await sendMessage(deps, {
      to: recipient.email,
      brief: briefOf(sampleBrief("ATOMIC-CONTROL")),
    });
    expect(control.ok).toBe(true);
    const afterControl = await counts();
    expect(afterControl).toEqual({
      messages: before.messages + 1,
      keys: before.keys + 1,
      ledger: before.ledger + 1,
    });

    failing = true;
    await expect(
      sendMessage(deps, {
        to: recipient.email,
        brief: briefOf(sampleBrief("ATOMIC")),
      }),
    ).rejects.toThrow();
    expect(await counts()).toEqual(afterControl);
    const hash = await sha256Hex(
      canonicalBriefMarkdown(briefOf(sampleBrief("ATOMIC"))),
    );
    expect(await countRows("message", "content_sha256 = ?1", [hash])).toBe(0);
  });
});
