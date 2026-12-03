// Content hygiene over the whole journey of the comfort features (plan 10-12, BRIEF-01 to BRIEF-05,
// decision F12, invariant I5, threat T-10-56). Distinct canaries are placed in a list name, in the
// title and fields of a templated brief, in an action, in a read-once text, in the text of a new
// version and in a brief sent to the list. Across the list created on the web, the template read by
// Claude, the brief sent with its actions, the progress and the consent, the list send held and
// confirmed, the read-once read on the web, the new version and its acceptance, the canary appears:
//   - on the pages and in the answers where it must (the owner's list page, the confirmation, the
//     recipient's decision, reading and version pages, the one answer of the read-once read), which
//     is the positive control that the scans can fail;
//   - nowhere else: not in a log line, not in an e-mail (subject, text and HTML), not in KV, not in
//     any column of any table (text and BLOB alike) except the one column that must hold it: the
//     name of a list is a clear column of send_list and only there;
//   - and after the read-once read and after the acceptance of a newer version, the text they
//     erased is gone from D1: the ciphertext is NULL and no key wrap is left.
// Escape every invisible character of a test text as \uXXXX: the edit tool may write the raw character.
import { env } from "cloudflare:workers";
import type { Brief } from "@relay/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { testOutbox } from "../src/email/sender.ts";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
} from "./helpers/phase3.ts";
import { scanAllTables } from "./helpers/phase6.ts";
import { plainBrief, templatedBrief } from "./helpers/phase10.ts";
import { page, post } from "./helpers/signin.ts";

function randomHex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// The canaries of one run: upper-case words followed by lower-case hex, so that the normalised name
// of a list (lower case) never carries one of them.
const RUN = randomHex(6);
const CANARY_LIST = `CANARYLISTE${RUN}`;
const CANARY_TITLE = `CANARYTITRE${RUN}`;
const CANARY_ACTION = `CANARYACTION${RUN}`;
const CANARY_ONCE = `CANARYUNIQUE${RUN}`;
const CANARY_VERSION = `CANARYVERSION${RUN}`;
const CANARY_MAILING = `CANARYDIFFUSION${RUN}`;
const BRIEF_NEEDLES = [
  CANARY_TITLE,
  CANARY_ACTION,
  CANARY_ONCE,
  CANARY_VERSION,
  CANARY_MAILING,
];
const NEEDLES = [CANARY_LIST, ...BRIEF_NEEDLES, RUN];

let capture: ReturnType<typeof captureConsole> | null = null;
afterEach(() => {
  capture?.restore();
  capture = null;
  vi.useRealTimers();
});

// A brief as the tools take it.
function toolBrief(brief: Brief): Record<string, string> {
  return {
    title: brief.title,
    objective: brief.objective,
    context: brief.context,
    decisions: brief.decisions,
    constraints: brief.constraints,
    open_questions: brief.openQuestions,
  };
}

async function contactIdOf(owner: string, other: string): Promise<string> {
  const row = await env.DB.prepare(
    "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
  )
    .bind(owner, other)
    .first<{ id: string }>();
  return String(row?.id);
}

async function dumpKv(): Promise<string> {
  const parts: string[] = [];
  let cursor: string | undefined;
  do {
    const listed = await env.OAUTH_KV.list({ cursor });
    for (const key of listed.keys) {
      parts.push(key.name, JSON.stringify(key.metadata ?? null));
      parts.push((await env.OAUTH_KV.get(key.name)) ?? "");
    }
    cursor = listed.list_complete ? undefined : listed.cursor;
  } while (cursor);
  return parts.join("\n");
}

async function ciphertextOf(id: string): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT ciphertext FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{ ciphertext: unknown }>();
  return row?.ciphertext !== null && row?.ciphertext !== undefined;
}

async function keyCount(id: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT count(*) AS n FROM message_key WHERE message_id = ?1",
  )
    .bind(id)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

// What a tool send did: it went straight out, or it was held and the person confirmed it on the web.
// Returns the id of the message that left.
async function sendThroughTool(
  who: ClaudeAccount,
  tool: string,
  args: Record<string, unknown>,
  remember: (...values: Array<string | null | undefined>) => void,
): Promise<string> {
  await env.DB.prepare("DELETE FROM rate_bucket").run();
  const answer = await callTool(who.token, tool, args);
  expect(answer.isError, `${tool}: ${answer.text.slice(0, 80)}`).toBe(false);
  if (answer.structured?.status === "pending") {
    const pendingId = String(answer.structured?.confirmationUrl)
      .split("/")
      .pop();
    remember(pendingId);
    await page(`/confirmer/${pendingId}`, who.cookie);
    expect(
      (
        await post(
          `/confirmer/${pendingId}/envoyer`,
          {},
          { cookie: who.cookie },
        )
      ).status,
      `${tool} confirmation`,
    ).toBe(303);
    const row = await env.DB.prepare(
      "SELECT message_id FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ message_id: string }>();
    return String(row?.message_id);
  }
  expect(answer.structured?.status, `${tool} status`).toBe("sent");
  return String(answer.structured?.messageId);
}

describe("the comfort features over their whole journey", {
  timeout: 240_000,
}, () => {
  it("reaches only the pages and answers that must show it, never a log, an e-mail, KV or a plaintext column, and erases what read-once and a newer version erase", async () => {
    capture = captureConsole();
    const outboxStart = testOutbox().length;
    const lea = await accountWithClaude("p10-12-lea", "Léa Fondatrice");
    const paul = await accountWithClaude("p10-12-paul", "Paul Destinataire");
    const zoe = await accountWithClaude("p10-12-zoe", "Zoé Seconde");
    await insertContactPair(lea.id, paul.id);
    await insertContactPair(lea.id, zoe.id);
    const forbiddenShapes: string[] = [];
    const remember = (...values: Array<string | null | undefined>): void => {
      for (const value of values) {
        if (value) {
          forbiddenShapes.push(value);
        }
      }
    };
    remember(lea.email, paul.email, zoe.email);

    // 1. The list, on the web: created, then its two members. The owner's pages show the name.
    const created = await post(
      "/listes",
      { nom: CANARY_LIST },
      { cookie: lea.cookie },
    );
    expect(created.status).toBe(303);
    const listRow = await env.DB.prepare(
      "SELECT id FROM send_list WHERE owner_id = ?1",
    )
      .bind(lea.id)
      .first<{ id: string }>();
    const listId = String(listRow?.id);
    remember(listId);
    const members = await post(
      `/listes/${listId}/membres`,
      {
        "membre-0": await contactIdOf(lea.id, paul.id),
        "membre-1": await contactIdOf(lea.id, zoe.id),
      },
      { cookie: lea.cookie },
    );
    expect(members.status).toBe(303);
    const lists = await page("/listes", lea.cookie);
    expect(lists.html, "positive control: the owner's lists page").toContain(
      CANARY_LIST,
    );
    const listPage = await page(`/listes/${listId}`, lea.cookie);
    expect(listPage.html, "positive control: the list page").toContain(
      CANARY_LIST,
    );
    await page("/briefs/nouveau", lea.cookie);

    // 2. The template, read by Léa's Claude: server text, no canary.
    const template = await callTool(lea.token, "get_brief_template", {
      template: "freelance",
    });
    expect(template.isError).toBe(false);
    expect(template.text).toContain("Brief freelance");

    // 3. A templated brief with actions, from Claude to Paul. Paul decides, accepts, reads, ticks an
    // action and shares the progress; Léa sees it.
    const v1Brief = templatedBrief("freelance", CANARY_TITLE);
    const v1 = await sendThroughTool(
      lea,
      "send_message",
      {
        to: paul.email,
        ...toolBrief(v1Brief),
        template: "freelance",
        actions: [CANARY_ACTION, "Relire le contrat"],
      },
      remember,
    );
    remember(v1);
    const decision = await page(`/messages/${v1}`, paul.cookie);
    expect(decision.response.status).toBe(200);
    // Before the decision the page shows the facts of the options and none of the text.
    expect(decision.html, "positive control: the template fact").toContain(
      "Brief freelance",
    );
    expect(decision.html).not.toContain(CANARY_TITLE);
    expect(
      (await post(`/messages/${v1}/accepter`, {}, { cookie: paul.cookie }))
        .status,
    ).toBeLessThan(400);
    const reading = await page(`/messages/${v1}`, paul.cookie);
    expect(reading.html, "positive control: the text").toContain(CANARY_TITLE);
    expect(reading.html, "positive control: the actions").toContain(
      CANARY_ACTION,
    );
    expect(
      (
        await post(
          `/messages/${v1}/actions`,
          { "action-1": "1" },
          { cookie: paul.cookie },
        )
      ).status,
    ).toBe(303);
    expect(
      (
        await post(
          `/messages/${v1}/avancement`,
          { partager: "1" },
          { cookie: paul.cookie },
        )
      ).status,
    ).toBe(303);
    const progress = await page(`/envois/${v1}`, lea.cookie);
    expect(progress.html, "positive control: the sender's progress").toContain(
      CANARY_ACTION,
    );
    const sentList = await callTool(lea.token, "list_sent", {});
    expect(sentList.isError).toBe(false);

    // 4. A brief to the list: held (the answer names no list, no member), confirmed on the web.
    await env.DB.prepare("DELETE FROM rate_bucket").run();
    const held = await callTool(lea.token, "send_to_list", {
      list: CANARY_LIST,
      ...toolBrief(plainBrief(CANARY_MAILING)),
    });
    expect(held.structured?.status).toBe("pending");
    for (const needle of [CANARY_LIST, paul.email, zoe.email]) {
      expect(held.text, "the held list answer").not.toContain(needle);
    }
    const listPendingId = String(held.structured?.confirmationUrl)
      .split("/")
      .pop();
    remember(listPendingId);
    const confirm = await page(`/confirmer/${listPendingId}`, lea.cookie);
    expect(confirm.response.status).toBe(200);
    expect(confirm.html, "positive control: the list confirmation").toContain(
      CANARY_MAILING,
    );
    expect(confirm.html).toContain(paul.email);
    const digest = /name="members"[^>]*value="([0-9a-f]{64})"/.exec(
      confirm.html,
    )?.[1];
    expect(digest, "the members digest").toBeDefined();
    const confirmed = await post(
      `/confirmer/${listPendingId}/envoyer`,
      { members: String(digest) },
      { cookie: lea.cookie },
    );
    expect(confirmed.status).toBe(200);
    const listMessages = await env.DB.prepare(
      "SELECT id FROM message WHERE list_send_id = ?1",
    )
      .bind(listPendingId)
      .all<{ id: string }>();
    expect(listMessages.results).toHaveLength(2);
    for (const row of listMessages.results) {
      remember(row.id);
    }
    await page("/envois", lea.cookie);
    await page("/envois-en-attente", lea.cookie);
    const mailing = listMessages.results[0];
    // Paul's inbox: a brief from Léa with no list name in it.
    const paulInbox = await page("/messages", paul.cookie);
    expect(paulInbox.html).not.toContain(CANARY_LIST);
    expect(mailing).toBeDefined();

    // 5. A read-once brief: nothing of its text before the read; the answer of the read shows it
    // once; afterwards nothing of it is left in D1 and the connector cannot read it.
    const onceId = await sendThroughTool(
      lea,
      "send_message",
      {
        to: paul.email,
        ...toolBrief(plainBrief(CANARY_ONCE)),
        read_once: true,
      },
      remember,
    );
    remember(onceId);
    expect(
      (await post(`/messages/${onceId}/accepter`, {}, { cookie: paul.cookie }))
        .status,
    ).toBeLessThan(400);
    const gate = await page(`/messages/${onceId}`, paul.cookie);
    expect(gate.html, "no text before the read").not.toContain(CANARY_ONCE);
    expect(await ciphertextOf(onceId), "sealed text before the read").toBe(
      true,
    );
    expect(await keyCount(onceId)).toBe(1);
    expect(
      (await page(`/envois/${onceId}`, lea.cookie)).html,
      "the sender's page shows no text before the read",
    ).not.toContain(CANARY_ONCE);
    const readOnce = await post(
      `/messages/${onceId}/lire`,
      {},
      { cookie: paul.cookie },
    );
    expect(readOnce.status).toBe(200);
    expect(
      await readOnce.text(),
      "positive control: the one answer of the read",
    ).toContain(CANARY_ONCE);
    expect(await ciphertextOf(onceId), "text after the read").toBe(false);
    expect(await keyCount(onceId), "key wraps after the read").toBe(0);
    const again = await page(`/messages/${onceId}`, paul.cookie);
    expect(again.html).not.toContain(CANARY_ONCE);
    const byClaude = await callTool(paul.token, "open_message", { id: onceId });
    expect(byClaude.text).not.toContain(CANARY_ONCE);
    await page(`/envois/${onceId}`, lea.cookie);
    expect(
      (await page(`/envois/${onceId}`, lea.cookie)).html,
      "the sender never sees the text",
    ).not.toContain(CANARY_ONCE);
    expect(await scanAllTables([CANARY_ONCE])).toEqual([]);

    // 6. A new version of the templated brief: the diff before the decision, the acceptance that
    // erases the earlier text, the connector that reads only the latest.
    expect(await ciphertextOf(v1), "earlier text before the acceptance").toBe(
      true,
    );
    const v2Brief = templatedBrief("freelance", CANARY_VERSION);
    const v2 = await sendThroughTool(
      lea,
      "send_brief_version",
      {
        message_id: v1,
        ...toolBrief(v2Brief),
        template: "freelance",
        actions: [CANARY_ACTION, "Relire le contrat"],
      },
      remember,
    );
    remember(v2);
    const versionPage = await page(`/messages/${v2}`, paul.cookie);
    expect(versionPage.response.status).toBe(200);
    expect(versionPage.html, "positive control: the version page").toContain(
      "Nouvelle version",
    );
    expect(versionPage.html).toContain(CANARY_VERSION);
    expect(
      await ciphertextOf(v1),
      "earlier text still there before the decision",
    ).toBe(true);
    expect(
      (await post(`/messages/${v2}/accepter`, {}, { cookie: paul.cookie }))
        .status,
    ).toBeLessThan(400);
    expect(await ciphertextOf(v1), "earlier text after the acceptance").toBe(
      false,
    );
    expect(await keyCount(v1), "earlier key wraps after the acceptance").toBe(
      0,
    );
    expect(await ciphertextOf(v2)).toBe(true);
    const latest = await callTool(paul.token, "open_message", { id: v2 });
    expect(latest.text, "positive control: the latest version").toContain(
      CANARY_VERSION,
    );
    const replaced = await callTool(paul.token, "open_message", { id: v1 });
    expect(replaced.text).not.toContain(CANARY_TITLE);
    expect((await page(`/messages/${v1}`, paul.cookie)).html).not.toContain(
      CANARY_TITLE,
    );
    await callTool(paul.token, "list_inbox", {});
    await page(`/envois/${v1}`, lea.cookie);
    await page(`/envois/${v2}`, lea.cookie);
    await page("/messages", paul.cookie);
    expect(await scanAllTables([CANARY_TITLE])).toEqual([]);

    // The arrival e-mails go out.
    await vi.waitFor(
      () => {
        const arrivals = testOutbox()
          .slice(outboxStart)
          .filter((mail) => mail.subject.startsWith("Nouveau message sur "));
        // One arrival e-mail per recipient reaches the outbox (the others are not repeated).
        expect(arrivals.map((mail) => mail.to)).toEqual(
          expect.arrayContaining([paul.email, zoe.email]),
        );
      },
      { timeout: 5000 },
    );

    // 1. Logs.
    const lines = capture.lines;
    const text = capture.text();
    expect(lines.length).toBeGreaterThan(40);
    for (const needle of NEEDLES) {
      expect(text, `a log line carries ${needle.slice(0, 12)}`).not.toContain(
        needle,
      );
    }
    for (const value of forbiddenShapes) {
      expect(text, "a log line carries an id or an address").not.toContain(
        value,
      );
    }
    expect(text).not.toMatch(/msg_[A-Za-z0-9_-]{22}/);
    expect(text).not.toMatch(/ls_[A-Za-z0-9_-]{22}/);
    expect(text).not.toMatch(/[0-9a-f]{32}/);
    expect(text).not.toMatch(/[^\s"]@[^\s"]/);
    const events = new Set<string>();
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
        }
      }
    }
    // The journey did produce the lines that matter: the proof is not an empty capture.
    for (const event of [
      "list_change",
      "list_send",
      "read_once",
      "action_progress",
      "message_send",
      "http_request",
    ]) {
      expect(events, `no ${event} line over the journey`).toContain(event);
    }

    // 2. E-mails: subject, text and HTML of every mail of the journey.
    const mails = testOutbox().slice(outboxStart);
    expect(mails.length).toBeGreaterThanOrEqual(2);
    for (const mail of mails) {
      for (const part of [mail.subject, mail.text, mail.html]) {
        for (const needle of NEEDLES) {
          expect(
            part,
            `an e-mail carries ${needle.slice(0, 12)}`,
          ).not.toContain(needle);
        }
      }
    }

    // 3. KV: the positive control first, then the real dump.
    await env.OAUTH_KV.put("zz-scratch-control", `clear ${CANARY_ONCE}`);
    try {
      expect(await dumpKv()).toContain(CANARY_ONCE);
    } finally {
      await env.OAUTH_KV.delete("zz-scratch-control");
    }
    const kv = await dumpKv();
    expect(kv.length).toBeGreaterThan(0);
    for (const needle of NEEDLES) {
      expect(kv, `KV carries ${needle.slice(0, 12)}`).not.toContain(needle);
    }

    // 4. Every column of every table, text and BLOB: the scan sees a known plaintext (the verified
    // e-mail of the sender is stored in the clear). The name of a list is held by one clear column,
    // and the texts of the briefs by none.
    const control = await scanAllTables([lea.email]);
    expect(control.length, "the scan reads plaintext columns").toBeGreaterThan(
      0,
    );
    expect(await scanAllTables([CANARY_LIST])).toEqual([
      { table: "send_list", column: "name" },
    ]);
    expect(await scanAllTables(BRIEF_NEEDLES)).toEqual([]);
    // The run suffix is lower case: it also sits in the normalised form of the same name, in the
    // same table (the key that keeps two lists of one owner apart), and nowhere else.
    expect(await scanAllTables([RUN])).toEqual([
      { table: "send_list", column: "name" },
      { table: "send_list", column: "name_key" },
    ]);
  });
});

describe("the scans of the journey can fail", () => {
  it("sees a canary written to the outbox, and the console guard turns a free-text line into an event without content", async () => {
    capture = captureConsole();
    console.log(JSON.stringify({ event: "control", note: CANARY_ONCE }));
    expect(capture.text()).not.toContain(CANARY_ONCE);
    expect(capture.text()).toContain("console_suppressed");
    capture.restore();
    capture = null;
    const before = testOutbox().length;
    testOutbox().push({
      to: "control@relay.invalid",
      subject: "control",
      text: CANARY_ONCE,
      html: "",
    });
    const mails = testOutbox().slice(before);
    expect(mails.some((mail) => mail.text.includes(CANARY_ONCE))).toBe(true);
    testOutbox().length = before;
  });
});
