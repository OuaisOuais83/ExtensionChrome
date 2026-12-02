// The guards of a reply (plan 08-05, REPLY-01, success criterion 3, decisions C5, C7 and D3): every
// refusal of reply_to_message is one sentence that tells nothing about the other person (an unknown
// id, a message of someone else, a message the caller sent, a refused, recalled or expired parent, a
// contact removed or blocked on either side), writes nothing and costs one call; the caps of a send
// apply to a reply with their factual texts; and recall, read-time expiry, the hourly purge, the end
// of a contact and the erasure of an account treat a reply exactly as they treat a brief.
// Phase-3 to phase-5 helpers, unique e-mails, the real tool and the real pages.
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { LIMITS, windowStart } from "../src/core/policy/limits.ts";
import worker from "../src/index.ts";
import {
  holdRefusalText,
  NOT_FOUND_TEXT,
  REPLY_UNAVAILABLE_TEXT,
  replyNotAcceptedText,
} from "../src/read/model-text.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  pendingRows,
  readerPair,
  tableSnapshot,
} from "./helpers/phase4.ts";
import {
  contactIdOf,
  endContactOnWeb,
  keyCount,
  messageRow,
  recallOnWeb,
  sendBrief,
} from "./helpers/phase5.ts";
import {
  sentReply as confirmedReply,
  heldReply,
  replyOnce,
  replyPair,
} from "./helpers/phase8.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const CANARY = "CANARY-08-GUARD";
const REPLY_TEXT = `Réponse de test. ${CANARY}`;
const UNKNOWN_ID = "msg_ZZZZZZZZZZZZZZZZZZZZZZ";

function plain(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

// The <li class="row card"> of a list page that links to `href`, as plain text.
function rowText(html: string, href: string): string | undefined {
  const row = html
    .split('<li class="row card">')
    .slice(1)
    .find((item) => item.includes(`href="${href}"`));
  return row === undefined ? undefined : plain(row);
}

// The thread list of a page as plain text, or undefined when the page has none.
function threadText(html: string): string | undefined {
  const match = /<ol class="thread">(.*?)<\/ol>/s.exec(html);
  return match === null ? undefined : plain(match[1] ?? "");
}

// What a refused reply may change: nothing in these tables, nothing in the notifications of the
// caller, and no send bucket of the caller. The per-grant call bucket is measured on its own.
const WRITE_TABLES = [
  "message",
  "message_key",
  "credit_ledger",
  "pending_send",
  "send_fanout",
];

async function writesOf(caller: ClaudeAccount): Promise<string> {
  const notifications = await env.DB.prepare(
    "SELECT id, kind, ref_id, user_id, actor_id FROM notification WHERE actor_id = ?1 ORDER BY rowid",
  )
    .bind(caller.id)
    .all();
  const buckets = await env.DB.prepare(
    "SELECT key, window_start, count FROM rate_bucket WHERE key LIKE ?1 ORDER BY key",
  )
    .bind(`u:${caller.id}:%`)
    .all();
  return JSON.stringify([
    await tableSnapshot(WRITE_TABLES),
    notifications.results,
    buckets.results,
  ]);
}

async function callsCounted(): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(count), 0) AS n FROM rate_bucket WHERE key LIKE 'g:%'",
  ).first<{ n: number }>();
  return row?.n ?? 0;
}

// The refusal of a reply: one isError result with one text item and no structured content, no write
// anywhere, and exactly one call counted on the caller's grant.
async function refusedReply(
  caller: ClaudeAccount,
  messageId: string,
  text = REPLY_TEXT,
) {
  const before = await writesOf(caller);
  const calls = await callsCounted();
  const refused = await replyOnce(caller, messageId, text);
  expect(refused.isError, messageId).toBe(true);
  expect(refused.structured, messageId).toBeUndefined();
  // One sentence, and at most the reminder count line of phase 04.1 after it.
  expect(refused.blocks.length, messageId).toBeLessThanOrEqual(2);
  expect(refused.text).not.toContain(CANARY);
  expect(await writesOf(caller)).toBe(before);
  expect(await callsCounted()).toBe(calls + 1);
  return refused;
}

describe("the refusal matrix: one sentence whatever the reason", () => {
  // Every case builds its own pair, so that one action never colours another case.
  type Setup = (
    prefix: string,
  ) => Promise<{ caller: ClaudeAccount; messageId: string }>;

  const cases: [string, Setup][] = [
    [
      "an unknown message id",
      async (prefix) => ({
        caller: (await readerPair(prefix)).b,
        messageId: UNKNOWN_ID,
      }),
    ],
    [
      "a malformed message id",
      async (prefix) => ({
        caller: (await readerPair(prefix)).b,
        messageId: "pas-un-identifiant",
      }),
    ],
    [
      "a message that a sent to somebody else",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const c = await accountWithClaude(`${prefix}-c`, "Chloé Tierce");
        await insertContactPair(a.id, c.id);
        const toC = await sendBrief(a, c.email, `${prefix}-to-c`);
        return { caller: b, messageId: toC.id };
      },
    ],
    [
      "a message that the caller sent",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const own = await sendBrief(b, a.email, `${prefix}-own`);
        return { caller: b, messageId: own.id };
      },
    ],
    [
      "a message that the caller refused",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const sent = await sendBrief(a, b.email, `${prefix}-refused`);
        const refused = await post(
          `/messages/${sent.id}/refuser`,
          {},
          { cookie: b.cookie },
        );
        expect(refused.status).toBe(303);
        expect((await messageRow(sent.id))?.state).toBe("refused");
        return { caller: b, messageId: sent.id };
      },
    ],
    [
      "a message that its sender recalled",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const accepted = await acceptedMessage(a, b);
        expect((await recallOnWeb(a, accepted.id)).status).toBe(303);
        expect((await messageRow(accepted.id))?.state).toBe("recalled");
        return { caller: b, messageId: accepted.id };
      },
    ],
    [
      "a message past its validity",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const accepted = await acceptedMessage(a, b);
        await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
          .bind(accepted.id, Date.now() - 1000)
          .run();
        return { caller: b, messageId: accepted.id };
      },
    ],
    [
      "a sender whom the caller removed from their contacts",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const accepted = await acceptedMessage(a, b);
        const ended = await endContactOnWeb(
          b,
          await contactIdOf(b.id, a.id),
          "supprimer",
        );
        expect(ended.status).toBe(303);
        return { caller: b, messageId: accepted.id };
      },
    ],
    [
      "a sender whom the caller blocked",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const accepted = await acceptedMessage(a, b);
        const ended = await endContactOnWeb(
          b,
          await contactIdOf(b.id, a.id),
          "bloquer",
        );
        expect(ended.status).toBe(303);
        return { caller: b, messageId: accepted.id };
      },
    ],
    [
      "a caller whom the sender blocked",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const accepted = await acceptedMessage(a, b);
        const ended = await endContactOnWeb(
          a,
          await contactIdOf(a.id, b.id),
          "bloquer",
        );
        expect(ended.status).toBe(303);
        return { caller: b, messageId: accepted.id };
      },
    ],
    [
      "a caller whom the sender removed",
      async (prefix) => {
        const { a, b } = await readerPair(prefix);
        const accepted = await acceptedMessage(a, b);
        const ended = await endContactOnWeb(
          a,
          await contactIdOf(a.id, b.id),
          "supprimer",
        );
        expect(ended.status).toBe(303);
        return { caller: b, messageId: accepted.id };
      },
    ],
  ];

  it("answers the same sentence, byte for byte, to every one of the eleven cases, and writes nothing", async () => {
    const answers = new Map<string, string>();
    for (const [index, [label, setup]] of cases.entries()) {
      const { caller, messageId } = await setup(`p8-guard-m${index}`);
      const refused = await refusedReply(caller, messageId);
      answers.set(label, refused.blocks[0] ?? "");
    }
    expect(answers.size).toBe(11);
    for (const [label, text] of answers) {
      expect(text, label).toBe(REPLY_UNAVAILABLE_TEXT);
    }
    expect(new Set(answers.values()).size).toBe(1);
  });

  it("is not an oracle about the other person: nothing names an e-mail, an id or a state", () => {
    expect(REPLY_UNAVAILABLE_TEXT).not.toMatch(
      /@|msg_|bloqu|supprim|rappel|expir/i,
    );
  });

  it("tells the person only what they can act on: a message not accepted yet names its page", async () => {
    const { a, b } = await readerPair("p8-guard-wait");
    const waiting = await sendBrief(a, b.email, `${CANARY}-wait`);
    // The reminder line of phase 04.1 may mark the waiting message as signalled: only the rows a
    // reply would create are compared.
    const counts = async () =>
      [
        await countRows("message", "sender_id = ?1", [b.id]),
        await countRows("pending_send", "user_id = ?1", [b.id]),
        await countRows("credit_ledger", "user_id = ?1", [b.id]),
      ].join(",");
    const before = await counts();
    const refused = await replyOnce(b, waiting.id, REPLY_TEXT);
    expect(refused.isError).toBe(true);
    expect(refused.structured).toBeUndefined();
    expect(refused.blocks[0]).toBe(replyNotAcceptedText(BASE, waiting.id));
    expect(refused.blocks[0]).not.toBe(REPLY_UNAVAILABLE_TEXT);
    expect(refused.text).not.toContain(a.email);
    expect(refused.text).not.toContain(CANARY);
    expect(await counts()).toBe(before);
  });

  it("has no way to aim a reply: a forged recipient field is dropped or refused, never obeyed", async () => {
    const { a, b, parentId } = await replyPair("p8-guard-forge");
    const c = await accountWithClaude("p8-guard-forge-c", "Chloé Tierce");
    await insertContactPair(b.id, c.id);
    const extras: Record<string, unknown>[] = [
      { to: c.email },
      { recipient_id: c.id },
      { recipient: { email: c.email } },
    ];
    for (const [index, extra] of extras.entries()) {
      const answer = await callTool(b.token, "reply_to_message", {
        message_id: parentId,
        text: `${REPLY_TEXT} ${index}`,
        ...extra,
      });
      if (!answer.isError) {
        // Quick task M1: every reply is held for the web, towards the author of the parent only.
        expect(answer.structured?.status).toBe("pending");
        expect(answer.structured?.recipient.email).toBe(a.email);
      }
      expect(answer.text).not.toContain(c.email);
    }
    // Whatever the schema did with the extra fields, nothing ever went to c.
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM message WHERE recipient_id = ?1",
        )
          .bind(c.id)
          .first<{ n: number }>()
      )?.n,
    ).toBe(0);
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM pending_send WHERE recipient_id = ?1",
        )
          .bind(c.id)
          .first<{ n: number }>()
      )?.n,
    ).toBe(0);
  });

  it("answers the text refusals with the factual sentences and writes nothing", async () => {
    const { b, parentId } = await replyPair("p8-guard-text");
    const before = await writesOf(b);
    const empty = await replyOnce(b, parentId, "  \n ");
    expect(empty.blocks[0]).toBe(
      "Réponse refusée : le texte est vide. Rien n'a été envoyé.",
    );
    const long = await replyOnce(b, parentId, `${CANARY}${"x".repeat(8000)}`);
    expect(long.blocks[0]).toBe(
      "Réponse refusée : le texte dépasse 8 000 caractères. Rien n'a été envoyé.",
    );
    const control = await replyOnce(b, parentId, `a\u0007b ${CANARY}`);
    expect(control.isError).toBe(true);
    for (const refused of [empty, long, control]) {
      expect(refused.isError).toBe(true);
      expect(refused.structured).toBeUndefined();
      expect(refused.text).not.toContain(CANARY);
    }
    // Only the calls moved: nothing was written for a refused text.
    const after = await writesOf(b);
    expect(after).toBe(before);
  });
});

describe("the caps of a send apply to a reply", () => {
  // Quick task M1: an untainted reply is held too, so the send caps are decided by the web
  // confirmation (the only path that makes a reply leave), never on the model call.
  it("holds an untainted reply when the hour is full; the web confirmation refuses it by the cap and writes no message", async () => {
    const { b, parentId } = await replyPair("p8-guard-hour");
    await env.DB.prepare(
      "INSERT INTO rate_bucket(key, window_start, count) VALUES (?1, ?2, ?3)",
    )
      .bind(
        `u:${b.id}:send:hour`,
        windowStart(Date.now(), "hour"),
        LIMITS.sendsPerHour,
      )
      .run();
    const held = await replyOnce(b, parentId, REPLY_TEXT);
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.text).not.toContain(CANARY);
    const pendingId = String(held.structured?.confirmationUrl).split("/").pop();
    const refused = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(refused.status).toBe(409);
    expect(decode(await refused.text())).toContain(
      `Votre compte a atteint sa limite de ${LIMITS.sendsPerHour} envois par heure.`,
    );
    expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
    expect((await pendingRows(b.id))[0]?.status).toBe("pending");
  });

  it("refuses the confirmation of a reply after the waiting cap of the recipient, writes no message, and lifts it when they accept", async () => {
    const { a, b, parentId } = await replyPair("p8-guard-wait-cap");
    // b's briefs to a fill the waiting cap (an untainted send_message leaves at once).
    const ids: string[] = [];
    for (let index = 1; index <= LIMITS.waitingPerRecipient; index += 1) {
      const sent = await sendBrief(b, a.email, `${CANARY}-${index}`);
      ids.push(sent.id);
    }
    const held = await replyOnce(b, parentId, `${REPLY_TEXT} de trop`);
    expect(held.structured?.status).toBe("pending");
    const pendingId = String(held.structured?.confirmationUrl).split("/").pop();
    const before = await countRows("message", "sender_id = ?1", [b.id]);
    const refused = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(refused.status).toBe(409);
    expect(decode(await refused.text())).toContain(
      `${LIMITS.waitingPerRecipient} messages de votre compte attendent déjà l'acceptation de ce contact.`,
    );
    // Nothing written, the request stays open.
    expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(before);
    expect((await pendingRows(b.id))[0]?.status).toBe("pending");

    for (const id of ids) {
      const accepted = await post(
        `/messages/${id}/accepter`,
        {},
        { cookie: a.cookie },
      );
      expect(accepted.status).toBe(303);
    }
    const again = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(again.status).toBe(303);
    expect(await countRows("message", "reply_to_id = ?1", [parentId])).toBe(1);
  });

  it("refuses a fourth held reply with the held-send cap text and keeps the three requests", async () => {
    const { b, parentId } = await replyPair("p8-guard-held-cap");
    for (let index = 1; index <= LIMITS.openPendings; index += 1) {
      await heldReply(b, parentId, `${REPLY_TEXT} ${index}`);
    }
    expect(await pendingRows(b.id)).toHaveLength(LIMITS.openPendings);
    const before = await writesOf(b);
    const refused = await replyOnce(b, parentId, `${REPLY_TEXT} quatrième`);
    expect(refused.isError).toBe(true);
    expect(refused.structured).toBeUndefined();
    expect(refused.text).toBe(
      holdRefusalText({ kind: "refused", code: "limite_attentes" }),
    );
    expect(refused.text).not.toContain(CANARY);
    expect(await writesOf(b)).toBe(before);
    expect(await pendingRows(b.id)).toHaveLength(LIMITS.openPendings);
  });
});

// The reply that b sends to a (a accepted the parent and, for the cases that say so, the reply).
async function sentReply(
  prefix: string,
  accept: boolean,
): Promise<{
  a: ClaudeAccount;
  b: ClaudeAccount;
  parentId: string;
  replyId: string;
}> {
  const { a, b, parentId } = await replyPair(prefix);
  // Quick task M1: held, then confirmed by b on the web.
  const { messageId: replyId } = await confirmedReply(b, parentId, REPLY_TEXT);
  if (accept) {
    const accepted = await post(
      `/messages/${replyId}/accepter`,
      {},
      { cookie: a.cookie },
    );
    expect(accepted.status).toBe(303);
  }
  return { a, b, parentId, replyId };
}

describe("recall applies to a reply as to a brief", () => {
  it("lets the author recall an accepted, unread reply: nothing is left to read, anywhere", async () => {
    const { a, b, parentId, replyId } = await sentReply(
      "p8-guard-recall",
      true,
    );
    expect(await keyCount(replyId)).toBe(1);
    const recalled = await recallOnWeb(b, replyId);
    expect(recalled.status).toBe(303);
    expect(recalled.headers.get("Location")).toBe(
      `/envois/${replyId}?msg=rappele`,
    );
    const row = await messageRow(replyId);
    expect(row?.state).toBe("recalled");
    expect(row?.ciphertext).toBeNull();
    expect(await keyCount(replyId)).toBe(0);

    // The receiver: a 404 page without the text, « Rappelé » on the row, nothing for Claude.
    const web = await page(`/messages/${replyId}`, a.cookie);
    expect(web.response.status).toBe(404);
    expect(web.html).not.toContain(CANARY);
    const inbox = await page("/messages", a.cookie);
    expect(rowText(inbox.html, `/messages/${replyId}`)).toContain("Rappelé");
    expect(inbox.html).not.toContain(CANARY);
    const opened = await openMessage(a.token, replyId);
    expect(opened.isError).toBe(true);
    expect(opened.blocks[0]).toBe(NOT_FOUND_TEXT);
    expect(opened.text).not.toContain(CANARY);
    const listed = await callTool(a.token, "list_inbox", {});
    expect(listed.text).not.toContain(replyId);
    expect(listed.text).not.toContain(CANARY);

    // The thread line of the parent, on both sides, shows the closed state and no text.
    const sentSide = await page(`/envois/${parentId}`, a.cookie);
    const receivedSide = await page(`/messages/${parentId}`, b.cookie);
    for (const html of [sentSide.html, receivedSide.html]) {
      const thread = threadText(html);
      expect(thread, "thread list").toBeDefined();
      expect(thread).toContain("Rappelé");
      expect(html).not.toContain(CANARY);
    }
    // A second recall changes nothing.
    const before = await tableSnapshot(["message", "message_key"]);
    const again = await recallOnWeb(b, replyId);
    expect(again.headers.get("Location")).toBe(
      `/envois/${replyId}?msg=rappel-impossible`,
    );
    expect(await tableSnapshot(["message", "message_key"])).toBe(before);
  });

  it("refuses the recall of a reply that a's Claude has read, as for a brief", async () => {
    const { a, b, replyId } = await sentReply("p8-guard-recall-read", true);
    const read = await openMessage(a.token, replyId);
    expect(read.isError).toBe(false);
    const recalled = await recallOnWeb(b, replyId);
    expect(recalled.headers.get("Location")).toBe(
      `/envois/${replyId}?msg=rappel-impossible`,
    );
    expect((await messageRow(replyId))?.state).toBe("read");
    expect((await messageRow(replyId))?.ciphertext).not.toBeNull();
  });
});

async function runScheduled(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled(
    {
      scheduledTime: Date.now(),
      cron: "17 * * * *",
      noRetry() {},
    } as ScheduledController,
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
}

describe("expiry applies to a reply as to a brief", () => {
  it("makes a reply unreadable from its expires_at on every surface, then the hourly run destroys its bytes", async () => {
    const { a, b, parentId, replyId } = await sentReply(
      "p8-guard-expiry",
      true,
    );
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(replyId, Date.now() - 1000)
      .run();
    // The stored state still says open and the bytes are there, as between the instant and the run.
    const stored = await messageRow(replyId);
    expect(stored?.state).toBe("accepted");
    expect(stored?.ciphertext).not.toBeNull();

    const surfaces = async () => {
      const inbox = await page("/messages", a.cookie);
      const detail = await page(`/messages/${replyId}`, a.cookie);
      const download = await page(`/messages/${replyId}/original.md`, a.cookie);
      const envois = await page("/envois", b.cookie);
      const envoi = await page(`/envois/${replyId}`, b.cookie);
      const opened = await openMessage(a.token, replyId);
      const listed = await callTool(a.token, "list_inbox", {});
      const parentThreadA = await page(`/envois/${parentId}`, a.cookie);
      const parentThreadB = await page(`/messages/${parentId}`, b.cookie);
      return {
        inboxRow: rowText(inbox.html, `/messages/${replyId}`),
        detailStatus: detail.response.status,
        detailH1: h1Of(detail.html),
        detailHtml: detail.html,
        downloadStatus: download.response.status,
        envoisRow: rowText(envois.html, `/envois/${replyId}`),
        envoiStatus: envoi.response.status,
        envoiHtml: envoi.html,
        opened: opened.text,
        listed: listed.text,
        threadA: threadText(parentThreadA.html),
        threadB: threadText(parentThreadB.html),
      };
    };

    const check = (view: Awaited<ReturnType<typeof surfaces>>) => {
      expect(view.inboxRow).toContain("Expiré");
      expect(view.inboxRow).not.toContain("Accepté");
      expect(view.detailStatus).toBe(404);
      expect(view.detailH1).toBe("Ce message a expiré");
      expect(view.detailHtml).not.toContain(CANARY);
      expect(view.downloadStatus).toBe(404);
      expect(view.envoisRow).toContain("Expiré");
      expect(view.envoiStatus).toBe(200);
      expect(view.envoiHtml).not.toContain(CANARY);
      expect(view.opened).toContain(NOT_FOUND_TEXT);
      expect(view.opened).not.toContain(CANARY);
      expect(view.listed).not.toContain(replyId);
      expect(view.threadA).toContain("Expiré");
      expect(view.threadB).toContain("Expiré");
    };

    check(await surfaces());
    // The hourly run aligns the stored state and destroys the bytes and their wraps.
    await runScheduled();
    const purged = await messageRow(replyId);
    expect(purged?.state).toBe("expired");
    expect(purged?.ciphertext).toBeNull();
    expect(await keyCount(replyId)).toBe(0);
    check(await surfaces());
  });

  it("destroys the bytes of a closed reply in the hourly run exactly as for a recalled brief", async () => {
    const { a, b, replyId } = await sentReply("p8-guard-purge", false);
    const control = await sendBrief(b, a.email, `${CANARY}-control`);
    for (const id of [replyId, control.id]) {
      await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
        .bind(id, Date.now() - 1000)
        .run();
    }
    await runScheduled();
    for (const id of [replyId, control.id]) {
      const row = await messageRow(id);
      expect(row?.state, id).toBe("expired");
      expect(row?.ciphertext, id).toBeNull();
      expect(row?.purged_at, id).not.toBeNull();
      expect(await keyCount(id), id).toBe(0);
    }
  });
});

describe("the end of a contact and the erasure of an account apply to a reply as to a brief", () => {
  it("closes and erases a reply that waits for a's decision when a blocks b, like a brief of b", async () => {
    const { a, b, replyId } = await sentReply("p8-guard-block", false);
    const control = await sendBrief(b, a.email, `${CANARY}-block-control`);
    expect((await messageRow(replyId))?.state).toBe("delivered");
    expect((await messageRow(control.id))?.state).toBe("delivered");
    const blocked = await endContactOnWeb(
      a,
      await contactIdOf(a.id, b.id),
      "bloquer",
    );
    expect(blocked.status).toBe(303);
    for (const id of [replyId, control.id]) {
      const row = await messageRow(id);
      expect(row?.state, id).toBe("expired");
      expect(row?.ciphertext, id).toBeNull();
      expect(row?.purged_at, id).toBe(row?.expires_at);
      expect(await keyCount(id), id).toBe(0);
    }
    // Nothing for a's Claude, and the same page for both messages.
    const opened = await openMessage(a.token, replyId);
    expect(opened.text).toContain(NOT_FOUND_TEXT);
    const listed = await callTool(a.token, "list_inbox", {});
    expect(listed.text).not.toContain(replyId);
    expect(listed.text).not.toContain(CANARY);
    const replyPage = await page(`/messages/${replyId}`, a.cookie);
    const briefPage = await page(`/messages/${control.id}`, a.cookie);
    expect(replyPage.response.status).toBe(briefPage.response.status);
    expect(h1Of(replyPage.html)).toBe(h1Of(briefPage.html));
  });

  it("leaves a reply that a accepted before the block where it was, like an accepted brief", async () => {
    const { a, b, replyId } = await sentReply("p8-guard-block-acc", true);
    const control = await sendBrief(b, a.email, `${CANARY}-block-acc-control`);
    expect(
      (await post(`/messages/${control.id}/accepter`, {}, { cookie: a.cookie }))
        .status,
    ).toBe(303);
    const blocked = await endContactOnWeb(
      a,
      await contactIdOf(a.id, b.id),
      "bloquer",
    );
    expect(blocked.status).toBe(303);
    for (const id of [replyId, control.id]) {
      const row = await messageRow(id);
      expect(row?.state, id).toBe("accepted");
      expect(row?.ciphertext, id).not.toBeNull();
    }
  });

  it("removes the replies of an account with it, leaving no orphan row, and an erased reply leaves the thread of the parent", async () => {
    // A reply row erased on its own: the thread of the parent no longer lists it.
    const { a, parentId, replyId } = await sentReply("p8-guard-erase", false);
    const before = threadText(
      (await page(`/envois/${parentId}`, a.cookie)).html,
    );
    expect(before).toBeDefined();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM message_key WHERE message_id = ?1").bind(
        replyId,
      ),
      env.DB.prepare("DELETE FROM message WHERE id = ?1").bind(replyId),
    ]);
    const after = await page(`/envois/${parentId}`, a.cookie);
    expect(after.response.status).toBe(200);
    expect(threadText(after.html)).toBeUndefined();

    // An account erased: every message of the pair goes with it, with its wraps.
    const pair = await sentReply("p8-guard-erase-user", true);
    expect(await keyCount(pair.replyId)).toBe(1);
    await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?1')
      .bind(pair.b.id)
      .run();
    expect(await messageRow(pair.replyId)).toBeNull();
    expect(await messageRow(pair.parentId)).toBeNull();
    expect(await keyCount(pair.replyId)).toBe(0);
    expect(await keyCount(pair.parentId)).toBe(0);
  });
});
