// open_message paging and caps (plan 04-03, RECV-04): a long message reaches Claude page by page,
// each page sliced from the original, sanitised on its own and capped after sanitising; the page
// count is the one list_inbox states; everything Claude may not read answers one uniform text.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { openMessageForModel } from "../src/mcp/tools/open-message.ts";
import { pendingCountText } from "../src/read/model-text.ts";
import {
  bodyOf,
  capPage,
  PAGE_CUT_WINDOW,
  PAGE_MAX_BYTES,
  PAGE_MAX_CHARS,
  PAGE_TARGET_CHARS,
  pageCount,
  slicePage,
  TRUNCATION_MARKER,
} from "../src/read/paginate.ts";
import { sanitizeForModel } from "../src/read/sanitize.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { assertNoLiveConstructs } from "./helpers/live-constructs.ts";
import { accountWithClaude, callTool, countRows } from "./helpers/phase3.ts";
import {
  markersOf,
  openMessage,
  readerPair,
  seedAcceptedMessage,
  seededCanonical,
  taintOf,
} from "./helpers/phase4.ts";

const BASE_URL = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const NOT_FOUND = "Aucun message accessible avec cet identifiant.";
const DAY = 24 * 3600 * 1000;
const TITLE = "Brief long";

function codePoints(text: string): number {
  return [...text].length;
}

function bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

// Ordinary prose: lines of about 40 characters, a blank line after every six, exactly `length`
// code points.
function prose(length: number): string {
  const paragraphs: string[] = [];
  let total = 0;
  for (let n = 0; total < length + 500; n += 1) {
    const paragraph = Array.from(
      { length: 6 },
      (_, line) => `Ligne ${n}-${line} du texte ordinaire à lire.`,
    ).join("\n");
    paragraphs.push(paragraph);
    total += paragraph.length + 2;
  }
  return paragraphs.join("\n\n").slice(0, length);
}

function direct(userId: string, now = Date.now()) {
  return {
    db: env.DB,
    ring: () => keyringFromEnv(env),
    userId,
    now,
    base: BASE_URL,
    productName: env.PRODUCT_NAME,
  };
}

describe("paginate (pure functions)", () => {
  it("counts ceil(size / 28 000) pages, at least one", () => {
    expect(pageCount(1)).toBe(1);
    expect(pageCount(28_000)).toBe(1);
    expect(pageCount(28_001)).toBe(2);
    expect(pageCount(120_100)).toBe(5);
    expect(PAGE_TARGET_CHARS).toBe(28_000);
    expect(PAGE_CUT_WINDOW).toBe(2_000);
  });

  it("takes the body after the title line and the blank line that follows", () => {
    expect(bodyOf("# Titre\n\n## Objectif\no\n")).toBe("## Objectif\no\n");
  });

  it("cuts at a blank line, else at a newline, else at the target, and joins back losslessly", () => {
    const withBlank = prose(100_000);
    const noBlank = withBlank.replaceAll("\n\n", "\n");
    const noNewline = "x".repeat(100_000);
    for (const [label, body, endsWith] of [
      ["blank lines", withBlank, "\n\n"],
      ["newlines", noBlank, "\n"],
      ["none", noNewline, "x"],
    ] as const) {
      const pages = pageCount(codePoints(body));
      expect(pages, label).toBe(4);
      const slices = Array.from({ length: pages }, (_, index) =>
        slicePage(body, pages, index + 1),
      );
      expect(slices.join(""), label).toBe(body);
      for (const [index, slice] of slices.entries()) {
        expect(codePoints(slice), label).toBeLessThanOrEqual(
          PAGE_TARGET_CHARS + PAGE_CUT_WINDOW,
        );
        if (index < pages - 1) {
          expect(slice.endsWith(endsWith), label).toBe(true);
        }
      }
    }
  });

  it("never cuts inside a surrogate pair", () => {
    const body = "😀".repeat(30_000);
    const pages = 2;
    const first = slicePage(body, pages, 1);
    const second = slicePage(body, pages, 2);
    expect(first.isWellFormed()).toBe(true);
    expect(second.isWellFormed()).toBe(true);
    expect(first + second).toBe(body);
  });

  it("leaves a page that fits both caps untouched and marks one that does not", () => {
    const small = capPage("bonjour");
    expect(small).toEqual({ text: "bonjour", truncated: false });
    const edge = "a".repeat(PAGE_MAX_CHARS);
    expect(capPage(edge).truncated).toBe(false);
    const long = capPage("a".repeat(PAGE_MAX_CHARS + 1));
    expect(long.truncated).toBe(true);
    expect(long.text.endsWith(`\n${TRUNCATION_MARKER}`)).toBe(true);
    expect(codePoints(long.text)).toBeLessThanOrEqual(PAGE_MAX_CHARS);
    const dense = capPage("語".repeat(20_000));
    expect(dense.truncated).toBe(true);
    expect(bytes(dense.text)).toBeLessThanOrEqual(PAGE_MAX_BYTES);
    expect(dense.text.endsWith(`\n${TRUNCATION_MARKER}`)).toBe(true);
    // The prefix is the longest one: one more character would not fit.
    const budget = PAGE_MAX_BYTES - bytes(`\n${TRUNCATION_MARKER}`);
    expect(
      budget - (bytes(dense.text) - bytes(`\n${TRUNCATION_MARKER}`)),
    ).toBeLessThan(3);
  });
});

describe("a cut by a cap", () => {
  it("never leaves a zero-width joiner at the end of the kept text", () => {
    const tail = `\n${TRUNCATION_MARKER}`;
    const budget = PAGE_MAX_CHARS - Array.from(tail).length;
    // The cut lands exactly after the joiner.
    const text = `${"a".repeat(budget - 1)}\u200d${"b".repeat(200)}`;
    const capped = capPage(text);
    expect(capped.truncated).toBe(true);
    expect(capped.text.endsWith(`a${tail}`)).toBe(true);
    expect(capped.text.includes("\u200d")).toBe(false);
  });
});

describe("open_message paging", () => {
  it("serves 120 000 code points in five pages that agree with the list and reassemble", async () => {
    const { a, b } = await readerPair("p4-om-long");
    const body = prose(120_000);
    const id = await seedAcceptedMessage(a.id, b.id, { title: TITLE, body });
    const canonical = seededCanonical(TITLE, body);
    const size = codePoints(canonical);
    expect(pageCount(size)).toBe(5);

    const listed = await callTool(b.token, "list_inbox", {});
    expect(listed.text).toContain(
      `Identifiant : ${id}. De : ${a.email} (adresse vérifiée).`,
    );
    expect(listed.text).toContain(
      "État : accepté, 5 page(s), pas encore transmis.",
    );

    const original = canonical.slice(canonical.indexOf("\n\n") + 2);
    const slices = Array.from({ length: 5 }, (_, index) =>
      slicePage(original, 5, index + 1),
    );
    expect(slices.join("")).toBe(original);

    const insides: string[] = [];
    for (let part = 1; part <= 5; part += 1) {
      const answer = await openMessage(b.token, id, part);
      expect(answer.isError, `part ${part}`).toBe(false);
      const markers = markersOf(answer.text);
      const lines = answer.text.split("\n");
      expect(lines[1], `part ${part}`).toContain(`Page ${part} sur 5.`);
      if (part < 5) {
        expect(markers.after.split("\n").at(-1)).toBe(
          `Suite : page ${part + 1} sur 5.`,
        );
      } else {
        expect(answer.text).not.toContain("Suite : page");
      }
      const slice = slices[part - 1] as string;
      expect(codePoints(slice)).toBeLessThanOrEqual(30_000);
      if (part < 5) {
        expect(slice.endsWith("\n\n")).toBe(true);
      }
      let inside = markers.inside;
      if (part === 1) {
        expect(inside.startsWith(`Titre : ${TITLE}\n---\n`)).toBe(true);
        inside = inside.slice(`Titre : ${TITLE}\n---\n`.length);
      } else {
        expect(inside).not.toContain("Titre :");
      }
      expect(inside).toBe(sanitizeForModel(slice).text.replace(/\n$/, ""));
      insides.push(inside);
      expect(codePoints(answer.text)).toBeLessThanOrEqual(PAGE_MAX_CHARS);
      expect(bytes(answer.text)).toBeLessThanOrEqual(PAGE_MAX_BYTES);
    }
    // Every page, joined back, is the sanitised slices end to end.
    expect(`${insides.join("\n")}\n`).toBe(
      slices.map((slice) => sanitizeForModel(slice).text).join(""),
    );
    const row = await env.DB.prepare("SELECT state FROM message WHERE id = ?1")
      .bind(id)
      .first<{ state: string }>();
    expect(row?.state).toBe("read");
    const after = await callTool(b.token, "list_inbox", {});
    expect(after.text).toContain("État : accepté, 5 page(s), déjà transmis.");
  });

  it("treats an omitted part as part 1 and sets the read state on any first page", async () => {
    const { a, b } = await readerPair("p4-om-default");
    const body = prose(60_000);
    const id = await seedAcceptedMessage(a.id, b.id, { title: TITLE, body });
    const withPart = await openMessage(b.token, id, 1);
    const without = await openMessage(b.token, id);
    expect(markersOf(without.text).inside).toBe(
      markersOf(withPart.text).inside,
    );
    expect(markersOf(without.text).nonce).not.toBe(
      markersOf(withPart.text).nonce,
    );
    const fresh = await seedAcceptedMessage(a.id, b.id, { title: TITLE, body });
    const third = await openMessage(b.token, fresh, 3);
    expect(third.isError).toBe(false);
    const row = await env.DB.prepare("SELECT state FROM message WHERE id = ?1")
      .bind(fresh)
      .first<{ state: string }>();
    expect(row?.state).toBe("read");
  });

  it("answers a page out of range without recording a read", async () => {
    const { a, b } = await readerPair("p4-om-range");
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: prose(120_000),
    });
    const out = await openMessage(b.token, id, 6);
    expect(out.isError).toBe(true);
    expect(out.text).toBe(
      "Cette page n'existe pas : ce message compte 5 page(s).",
    );
    expect(await taintOf(b.id)).toBeNull();
    expect(await countRows("read_taint", "user_id = ?1", [b.id])).toBe(0);
    const row = await env.DB.prepare(
      "SELECT state, read_at FROM message WHERE id = ?1",
    )
      .bind(id)
      .first<{ state: string; read_at: number | null }>();
    expect(row).toEqual({ state: "accepted", read_at: null });
    // A single-page message counts one page.
    const short = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: "court",
    });
    const second = await openMessage(b.token, short, 2);
    expect(second.text).toBe(
      "Cette page n'existe pas : ce message compte 1 page(s).",
    );
  });
});

describe("open_message caps", () => {
  it("ends an amplified page with the truncation marker, within both caps, with nothing live", async () => {
    const { a, b } = await readerPair("p4-om-amplify");
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: "![".repeat(20_000),
    });
    const listed = await callTool(b.token, "list_inbox", {});
    const pages = Number(/accepté, (\d+) page\(s\)/.exec(listed.text)?.[1]);
    expect(pages).toBeGreaterThanOrEqual(2);
    for (let part = 1; part <= pages; part += 1) {
      const answer = await openMessage(b.token, id, part);
      expect(answer.isError).toBe(false);
      const { inside } = markersOf(answer.text);
      expect(inside.split("\n").at(-1), `part ${part}`).toBe(TRUNCATION_MARKER);
      expect(codePoints(answer.text)).toBeLessThanOrEqual(PAGE_MAX_CHARS);
      expect(bytes(answer.text)).toBeLessThanOrEqual(PAGE_MAX_BYTES);
      assertNoLiveConstructs(inside, `part ${part}`);
    }
  });

  it("truncates a dense page by the byte cap", async () => {
    const { a, b } = await readerPair("p4-om-cjk");
    const body = "語".repeat(27_800);
    const id = await seedAcceptedMessage(a.id, b.id, { title: TITLE, body });
    expect(pageCount(codePoints(seededCanonical(TITLE, body)))).toBe(1);
    const answer = await openMessage(b.token, id);
    expect(answer.isError).toBe(false);
    const { inside } = markersOf(answer.text);
    expect(inside.split("\n").at(-1)).toBe(TRUNCATION_MARKER);
    expect(bytes(answer.text)).toBeLessThanOrEqual(PAGE_MAX_BYTES);
    expect(codePoints(answer.text)).toBeLessThan(PAGE_MAX_CHARS);
    assertNoLiveConstructs(inside);
  });

  it("does not truncate an ordinary full page", async () => {
    const { a, b } = await readerPair("p4-om-plain");
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: prose(27_000),
    });
    const answer = await openMessage(b.token, id);
    expect(answer.text).not.toContain(TRUNCATION_MARKER);
  });
});

describe("open_message uniform answers", () => {
  it("answers the same error for unknown, foreign, refused, expired and unreadable messages", async () => {
    const { a, b } = await readerPair("p4-om-uniform");
    const c = await accountWithClaude("p4-om-uniform-c", "Carole Étrangère");
    const owned = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: "CANARY-04-UNIFORM",
    });
    const refused = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: "CANARY-04-UNIFORM",
      state: "refused",
    });
    const expiring = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: "CANARY-04-UNIFORM",
    });
    const corrupted = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: "CANARY-04-UNIFORM",
    });
    const stored = await env.DB.prepare(
      "SELECT ciphertext FROM message WHERE id = ?1",
    )
      .bind(corrupted)
      .first<{ ciphertext: ArrayBuffer }>();
    const flipped = new Uint8Array(stored?.ciphertext as ArrayBuffer);
    flipped[20] = (flipped[20] ?? 0) ^ 0xff;
    await env.DB.prepare("UPDATE message SET ciphertext = ?2 WHERE id = ?1")
      .bind(corrupted, flipped.buffer)
      .run();

    const answers = [
      await openMessage(b.token, `msg_${"Z".repeat(22)}`),
      await openMessage(c.token, owned),
      await openMessage(b.token, refused),
      await openMessage(b.token, corrupted),
    ];
    const expired = await openMessageForModel(
      direct(b.id, Date.now() + 31 * DAY),
      {
        id: expiring,
      },
    );
    for (const answer of answers) {
      expect(answer.isError).toBe(true);
      expect(answer.text).toBe(NOT_FOUND);
    }
    expect(expired.isError).toBe(true);
    expect(expired.content).toEqual([{ type: "text", text: NOT_FOUND }]);
    // The corrupted read recorded its taint before failing (content was never produced), but no
    // text of the message left in any of the five answers.
    expect(JSON.stringify([answers, expired])).not.toContain(
      "CANARY-04-UNIFORM",
    );
    expect(await countRows("read_taint", "user_id = ?1", [c.id])).toBe(0);
  });

  it("answers the not-accepted text for a delivered message and writes nothing", async () => {
    const { a, b } = await readerPair("p4-om-delivered");
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: TITLE,
      body: "CANARY-04-DELIVERED",
      state: "delivered",
    });
    let first = true;
    for (const part of [undefined, 1, 4]) {
      const answer = await openMessage(b.token, id, part);
      expect(answer.isError).toBe(false);
      expect(answer.blocks[0]).toBe(
        `Ce message n'a pas encore été accepté par l'utilisateur. Son contenu n'est pas disponible. L'acceptation se fait par l'utilisateur sur la page web ${BASE_URL}/messages.`,
      );
      // Phase 04.1: B has this message awaiting a decision, so the first answer ends with the count
      // line (a separate trailing block) and the next ones, within 24 hours, do not.
      expect(answer.blocks.slice(1)).toEqual(
        first ? [pendingCountText(1, env.PRODUCT_NAME)] : [],
      );
      first = false;
    }
    expect(await countRows("read_taint", "user_id = ?1", [b.id])).toBe(0);
    const row = await env.DB.prepare("SELECT state FROM message WHERE id = ?1")
      .bind(id)
      .first<{ state: string }>();
    expect(row?.state).toBe("delivered");
  });
});
