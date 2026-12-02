// The shell identity of every app page (plan 07-04, UI-SPEC D97, D98): the hop-h mark beside the
// wordmark and the favicon.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { BASE } from "./helpers/oauth-flow.ts";

const HTML = { Accept: "text/html,application/xhtml+xml" };

// UI-SPEC « Brand » favicon, exact.
const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#006262"/><rect x="7" y="7.5" width="3.5" height="17" rx="1.75" fill="#F1FBFA"/><rect x="21.5" y="12" width="3.5" height="12.5" rx="1.75" fill="#F1FBFA"/><path d="M10.5 16.5C13 9 19 8 23.25 12" fill="none" stroke="#F1FBFA" stroke-width="3" stroke-linecap="round"/></svg>';

async function get(path: string): Promise<string> {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: HTML,
  });
  expect(response.status, path).toBe(200);
  return response.text();
}

function wordmarkOf(html: string): { open: string; inner: string } | null {
  const match = /<a class="wordmark" href="\/"([^>]*)>([\s\S]*?)<\/a>/.exec(
    html,
  );
  return match ? { open: match[1] ?? "", inner: match[2] ?? "" } : null;
}

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

// The body of the first rule whose selector list is exactly `selector`, at any nesting depth.
function ruleBody(css: string, selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|[};])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(
    withoutComments(css),
  );
  return match ? (match[1] ?? "") : null;
}

function has(body: string | null, declaration: string): boolean {
  const squash = (text: string) => text.replace(/\s+/g, " ");
  return body !== null && squash(body).includes(squash(declaration));
}

let stylesheet = "";

beforeAll(async () => {
  stylesheet = await (await SELF.fetch(`${BASE}/assets/relay.css`)).text();
});

describe("the wordmark carries the hop-h mark (D97, D98)", () => {
  for (const path of ["/securite", "/connexion"]) {
    it(`${path}: the anchor holds the mark then the product name, named by the visible word`, async () => {
      const html = await get(path);
      const wordmark = wordmarkOf(html);
      expect(wordmark).not.toBeNull();
      const { open, inner } = wordmark as { open: string; inner: string };
      expect(open.includes("aria-label")).toBe(false);
      expect(inner.startsWith('<svg class="brand-mark"')).toBe(true);
      const svg = /<svg[\s\S]*?<\/svg>/.exec(inner)?.[0] ?? "";
      expect(svg.includes('width="24"')).toBe(true);
      expect(svg.includes('height="24"')).toBe(true);
      expect(svg.includes('aria-hidden="true"')).toBe(true);
      expect(svg.includes('focusable="false"')).toBe(true);
      expect(svg.includes('viewBox="0 0 32 32"')).toBe(true);
      expect(inner.endsWith(`</svg><span>${env.PRODUCT_NAME}</span>`)).toBe(
        true,
      );
    });
  }

  it("draws exactly the three shapes of the UI-SPEC, from tokens, with no colour attribute (T-07-13)", async () => {
    const html = await get("/securite");
    const svg = /<svg class="brand-mark"[\s\S]*?<\/svg>/.exec(html)?.[0] ?? "";
    expect(svg.match(/<rect /g)).toHaveLength(3);
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(/<(circle|ellipse|line|polygon|polyline|g|use)[ >]/.test(svg)).toBe(
      false,
    );
    expect(
      svg.includes('<rect class="brand-tile" width="32" height="32" rx="9"'),
    ).toBe(true);
    expect(svg.match(/class="brand-ink"/g)).toHaveLength(2);
    expect(
      svg.includes(
        '<path class="brand-stroke" d="M10.5 16.5C13 9 19 8 23.25 12"',
      ),
    ).toBe(true);
    expect(/ (fill|stroke|style)=/.test(svg)).toBe(false);
  });
});

describe("the favicon (D98, O3, T-07-13)", () => {
  it("serves the UI-SPEC file byte for byte", async () => {
    const response = await SELF.fetch(`${BASE}/assets/favicon.svg`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/svg+xml");
    expect((await response.text()).trim() === FAVICON).toBe(true);
  });

  it("holds no terracotta, no radiating shape and no asterisk", async () => {
    const body = await (await SELF.fetch(`${BASE}/assets/favicon.svg`)).text();
    expect(
      /<(circle|ellipse|line|polygon|polyline|g|use|text)[ >]/.test(body),
    ).toBe(false);
    expect(body.includes("*")).toBe(false);
    expect(/#(c15f3c|d97757|cc785c)/i.test(body)).toBe(false);
  });
});

describe("the brand rules of the stylesheet (D97, D98)", () => {
  it("fills the three shapes from tokens", () => {
    expect(
      has(ruleBody(stylesheet, ".brand-tile"), "fill: var(--color-accent)"),
    ).toBe(true);
    expect(
      has(ruleBody(stylesheet, ".brand-ink"), "fill: var(--color-accent-ink)"),
    ).toBe(true);
    const stroke = ruleBody(stylesheet, ".brand-stroke");
    expect(has(stroke, "fill: none")).toBe(true);
    expect(has(stroke, "stroke: var(--color-accent-ink)")).toBe(true);
    expect(has(stroke, "stroke-width: 3")).toBe(true);
    expect(has(stroke, "stroke-linecap: round")).toBe(true);
  });

  it("sizes the mark from the logo token", () => {
    const mark = ruleBody(stylesheet, ".brand-mark");
    expect(has(mark, "width: var(--logo-size)")).toBe(true);
    expect(has(mark, "height: var(--logo-size)")).toBe(true);
  });

  it("sets the wordmark at 16 px, 700, tight, in ink, mark and name side by side", () => {
    const wordmark = ruleBody(stylesheet, ".wordmark");
    expect(has(wordmark, "font-size: var(--text-base)")).toBe(true);
    expect(has(wordmark, "font-weight: var(--weight-bold)")).toBe(true);
    expect(has(wordmark, "letter-spacing: -0.01em")).toBe(true);
    expect(has(wordmark, "color: var(--color-ink)")).toBe(true);
    expect(has(wordmark, "display: inline-flex")).toBe(true);
    expect(has(wordmark, "gap: var(--space-2)")).toBe(true);
    expect(has(wordmark, "var(--text-lg)")).toBe(false);
  });
});
