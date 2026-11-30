// Contract of the shared UI (UI-SPEC "Tests that make these constraints enforceable"): exact
// CSP and header set, head contract, no inline style or script, same-origin assets, and the
// token rule of the stylesheet.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import { describe, expect, it } from "vitest";
import { CSP_AUTHORIZE, CSP_PAGE } from "../src/ui/page.tsx";
import { BASE } from "./helpers/oauth-flow.ts";

const NBSP = " ";

// hono/jsx escapes text nodes; decode the five entities so the assertions read like the page.
function decodeEntities(html: string): string {
  return html
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

async function getPage(
  path: string,
  headers?: Record<string, string>,
): Promise<{ response: Response; html: string; text: string }> {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers,
  });
  const html = await response.text();
  return { response, html, text: decodeEntities(html) };
}

async function getAsset(path: string): Promise<Response> {
  return env.ASSETS.fetch(`${BASE}${path}`);
}

// Every src and every href of a link element, whatever the quoting.
function externalReferences(html: string): string[] {
  const refs: string[] = [];
  for (const match of html.matchAll(/\ssrc="([^"]*)"/g)) {
    refs.push(match[1] ?? "");
  }
  for (const link of html.matchAll(/<link\b[^>]*>/g)) {
    const href = /\shref="([^"]*)"/.exec(link[0]);
    if (href) {
      refs.push(href[1] ?? "");
    }
  }
  return refs;
}

describe("CSP constants", () => {
  it("hold the exact strings of the UI-SPEC", () => {
    expect(CSP_PAGE).toBe(
      "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    expect(CSP_AUTHORIZE).toBe(
      "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
  });
});

describe.each(["/securite", "/security"])(
  "GET %s in the shared shell",
  (path) => {
    it("answers with the exact header set of every shared page", async () => {
      const { response } = await getPage(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
      expect(response.headers.get("x-frame-options")).toBe("DENY");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("cache-control")).toBe("no-store");
    });

    it("carries the head contract", async () => {
      const { html } = await getPage(path);
      expect(html).toContain('<html lang="fr">');
      expect(html).toContain('<meta name="robots" content="noindex"/>');
      expect(html).toContain(
        '<meta name="color-scheme" content="light dark"/>',
      );
      expect(html).toContain(
        '<meta name="theme-color" content="#F1F6F6" media="(prefers-color-scheme: light)"/>',
      );
      expect(html).toContain(
        '<meta name="theme-color" content="#070C0C" media="(prefers-color-scheme: dark)"/>',
      );
      expect(html).toContain(
        '<link rel="stylesheet" href="/assets/relay.css"/>',
      );
      expect(html).toContain('href="/assets/favicon.svg"');
      expect(html).toContain(
        '<meta name="viewport" content="width=device-width, initial-scale=1"/>',
      );
      expect(html).not.toMatch(/user-scalable|maximum-scale/);
    });

    it("titles the page « {page} — {product} » and shows the product wordmark", async () => {
      const { text } = await getPage(path);
      expect(text).toContain(
        `<title>Sécurité et confidentialité — ${env.PRODUCT_NAME}</title>`,
      );
      expect(text).toContain(
        `<a class="wordmark" href="/">${env.PRODUCT_NAME}</a>`,
      );
    });

    it("has the skip link, landmarks, active navigation item and footer", async () => {
      const { html, text } = await getPage(path);
      expect(html).toContain('<a class="skip-link" href="#contenu">');
      expect(text).toContain("Aller au contenu");
      expect(html).toContain('<main id="contenu" tabindex="-1">');
      expect(html).toContain(
        '<nav class="nav" aria-label="Navigation principale">',
      );
      expect(html).toMatch(
        /<a href="\/securite" aria-current="page">Sécurité<\/a>/,
      );
      expect(html).toContain("<header");
      expect(html).toContain("<footer");
      expect(html.match(/<h1[ >]/g)).toHaveLength(1);
      expect(text.replaceAll(NBSP, " ")).toContain(
        `${env.PRODUCT_NAME} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
      );
      expect(html).toMatch(
        /<a href="\/securite">Sécurité et confidentialité<\/a>/,
      );
    });

    it("has no inline style, no script and no cross-origin reference", async () => {
      const { html } = await getPage(path);
      expect(html).not.toContain("<style");
      expect(html).not.toContain(" style=");
      expect(html).not.toContain("<script");
      expect(html).not.toMatch(/https?:\/\//);
      const refs = externalReferences(html);
      expect(refs.length).toBeGreaterThan(0);
      for (const ref of refs) {
        expect(ref.startsWith("/") && !ref.startsWith("//")).toBe(true);
      }
    });

    it("keeps the statement in a blockquote inside a card", async () => {
      const { text } = await getPage(path);
      const card =
        /<section class="card"><blockquote>([\s\S]*?)<\/blockquote>/.exec(text);
      expect(card?.[1]).toBe(CONFIDENTIALITY_STATEMENT_FR);
    });
  },
);

describe("static assets", () => {
  it("serves the stylesheet from the same origin as CSS", async () => {
    const response = await getAsset("/assets/relay.css");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/css");
  });

  it("serves the favicon", async () => {
    const response = await getAsset("/assets/favicon.svg");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/svg+xml");
  });
});

describe("relay.css token rule", () => {
  async function stylesheet(): Promise<string> {
    return (await getAsset("/assets/relay.css")).text();
  }

  // Everything outside the token blocks and the @font-face rules.
  function outsideTokens(css: string): string {
    return css
      .replace(/@font-face\s*\{[^}]*\}/g, "")
      .replace(/:root\s*\{[^}]*\}/g, "");
  }

  it("starts with the Hallmark stamp", async () => {
    const css = await stylesheet();
    expect(css.startsWith("/* Hallmark · genre: modern-minimal")).toBe(true);
    expect(css.split("\n")[0]).toContain("tokens: locked */");
  });

  it("defines both palettes with the exact accent of each theme", async () => {
    const css = await stylesheet();
    expect(css).toContain("--color-accent: oklch(45% 0.077 195)");
    expect(css).toContain("--color-accent: oklch(78% 0.100 195)");
    expect(css).toContain("@media (prefers-color-scheme: dark)");
  });

  it("has no colour literal outside the token blocks", async () => {
    const rest = outsideTokens(await stylesheet());
    expect(rest).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rest).not.toMatch(
      /\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(/,
    );
  });

  it("uses a font token for every font-family outside the token blocks", async () => {
    const rest = outsideTokens(await stylesheet());
    const families = [...rest.matchAll(/font-family\s*:\s*([^;}]*)/g)].map(
      (match) => (match[1] ?? "").trim(),
    );
    for (const family of families) {
      expect(["var(--font-sans)", "var(--font-mono)"]).toContain(family);
    }
  });

  it("never uses the catch-all transition and animates only allowed properties", async () => {
    const css = await stylesheet();
    expect(css).not.toMatch(/transition\s*:\s*all/);
    for (const declaration of css.matchAll(
      /transition(?:-property)?\s*:([^;]*);/g,
    )) {
      const properties = (declaration[1] ?? "")
        .split(",")
        .map((part) => part.trim().split(/\s+/)[0]);
      for (const property of properties) {
        expect([
          "transform",
          "opacity",
          "background-color",
          "border-color",
          "color",
        ]).toContain(property);
      }
    }
  });

  it("never lets text escape its box", async () => {
    const css = await stylesheet();
    expect(css).toMatch(/overflow-wrap:\s*anywhere/);
    expect(css).not.toContain("text-overflow");
    expect(css).not.toContain("ellipsis");
  });
});
