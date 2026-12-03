// Contract of the shared UI (UI-SPEC "Tests that make these constraints enforceable"): exact
// CSP and header set, head contract, no inline style or script, same-origin assets, and the
// token rule of the stylesheet.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import { Hono } from "hono";
import { jsx } from "hono/jsx";
import { describe, expect, it } from "vitest";
import { handleUnexpectedError } from "../src/app.ts";
import {
  Alert,
  Button,
  CommandBlock,
  CopyField,
  countInvisible,
  DefinitionList,
  Field,
  Icon,
  type IconName,
  JumpLinks,
  ListRow,
  markInvisible,
  Tag,
  UntrustedBlock,
  UntrustedInline,
} from "../src/ui/components.tsx";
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
  return SELF.fetch(`${BASE}${path}`);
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
      expect(response.headers.get("cache-control")).toBe(
        "no-store, no-transform",
      );
    });

    it("carries the head contract", async () => {
      const { html } = await getPage(path);
      expect(html).toContain('<html lang="fr" data-theme="sombre">');
      expect(html).toContain('<meta name="robots" content="noindex"/>');
      expect(html).toContain('<meta name="color-scheme" content="dark"/>');
      expect(html.match(/<meta name="theme-color"/g)).toHaveLength(1);
      expect(html).toContain('<meta name="theme-color" content="#070A0A"/>');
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
      const { html, text } = await getPage(path);
      expect(text).toContain(
        `<title>Sécurité et confidentialité — ${env.PRODUCT_NAME}</title>`,
      );
      // Since 07-04 (D98) the anchor holds the decorative hop-h mark, then the product name.
      expect(
        /<a class="wordmark" href="\/"><svg class="brand-mark"[^>]*aria-hidden="true"[\s\S]*?<\/svg><span>/.test(
          html,
        ),
      ).toBe(true);
      expect(html).toContain(`</svg><span>${env.PRODUCT_NAME}</span></a>`);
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

  // Everything outside the token blocks (base, clair, systeme and the light media block of
  // systeme) and the @font-face rules.
  function outsideTokens(css: string): string {
    return css
      .replace(/@font-face\s*\{[^}]*\}/g, "")
      .replace(
        /@media \(prefers-color-scheme: light\)\s*\{\s*:root\[data-theme="systeme"\]\s*\{[^}]*\}\s*\}/g,
        "",
      )
      .replace(/:root(?:\[data-theme="[a-z]+"\])?\s*\{[^}]*\}/g, "");
  }

  it("starts with the Hallmark stamp", async () => {
    const css = await stylesheet();
    expect(css.startsWith("/* Hallmark · genre: modern-minimal")).toBe(true);
    expect(css.split("\n")[0]).toContain("tokens: locked */");
  });

  // D118: line 1 is the phase-7 stamp, the prefix and the suffix stay as the tests above pin them.
  it("carries the D118 stamp on line 1 and the phase-7 line once, after the phase lines", async () => {
    const css = await stylesheet();
    const lines = css.split("\n");
    expect(lines[0]).toBe(
      "/* Hallmark · genre: modern-minimal · macrostructure: Long Document (prose pages) + Task Form (form pages) + Workbench (landing) · theme: custom teal-195 dark-first (anchor hue 195, dark default + light) · nav: N9 edge-aligned minimal · footer: Ft2 inline single line · pre-emit critique: P4 H4 E4 S4 R4 V4 · contrast: pass (46–50) · tokens: locked */",
    );
    const PHASE7 =
      "/* phase 7: tokens revised (D96) · theme by data-theme (D95) · classes added: see 07-UI-SPEC · landing page */";
    expect(css.split(PHASE7)).toHaveLength(2);
    const phaseLines = lines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /^\/\* phase /.test(line));
    expect(phaseLines.at(-1)?.line).toBe(PHASE7);
  });

  it("defines both palettes with the exact accent of each theme", async () => {
    const css = await stylesheet();
    expect(css).toContain("--color-accent: oklch(45% 0.077 195)");
    expect(css).toContain("--color-accent: oklch(78% 0.100 195)");
    expect(css).toContain(':root[data-theme="clair"]');
    expect(css).toContain("@media (prefers-color-scheme: light)");
    expect(css).not.toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain("--color-paper: oklch(14% 0.006 195)");
  });

  it("declares the revised non-colour tokens once, in the base block", async () => {
    const css = await stylesheet();
    const base = /^:root\s*\{([^}]*)\}/m.exec(css)?.[1] ?? "";
    const EXPECTED: Record<string, string> = {
      "--text-display": "clamp(2.5rem, 4vw + 1.25rem, 4.5rem)",
      "--lh-hero": "1.05",
      "--space-24": "6rem",
      "--space-32": "8rem",
      "--w-site": "72rem",
      "--measure-lead": "46ch",
      "--logo-size": "1.5rem",
      "--radius": "0.5rem",
      "--radius-sm": "0.25rem",
      "--radius-lg": "0.75rem",
      "--radius-pill": "999px",
      "--shadow-edge": "inset 0 1px 0 0 var(--color-highlight)",
      "--shadow-raised":
        "inset 0 1px 0 0 var(--color-highlight), 0 24px 48px -24px var(--color-shadow)",
      "--ease-out": "cubic-bezier(0.16, 1, 0.3, 1)",
      "--ease-in-out": "cubic-bezier(0.65, 0, 0.35, 1)",
      "--dur-micro": "120ms",
      "--dur-short": "200ms",
      "--dur-arrive": "400ms",
      "--control-h": "3rem",
      "--w-page": "40rem",
      "--w-form": "28rem",
    };
    for (const [name, value] of Object.entries(EXPECTED)) {
      const found = new RegExp(`${name}:\\s*([^;]+);`).exec(base);
      expect(found?.[1]?.replace(/\s+/g, " ").trim(), name).toBe(value);
      expect(css.split(`${name}:`).length - 1, `${name} declared once`).toBe(1);
    }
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

describe("relay.css phase-3 rules", () => {
  async function css(): Promise<string> {
    return (await getAsset("/assets/relay.css")).text();
  }

  // The declarations of the rule whose selector list is exactly `selector`.
  function ruleOf(source: string, selector: string): Record<string, string> {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(
      source,
    );
    expect(match, `rule ${selector}`).not.toBeNull();
    const declarations: Record<string, string> = {};
    for (const line of (match?.[1] ?? "").split(";")) {
      const at = line.indexOf(":");
      if (at > 0) {
        declarations[line.slice(0, at).trim()] = line.slice(at + 1).trim();
      }
    }
    return declarations;
  }

  // A plain token (custom property of the light :root block) resolved to its value.
  function resolve(source: string, value: string | undefined): string {
    const reference = /^var\((--[a-z0-9-]+)\)$/.exec(value ?? "");
    if (!reference?.[1]) {
      return value ?? "";
    }
    const root = /:root\s*\{([^}]*)\}/.exec(source)?.[1] ?? "";
    const found = new RegExp(`${reference[1]}:\\s*([^;]+);`).exec(root);
    return found?.[1]?.trim() ?? "";
  }

  it("defines the untrusted box and the three status tags", async () => {
    const source = await css();
    for (const selector of [
      ".untrusted",
      ".untrusted--inline",
      ".tag--attention",
      ".tag--ok",
      ".tag--neutral",
    ]) {
      expect(source, selector).toMatch(
        new RegExp(`(?:^|\\n)${selector.replace(".", "\\.")}\\s*\\{`),
      );
    }
  });

  it("keeps third-party text at body size, weight 400 and ink colour (D17)", async () => {
    const source = await css();
    const inline = ruleOf(source, ".untrusted--inline");
    expect(resolve(source, inline["font-weight"])).toBe("400");
    expect(resolve(source, inline["font-size"])).toBe("1rem");
    expect(inline.color).toBe("var(--color-ink)");
    expect(
      inline["overflow-wrap"] ?? ruleOf(source, ".untrusted")["overflow-wrap"],
    ).toBe("anywhere");
    expect(
      inline["min-width"] ?? ruleOf(source, ".untrusted")["min-width"],
    ).toBe("0");
    expect(inline.display).toBe("inline-block");
    expect(inline["max-width"]).toBe("100%");
  });

  it("draws the box with the sunken fill and the border token, never a literal", async () => {
    const source = await css();
    const box = ruleOf(source, ".untrusted");
    expect(box.background).toBe("var(--color-sunken)");
    expect(box.border).toBe("1px solid var(--color-border)");
  });

  it("keeps the label words ours and the sender's name, the text and the copy field at body size, weight 400 and ink (D17)", async () => {
    const source = await css();
    for (const selector of [
      ".untrusted-who",
      ".untrusted-text",
      ".copyfield",
    ]) {
      const rule = ruleOf(source, selector);
      expect(resolve(source, rule["font-weight"]), selector).toBe("400");
      expect(resolve(source, rule["font-size"]), selector).toBe("1rem");
      expect(rule.color, selector).toBe("var(--color-ink)");
      expect(rule["font-family"] ?? "var(--font-sans)", selector).toBe(
        "var(--font-sans)",
      );
    }
    const text = ruleOf(source, ".untrusted-text");
    expect(text["white-space"]).toBe("pre-wrap");
    expect(text["overflow-wrap"]).toBe("anywhere");
    expect(text["max-width"]).toBe("var(--measure)");
    expect(ruleOf(source, ".untrusted-who")["overflow-wrap"]).toBe("anywhere");
    const label = ruleOf(source, ".untrusted-label");
    expect(resolve(source, label["font-weight"])).toBe("700");
    expect(resolve(source, label["font-size"])).toBe("0.875rem");
    expect(label["border-bottom"]).toBe("1px solid var(--color-rule)");
    const heading = ruleOf(source, ".untrusted-heading");
    expect(heading.color).toBe("var(--color-muted)");
  });

  it("never gives weight 700 to a rule of third-party text", async () => {
    const source = await css();
    for (const selector of [
      ".untrusted--inline",
      ".untrusted-who",
      ".untrusted-text",
      ".copyfield",
    ]) {
      expect(
        resolve(source, ruleOf(source, selector)["font-weight"]),
        selector,
      ).not.toBe("700");
    }
  });

  it("defines the marker, the copy field and the jump links with their sizes", async () => {
    const source = await css();
    const marker = ruleOf(source, ".marker");
    expect(marker["white-space"]).toBe("nowrap");
    expect(marker.border).toBe("1px solid var(--color-border)");
    expect(marker.background).toBe("var(--color-surface)");
    const field = ruleOf(source, ".copyfield");
    expect(field.width).toBe("100%");
    expect(field.resize).toBe("vertical");
    expect(field.border).toBe("1px solid var(--color-border)");
    expect(field.background).toBe("var(--color-surface)");
    expect(source).toMatch(/\n\.copyfield:focus-visible\s*\{/);
    expect(source).toMatch(/\.copyfield:hover/);
    expect(ruleOf(source, ".jump a")["min-height"]).toBe("var(--control-h)");
    expect(resolve(source, "var(--control-h)")).toBe("3rem");
    expect(source).toMatch(/\n\.jump\s*\{/);
  });

  it("carries the phase-3 Hallmark stamp once, under the first line", async () => {
    const source = await css();
    expect(source.split("phase 3: no new token")).toHaveLength(2);
    expect(source.split("\n")[1]).toBe(
      "/* phase 3: no new token · components added: Untrusted, CopyField, JumpLinks, Tag status variants · pre-emit critique: P4 H4 E4 S4 R5 V4 */",
    );
  });

  it("sets the counter figure at 20px bold with tabular digits and leaves the 02-08 variant alone", async () => {
    const source = await css();
    const figure = ruleOf(source, ".facts--figure dd");
    expect(resolve(source, figure["font-size"])).toBe("1.25rem");
    expect(figure["font-variant-numeric"]).toBe("tabular-nums");
    expect(
      resolve(source, ruleOf(source, ".facts--figures dd")["font-size"]),
    ).toBe("1.75rem");
    expect(ruleOf(source, ".facts dt").color).toBe("var(--color-muted)");
  });

  it("colours the status tags by text and icon only, the border stays a token", async () => {
    const source = await css();
    expect(ruleOf(source, ".tag--attention").color).toBe("var(--color-warn)");
    expect(ruleOf(source, ".tag--ok").color).toBe("var(--color-ok)");
    for (const selector of [".tag--attention", ".tag--ok", ".tag--neutral"]) {
      const rule = ruleOf(source, selector);
      expect(rule["border-color"]).toBe("var(--color-border)");
      expect(rule.background).toBeUndefined();
    }
  });
});

describe("self-hosted Geist", () => {
  async function sha256(
    response: Response,
  ): Promise<{ size: number; hex: string }> {
    const bytes = await response.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return { size: bytes.byteLength, hex };
  }

  it("ships the two WOFF2 files byte-identical to geist@1.9.2 (UI-SPEC SHA-256)", async () => {
    const sans = await getAsset("/assets/fonts/geist-sans-1.9.2.woff2");
    expect(sans.status).toBe(200);
    expect(await sha256(sans)).toEqual({
      size: 69488,
      hex: "3626eba547294501c8a4d662c7d9ea3b49734409a4c5a1ccf12fa86429b1687e",
    });
    const mono = await getAsset("/assets/fonts/geist-mono-regular-1.9.2.woff2");
    expect(mono.status).toBe(200);
    expect(await sha256(mono)).toEqual({
      size: 50476,
      hex: "9f1fb60a7c2b9320990c8703c347508e814e010a5958cc610be4b020d18bb0c8",
    });
  });

  it("ships the licence beside the fonts", async () => {
    const licence = await getAsset("/assets/fonts/OFL.txt");
    expect(licence.status).toBe(200);
    expect(await licence.text()).toContain("SIL OPEN FONT LICENSE");
  });

  it("declares the three font faces with the metric-matched fallback", async () => {
    const css = await (await getAsset("/assets/relay.css")).text();
    expect(css).toMatch(/font-family:\s*"Geist";/);
    expect(css).toMatch(/font-family:\s*"Geist Mono";/);
    expect(css).toMatch(/font-family:\s*"Geist Fallback";/);
    expect(css).toContain('src: local("Arial")');
    expect(css).toContain("size-adjust: 105.54%");
    expect(css).toContain("ascent-override: 95.22%");
    expect(css).toContain("descent-override: 27.95%");
    expect(css).toContain("line-gap-override: 0%");
    expect(css.match(/font-display:\s*swap/g)?.length).toBeGreaterThanOrEqual(
      2,
    );
    expect(css).not.toContain("\u202f");
  });

  it("preloads only the sans file, with crossorigin", async () => {
    const { html } = await getPage("/securite");
    expect(html).toMatch(
      /<link rel="preload" href="\/assets\/fonts\/geist-sans-1\.9\.2\.woff2" as="font" type="font\/woff2" crossorigin(?:="")?\/>/,
    );
    expect(html).not.toContain("geist-mono");
  });
});

// WCAG 2.1 contrast recomputed from the OKLCH tokens of the stylesheet (UI-SPEC "Contrast").
describe("contrast of the token pairs", () => {
  type Tokens = Record<string, string>;

  function declarations(block: string): Tokens {
    const tokens: Tokens = {};
    for (const match of block.matchAll(/--color-([a-z-]+):\s*([^;]+);/g)) {
      tokens[match[1] ?? ""] = (match[2] ?? "").trim();
    }
    return tokens;
  }

  const CLAIR_BLOCK = /:root\[data-theme="clair"\]\s*\{([^}]*)\}/;
  const SYSTEME_LIGHT_BLOCK =
    /@media \(prefers-color-scheme: light\)\s*\{\s*:root\[data-theme="systeme"\]\s*\{([^}]*)\}\s*\}/;

  // The colour declarations of a block as written, in order: « --color-x: value ».
  function colourLines(block: string): string[] {
    return [...block.matchAll(/--color-[a-z-]+:\s*[^;]+;/g)].map((match) =>
      match[0].replace(/\s+/g, " "),
    );
  }

  // Dark = the base :root block (the default); light = dark overridden by the clair block.
  async function themes(): Promise<{ light: Tokens; dark: Tokens }> {
    const css = await (await getAsset("/assets/relay.css")).text();
    const roots = [...css.matchAll(/^:root\s*\{([^}]*)\}/gm)];
    expect(roots).toHaveLength(1);
    const clair = CLAIR_BLOCK.exec(css)?.[1];
    expect(clair, "the clair block").toBeDefined();
    const dark = declarations(roots[0]?.[1] ?? "");
    return { dark, light: { ...dark, ...declarations(clair ?? "") } };
  }

  it("keeps the systeme light block identical to the clair block", async () => {
    const css = await (await getAsset("/assets/relay.css")).text();
    const clair = CLAIR_BLOCK.exec(css)?.[1] ?? "";
    const systeme = SYSTEME_LIGHT_BLOCK.exec(css)?.[1] ?? "";
    expect(colourLines(clair).length).toBeGreaterThan(20);
    expect(colourLines(systeme)).toEqual(colourLines(clair));
    expect(clair).toMatch(/color-scheme:\s*light;/);
    expect(systeme).toMatch(/color-scheme:\s*light;/);
    expect(css).toMatch(
      /:root\[data-theme="systeme"\]\s*\{\s*color-scheme:\s*light dark;\s*\}/,
    );
    expect(/^:root\s*\{\s*color-scheme:\s*dark;/m.test(css)).toBe(true);
  });

  it("gives every colour token to the clair block", async () => {
    const css = await (await getAsset("/assets/relay.css")).text();
    const base = /^:root\s*\{([^}]*)\}/m.exec(css)?.[1] ?? "";
    const clair = CLAIR_BLOCK.exec(css)?.[1] ?? "";
    expect(Object.keys(declarations(clair)).sort()).toEqual(
      Object.keys(declarations(base)).sort(),
    );
  });

  function linear(value: string): [number, number, number] {
    const match = /^oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)$/.exec(value);
    if (!match) {
      throw new Error(`not an oklch token: ${value}`);
    }
    const lightness = Number(match[1]) / 100;
    const chroma = Number(match[2]);
    const hue = (Number(match[3]) * Math.PI) / 180;
    const a = chroma * Math.cos(hue);
    const b = chroma * Math.sin(hue);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const clamp = (channel: number) => Math.min(1, Math.max(0, channel));
    return [
      clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
      clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
      clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ];
  }

  function luminance(value: string): number {
    const [r, g, b] = linear(value);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function ratio(foreground: string, background: string): number {
    const first = luminance(foreground);
    const second = luminance(background);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  }

  // [foreground token, background token, required ratio]
  const PAIRS: ReadonlyArray<readonly [string, string, number]> = [
    ["ink", "paper", 4.5],
    ["ink", "surface", 4.5],
    ["ink", "sunken", 4.5],
    ["muted", "paper", 4.5],
    ["muted", "surface", 4.5],
    ["muted", "sunken", 4.5],
    ["accent", "paper", 4.5],
    ["accent", "surface", 4.5],
    ["accent", "sunken", 4.5],
    ["accent-ink", "accent", 4.5],
    ["accent-ink", "accent-hover", 4.5],
    ["border", "paper", 3],
    ["border", "surface", 3],
    ["danger", "paper", 4.5],
    ["danger", "surface", 4.5],
    ["danger", "danger-surface", 4.5],
    ["danger-ink", "danger", 4.5],
    ["danger-ink", "danger-hover", 4.5],
    ["ok", "paper", 4.5],
    ["ok", "surface", 4.5],
    // Phase 3: status tags (tag background is sunken) and the box of third-party text.
    ["warn", "paper", 4.5],
    ["warn", "surface", 4.5],
    ["warn", "sunken", 4.5],
    ["ok", "sunken", 4.5],
    ["border", "sunken", 3],
    ["warn", "warn-surface", 4.5],
    ["ink", "warn-surface", 4.5],
    ["ink", "danger-surface", 4.5],
    ["accent", "paper", 3],
    ["accent", "surface", 3],
    // Phase 7: the raised fill and the faint text role.
    ["ink", "raised", 4.5],
    ["muted", "raised", 4.5],
    ["faint", "paper", 4.5],
    ["faint", "surface", 4.5],
    ["faint", "raised", 4.5],
    ["accent", "raised", 4.5],
    ["border", "raised", 3],
    ["ok", "raised", 4.5],
    ["warn", "raised", 4.5],
    ["danger", "raised", 4.5],
  ];

  it.each(["light", "dark"] as const)(
    "meets every required ratio of the UI-SPEC table in the %s theme",
    async (theme) => {
      const tokens = (await themes())[theme];
      for (const [foreground, background, required] of PAIRS) {
        const fg = tokens[foreground];
        const bg = tokens[background];
        expect(fg, `token ${foreground}`).toBeDefined();
        expect(bg, `token ${background}`).toBeDefined();
        const actual = ratio(fg as string, bg as string);
        expect(
          actual,
          `${theme}: ${foreground} on ${background} is ${actual.toFixed(2)}, needs ${required}`,
        ).toBeGreaterThanOrEqual(required);
      }
    },
  );

  it("reproduces the ratios computed in the UI-SPEC (guards the algorithm itself)", async () => {
    const { light, dark } = await themes();
    expect(ratio(light.ink as string, light.paper as string)).toBeCloseTo(
      16.82,
      1,
    );
    expect(ratio(light.accent as string, light.paper as string)).toBeCloseTo(
      6.67,
      1,
    );
    expect(ratio(dark.ink as string, dark.paper as string)).toBeCloseTo(
      17.73,
      1,
    );
    expect(ratio(dark.accent as string, dark.paper as string)).toBeCloseTo(
      10.35,
      1,
    );
  });
});

describe("status pages", () => {
  const HTML = { Accept: "text/html,application/xhtml+xml" };

  it("answers an unknown path for a browser with the French 404 page and echoes nothing", async () => {
    const { response, html, text } = await getPage(
      "/nope?canary=CANARY7F3A91",
      HTML,
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(text).toMatch(/<h1[^>]*>Cette page n'existe pas<\/h1>/);
    expect(text).toContain("L'adresse est peut-être incomplète.");
    expect(html).toMatch(
      /<a class="btn btn--primary" href="\/installer">Aller à l'installation<\/a>|<a class="btn btn--primary" href="\/installer">Aller à l&#39;installation<\/a>/,
    );
    expect(html.match(/class="btn /g)).toHaveLength(1);
    expect(html).not.toContain("CANARY7F3A91");
    expect(html).not.toContain("nope");
    expect(html).not.toContain("<style");
    expect(html).not.toContain("<script");
  });

  it("keeps the plain-text 404 for machine requests", async () => {
    for (const headers of [
      undefined,
      { Accept: "application/json" },
      { Accept: "*/*" },
    ]) {
      const response = await SELF.fetch(`${BASE}/nope`, { headers });
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toBe(
        "text/plain; charset=utf-8",
      );
      expect(await response.text()).toBe("Introuvable.");
    }
  });

  function probeApp(): Hono<{ Bindings: Env }> {
    const probe = new Hono<{ Bindings: Env }>();
    probe.get("/boom", () => {
      throw new Error("SECRET-CANARY-5B2E internal detail");
    });
    probe.onError(handleUnexpectedError);
    return probe;
  }

  it("renders the French 500 page for a browser and never echoes the error", async () => {
    const response = await probeApp().request(
      "/boom?q=CANARY5B2E",
      { headers: HTML },
      env,
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    const html = await response.text();
    const text = decodeEntities(html);
    expect(text).toMatch(
      /<h1[^>]*>Une erreur est survenue de notre côté<\/h1>/,
    );
    expect(text).toContain("Réessayez dans un instant.");
    expect(text).toContain("Réessayer la page");
    expect(html).not.toContain("SECRET-CANARY-5B2E");
    expect(html).not.toContain("CANARY5B2E");
    expect(html).not.toContain("boom");
  });

  it("answers a machine request with a plain-text 500 and never echoes the error", async () => {
    const response = await probeApp().request(
      "/boom",
      { headers: { Accept: "application/json" } },
      env,
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
    const body = await response.text();
    expect(body).toBe("Erreur interne.");
  });
});

describe("components", () => {
  // Called as functions: this suite is a .ts file, and the output is the HTML string.
  const raw = (node: { toString(): string | Promise<string> }): string =>
    String(node.toString());
  const render = (node: { toString(): string | Promise<string> }): string =>
    decodeEntities(raw(node));

  describe("Button", () => {
    it("renders a 48px-class primary control as a real button", () => {
      const html = render(
        Button({
          variant: "primary",
          type: "submit",
          children: "Recevoir le code",
        }),
      );
      expect(html).toContain(
        '<button class="btn btn--primary" type="submit">Recevoir le code</button>',
      );
    });

    it("renders variants, name/value and formnovalidate passthrough", () => {
      const html = render(
        Button({
          variant: "secondary",
          type: "submit",
          name: "decision",
          value: "deny",
          formnovalidate: true,
          children: "Refuser l'accès",
        }),
      );
      expect(html).toContain('class="btn btn--secondary"');
      expect(html).toContain('name="decision"');
      expect(html).toContain('value="deny"');
      expect(html).toContain("formnovalidate");
      for (const variant of ["danger", "danger-outline", "link"] as const) {
        expect(render(Button({ variant, children: "x" }))).toContain(
          `btn btn--${variant}`,
        );
      }
    });

    it("renders an external link with a new-tab notice for assistive technology", () => {
      const html = render(
        Button({
          variant: "primary",
          href: "https://claude.ai/x",
          external: true,
          children: "Ouvrir",
        }),
      );
      expect(html).toContain(
        '<a class="btn btn--primary" href="https://claude.ai/x"',
      );
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).toContain(
        '<span class="sr-only"> (s\'ouvre dans un nouvel onglet)</span>',
      );
    });

    it("does not open an internal link in a new tab", () => {
      const html = render(
        Button({ variant: "secondary", href: "/installer", children: "Aller" }),
      );
      expect(html).not.toContain("target=");
      expect(html).not.toContain("sr-only");
    });
  });

  describe("Field", () => {
    it("ties label, input and helper together", () => {
      const html = render(
        Field({
          name: "email",
          label: "Adresse e-mail",
          kind: "email",
          helper: "Format : prenom@societe.fr",
        }),
      );
      expect(html).toContain('<label for="email">Adresse e-mail</label>');
      expect(html).toMatch(/<input[^>]*\sid="email"/);
      expect(html).toContain('type="email"');
      expect(html).toContain('aria-describedby="email-help"');
      expect(html).toContain('id="email-help"');
      expect(html).not.toContain("aria-invalid");
    });

    it("replaces the helper by the error and marks the input invalid", () => {
      const html = render(
        Field({
          name: "email",
          label: "Adresse e-mail",
          kind: "email",
          helper: "aide",
          error: "Adresse invalide.",
        }),
      );
      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('aria-describedby="email-err"');
      expect(html).toContain('id="email-err"');
      expect(html).not.toContain("email-help");
      expect(html).not.toContain(">aide<");
      expect(html).toContain("Adresse invalide.");
      expect(html).toContain('class="icon"');
    });

    it("renders the code variant for a one-time code, paste allowed", () => {
      const html = render(
        Field({ name: "code", label: "Code à 6 chiffres", kind: "code" }),
      );
      expect(html).toContain('inputmode="numeric"');
      expect(html).toContain('autocomplete="one-time-code"');
      expect(html).toContain('pattern="[0-9]{6}"');
      expect(html).toContain('maxlength="6"');
      expect(html).toContain('spellcheck="false"');
      expect(html).not.toContain("onpaste");
    });

    it("passes the standard attributes through and escapes the value", () => {
      const html = raw(
        Field({
          name: "name",
          label: "Prénom et nom",
          kind: "text",
          value: '"><b>x</b>',
          autocomplete: "name",
          minlength: 2,
          maxlength: 80,
          required: true,
          autofocus: true,
        }),
      );
      expect(html).toContain('autocomplete="name"');
      expect(html).toContain('minlength="2"');
      expect(html).toContain('maxlength="80"');
      expect(html).toContain("required");
      expect(html).toContain("autofocus");
      expect(html).not.toContain("<b>x</b>");
    });
  });

  describe("Alert", () => {
    it("gives an error an assertive role, success and info a status role, warn none", () => {
      expect(
        render(
          Alert({ kind: "error", lead: "Code incorrect.", children: "t" }),
        ),
      ).toContain('role="alert"');
      expect(render(Alert({ kind: "success", children: "t" }))).toContain(
        'role="status"',
      );
      expect(render(Alert({ kind: "info", children: "t" }))).toContain(
        'role="status"',
      );
      expect(render(Alert({ kind: "warn", children: "t" }))).not.toContain(
        "role=",
      );
    });

    it("renders the kind class, the icon and the lead word", () => {
      const html = render(
        Alert({
          kind: "error",
          lead: "Code incorrect.",
          children: "Vérifiez le code.",
        }),
      );
      expect(html).toContain("alert alert--error");
      expect(html).toContain('class="icon"');
      expect(html).toContain("Code incorrect.");
      expect(html).toContain("Vérifiez le code.");
    });

    it("can carry the focus target attributes of an error summary", () => {
      const html = render(
        Alert({
          kind: "error",
          id: "resume",
          tabindex: -1,
          autofocus: true,
          children: "x",
        }),
      );
      expect(html).toContain('id="resume"');
      expect(html).toContain('tabindex="-1"');
      expect(html).toContain("autofocus");
    });
  });

  it("DefinitionList renders dl.facts with dt/dd pairs and escapes the text", () => {
    const html = raw(
      DefinitionList({
        items: [
          { term: "Application", detail: "<i>Claude</i>" },
          { term: "Éditeur", detail: "publiée par claude.ai" },
        ],
      }),
    );
    expect(html).toContain('<dl class="facts">');
    expect(html.match(/<dt>/g)).toHaveLength(2);
    expect(html.match(/<dd>/g)).toHaveLength(2);
    expect(html).not.toContain("<i>");
  });

  it("Tag renders span.tag", () => {
    expect(render(Tag({ children: "claude.ai, Desktop ou mobile" }))).toBe(
      '<span class="tag">claude.ai, Desktop ou mobile</span>',
    );
  });

  // The five icons of phase 3, copied by hand from lucide-static 1.84.0 (ISC). The expected
  // shapes are the child elements of the SVG files whose SHA-256 are recorded in the UI-SPEC.
  describe("Icon: the five Lucide icons of phase 3", () => {
    const SHAPES: Record<string, string[]> = {
      mail: [
        '<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"',
        '<rect x="2" y="4" width="20" height="16" rx="2"',
      ],
      clock: ['<circle cx="12" cy="12" r="10"', '<path d="M12 6v6l4 2"'],
      x: ['<path d="M18 6 6 18"', '<path d="m6 6 12 12"'],
      download: [
        '<path d="M12 15V3"',
        '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"',
        '<path d="m7 10 5 5 5-5"',
      ],
      user: [
        '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"',
        '<circle cx="12" cy="7" r="4"',
      ],
    };

    it.each(Object.keys(SHAPES))(
      "renders %s with the exact shape data",
      (name) => {
        const html = String(Icon({ name: name as IconName }).toString());
        for (const fragment of SHAPES[name] ?? []) {
          expect(html).toContain(fragment);
        }
        const count = (html.match(/<(?:path|circle|rect|line)\b/g) ?? [])
          .length;
        expect(count).toBe(SHAPES[name]?.length);
        expect(html).toContain('viewBox="0 0 24 24"');
        expect(html).toContain('stroke-width="2"');
        expect(html).toContain('aria-hidden="true"');
      },
    );
  });

  // Phase 5 adds exactly two icons, copied from lucide-static 1.84.0 (ISC) after the package
  // metadata and the SHA-256 of both SVG files and LICENSE matched the UI-SPEC « Registry Safety »
  // values (05-02 Task 1). The record is exhaustive over IconName: a name added to or dropped
  // from the type without this table breaks the typecheck, and the runtime loop below renders
  // every name, so the set is pinned in both directions.
  describe("Icon: the two Lucide icons of phase 5 and the whole set", () => {
    const PHASE5_SHAPES: Record<string, string[]> = {
      "undo-2": [
        '<path d="M9 14 4 9l5-5"',
        '<path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"',
      ],
      ban: [
        '<circle cx="12" cy="12" r="10"',
        '<path d="M4.929 4.929 19.07 19.071"',
      ],
    };

    it.each(Object.keys(PHASE5_SHAPES))(
      "renders %s with the exact shape data",
      (name) => {
        const html = String(Icon({ name: name as IconName }).toString());
        for (const fragment of PHASE5_SHAPES[name] ?? []) {
          expect(html).toContain(fragment);
        }
        const count = (html.match(/<(?:path|circle|rect|line)\b/g) ?? [])
          .length;
        expect(count).toBe(PHASE5_SHAPES[name]?.length);
        expect(html).toContain('viewBox="0 0 24 24"');
        expect(html).toContain('stroke-width="2"');
        expect(html).toContain('aria-hidden="true"');
      },
    );

    // Number of child shapes of every icon of the set: the phase-4 set plus undo-2 and ban.
    const SHAPE_COUNT = {
      info: 3,
      "alert-circle": 3,
      "check-circle": 2,
      check: 1,
      "external-link": 3,
      "chevron-down": 1,
      mail: 2,
      clock: 2,
      x: 2,
      download: 3,
      user: 2,
      "undo-2": 2,
      ban: 2,
    } satisfies Record<IconName, number>;

    it("has exactly the phase-4 names plus undo-2 and ban, each with its shapes", () => {
      expect(Object.keys(SHAPE_COUNT)).toHaveLength(13);
      for (const [name, expected] of Object.entries(SHAPE_COUNT)) {
        const html = String(Icon({ name: name as IconName }).toString());
        const count = (html.match(/<(?:path|circle|rect|line)\b/g) ?? [])
          .length;
        expect(count, name).toBe(expected);
      }
    });
  });

  it("DefinitionList adds the figure variant on the dl only", () => {
    const html = raw(
      DefinitionList({
        variant: "figure",
        items: [{ term: "Envois effectués", detail: "12" }],
      }),
    );
    expect(html).toBe(
      '<dl class="facts facts--figure"><div><dt>Envois effectués</dt><dd>12</dd></div></dl>',
    );
    expect(
      raw(DefinitionList({ items: [{ term: "a", detail: "b" }] })),
    ).toContain('<dl class="facts">');
  });

  it("Tag keeps its plain form without a variant and adds the status variants", () => {
    expect(render(Tag({ children: "x" }))).toBe('<span class="tag">x</span>');
    for (const variant of ["attention", "ok", "neutral"] as const) {
      const html = render(Tag({ variant, icon: "clock", children: "Mot" }));
      expect(html).toContain(`class="tag tag--${variant}"`);
      expect(html).toContain('class="icon"');
      expect(html).toContain("Mot");
    }
  });

  it("UntrustedInline escapes its text and never carries markup, a link or a style", () => {
    const html = raw(
      UntrustedInline({ text: '<b>x</b> \u202e "q" <a href="/">y</a>' }),
    );
    expect(html).toMatch(
      /^<span class="untrusted untrusted--inline" dir="auto">/,
    );
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("<a ");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain(" style=");
  });

  it("markInvisible turns each format character into a marker and escapes the rest", () => {
    const html = raw(
      jsx("p", {}, ...markInvisible("a\u202Eb\u200B<c>\u{E0001}")),
    );
    expect(html).toBe(
      '<p>a<span class="marker">[U+202E]</span>b<span class="marker">[U+200B]</span>&lt;c&gt;<span class="marker">[U+E0001]</span></p>',
    );
    expect(raw(jsx("p", {}, ...markInvisible("plain")))).toBe("<p>plain</p>");
    expect(countInvisible("a\u202Eb\u200B\u{E0001}")).toBe(3);
    expect(countInvisible("é ç 😀")).toBe(0);
  });

  it("UntrustedBlock is a labelled group of escaped text with our headings", () => {
    const html = raw(
      UntrustedBlock({
        who: "<i>Nom</i>",
        parts: [
          { label: "Titre", text: "<a href='x'>l</a>" },
          { label: "Objectif", text: "Aucune" },
        ],
      }),
    );
    expect(html).toContain(
      '<section class="untrusted" role="group" aria-labelledby="untrusted-label">',
    );
    expect(html).toContain('<p id="untrusted-label" class="untrusted-label">');
    expect(html).toContain(
      '<span class="untrusted-who" dir="auto">&lt;i&gt;Nom&lt;/i&gt;</span>',
    );
    expect(html).toContain('<h3 class="untrusted-heading">Titre</h3>');
    expect(html).toContain('<p class="untrusted-text" dir="auto">Aucune</p>');
    expect(html).not.toMatch(/<a[\s>]|<img|<button|<form/);
    expect(html).not.toContain(" style=");
  });

  it("CopyField is a readonly, focusable text area with its label and helper", () => {
    const html = raw(
      CopyField({
        id: "copie",
        label: "Texte",
        value: "# T\n<x>",
        hint: "Aide",
      }),
    );
    expect(html).toContain('<label for="copie">Texte</label>');
    expect(html).toMatch(/<textarea id="copie" class="copyfield" readonly/);
    expect(html).toContain('rows="12"');
    expect(html).toContain('aria-describedby="copie-aide"');
    expect(html).toContain("# T\n&lt;x&gt;</textarea>");
    expect(html).toContain('id="copie-aide"');
  });

  it("JumpLinks is a labelled nav of in-page anchors", () => {
    const html = raw(
      JumpLinks({ links: [{ href: "#texte", label: "Texte du message" }] }),
    );
    expect(html).toContain('<nav class="jump" aria-label="Sur cette page">');
    expect(html).toContain("Sur cette page\u00a0:");
    expect(html).toContain('<a href="#texte">Texte du message</a>');
  });

  it("ListRow renders h2 by default and h3 under a section heading", () => {
    expect(raw(ListRow({ title: "t" }))).toContain(
      '<h2 class="row-title">t</h2>',
    );
    expect(raw(ListRow({ title: "t", headingLevel: 3 }))).toContain(
      '<h3 class="row-title">t</h3>',
    );
  });

  it("CommandBlock keeps its default hint and accepts another one", () => {
    expect(render(CommandBlock({ label: "L", text: "T" }))).toContain(
      "Touchez le texte ou cliquez dessus pour le sélectionner, puis copiez-le.",
    );
    expect(
      render(
        CommandBlock({ label: "L", text: "T", hint: "Un autre conseil." }),
      ),
    ).toContain('<p class="cmd-hint">Un autre conseil.</p>');
  });
});
