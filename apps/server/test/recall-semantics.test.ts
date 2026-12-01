// Recall semantics of phase 5 (plan 05-03, SEND-04, RECV-07): a recalled brief can leave again the
// same day as a new message (UI-SPEC D42, owner O1, decision P1), genuine duplicates still answer
// with the existing receipt, the recall and the first read by the recipient's Claude can never both
// win (D52, decision P7) and no e-mail announces a closed message (D53, decision P13).
// Phase-3, phase-4 and phase-5 helpers, unique e-mails, a fake `now` for the day boundary.
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { markTransmitted } from "../src/core/messages.ts";
import { dispatchNotification } from "../src/core/notify.ts";
import { sendMessage } from "../src/core/send-message.ts";
import { recallMessage } from "../src/core/sent.ts";
import { testOutbox } from "../src/email/sender.ts";
import { openMessageStep } from "../src/mcp/tools/open-message.ts";
import { NOT_FOUND_TEXT } from "../src/read/model-text.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
  sha256Hex,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  seedAcceptedMessage,
  taintOf,
} from "./helpers/phase4.ts";
import {
  messageRow,
  notificationState,
  recallOnWeb,
} from "./helpers/phase5.ts";
import { freshEmail, page, post } from "./helpers/signin.ts";

afterEach(() => {
  vi.useRealTimers();
});

const MESSAGE_ID = /^msg_[A-Za-z0-9_-]{22}$/;

function send(
  from: ClaudeAccount,
  to: ClaudeAccount,
  canary: string,
  extra: Record<string, unknown> = {},
) {
  return callTool(from.token, "send_message", {
    to: to.email,
    ...sampleBrief(canary),
    ...extra,
  });
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// The phase-3 derivation, written out independently of the code under test (decision P1).
async function phase3Id(
  senderId: string,
  recipientId: string,
  sha256: string,
  day: string,
): Promise<{ autoKey: string; id: string }> {
  const autoKey = `auto:${await sha256Hex(`${recipientId}|${sha256}`)}:${day}`;
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`relay/msg/v1|${senderId}|${autoKey}`),
    ),
  );
  return { autoKey, id: `msg_${base64Url(digest).slice(0, 22)}` };
}

async function idemKeyOf(id: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT idem_key FROM message WHERE id = ?1")
    .bind(id)
    .first<{ idem_key: string }>();
  return row?.idem_key ?? null;
}

async function recall(sender: ClaudeAccount, id: string): Promise<void> {
  const answer = await recallOnWeb(sender, id);
  expect(answer.status).toBe(303);
  expect(answer.headers.get("Location")).not.toContain("rappel-impossible");
  expect((await messageRow(id))?.state).toBe("recalled");
}

const rowsOf = async (id: string) => ({
  messages: await countRows("message", "id = ?1", [id]),
  keys: await countRows("message_key", "message_id = ?1", [id]),
  ledger: await countRows("credit_ledger", "ref_id = ?1", [id]),
  notifications: await countRows(
    "notification",
    "kind = 'message_received' AND ref_id = ?1",
    [id],
  ),
});

describe("a resend after a recall is a new message", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    a = await accountWithClaude("p5-rs-a", "Alice Expéditrice");
    b = await accountWithClaude("p5-rs-b", "Bruno Lecteur");
    await insertContactPair(a.id, b.id);
  });

  it("creates a new message with a new id, ledger row and arrival notification, and never points at the recalled one", async () => {
    const first = await send(a, b, "RESEND-ONE");
    expect(first.structured?.status).toBe("sent");
    const id1 = String(first.structured?.messageId);
    await recall(a, id1);

    const ledgerBefore = await countRows("credit_ledger", "user_id = ?1", [
      a.id,
    ]);
    const second = await send(a, b, "RESEND-ONE");
    expect(second.isError).toBe(false);
    expect(second.structured?.status).toBe("sent");
    const id2 = String(second.structured?.messageId);
    expect(id2).toMatch(MESSAGE_ID);
    expect(id2).not.toBe(id1);
    expect(second.text).toContain(id2);
    expect(second.text).not.toContain(id1);
    expect((await messageRow(id2))?.state).toBe("delivered");
    expect((await messageRow(id1))?.state).toBe("recalled");
    expect(await rowsOf(id2)).toEqual({
      messages: 1,
      keys: 1,
      ledger: 1,
      notifications: 1,
    });
    expect(await countRows("credit_ledger", "user_id = ?1", [a.id])).toBe(
      ledgerBefore + 1,
    );
    expect(await notificationState("message_received", id2)).not.toBeNull();
    // The recalled row is kept as it was: state recalled, nothing readable, no ledger row removed.
    expect(await rowsOf(id1)).toMatchObject({
      messages: 1,
      keys: 0,
      ledger: 1,
    });
    expect((await messageRow(id1))?.ciphertext).toBeNull();
  });

  it("answers duplicate with the new message for a repeat, and creates nothing", async () => {
    const first = await send(a, b, "RESEND-REPEAT");
    const id1 = String(first.structured?.messageId);
    await recall(a, id1);
    const second = await send(a, b, "RESEND-REPEAT");
    const id2 = String(second.structured?.messageId);
    expect(second.structured?.status).toBe("sent");

    const before = await rowsOf(id2);
    const total = await countRows("message", "sender_id = ?1", [a.id]);
    const third = await send(a, b, "RESEND-REPEAT");
    expect(third.structured?.status).toBe("duplicate");
    expect(third.structured?.messageId).toBe(id2);
    expect(third.text).not.toContain(id1);
    expect(await rowsOf(id2)).toEqual(before);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(total);
  });

  it("creates exactly one new message when three resends race after a recall", async () => {
    const first = await send(a, b, "RESEND-RACE");
    const id1 = String(first.structured?.messageId);
    await recall(a, id1);
    const total = await countRows("message", "sender_id = ?1", [a.id]);

    const answers = await Promise.all([
      send(a, b, "RESEND-RACE"),
      send(a, b, "RESEND-RACE"),
      send(a, b, "RESEND-RACE"),
    ]);
    for (const answer of answers) {
      expect(answer.isError).toBe(false);
    }
    const ids = new Set(answers.map((answer) => answer.structured?.messageId));
    expect(ids.size).toBe(1);
    const id3 = String(answers[0]?.structured?.messageId);
    expect(id3).not.toBe(id1);
    expect(answers.map((answer) => answer.structured?.status).sort()).toEqual([
      "duplicate",
      "duplicate",
      "sent",
    ]);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(
      total + 1,
    );
    expect(await rowsOf(id3)).toEqual({
      messages: 1,
      keys: 1,
      ledger: 1,
      notifications: 1,
    });
  });

  it("gives a caller idempotency key to the new message and still refuses another brief under it", async () => {
    const key = "resend-key-p5-0001";
    const first = await send(a, b, "RESEND-KEY", { idempotency_key: key });
    const idk1 = String(first.structured?.messageId);
    expect(first.structured?.status).toBe("sent");
    expect(await idemKeyOf(idk1)).toBe(key);
    await recall(a, idk1);

    const second = await send(a, b, "RESEND-KEY", { idempotency_key: key });
    expect(second.isError).toBe(false);
    expect(second.structured?.status).toBe("sent");
    const idk2 = String(second.structured?.messageId);
    expect(idk2).not.toBe(idk1);
    // The stored key of the new message is the generation's auto key: the caller key stays with
    // the recalled message, so the unique constraint is never in the way.
    expect(await idemKeyOf(idk2)).toMatch(
      /^auto:[0-9a-f]{64}:\d{4}-\d{2}-\d{2}:g1$/,
    );
    expect(await idemKeyOf(idk1)).toBe(key);

    const again = await send(a, b, "RESEND-KEY", { idempotency_key: key });
    expect(again.structured?.status).toBe("duplicate");
    expect(again.structured?.messageId).toBe(idk2);

    const other = await send(a, b, "RESEND-KEY-OTHER", {
      idempotency_key: key,
    });
    expect(other.isError).toBe(true);
    expect(other.text).toBe(
      "Cette clé d'idempotence a déjà servi pour un autre brief : rien n'a été envoyé.",
    );
  });
});

describe("other closures and further generations", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    a = await accountWithClaude("p5-cl-a", "Alice Expéditrice");
    b = await accountWithClaude("p5-cl-b", "Bruno Lecteur");
    await insertContactPair(a.id, b.id);
  });

  it("keeps a refused message as the answer of a repeat the same day (decision P1)", async () => {
    const first = await send(a, b, "REFUSED-STAYS");
    const id1 = String(first.structured?.messageId);
    const refused = await post(
      `/messages/${id1}/refuser`,
      {},
      { cookie: b.cookie },
    );
    expect(refused.status).toBe(303);
    expect((await messageRow(id1))?.state).toBe("refused");
    const total = await countRows("message", "sender_id = ?1", [a.id]);

    const again = await send(a, b, "REFUSED-STAYS");
    expect(again.isError).toBe(false);
    expect(again.structured?.status).toBe("duplicate");
    expect(again.structured?.messageId).toBe(id1);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(total);
  });

  it("opens a new generation for a message closed as expired by an end of contact", async () => {
    const first = await send(a, b, "ENDED-CONTACT");
    const id1 = String(first.structured?.messageId);
    // What endContact writes in 05-05: state expired, expires_at the closing time, bytes erased.
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE message SET state = 'expired', expires_at = ?2, ciphertext = NULL, purged_at = ?2 WHERE id = ?1",
      ).bind(id1, Date.now()),
      env.DB.prepare("DELETE FROM message_key WHERE message_id = ?1").bind(id1),
    ]);
    const second = await send(a, b, "ENDED-CONTACT");
    expect(second.isError).toBe(false);
    expect(second.structured?.status).toBe("sent");
    expect(second.structured?.messageId).not.toBe(id1);
    const repeat = await send(a, b, "ENDED-CONTACT");
    expect(repeat.structured?.status).toBe("duplicate");
    expect(repeat.structured?.messageId).toBe(second.structured?.messageId);
  });

  it("counts every closure: a third send after a second recall is generation 2", async () => {
    const first = await send(a, b, "RESEND-GEN2");
    await recall(a, String(first.structured?.messageId));
    const second = await send(a, b, "RESEND-GEN2");
    const id2 = String(second.structured?.messageId);
    await recall(a, id2);
    const third = await send(a, b, "RESEND-GEN2");
    expect(third.structured?.status).toBe("sent");
    const id3 = String(third.structured?.messageId);
    expect(new Set([first.structured?.messageId, id2, id3]).size).toBe(3);
    expect(await idemKeyOf(id3)).toMatch(/:g2$/);
    const repeat = await send(a, b, "RESEND-GEN2");
    expect(repeat.structured?.status).toBe("duplicate");
    expect(repeat.structured?.messageId).toBe(id3);
  });
});

describe("generation 0 is the phase-3 derivation", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    a = await accountWithClaude("p5-g0-a", "Alice Expéditrice");
    b = await accountWithClaude("p5-g0-b", "Bruno Lecteur");
    await insertContactPair(a.id, b.id);
  });

  it("derives the id and the stored key of a first send of the day from the phase-3 formula", async () => {
    const answer = await send(a, b, "GEN0-FORMULA");
    const day = new Date(String(answer.structured?.sentAt))
      .toISOString()
      .slice(0, 10);
    const expected = await phase3Id(
      a.id,
      b.id,
      String(answer.structured?.sha256),
      day,
    );
    expect(answer.structured?.messageId).toBe(expected.id);
    expect(await idemKeyOf(expected.id)).toBe(expected.autoKey);
  });

  it("gives a new id the next UTC day without any recall, as in phase 3", async () => {
    const ring = await keyringFromEnv(env);
    const deps = (at: number) => ({
      db: env.DB,
      ring,
      senderId: a.id,
      now: () => at,
    });
    const input = {
      to: b.email,
      brief: {
        title: "Jour suivant",
        objective: "Vérifier la dérivation",
        context: "Contexte",
        decisions: "Décisions",
        constraints: "Contraintes",
        openQuestions: "Questions",
      },
    };
    const day1 = Date.UTC(2031, 5, 10, 12, 0, 0);
    const day2 = day1 + 24 * 3600 * 1000;
    const one = await sendMessage(deps(day1), input);
    const two = await sendMessage(deps(day2), input);
    expect(one.ok && two.ok).toBe(true);
    if (!(one.ok && two.ok)) {
      return;
    }
    expect(one.status).toBe("sent");
    expect(two.status).toBe("sent");
    expect(one.receipt.messageId).not.toBe(two.receipt.messageId);
    const expectedTwo = await phase3Id(
      a.id,
      b.id,
      one.receipt.sha256,
      "2031-06-11",
    );
    expect(two.receipt.messageId).toBe(expectedTwo.id);
    // The same day again is a repeat, as before.
    const repeat = await sendMessage(deps(day1 + 1000), input);
    expect(repeat.ok && repeat.status).toBe("duplicate");
  });

  it("does not count a closure of another day: a recall of yesterday leaves today's key at generation 0", async () => {
    const ring = await keyringFromEnv(env);
    const deps = (at: number) => ({
      db: env.DB,
      ring,
      senderId: a.id,
      now: () => at,
    });
    const input = {
      to: b.email,
      brief: {
        title: "Autre jour",
        objective: "Une closure d'hier ne compte pas",
        context: "Contexte",
        decisions: "Décisions",
        constraints: "Contraintes",
        openQuestions: "Questions",
      },
    };
    const yesterday = Date.UTC(2032, 0, 5, 10, 0, 0);
    const today = yesterday + 24 * 3600 * 1000;
    const sent = await sendMessage(deps(yesterday), input);
    expect(sent.ok && sent.status).toBe("sent");
    if (!sent.ok) {
      return;
    }
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = ?2, ciphertext = NULL WHERE id = ?1",
    )
      .bind(sent.receipt.messageId, yesterday + 1000)
      .run();
    const next = await sendMessage(deps(today), input);
    expect(next.ok && next.status).toBe("sent");
    if (!next.ok) {
      return;
    }
    const expected = await phase3Id(
      a.id,
      b.id,
      sent.receipt.sha256,
      "2032-01-06",
    );
    expect(next.receipt.messageId).toBe(expected.id);
    expect(await idemKeyOf(next.receipt.messageId)).toBe(expected.autoKey);
  });
});

describe("a tainted sender asking for a recalled brief", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    a = await accountWithClaude("p5-tn-a", "Alice Expéditrice");
    b = await accountWithClaude("p5-tn-b", "Bruno Lecteur");
    await insertContactPair(a.id, b.id);
  });

  it("holds the request instead of replaying the recalled message, and the confirmation creates the new one", async () => {
    const first = await send(a, b, "TAINTED-RESEND");
    const id1 = String(first.structured?.messageId);
    await recall(a, id1);

    // A's Claude reads a message from B: from now on A's sends are held for the human.
    const incoming = await acceptedMessage(b, a, sampleBrief("TAINT-SOURCE"));
    const opened = await openMessage(a.token, incoming.id);
    expect(opened.isError).toBe(false);

    const held = await send(a, b, "TAINTED-RESEND");
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.text).not.toContain(id1);
    const pendingId = /\/confirmer\/([0-9a-f]{32})/.exec(
      String(held.structured?.confirmationUrl),
    )?.[1];
    expect(pendingId).toBeDefined();

    const confirmed = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: a.cookie, headers: { Origin: BASE } },
    );
    expect(confirmed.status).toBe(303);
    const rows = await env.DB.prepare(
      `SELECT id, state FROM message WHERE sender_id = ?1 AND recipient_id = ?2
        AND content_sha256 = ?3 ORDER BY created_at, id`,
    )
      .bind(a.id, b.id, first.structured?.sha256)
      .all<{ id: string; state: string }>();
    expect(rows.results).toHaveLength(2);
    const created = rows.results.find((row) => row.id !== id1);
    expect(created?.state).toBe("delivered");
    expect(rows.results.find((row) => row.id === id1)?.state).toBe("recalled");
  });
});

// A Proxy over the database that runs `rival` once, just before the first statement whose text
// contains `needle` executes: the rival then commits strictly before that statement, which is the
// interleaving a real race produces in the other order. prepare() is synchronous, so the wait is
// put on the statement's execution methods.
function racing(needle: string, rival: () => Promise<void>): D1Database {
  let fired = false;
  const fire = async () => {
    if (!fired) {
      fired = true;
      await rival();
    }
  };
  return new Proxy(env.DB, {
    get(target, property) {
      if (property === "prepare") {
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!sql.includes(needle)) {
            return statement;
          }
          const delayed = (bound: D1PreparedStatement) =>
            new Proxy(bound, {
              get(inner, name) {
                if (name === "run" || name === "first" || name === "all") {
                  return async (...args: unknown[]) => {
                    await fire();
                    return (
                      inner[name] as (...rest: unknown[]) => Promise<unknown>
                    )(...args);
                  };
                }
                const value = Reflect.get(inner, name);
                return typeof value === "function" ? value.bind(inner) : value;
              },
            });
          return new Proxy(statement, {
            get(inner, name) {
              if (name === "bind") {
                return (...args: unknown[]) => delayed(inner.bind(...args));
              }
              const value = Reflect.get(inner, name);
              return typeof value === "function" ? value.bind(inner) : value;
            },
          });
        };
      }
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function openDeps(db: D1Database, userId: string) {
  return {
    db,
    ring: () => keyringFromEnv(env),
    userId,
    now: Date.now(),
    base: env.PUBLIC_BASE_URL.replace(/\/+$/, ""),
    productName: env.PRODUCT_NAME,
  };
}

const ENVELOPE_MARKER = "DONNEES_NON_FIABLES";

describe("the recall and the first read of the recipient's Claude never both win", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    a = await accountWithClaude("p5-rr-a", "Alice Expéditrice");
    b = await accountWithClaude("p5-rr-b", "Bruno Lecteur");
    await insertContactPair(a.id, b.id);
  });

  it("recall first: the read mark changes no row, nothing of the text is returned, the taint stays", async () => {
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "Course perdue",
      body: "CANARY-05-RACE-RECALL-FIRST",
    });
    const db = racing("SET state = 'read'", async () => {
      const outcome = await recallMessage(env.DB, id, a.id, Date.now());
      expect(outcome.changed).toBe(true);
    });
    const step = await openMessageStep(openDeps(db, b.id), { id });
    expect(step.result.isError).toBe(true);
    const text = JSON.stringify(step.result);
    expect(text).toContain(NOT_FOUND_TEXT);
    expect(text).not.toContain(ENVELOPE_MARKER);
    expect(text).not.toContain("CANARY-05-RACE-RECALL-FIRST");
    expect(step.outcome).toBe("not_found");
    const row = await messageRow(id);
    expect(row?.state).toBe("recalled");
    expect(row?.read_at).toBeNull();
    // The taint is written before the content and never cleared (T-05-15).
    expect((await taintOf(b.id))?.source_sender_id).toBe(a.id);
  });

  it("read first: the Claude gets the text and the recall that follows answers rappel-impossible", async () => {
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "Lu d'abord",
      body: "CANARY-05-RACE-READ-FIRST",
    });
    const opened = await openMessage(b.token, id);
    expect(opened.isError).toBe(false);
    expect(opened.text).toContain("CANARY-05-RACE-READ-FIRST");
    const recalled = await recallOnWeb(a, id);
    expect(recalled.status).toBe(303);
    expect(recalled.headers.get("Location")).toBe(
      `/envois/${id}?msg=rappel-impossible`,
    );
    const row = await messageRow(id);
    expect(row?.state).toBe("read");
    expect(row?.read_at).not.toBeNull();
    const shown = await page(`/envois/${id}`, a.cookie);
    expect(shown.text).toContain("Transmis à Claude");
    expect(shown.text).toContain("Rappel impossible");
  });

  it("exactly one wins in each of twenty concurrent rounds", async () => {
    const outcomes = { recalled: 0, read: 0 };
    for (let round = 0; round < 20; round += 1) {
      const canary = `CANARY-05-ROUND-${round}`;
      const id = await seedAcceptedMessage(a.id, b.id, {
        title: `Tour ${round}`,
        body: canary,
      });
      const [recalled, opened] = await Promise.all([
        recallOnWeb(a, id),
        callTool(b.token, "open_message", { id }),
      ]);
      expect(recalled.status).toBe(303);
      const row = await messageRow(id);
      if (row?.state === "recalled") {
        expect(opened.isError).toBe(true);
        expect(opened.text).toBe(NOT_FOUND_TEXT);
        expect(opened.text).not.toContain(canary);
        expect(recalled.headers.get("Location")).not.toContain("impossible");
        outcomes.recalled += 1;
      } else {
        expect(row?.state).toBe("read");
        expect(opened.isError).toBe(false);
        expect(opened.text).toContain(ENVELOPE_MARKER);
        expect(opened.text).toContain(canary);
        expect(recalled.headers.get("Location")).toBe(
          `/envois/${id}?msg=rappel-impossible`,
        );
        outcomes.read += 1;
      }
    }
    expect(outcomes.recalled + outcomes.read).toBe(20);
  });

  it("a second reading still returns the envelope and leaves read_at as the first reading set it", async () => {
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "Relu",
      body: "CANARY-05-REREAD",
    });
    const first = await openMessage(b.token, id);
    expect(first.isError).toBe(false);
    const readAt = (await messageRow(id))?.read_at;
    expect(readAt).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await openMessage(b.token, id);
    expect(second.isError).toBe(false);
    expect(second.text).toContain("CANARY-05-REREAD");
    const row = await messageRow(id);
    expect(row?.state).toBe("read");
    expect(row?.read_at).toBe(readAt);
  });

  it("a later page also passes the mark: asking for part 2 first marks the message read", async () => {
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "Long",
      body: `${"x".repeat(60_000)} CANARY-05-PAGES`,
    });
    const second = await openMessage(b.token, id, 2);
    expect(second.isError).toBe(false);
    expect((await messageRow(id))?.state).toBe("read");
    // And the recall is refused afterwards.
    const recalled = await recallOnWeb(a, id);
    expect(recalled.headers.get("Location")).toBe(
      `/envois/${id}?msg=rappel-impossible`,
    );
  });

  it("answers the uniform not-found text for a message past expires_at, before any hourly run", async () => {
    const created = Date.now() - 31 * 24 * 3600 * 1000;
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "Périmé",
      body: "CANARY-05-PAST-EXPIRY",
      createdAt: created,
    });
    const opened = await openMessage(b.token, id);
    expect(opened.isError).toBe(true);
    expect(opened.text).toBe(NOT_FOUND_TEXT);
    expect((await messageRow(id))?.state).toBe("accepted");
    expect((await messageRow(id))?.read_at).toBeNull();
  });

  describe("markTransmitted", () => {
    it("changes one row for an open accepted or read message of the recipient, and only that", async () => {
      const now = Date.now();
      const accepted = await seedAcceptedMessage(a.id, b.id, {
        title: "A",
        body: "x",
      });
      expect(await markTransmitted(env.DB, accepted, b.id, now)).toBe(true);
      const row = await messageRow(accepted);
      expect(row?.state).toBe("read");
      expect(row?.read_at).toBe(now);
      // Again: still true, read_at unchanged by the re-read.
      expect(await markTransmitted(env.DB, accepted, b.id, now + 5000)).toBe(
        true,
      );
      expect((await messageRow(accepted))?.read_at).toBe(now);
      // The acceptance columns are never written.
      expect((await messageRow(accepted))?.accepted_at).toBe(row?.accepted_at);
    });

    it("changes nothing for a delivered, refused, recalled, expired, purged or someone else's message", async () => {
      const now = Date.now();
      const stranger = await accountWithClaude("p5-rr-s", "Stéphane Tiers");
      const delivered = await seedAcceptedMessage(a.id, b.id, {
        title: "D",
        body: "x",
        state: "delivered",
      });
      const refused = await seedAcceptedMessage(a.id, b.id, {
        title: "R",
        body: "x",
        state: "refused",
      });
      const recalled = await seedAcceptedMessage(a.id, b.id, {
        title: "C",
        body: "x",
      });
      await recallMessage(env.DB, recalled, a.id, now);
      const expired = await seedAcceptedMessage(a.id, b.id, {
        title: "E",
        body: "x",
        createdAt: now - 31 * 24 * 3600 * 1000,
      });
      const purged = await seedAcceptedMessage(a.id, b.id, {
        title: "P",
        body: "x",
      });
      await env.DB.prepare("UPDATE message SET ciphertext = NULL WHERE id = ?1")
        .bind(purged)
        .run();
      const mine = await seedAcceptedMessage(a.id, b.id, {
        title: "M",
        body: "x",
      });
      for (const id of [delivered, refused, recalled, expired, purged]) {
        expect(await markTransmitted(env.DB, id, b.id, now), id).toBe(false);
      }
      expect(await markTransmitted(env.DB, mine, stranger.id, now)).toBe(false);
      expect((await messageRow(delivered))?.state).toBe("delivered");
      expect((await messageRow(refused))?.state).toBe("refused");
      expect((await messageRow(mine))?.state).toBe("accepted");
      expect((await messageRow(mine))?.read_at).toBeNull();
    });
  });
});

interface Person {
  id: string;
  email: string;
}

// A user row without a sign-in: enough to send from and to through the use case.
async function plainUser(prefix: string): Promise<Person> {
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

describe("no e-mail announces a closed message", () => {
  let sender: Person;

  beforeAll(async () => {
    sender = await plainUser("p5-mail-s");
  });

  // A delivered message to a fresh recipient (the pair throttle of one e-mail per ten minutes
  // would otherwise suppress the row for another reason), its outbox row still pending.
  async function delivered(tag: string) {
    const recipient = await plainUser("p5-mail-r");
    await insertContactPair(sender.id, recipient.id);
    const ring = await keyringFromEnv(env);
    const result = await sendMessage(
      { db: env.DB, ring, senderId: sender.id },
      {
        to: recipient.email,
        brief: {
          title: `Titre ${tag}`,
          objective: "o",
          context: "c",
          decisions: "d",
          constraints: "k",
          openQuestions: "q",
        },
      },
    );
    if (!result.ok || !result.notification) {
      throw new Error("send refused");
    }
    expect(result.notification.state).toBe("pending");
    return {
      recipient,
      messageId: result.receipt.messageId,
      notificationId: result.notification.id,
    };
  }

  const mailsTo = (email: string) =>
    testOutbox().filter((mail) => mail.to === email);

  it("still sends the row of a delivered message, with or without the seam", async () => {
    const one = await delivered("open-1");
    await dispatchNotification(env, one.notificationId);
    expect(mailsTo(one.recipient.email)).toHaveLength(1);
    expect(await notificationState("message_received", one.messageId)).toBe(
      "sent",
    );
    const two = await delivered("open-2");
    let called = 0;
    await dispatchNotification(env, two.notificationId, {
      beforeProviderCall: async () => {
        called += 1;
      },
    });
    expect(called).toBe(1);
    expect(mailsTo(two.recipient.email)).toHaveLength(1);
    expect(await notificationState("message_received", two.messageId)).toBe(
      "sent",
    );
  });

  it("suppresses a pending row whose message was recalled without the batch noticing", async () => {
    const closed = await delivered("recalled");
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = ?2, ciphertext = NULL WHERE id = ?1",
    )
      .bind(closed.messageId, Date.now())
      .run();
    await dispatchNotification(env, closed.notificationId);
    expect(await notificationState("message_received", closed.messageId)).toBe(
      "suppressed",
    );
    expect(mailsTo(closed.recipient.email)).toHaveLength(0);
  });

  it("suppresses a pending row whose message expired, stored or by the clock", async () => {
    const stored = await delivered("expired-stored");
    await env.DB.prepare(
      "UPDATE message SET state = 'expired', ciphertext = NULL WHERE id = ?1",
    )
      .bind(stored.messageId)
      .run();
    const late = await delivered("expired-clock");
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(late.messageId, Date.now() - 1000)
      .run();
    for (const item of [stored, late]) {
      await dispatchNotification(env, item.notificationId);
      expect(await notificationState("message_received", item.messageId)).toBe(
        "suppressed",
      );
      expect(mailsTo(item.recipient.email)).toHaveLength(0);
    }
  });

  it("suppresses a row already claimed when the recall lands between the claim and the provider call", async () => {
    const claimed = await delivered("in-sending");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      await dispatchNotification(env, claimed.notificationId, {
        beforeProviderCall: async () => {
          // The claim is already taken: the row is « sending ».
          expect(
            await notificationState("message_received", claimed.messageId),
          ).toBe("sending");
          const outcome = await recallMessage(
            env.DB,
            claimed.messageId,
            sender.id,
            Date.now(),
          );
          expect(outcome.changed).toBe(true);
          // The recall batch suppresses pending rows only: this one is untouched by it.
          expect(
            await notificationState("message_received", claimed.messageId),
          ).toBe("sending");
        },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
    expect(await notificationState("message_received", claimed.messageId)).toBe(
      "suppressed",
    );
    expect(mailsTo(claimed.recipient.email)).toHaveLength(0);
  });
});
