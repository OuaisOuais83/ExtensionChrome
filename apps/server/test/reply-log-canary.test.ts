// Log hygiene over every journey of a reply (plan 08-05, threat T-08-19): a canary placed in the
// text of the replies, in the brief, in both display names and in the local part of both addresses,
// and every identifier a reply touches (message, held request, receipt), must not appear in any
// captured log line; no line carries an e-mail, a message id, a 32-hex id or a receipt; every line
// is an event of the closed enum with a route template, and the send events of a reply say only
// « reply » and an outcome of the enum. The journeys: an untainted reply and its repeat, the
// receiver's acceptance and reading, a reply to the reply, a held reply and its web confirmation,
// its cancellation, the refusals (unknown id, not accepted, invalid text, a cap), the recall of a
// reply, every page that shows the thread, and the hourly run a month on.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { runEgressMaintenance } from "../src/core/policy/egress.ts";
import { LIMITS, windowStart } from "../src/core/policy/limits.ts";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  insertContactPair,
  sampleBrief,
  type ToolCall,
} from "./helpers/phase3.ts";
import { acceptedMessage, openMessage, pendingRows } from "./helpers/phase4.ts";
import { recallOnWeb, sendBrief } from "./helpers/phase5.ts";
import { heldReply, replyOnce, sentReply } from "./helpers/phase8.ts";
import { page, post } from "./helpers/signin.ts";

const BRIEF_CANARY = "CANARY-P8LOG-BRIEF";
const REPLY_CANARY = "CANARY-P8LOG-REPLY";
const NAME_CANARY = "KANARIP8NOM";
// Lowercase and without separators: it must survive e-mail normalisation to be searchable.
const MAIL_CANARY = "canaryp8logmail";
const DAY = 24 * 3600 * 1000;

// A refused reply, with the answer in the failure message when it was not refused.
async function expectRefused(
  label: string,
  call: Promise<ToolCall>,
): Promise<void> {
  const answer = await call;
  expect(answer.isError, `${label}: ${answer.text.slice(0, 160)}`).toBe(true);
}

let capture: ReturnType<typeof captureConsole> | null = null;

afterEach(() => {
  capture?.restore();
  capture = null;
});

describe("logs over the journeys of a reply", { timeout: 180_000 }, () => {
  it("never carry an address, a name, a text, an id or a receipt, and stay enum-only", async () => {
    capture = captureConsole();
    const forbidden: string[] = [
      MAIL_CANARY,
      BRIEF_CANARY,
      REPLY_CANARY,
      NAME_CANARY,
      "Lancement du site",
    ];
    const remember = (...values: Array<string | undefined>): void => {
      for (const value of values) {
        if (value) {
          forbidden.push(value);
        }
      }
    };

    const a = await accountWithClaude(
      `${MAIL_CANARY}-a`,
      `${NAME_CANARY} Alice`,
    );
    const b = await accountWithClaude(
      `${MAIL_CANARY}-b`,
      `${NAME_CANARY} Bruno`,
    );
    await insertContactPair(a.id, b.id);
    remember(a.email, b.email);

    // The brief, accepted by b; b replies (nothing read yet, held all the same since quick task M1,
    // then confirmed on the web), then repeats the call.
    const parent = await acceptedMessage(a, b, sampleBrief(BRIEF_CANARY));
    remember(parent.id, parent.sha256);
    const sent = await sentReply(
      b,
      parent.id,
      `Oui pour vendredi ${REPLY_CANARY}`,
    );
    const replyId = sent.messageId;
    remember(replyId, sent.pendingId, String(sent.call.structured?.sha256));
    const again = await replyOnce(
      b,
      parent.id,
      `Oui pour vendredi ${REPLY_CANARY}`,
    );
    expect(again.structured?.status).toBe("duplicate");

    // a reads the thread before and after accepting, answers the answer, b reads it.
    await page("/messages", a.cookie);
    await page(`/messages/${replyId}`, a.cookie);
    expect((await openMessage(a.token, replyId)).isError).toBe(false);
    expect(
      (await post(`/messages/${replyId}/accepter`, {}, { cookie: a.cookie }))
        .status,
    ).toBe(303);
    await page(`/messages/${replyId}`, a.cookie);
    await page(`/envois/${parent.id}`, a.cookie);
    expect((await openMessage(a.token, replyId)).isError).toBe(false);
    const second = await replyOnce(
      a,
      replyId,
      `Parfait, merci ${REPLY_CANARY}`,
    );
    expect(second.structured?.status).toBe("pending");
    remember(String(second.structured?.confirmationUrl).split("/").pop());

    // A held reply of b and its confirmation, a second one and its cancellation.
    const held = await heldReply(b, parent.id, `Une précision ${REPLY_CANARY}`);
    remember(held.pendingId, String(held.call.structured?.sha256));
    await page(`/confirmer/${held.pendingId}`, b.cookie);
    await page("/envois-en-attente", b.cookie);
    expect(
      (
        await post(
          `/confirmer/${held.pendingId}/envoyer`,
          {},
          { cookie: b.cookie },
        )
      ).status,
    ).toBe(303);
    const cancelled = await heldReply(
      b,
      parent.id,
      `À annuler ${REPLY_CANARY}`,
    );
    remember(cancelled.pendingId);
    expect(
      (
        await post(
          `/confirmer/${cancelled.pendingId}/annuler`,
          {},
          { cookie: b.cookie },
        )
      ).status,
    ).toBe(303);
    await page(`/confirmer/${cancelled.pendingId}`, b.cookie);
    for (const row of await pendingRows(b.id)) {
      remember(String(row.id));
    }

    // The refusals: an unknown id, a message not accepted yet, a text a reply cannot carry.
    const unknown = "msg_ZZZZZZZZZZZZZZZZZZZZZZ";
    await expectRefused("unknown id", replyOnce(b, unknown, REPLY_CANARY));
    await expectRefused(
      "malformed id",
      replyOnce(b, "pas-un-identifiant", REPLY_CANARY),
    );
    // Another contact of b sends a brief that b has not accepted (a has read: a send of a is held).
    const e = await accountWithClaude(
      `${MAIL_CANARY}-e`,
      `${NAME_CANARY} Éric`,
    );
    await insertContactPair(e.id, b.id);
    remember(e.email);
    const waiting = await sendBrief(e, b.email, `${BRIEF_CANARY}-2`);
    remember(waiting.id, waiting.sha256);
    await expectRefused("not accepted", replyOnce(b, waiting.id, REPLY_CANARY));
    await expectRefused("empty text", replyOnce(b, parent.id, "   "));
    await expectRefused(
      "too long",
      replyOnce(b, parent.id, `${REPLY_CANARY}${"x".repeat(8001)}`),
    );
    await callTool(b.token, "list_inbox", {});

    // A cap: the hour of a third account is full.
    const c = await accountWithClaude(
      `${MAIL_CANARY}-c`,
      `${NAME_CANARY} Chloé`,
    );
    const d = await accountWithClaude(
      `${MAIL_CANARY}-d`,
      `${NAME_CANARY} Denis`,
    );
    await insertContactPair(c.id, d.id);
    remember(c.email, d.email);
    const capParent = await acceptedMessage(c, d, sampleBrief(BRIEF_CANARY));
    remember(capParent.id);
    await env.DB.prepare(
      "INSERT INTO rate_bucket(key, window_start, count) VALUES (?1, ?2, ?3)",
    )
      .bind(
        `u:${d.id}:send:hour`,
        windowStart(Date.now(), "hour"),
        LIMITS.sendsPerHour,
      )
      .run();
    // Quick task M1: the reply is held, and the web confirmation refuses it by the cap.
    const capHeld = await replyOnce(d, capParent.id, REPLY_CANARY);
    expect(capHeld.structured?.status).toBe("pending");
    const capPendingId = String(capHeld.structured?.confirmationUrl)
      .split("/")
      .pop();
    remember(capPendingId);
    expect(
      (
        await post(
          `/confirmer/${capPendingId}/envoyer`,
          {},
          { cookie: d.cookie },
        )
      ).status,
    ).toBe(409);

    // The recall of a reply, then every page and tool that shows the thread.
    // A message of two other people is the same refusal.
    await expectRefused(
      "message of two others",
      replyOnce(b, capParent.id, REPLY_CANARY),
    );
    const lastReply = await replyOnce(
      b,
      parent.id,
      `Dernier mot ${REPLY_CANARY}`,
    );
    // b has read: held, never sent; confirm it, then recall the confirmed message.
    expect(lastReply.structured?.status).toBe("pending");
    const lastId = String(lastReply.structured?.confirmationUrl)
      .split("/")
      .pop();
    remember(lastId);
    expect(
      (await post(`/confirmer/${lastId}/envoyer`, {}, { cookie: b.cookie }))
        .status,
    ).toBe(303);
    const rows = await env.DB.prepare(
      "SELECT id FROM message WHERE sender_id = ?1 AND reply_to_id IS NOT NULL ORDER BY created_at DESC",
    )
      .bind(b.id)
      .all<{ id: string }>();
    for (const row of rows.results) {
      remember(row.id);
    }
    const lastMessage = rows.results[0]?.id ?? "";
    expect(lastMessage).not.toBe("");
    expect((await recallOnWeb(b, lastMessage)).status).toBe(303);
    await recallOnWeb(b, lastMessage);
    for (const [path, who] of [
      ["/messages", a],
      ["/envois", a],
      [`/messages/${parent.id}`, b],
      [`/envois/${parent.id}`, a],
      [`/envois/${replyId}`, b],
      [`/messages/${lastMessage}`, a],
      ["/envois", b],
      ["/messages", b],
    ] as const) {
      await page(path, who.cookie);
    }
    expect((await callTool(a.token, "list_inbox", {})).isError).toBe(false);
    expect((await callTool(b.token, "list_sent", {})).isError).toBe(false);

    // The hourly run, a month on: expiry, erasure and purge of every reply.
    await runEgressMaintenance(env.DB, Date.now() + 31 * DAY);

    const lines = capture.lines;
    const text = capture.text();
    expect(lines.length).toBeGreaterThan(40);

    for (const needle of forbidden) {
      expect(text, `a log line carries ${needle.slice(0, 14)}`).not.toContain(
        needle,
      );
    }
    // Shapes, not only the values that were remembered.
    expect(text).not.toMatch(/msg_[A-Za-z0-9_-]{22}/);
    expect(text).not.toMatch(/[0-9a-f]{32}/);
    expect(text).not.toMatch(/[^\s"]@[^\s"]/);

    // Every line is JSON, an event of the enum, and when it names a route, a template.
    const events = new Set<string>();
    const routes = new Set<string>();
    const sendLines: Record<string, unknown>[] = [];
    for (const line of lines) {
      const parsed = LogEventSchema.safeParse(JSON.parse(line));
      expect(
        parsed.success,
        `line outside the schema: ${line.slice(0, 80)}`,
      ).toBe(true);
      if (parsed.success) {
        events.add(parsed.data.event);
        if (parsed.data.route !== undefined) {
          expect(ROUTE_TEMPLATES).toContain(parsed.data.route);
          routes.add(parsed.data.route);
        }
        if (parsed.data.event === "message_send") {
          sendLines.push(parsed.data as Record<string, unknown>);
        }
      }
    }
    // The journeys did produce the lines that matter: the proof is not an empty capture.
    for (const event of ["message_send", "tool_outcome", "http_request"]) {
      expect(events, `no ${event} line over the journeys`).toContain(event);
    }
    const replyLines = sendLines.filter((line) => line.sendKind === "reply");
    expect(replyLines.length).toBeGreaterThan(5);
    const outcomes = new Set(replyLines.map((line) => line.sendOutcome));
    for (const outcome of [
      "duplicate",
      "refused_reply_unavailable",
      "refused_reply_not_accepted",
    ]) {
      expect(outcomes, `no reply line with ${outcome}`).toContain(outcome);
    }
    // Quick task M1: a model call never sends a reply (every reply is held, the web confirmation
    // sends it), so the tool writes no « sent » reply line.
    expect(outcomes).not.toContain("sent");
    // A send event names a kind and an outcome, nothing else.
    for (const line of sendLines) {
      expect(
        Object.keys(line).every((key) =>
          ["event", "sendKind", "sendOutcome", "route"].includes(key),
        ),
        JSON.stringify(line),
      ).toBe(true);
    }
    for (const route of [
      "/messages/:id",
      "/envois/:id",
      "/confirmer/:id/:action",
      "/envois/:id/:action",
    ]) {
      expect(routes, `no line for ${route}`).toContain(route);
    }
  });
});
