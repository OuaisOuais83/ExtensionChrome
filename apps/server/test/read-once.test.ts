// Read once (plan 10-05, BRIEF-04, roadmap criterion 4): a read-once brief is announced before it is
// read, read once on the web or by Claude, then erased everywhere, the sender included; recall,
// expiry and reminders keep their phase-5 rules. The first two describes cover the Claude path and
// the lifecycle (task 1), the third the web path and the pages (task 2).
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { markTransmitted } from "../src/core/messages.ts";
import { runEgressMaintenance } from "../src/core/policy/egress.ts";
import { consumeReadOnce } from "../src/core/read-once.ts";
import { recallMessage } from "../src/core/sent.ts";
import { openMessageStep } from "../src/mcp/tools/open-message.ts";
import {
  NOT_FOUND_TEXT,
  optionRefusalText,
  READ_ONCE_HEADER_LINE,
  RECEIPT_READ_ONCE_LINE,
  readOnceTooLargeText,
} from "../src/read/model-text.ts";
import { pageCount } from "../src/read/paginate.ts";
import { CSP_COPY, CSP_PAGE } from "../src/ui/page.tsx";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import {
  type ClaudeAccount,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  seedAcceptedMessage,
  taintOf,
} from "./helpers/phase4.ts";
import { keyCount, messageRow } from "./helpers/phase5.ts";
import { sentReply } from "./helpers/phase8.ts";
import { briefPair } from "./helpers/phase10.ts";
import { decode, page, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const DAY = 24 * 3600 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

let counter = 0;

// A read-once brief of a (Alice) to b (Bruno), accepted on the web: unread, text not handed yet.
async function acceptedReadOnce(
  a: ClaudeAccount,
  b: ClaudeAccount,
  canary: string,
): Promise<string> {
  counter += 1;
  const tag = `${canary}-${counter}`;
  const sent = await callTool(a.token, "send_message", {
    to: b.email,
    ...sampleBrief(tag),
    read_once: true,
  });
  if (sent.isError) {
    throw new Error(`send_message refused: ${sent.text}`);
  }
  const id = String(sent.structured?.messageId);
  const accepted = await post(
    `/messages/${id}/accepter`,
    {},
    { cookie: b.cookie },
  );
  if (accepted.status !== 303) {
    throw new Error(`accept answered ${accepted.status}`);
  }
  return id;
}

async function readOnceFlags(id: string): Promise<{
  read_once: number;
  state: string;
  read_at: number | null;
  purged_at: number | null;
}> {
  const row = await env.DB.prepare(
    "SELECT read_once, state, read_at, purged_at FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{
      read_once: number;
      state: string;
      read_at: number | null;
      purged_at: number | null;
    }>();
  if (!row) {
    throw new Error("no such message");
  }
  return row;
}

function deps(b: ClaudeAccount, now = Date.now()) {
  return {
    db: env.DB,
    ring: () => keyringFromEnv(env),
    userId: b.id,
    now,
    base: BASE,
    productName: env.PRODUCT_NAME,
  };
}

describe("read once: Claude", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    ({ a, b } = await briefPair("ro-claude"));
  });

  it("hands the text once, then nothing is left on the server (T-10-19)", async () => {
    const capture = captureConsole();
    try {
      const id = await acceptedReadOnce(a, b, "CANARY-RO-ONE");
      const before = await callTool(b.token, "list_inbox", {});
      expect(before.text).toContain(RECEIPT_READ_ONCE_LINE);
      expect(before.text).toContain(id);

      const read = await openMessage(b.token, id);
      expect(read.isError).toBe(false);
      expect(read.text).toContain(READ_ONCE_HEADER_LINE);
      expect(read.text).toContain("CANARY-RO-ONE-");
      // The header line is authored here and sits before the opening marker.
      expect(read.text.indexOf(READ_ONCE_HEADER_LINE)).toBeLessThan(
        read.text.indexOf("<<<"),
      );

      const row = await readOnceFlags(id);
      expect(row.state).toBe("read");
      expect(row.read_at).not.toBeNull();
      expect(row.purged_at).not.toBeNull();
      const stored = await messageRow(id);
      expect(stored?.ciphertext).toBeNull();
      expect(await keyCount(id)).toBe(0);
      // The read is a taint of the reader, as any read of third-party text.
      expect((await taintOf(b.id))?.source_sender_id).toBe(a.id);

      const second = await openMessage(b.token, id);
      expect(second.isError).toBe(true);
      expect(second.text).toBe(NOT_FOUND_TEXT);
      const after = await callTool(b.token, "list_inbox", {});
      expect(after.text).not.toContain(id);

      // The log says it happened, with a closed outcome and no id or text.
      const events = capture.lines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((entry) => entry.event === "read_once");
      expect(events.length).toBeGreaterThanOrEqual(1);
      expect(events[0]).toMatchObject({
        readOnceOutcome: "consumed",
        surface: "tool",
      });
      expect(capture.text()).not.toContain("CANARY-RO-ONE");
      expect(capture.text()).not.toContain(id);
    } finally {
      capture.restore();
    }
  });

  it("gives the text to exactly one of two concurrent reads (T-10-20)", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-RO-RACE");
    const ring = await keyringFromEnv(env);
    const results = await Promise.all([
      consumeReadOnce(env.DB, ring, id, b.id, Date.now(), { surface: "tool" }),
      consumeReadOnce(env.DB, ring, id, b.id, Date.now(), { surface: "web" }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const lost = results.find((result) => !result.ok);
    expect(lost).toMatchObject({ ok: false, reason: "already_read" });
    expect(await keyCount(id)).toBe(0);
    expect((await messageRow(id))?.ciphertext).toBeNull();
  });

  it("never hands a read-once text through markTransmitted (T-10-23)", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-RO-MARK");
    expect(await markTransmitted(env.DB, id, b.id, Date.now())).toBe(false);
    const row = await readOnceFlags(id);
    expect(row.state).toBe("accepted");
    expect(row.read_at).toBeNull();
    expect((await messageRow(id))?.ciphertext).not.toBeNull();
    expect(await keyCount(id)).toBe(1);
  });

  it("refuses another reader and a plain brief, and keeps the text", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-RO-OTHER");
    const ring = await keyringFromEnv(env);
    const stranger = await consumeReadOnce(env.DB, ring, id, a.id, Date.now(), {
      surface: "tool",
    });
    expect(stranger).toMatchObject({ ok: false, reason: "unavailable" });
    const plain = await acceptedMessage(a, b);
    const notOnce = await consumeReadOnce(
      env.DB,
      ring,
      plain.id,
      b.id,
      Date.now(),
      { surface: "tool" },
    );
    expect(notOnce).toMatchObject({ ok: false, reason: "unavailable" });
    expect((await messageRow(id))?.ciphertext).not.toBeNull();
    expect((await messageRow(plain.id))?.ciphertext).not.toBeNull();
    expect((await messageRow(plain.id))?.read_at).toBeNull();
  });

  it("a page out of range reads and consumes nothing", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-RO-PAGE");
    const step = await openMessageStep(deps(b), { id, part: 2 });
    expect(step.outcome).toBe("page_out_of_range");
    expect((await readOnceFlags(id)).read_at).toBeNull();
    expect((await messageRow(id))?.ciphertext).not.toBeNull();
  });
});

// The hourly send cap is per sender: the next suites use their own pairs.
describe("read once: recall, replies and sizes", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    ({ a, b } = await briefPair("ro-sizes"));
  });

  it("recall: allowed while unread, refused after the read (phase-5 rule)", async () => {
    const unread = await acceptedReadOnce(a, b, "CANARY-RO-RECALL");
    const recalled = await recallMessage(env.DB, unread, a.id, Date.now());
    expect(recalled).toMatchObject({ changed: true, outcome: "recalled" });
    expect((await messageRow(unread))?.ciphertext).toBeNull();
    expect(await keyCount(unread)).toBe(0);

    const read = await acceptedReadOnce(a, b, "CANARY-RO-RECALL-LATE");
    expect((await openMessage(b.token, read)).isError).toBe(false);
    const late = await recallMessage(env.DB, read, a.id, Date.now());
    expect(late).toMatchObject({ changed: false, outcome: "too_late" });
  });

  it("a reply to a consumed read-once brief is allowed (W3)", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-RO-REPLY");
    expect((await openMessage(b.token, id)).isError).toBe(false);
    expect((await messageRow(id))?.ciphertext).toBeNull();
    const reply = await sentReply(b, id, "Bien reçu, merci.");
    const stored = await env.DB.prepare(
      "SELECT reply_to_id, state FROM message WHERE id = ?1",
    )
      .bind(reply.messageId)
      .first<{ reply_to_id: string; state: string }>();
    expect(stored?.reply_to_id).toBe(id);
    expect(stored?.state).toBe("delivered");
  });

  it("never reads a text that does not fit one page, and keeps it (B6)", async () => {
    // 15 000 four-byte characters: 60 000 bytes, above the 48 000-byte cap of an answer.
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "gros",
      body: "\u{1f600}".repeat(15_000),
    });
    await env.DB.prepare("UPDATE message SET read_once = 1 WHERE id = ?1")
      .bind(id)
      .run();
    const step = await openMessageStep(deps(b), { id });
    expect(step.result.isError).toBe(true);
    const text = (step.result.content[0] as { text: string }).text;
    expect(text).toBe(readOnceTooLargeText(BASE, id));
    expect(text).not.toContain("\u{1f600}");
    const row = await readOnceFlags(id);
    expect(row.read_at).toBeNull();
    expect(row.state).toBe("accepted");
    expect((await messageRow(id))?.ciphertext).not.toBeNull();
    expect(await keyCount(id)).toBe(1);
  });

  it("refuses at send time a read-once brief whose bytes cannot fit one page (B6)", async () => {
    // 20 000 four-byte characters spread over the six fields within their limits.
    const emoji = (count: number) => "\u{1f600}".repeat(count);
    const heavy = {
      title: emoji(120),
      objective: emoji(2000),
      context: emoji(12000),
      decisions: emoji(4000),
      constraints: emoji(1000),
      open_questions: emoji(1000),
    };
    const messagesBefore = await countRows("message");
    const refused = await callTool(a.token, "send_message", {
      to: b.email,
      ...heavy,
      read_once: true,
    });
    expect(refused.isError).toBe(true);
    expect(refused.blocks[0]).toBe(
      optionRefusalText({ rule: "read_once_size" }, null),
    );
    expect(await countRows("message")).toBe(messagesBefore);
    // The same brief without the option is an ordinary brief.
    const plain = await callTool(a.token, "send_message", {
      to: b.email,
      ...heavy,
    });
    expect(plain.isError).toBe(false);
  });

  it("a read-once brief of maximal size has one page and is read in full", async () => {
    const maximal = {
      title: "t".repeat(120),
      objective: "o".repeat(2000),
      context: "c".repeat(12000),
      decisions: "d".repeat(4000),
      constraints: "k".repeat(1000),
      open_questions: "q".repeat(1000),
    };
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...maximal,
      read_once: true,
    });
    expect(sent.isError).toBe(false);
    const id = String(sent.structured?.messageId);
    expect(pageCount(Number(sent.structured?.sizeChars))).toBe(1);
    await post(`/messages/${id}/accepter`, {}, { cookie: b.cookie });
    const read = await openMessage(b.token, id);
    expect(read.isError).toBe(false);
    expect(read.text).toContain("Page 1 sur 1");
    expect(read.text).toContain("q".repeat(1000));
    expect(read.text).not.toContain("page tronquée");
  });
});

describe("read once: lifecycle", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    ({ a, b } = await briefPair("ro-life"));
  });

  it("list_sent says read once before the read and read, erased after it", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-RO-SENT");
    const before = await callTool(a.token, "list_sent", {});
    const lineBefore = before.text.split("\n").find((l) => l.includes(id));
    expect(lineBefore).toContain(" Lecture unique.");
    expect(lineBefore).not.toContain("texte effacé");
    expect((await openMessage(b.token, id)).isError).toBe(false);
    const after = await callTool(a.token, "list_sent", {});
    const lineAfter = after.text.split("\n").find((l) => l.includes(id));
    expect(lineAfter).toContain("Lecture unique, lu : texte effacé.");
    // Honest about the read: not « transmis au Claude » (the web can read it too).
    expect(lineAfter).not.toContain("transmis au Claude");
    expect(after.text).not.toContain("CANARY-RO-SENT");
  });

  it("an unread accepted read-once brief expires after 30 days and is purged", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-RO-EXPIRY");
    const later = Date.now() + 30 * DAY + 3600 * 1000;
    await runEgressMaintenance(env.DB, later);
    const row = await readOnceFlags(id);
    expect(row.state).toBe("expired");
    expect((await messageRow(id))?.ciphertext).toBeNull();
    expect(await keyCount(id)).toBe(0);
    const step = await openMessageStep(deps(b, later), { id });
    expect(step.outcome).toBe("not_found");
    expect((step.result.content[0] as { text: string }).text).toBe(
      NOT_FOUND_TEXT,
    );
  });
});

describe("read once: web", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let stranger: ClaudeAccount;

  beforeAll(async () => {
    ({ a, b } = await briefPair("ro-web"));
    ({ a: stranger } = await briefPair("ro-web-x"));
  });

  const gate = (id: string) => `/messages/${id}`;
  const read = (id: string) => `/messages/${id}/lire`;

  it("shows no text and the form before the read, and a GET never consumes (T-10-21)", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-WEB-GATE");
    const { response, html, text } = await page(gate(id), b.cookie);
    expect(response.status).toBe(200);
    expect(html).toContain("<h1>Brief à lecture unique</h1>");
    expect(text).toContain("Une seule lecture possible.");
    expect(text).toContain("Lire maintenant (une seule fois)");
    expect(html).toContain(`action="${read(id)}"`);
    expect(html).toContain('method="post"');
    expect(html).not.toContain("CANARY-WEB-GATE");
    expect(html).not.toContain("original.md");
    expect(html).not.toContain("data-copier=");
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    // Scanners fetch the page again and again: the text stays where it is.
    await page(gate(id), b.cookie);
    await SELF_HEAD(gate(id), b.cookie);
    const row = await readOnceFlags(id);
    expect(row.read_at).toBeNull();
    expect((await messageRow(id))?.ciphertext).not.toBeNull();
    expect(await keyCount(id)).toBe(1);
  });

  it("refuses a cross-origin POST, a visitor, a stranger and an unknown id, and consumes nothing", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-WEB-REFUSE");
    const cross = await post(
      read(id),
      {},
      {
        cookie: b.cookie,
        headers: { Origin: "https://evil.example" },
        withOrigin: false,
      },
    );
    expect(cross.status).toBe(403);
    const visitor = await post(read(id), {});
    expect(visitor.status).toBeGreaterThanOrEqual(300);
    expect(visitor.status).toBeLessThan(400);
    expect(visitor.headers.get("location") ?? "").toContain("/connexion");
    for (const who of [a, stranger]) {
      const other = await post(read(id), {}, { cookie: who.cookie });
      expect(other.status).toBe(404);
      expect(await other.text()).not.toContain("CANARY-WEB-REFUSE");
    }
    const unknown = await post(
      read("msg_AAAAAAAAAAAAAAAAAAAAAA"),
      {},
      { cookie: b.cookie },
    );
    expect(unknown.status).toBe(404);
    const row = await readOnceFlags(id);
    expect(row.read_at).toBeNull();
    expect((await messageRow(id))?.ciphertext).not.toBeNull();
  });

  it("the POST answers the reading page once, then the page says it was read (T-10-19, T-10-21)", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-WEB-READ");
    const first = await post(read(id), {}, { cookie: b.cookie });
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toContain("no-store");
    expect(first.headers.get("content-security-policy")).toBe(CSP_COPY);
    const html = await first.text();
    const text = decode(html);
    expect(text).toContain("CANARY-WEB-READ-");
    expect(text).toContain(
      `Son texte vient d'être effacé de ${env.PRODUCT_NAME}. Cette page ne pourra pas être rechargée.`,
    );
    // The copy button stays, the download does not.
    expect(html).toContain("data-copier=");
    expect(html).not.toContain("original.md");
    expect(html).not.toContain("download");
    const row = await readOnceFlags(id);
    expect(row.state).toBe("read");
    expect(row.read_at).not.toBeNull();
    expect((await messageRow(id))?.ciphertext).toBeNull();
    expect(await keyCount(id)).toBe(0);

    const second = await post(read(id), {}, { cookie: b.cookie });
    expect(second.status).toBe(303);
    expect(second.headers.get("location")).toBe(gate(id));
    const after = await page(gate(id), b.cookie);
    expect(after.response.status).toBe(200);
    expect(after.html).toContain("<h1>Brief à lecture unique, déjà lu</h1>");
    expect(after.text).toMatch(/Lu le .+ à .+\./);
    expect(after.text).toContain(
      `Son texte a été effacé de ${env.PRODUCT_NAME}.`,
    );
    expect(after.html).not.toContain("CANARY-WEB-READ");
    expect(after.html).not.toContain("data-copier=");
    expect(after.response.headers.get("content-security-policy")).toBe(
      CSP_PAGE,
    );
    // Claude gets nothing either.
    const claude = await openMessage(b.token, id);
    expect(claude.text).toBe(NOT_FOUND_TEXT);
  });

  it("a read by Claude closes the web read, and the other way round", async () => {
    const byClaude = await acceptedReadOnce(a, b, "CANARY-WEB-RACE-1");
    expect((await openMessage(b.token, byClaude)).isError).toBe(false);
    const late = await post(read(byClaude), {}, { cookie: b.cookie });
    expect(late.status).toBe(303);
    expect(await late.text()).not.toContain("CANARY-WEB-RACE-1");

    const byWeb = await acceptedReadOnce(a, b, "CANARY-WEB-RACE-2");
    expect((await post(read(byWeb), {}, { cookie: b.cookie })).status).toBe(
      200,
    );
    expect((await openMessage(b.token, byWeb)).text).toBe(NOT_FOUND_TEXT);
  });

  it("original.md is the 404 page for a read-once brief, before and after the read, for both people", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-WEB-FILE");
    const file = `/messages/${id}/original.md`;
    for (const who of [b, a]) {
      const before = await page(file, who.cookie);
      expect(before.response.status).toBe(404);
      expect(before.html).not.toContain("CANARY-WEB-FILE");
      expect(before.response.headers.get("content-disposition")).toBeNull();
    }
    await post(read(id), {}, { cookie: b.cookie });
    for (const who of [b, a]) {
      const after = await page(file, who.cookie);
      expect(after.response.status).toBe(404);
      expect(after.html).not.toContain("CANARY-WEB-FILE");
    }
  });

  it("the web read has no answer cap: a text that Claude is refused is read in full on the page", async () => {
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "gros",
      body: "\u{1f600}".repeat(15_000),
    });
    await env.DB.prepare("UPDATE message SET read_once = 1 WHERE id = ?1")
      .bind(id)
      .run();
    const response = await post(read(id), {}, { cookie: b.cookie });
    expect(response.status).toBe(200);
    expect(decode(await response.text())).toContain("\u{1f600}".repeat(200));
    expect((await messageRow(id))?.ciphertext).toBeNull();
  });

  it("the lists and the sender's pages carry the tag and never the text", async () => {
    const id = await acceptedReadOnce(a, b, "CANARY-WEB-LISTS");
    const inbox = await page("/messages", b.cookie);
    expect(rowOf(inbox.html, id)).toContain("Lecture unique");
    const sent = await page("/envois", a.cookie);
    expect(rowOf(sent.html, id)).toContain("Lecture unique");

    const detail = await page(`/envois/${id}`, a.cookie);
    expect(detail.response.status).toBe(200);
    expect(detail.text).toContain(
      "Brief à lecture unique : son texte n'est pas affiché, ni avant ni après sa lecture.",
    );
    expect(detail.html).not.toContain("CANARY-WEB-LISTS");
    expect(detail.html).not.toContain("original.md");
    expect(detail.html).not.toContain("download");
    expect(detail.html).not.toContain('id="texte"');

    await post(read(id), {}, { cookie: b.cookie });
    const inboxAfter = await page("/messages", b.cookie);
    expect(rowOf(inboxAfter.html, id)).toContain("Lecture unique");
    expect(rowOf(inboxAfter.html, id)).not.toContain("Indisponible");
    const detailAfter = await page(`/envois/${id}`, a.cookie);
    expect(detailAfter.response.status).toBe(200);
    expect(detailAfter.text.replace(/<[^>]+>/g, " ")).toMatch(
      /Lu le\s+\S+.* à .+, texte effacé/,
    );
    expect(detailAfter.html).not.toContain("CANARY-WEB-LISTS");
    expect(detailAfter.html).not.toContain("download");
    // Recall is refused after the read.
    const recall = await post(
      `/envois/${id}/rappeler`,
      {},
      { cookie: a.cookie },
    );
    expect(recall.status).toBe(303);
    expect((await readOnceFlags(id)).state).toBe("read");
  });

  it("an accepted read-once brief announces itself on the decision page before the decision", async () => {
    counter += 1;
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief(`CANARY-WEB-DECISION-${counter}`),
      read_once: true,
    });
    const id = String(sent.structured?.messageId);
    const decision = await page(gate(id), b.cookie);
    expect(decision.text).toContain("Brief à lecture unique.");
    expect(decision.html).not.toContain("CANARY-WEB-DECISION");
    expect(decision.html).not.toContain(read(id));
  });
});

// The markup of the row of one message in a list page: from its link to the end of the row.
function rowOf(html: string, id: string): string {
  const at = html.indexOf(`href="/messages/${id}"`);
  const sentAt = at === -1 ? html.indexOf(`href="/envois/${id}"`) : at;
  if (sentAt === -1) {
    return "";
  }
  const start = html.lastIndexOf("<li", sentAt);
  const end = html.indexOf("</li>", sentAt);
  return html.slice(start, end);
}

async function SELF_HEAD(path: string, cookie: string): Promise<Response> {
  const { SELF } = await import("cloudflare:test");
  return SELF.fetch(`${BASE}${path}`, {
    method: "HEAD",
    redirect: "manual",
    headers: { Cookie: cookie },
  });
}
