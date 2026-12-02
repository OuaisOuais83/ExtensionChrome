// « Ouvrir dans Claude » (owner decision 2026-12-01): a secondary action on the inbox and on the
// decision page that opens claude.ai with a FIXED phrase, built from the product name only. The
// phrase never carries anything a sender wrote, since it lands in the recipient's composer.

import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import {
  CLAUDE_NEW_URL,
  openInClaudePhrase,
  openInClaudeUrl,
} from "../src/core/claude-link.ts";
import { arrivalPayload } from "../src/core/push.ts";
import messageSource from "../src/pages/message.tsx?raw";
import messagesSource from "../src/pages/messages.tsx?raw";
import premiersPasSource from "../src/pages/premiers-pas.tsx?raw";
import demoSource from "../src/site/demo.tsx?raw";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { decode, page } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const NAME_CANARY = "CANARY-OIC-NAME";
const SUBJECT_CANARY = "CANARY-OIC-SUBJECT";
const LABEL = "Ouvrir dans Claude";
// Review fix 7 (orchestrator decision 2026-12-02): one phrase everywhere, « Lis mes messages HopBrief. »
const PHRASE = `Lis mes messages ${PRODUCT}.`;
const HREF = `https://claude.ai/new?q=${encodeURIComponent(PHRASE)}`;

const LINK =
  /<a class="btn btn--secondary" href="([^"]*)" target="_blank" rel="noopener noreferrer">/;

describe("the fixed phrase", () => {
  it("is built from the product name only", () => {
    expect(openInClaudePhrase(PRODUCT)).toBe(PHRASE);
    expect(openInClaudePhrase("Autre")).toBe("Lis mes messages Autre.");
    expect(CLAUDE_NEW_URL).toBe("https://claude.ai/new?q=");
    expect(openInClaudeUrl(PRODUCT)).toBe(HREF);
    expect(PHRASE).toBe("Lis mes messages HopBrief.");
  });

  it("rides in the push arrival payload, with nothing else added", () => {
    const payload = arrivalPayload(PRODUCT, "a@b.test", "msg_x");
    expect(payload.ask).toBe(PHRASE);
    expect(Object.keys(payload).sort()).toEqual(
      ["ask", "body", "id", "title", "type", "v"].sort(),
    );
  });
});

// Review fix 7: the landing demo, the inbox lead, the reading page, the newcomer's guide, the button,
// its copy field and the push payload all say the same phrase, and only claude-link.ts writes it.
describe("one phrase, one source", () => {
  it("leaves no literal phrase in the pages that quote it", () => {
    for (const [name, source] of [
      ["message.tsx", messageSource],
      ["messages.tsx", messagesSource],
      ["premiers-pas.tsx", premiersPasSource],
      ["demo.tsx", demoSource],
    ] as const) {
      expect(source.includes("Lis mes messages"), name).toBe(false);
      expect(source.includes("Ouvre mes briefs"), name).toBe(false);
      expect(source.includes("openInClaudePhrase"), name).toBe(true);
    }
  });
});

describe("the pages", () => {
  let sender: ClaudeAccount;
  let reader: ClaudeAccount;
  let idle: ClaudeAccount;
  let messageId = "";

  beforeAll(async () => {
    sender = await accountWithClaude("alice-oic", NAME_CANARY);
    reader = await accountWithClaude("bruno-oic", "Bruno Destinataire");
    idle = await accountWithClaude("carole-oic", "Carole Inactive");
    await insertContactPair(sender.id, reader.id);
    const result = await callTool(sender.token, "send_message", {
      to: reader.email,
      ...sampleBrief(SUBJECT_CANARY),
    });
    expect(result.isError).toBe(false);
    messageId = String(
      (result.structured as Record<string, unknown>).messageId,
    );
  });

  it("shows the button on /messages when a message is waiting, with the exact encoded phrase", async () => {
    const { html, text } = await page("/messages", reader.cookie);
    const match = LINK.exec(html);
    expect(match).not.toBeNull();
    expect(decode(match?.[1] ?? "")).toBe(HREF);
    expect(match?.[1]).not.toMatch(/CANARY/);
    expect(text).toContain(LABEL);
    // The copy fallback holds exactly the phrase, and the help line is there.
    const area = /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html);
    expect(decode(area?.[1] ?? "")).toBe(PHRASE);
    expect(text).toContain("Si le texte n'apparaît pas dans Claude");
    expect(html).not.toContain(SUBJECT_CANARY);
  });

  it("shows no button on /messages when nothing is waiting", async () => {
    const { html, text } = await page("/messages", idle.cookie);
    expect(text).not.toContain(LABEL);
    expect(html).not.toContain("claude.ai/new");
    expect(html).not.toContain("<textarea");
  });

  it("shows the button on the decision page, after the two decisions, never as primary", async () => {
    const { html, text } = await page(`/messages/${messageId}`, reader.cookie);
    const match = LINK.exec(html);
    expect(match).not.toBeNull();
    expect(decode(match?.[1] ?? "")).toBe(HREF);
    expect(text).toContain(LABEL);
    expect(html).not.toMatch(/btn--primary[^>]*href="https:\/\/claude\.ai/);
    // The decision buttons keep their place and order.
    const accept = html.indexOf("Accepter ce message");
    const refuse = html.indexOf("Refuser ce message");
    const open = html.indexOf(LABEL);
    expect(accept).toBeGreaterThan(-1);
    expect(refuse).toBeGreaterThan(accept);
    expect(open).toBeGreaterThan(refuse);
    const area = /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html);
    expect(decode(area?.[1] ?? "")).toBe(PHRASE);
  });

  it("never lets a sender name, a subject, an id or a size into the link or the copied text", async () => {
    for (const path of ["/messages", `/messages/${messageId}`]) {
      const { html } = await page(path, reader.cookie);
      const href = decode(LINK.exec(html)?.[1] ?? "");
      const area = decode(
        /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html)?.[1] ?? "",
      );
      for (const value of [href, area]) {
        expect(value).not.toContain(NAME_CANARY);
        expect(value).not.toContain(SUBJECT_CANARY);
        expect(value).not.toContain(messageId);
        expect(value).not.toContain(sender.email);
        expect(decodeURIComponent(value)).not.toMatch(/\d/);
      }
      expect(decodeURIComponent(href.slice(CLAUDE_NEW_URL.length))).toBe(
        PHRASE,
      );
    }
  });
});
