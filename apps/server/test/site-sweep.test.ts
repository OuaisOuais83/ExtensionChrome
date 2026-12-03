// Contract sweep of the apex (plan 07-10, task 1; UI-SPEC Delivery constraints and Head contract,
// ROADMAP criteria 2 and 3): every page of hopbrief.com (landing, legal notice, 404, 403 of the theme
// form) in the three theme values is a strict, script-free, self-contained document, and the
// stylesheet loads nothing from elsewhere. Large HTML is checked as booleans, never diffed.
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CSP_PAGE } from "../src/ui/page.tsx";

const APEX = "https://hopbrief.com";
const HTML = { Accept: "text/html" };
const FORM = "application/x-www-form-urlencoded";
const LANDING_BUDGET_BYTES = 60_000;

type ThemeCase = { cookie: string | null; expected: string };

// No cookie is the default theme (sombre); the two other values come from the cookie `apparence`.
const THEMES: ReadonlyArray<ThemeCase> = [
  { cookie: null, expected: "sombre" },
  { cookie: "apparence=clair", expected: "clair" },
  { cookie: "apparence=systeme", expected: "systeme" },
];

type PageCase = {
  name: string;
  path: string;
  method: "GET" | "POST";
  status: number;
  isLanding: boolean;
};

const PAGES: ReadonlyArray<PageCase> = [
  { name: "landing", path: "/", method: "GET", status: 200, isLanding: true },
  {
    name: "legal notice",
    path: "/mentions-legales",
    method: "GET",
    status: 200,
    isLanding: false,
  },
  {
    name: "404",
    path: "/une-page-absente",
    method: "GET",
    status: 404,
    isLanding: false,
  },
  {
    name: "403 of a cross-origin theme form",
    path: "/apparence",
    method: "POST",
    status: 403,
    isLanding: false,
  },
];

async function fetchPage(
  page: PageCase,
  theme: ThemeCase,
): Promise<{ response: Response; html: string }> {
  const headers: Record<string, string> = { ...HTML };
  if (theme.cookie) headers.Cookie = theme.cookie;
  const init: RequestInit =
    page.method === "POST"
      ? {
          method: "POST",
          redirect: "manual",
          headers: {
            ...headers,
            Origin: "https://evil.example",
            "Content-Type": FORM,
          },
          body: "apparence=clair&retour=/",
        }
      : { redirect: "manual", headers };
  const response = await SELF.fetch(`${APEX}${page.path}`, init);
  return { response, html: await response.text() };
}

function headingLevels(html: string): number[] {
  return [...html.matchAll(/<h([1-6])[\s>]/g)].map((match) => Number(match[1]));
}

describe("every apex page meets the site contract in every theme", () => {
  for (const page of PAGES) {
    for (const theme of THEMES) {
      const label = `${page.name}, ${theme.cookie ?? "no cookie"}`;

      it(`${label}: status and security headers`, async () => {
        const { response } = await fetchPage(page, theme);
        expect(response.status).toBe(page.status);
        expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
        expect(response.headers.get("cache-control")).toBe(
          "no-cache, no-transform",
        );
        expect(response.headers.get("vary")?.includes("Cookie")).toBe(true);
        expect(response.headers.get("x-frame-options")).toBe("DENY");
        expect(response.headers.get("referrer-policy")).toBe("no-referrer");
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      });

      it(`${label}: language, theme, headings, skip link`, async () => {
        const { html } = await fetchPage(page, theme);
        expect(
          html.includes(`<html lang="fr" data-theme="${theme.expected}"`),
        ).toBe(true);
        const levels = headingLevels(html);
        expect(levels.filter((level) => level === 1).length).toBe(1);
        expect(levels[0]).toBe(1);
        for (let index = 1; index < levels.length; index += 1) {
          const previous = levels[index - 1] ?? 1;
          const current = levels[index] ?? 1;
          expect(current - previous).toBeLessThanOrEqual(1);
        }
        expect(/<a [^>]*href="#contenu"/.test(html)).toBe(true);
        expect(/<main[^>]*id="contenu"/.test(html)).toBe(true);
      });

      it(`${label}: no script, no style attribute, no image, same-origin references`, async () => {
        const { html } = await fetchPage(page, theme);
        expect(html.includes("<script")).toBe(false);
        expect(/\sstyle=/.test(html)).toBe(false);
        expect(html.includes("<img")).toBe(false);
        const sources = [...html.matchAll(/\ssrc="([^"]*)"/g)].map(
          (match) => match[1] ?? "",
        );
        const links = [...html.matchAll(/<link\s[^>]*href="([^"]*)"/g)].map(
          (match) => match[1] ?? "",
        );
        for (const reference of [...sources, ...links]) {
          // The canonical link of the two public pages is the apex itself.
          const local = reference.startsWith(APEX)
            ? reference.slice(APEX.length) || "/"
            : reference;
          expect(local.startsWith("/")).toBe(true);
          expect(local.startsWith("//")).toBe(false);
        }
      });

      it(`${label}: one stylesheet and one font preload`, async () => {
        const { html } = await fetchPage(page, theme);
        const stylesheets = [
          ...html.matchAll(/<link\s[^>]*rel="stylesheet"[^>]*>/g),
        ];
        expect(stylesheets.length).toBe(1);
        expect(stylesheets[0]?.[0].includes('href="/assets/relay.css')).toBe(
          true,
        );
        const preloads = [
          ...html.matchAll(/<link\s[^>]*rel="preload"[^>]*>/g),
        ].filter((match) => match[0].includes('as="font"'));
        expect(preloads.length).toBe(1);
      });
    }
  }

  // D108 / Ft2 (review pass 2, fix 4): every apex page closes on the logo and the brief's short
  // sentence, side by side; the app footer keeps its locked longer sentence.
  for (const page of PAGES) {
    it(`${page.name}: the Ft2 footer row, logo and short sentence`, async () => {
      const { html } = await fetchPage(page, THEMES[0] as ThemeCase);
      const footer = /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? "";
      expect(
        footer.includes(
          '<div class="footer-brand"><a class="wordmark" href="/">',
        ),
      ).toBe(true);
      expect(
        footer.includes(
          "</a><p>Fonctionne avec Claude. Non affilié à Anthropic.</p></div>",
        ),
      ).toBe(true);
      expect(footer.includes("ce service n&#39;est pas affilié")).toBe(false);
    });
  }

  it("lays the logo and the sentence on one wrapping row, 16 px apart", async () => {
    const css = (await (await SELF.fetch(`${APEX}/assets/relay.css`)).text())
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\s+/g, " ");
    const body = /\.footer-brand \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(body.includes("display: flex;")).toBe(true);
    expect(body.includes("flex-wrap: wrap;")).toBe(true);
    expect(body.includes("column-gap: var(--space-4);")).toBe(true);
  });

  it("the landing stays under its weight budget in every theme", async () => {
    for (const theme of THEMES) {
      const { html } = await fetchPage(PAGES[0] as PageCase, theme);
      expect(new TextEncoder().encode(html).byteLength).toBeLessThanOrEqual(
        LANDING_BUDGET_BYTES,
      );
    }
  });
});

describe("the stylesheet loads nothing remote (D109)", () => {
  async function stylesheet(): Promise<string> {
    const response = await SELF.fetch(`${APEX}/assets/relay.css`);
    expect(response.status).toBe(200);
    return response.text();
  }

  it("has no @import", async () => {
    expect((await stylesheet()).includes("@import")).toBe(false);
  });

  it("points every url() under /assets/fonts/", async () => {
    const css = await stylesheet();
    const urls = [...css.matchAll(/url\(\s*["']?([^)"']*)["']?\s*\)/g)].map(
      (match) => match[1] ?? "",
    );
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url.startsWith("/assets/fonts/")).toBe(true);
    }
  });

  it("names no remote host", async () => {
    const css = await stylesheet();
    expect(/https?:\/\//.test(css)).toBe(false);
  });
});
