// The shell identity of every app page (plan 07-04, UI-SPEC D97, D98, D108, D111; decision B7): the
// hop-h mark beside the wordmark, the favicon, the quiet nav with its pill, the footer links row and
// the legal link that exists only once the publisher values are filled.
import { createExecutionContext, SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../src/index.ts";
import { BASE, signInTestUser } from "./helpers/oauth-flow.ts";
import { freshEmail } from "./helpers/signin.ts";

const HTML = { Accept: "text/html,application/xhtml+xml" };

// UI-SPEC « Brand » favicon, exact.
const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#006262"/><rect x="7" y="7.5" width="3.5" height="17" rx="1.75" fill="#F1FBFA"/><rect x="21.5" y="12" width="3.5" height="12.5" rx="1.75" fill="#F1FBFA"/><path d="M10.5 16.5C13 9 19 8 23.25 12" fill="none" stroke="#F1FBFA" stroke-width="3" stroke-linecap="round"/></svg>';

async function get(path: string, cookie?: string): Promise<string> {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { ...HTML, ...(cookie ? { Cookie: cookie } : {}) },
  });
  expect(response.status, path).toBe(200);
  return response.text();
}

// The page with the four publisher values filled, through the Worker default export in process.
async function getWithLegal(path: string): Promise<string> {
  const copy = {
    ...env,
    LEGAL_PUBLISHER: "Éditeur de test",
    LEGAL_ADDRESS: "1 rue de test, 75000 Paris",
    LEGAL_DIRECTOR: "Personne de test",
    LEGAL_CONTACT_EMAIL: "contact@example.test",
  } as unknown as Env;
  const response = await worker.fetch(
    new Request(`${BASE}${path}`, { headers: HTML }),
    copy,
    createExecutionContext(),
  );
  expect(response.status, path).toBe(200);
  return response.text();
}

function wordmarkOf(html: string): { open: string; inner: string } | null {
  const match = /<a class="wordmark" href="\/"([^>]*)>([\s\S]*?)<\/a>/.exec(
    html,
  );
  return match ? { open: match[1] ?? "", inner: match[2] ?? "" } : null;
}

function navOf(html: string): string {
  return /<nav class="nav"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
}

function footerOf(html: string): string {
  return /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? "";
}

function footerLinksOf(html: string): string {
  return /<div class="footer-links">[\s\S]*?<\/div>/.exec(html)?.[0] ?? "";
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

// The body of `selector` inside the @media blocks whose condition contains `condition`.
function mediaRuleBody(
  css: string,
  condition: string,
  selector: string,
): string | null {
  const source = withoutComments(css);
  const at = /@media\s*\(([^)]*)\)\s*\{/g;
  for (let found = at.exec(source); found; found = at.exec(source)) {
    if (!(found[1] ?? "").replace(/\s+/g, " ").includes(condition)) continue;
    let depth = 1;
    let close = at.lastIndex;
    for (; close < source.length && depth > 0; close++) {
      if (source[close] === "{") depth++;
      if (source[close] === "}") depth--;
    }
    const body = ruleBody(
      `}${source.slice(at.lastIndex, close - 1)}`,
      selector,
    );
    if (body !== null) return body;
  }
  return null;
}

function has(body: string | null, declaration: string): boolean {
  const squash = (text: string) => text.replace(/\s+/g, " ");
  return body !== null && squash(body).includes(squash(declaration));
}

let stylesheet = "";
let cookie = "";

beforeAll(async () => {
  stylesheet = await (await SELF.fetch(`${BASE}/assets/relay.css`)).text();
  cookie = await signInTestUser(freshEmail("shell"), "Personne Shell");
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

describe("the quiet nav (D111)", () => {
  it("signed out: « Se connecter » is the last item, a pill anchor written href then class, no separator", async () => {
    const nav = navOf(await get("/securite"));
    expect(
      nav.includes('<a href="/connexion" class="nav-cta">Se connecter</a>'),
    ).toBe(true);
    expect(nav.includes("nav-sep")).toBe(false);
    expect(nav.includes("/deconnexion")).toBe(false);
    const items = [...nav.matchAll(/<li>([\s\S]*?)<\/li>/g)];
    expect(items.at(-1)?.[1]?.includes("nav-cta")).toBe(true);
  });

  it("signed in: no pill, the sign-out item starts with the hidden separator", async () => {
    const nav = navOf(await get("/securite", cookie));
    expect(nav.includes("nav-cta")).toBe(false);
    expect(nav.includes('<a href="/connexion"')).toBe(false);
    const items = [...nav.matchAll(/<li>([\s\S]*?)<\/li>/g)];
    const last = items.at(-1)?.[1] ?? "";
    expect(
      last.startsWith('<span class="nav-sep" aria-hidden="true"></span><form'),
    ).toBe(true);
    expect(last.includes('action="/deconnexion"')).toBe(true);
    expect(nav.match(/nav-sep/g)).toHaveLength(1);
  });

  it("styles the labels at 14 px muted, ink on hover devices, the current item bold with the accent underline", () => {
    const link = ruleBody(stylesheet, ".nav a");
    expect(has(link, "color: var(--color-muted)")).toBe(true);
    expect(has(ruleBody(stylesheet, ".nav"), "font-size: var(--text-sm)")).toBe(
      true,
    );
    const hover =
      /@media \(hover: hover\) and \(pointer: fine\) \{[\s\S]*?\n\}\n/.exec(
        withoutComments(stylesheet),
      )?.[0];
    expect(hover?.includes(".nav a:hover")).toBe(true);
    expect(
      has(ruleBody(hover ?? "", ".nav a:hover"), "color: var(--color-ink)"),
    ).toBe(true);
    const current = ruleBody(stylesheet, '.nav a[aria-current="page"]');
    expect(has(current, "color: var(--color-ink)")).toBe(true);
    expect(has(current, "font-weight: var(--weight-bold)")).toBe(true);
    expect(has(current, "border-bottom-color: var(--color-accent)")).toBe(true);
  });

  it("draws the pill as a 40 px visual inside a 48 px target, behind the text", () => {
    const cta = ruleBody(stylesheet, ".nav .nav-cta");
    expect(has(cta, "min-height: var(--control-h)")).toBe(true);
    expect(has(cta, "isolation: isolate")).toBe(true);
    expect(has(cta, "position: relative")).toBe(true);
    expect(has(cta, "color: var(--color-ink)")).toBe(true);
    expect(has(cta, "font-weight: var(--weight-bold)")).toBe(true);
    const pill = ruleBody(stylesheet, ".nav .nav-cta::before");
    expect(has(pill, "inset: var(--space-1) 0")).toBe(true);
    expect(has(pill, "background: var(--color-raised)")).toBe(true);
    expect(has(pill, "border: 1px solid var(--color-border)")).toBe(true);
    expect(has(pill, "border-radius: var(--radius-pill)")).toBe(true);
    expect(has(pill, "z-index: -1")).toBe(true);
  });

  it("hides the separator below 40 rem and draws a 1 px by 24 px hairline from there", () => {
    expect(has(ruleBody(stylesheet, ".nav-sep"), "display: none")).toBe(true);
    const sep =
      /@media \(min-width: 40rem\) \{[\s\S]*?\.nav-sep \{([^}]*)\}/.exec(
        withoutComments(stylesheet),
      )?.[1];
    expect(has(sep ?? null, "display: block")).toBe(true);
    expect(has(sep ?? null, "width: 1px")).toBe(true);
    expect(has(sep ?? null, "height: var(--space-6)")).toBe(true);
    expect(has(sep ?? null, "background: var(--color-rule)")).toBe(true);
  });

  it("gives the header a hairline, a small padding and no sticky position", () => {
    const header = ruleBody(stylesheet, ".site-header");
    expect(has(header, "padding-block: var(--space-2)")).toBe(true);
    expect(has(header, "border-bottom: 1px solid var(--color-rule)")).toBe(
      true,
    );
    expect(has(header, "sticky")).toBe(false);
    expect(has(header, "fixed")).toBe(false);
  });

  it("draws the skip link on the raised fill with the pill radius", () => {
    const skip = ruleBody(stylesheet, ".skip-link");
    expect(has(skip, "background: var(--color-raised)")).toBe(true);
    expect(has(skip, "border-radius: var(--radius-pill)")).toBe(true);
  });
});

// Review fix 3 (2026-12-02): the app nav wrapped onto two rows at 1440 px and three at 375 px, and
// the hairline before « Se déconnecter » could start a row. The header and the footer now use the
// landing frame (wrap--wide: logo left, nav right when it fits), and the items form ONE row that
// never wraps: it scrolls sideways inside the nav when the screen is too narrow. The D47 item set
// and order and the D111 hairline are kept (locked decisions); a row that cannot wrap cannot
// orphan the hairline.
describe("one header frame, one row of items (review fix 3)", () => {
  for (const [label, path, signedIn] of [
    ["signed out", "/securite", false],
    ["signed in", "/securite", true],
    ["focus shell", "/connexion", false],
  ] as const) {
    // Review pass 2 nice-to-have: the header keeps the wide frame; the footer (sentence, links,
    // Apparence) lines up with the 40 rem content column it closes.
    it(`${label}: the header sits in the wide frame, the footer in the page column`, async () => {
      const html = await get(path, signedIn ? cookie : undefined);
      expect(
        html.includes(
          '<header class="site-header"><div class="wrap wrap--wide">',
        ),
      ).toBe(true);
      expect(
        html.includes('<footer class="site-footer"><div class="wrap">'),
      ).toBe(true);
      // The content keeps its 40 rem reading column.
      expect(
        html.includes('<main id="contenu" tabindex="-1"><div class="wrap">'),
      ).toBe(true);
    });
  }

  // Review pass 2, fix 2 (2026-12-02): at 375 px the one scrolling row hid « Contacts »,
  // « Sécurité », « Se déconnecter » and the held-sends counter with no hint, and clipped the last
  // visible label. Under 40 rem the items wrap onto as many rows as they need (the hairline is
  // hidden there, so no row starts with it); from 40 rem they keep one row that never wraps.
  it("wraps the items under 40 rem and keeps one row that never wraps from 40 rem", () => {
    const nav = ruleBody(stylesheet, ".nav");
    expect(has(nav, "flex: 0 1 auto")).toBe(true);
    expect(has(nav, "min-width: 0")).toBe(true);
    expect(has(nav, "overflow-x: visible")).toBe(true);
    expect(has(nav, "100%")).toBe(false);
    const list = ruleBody(stylesheet, ".nav ul");
    expect(has(list, "flex-wrap: wrap")).toBe(true);
    expect(has(list, "row-gap: 0")).toBe(true);
    expect(has(list, "flex-wrap: nowrap")).toBe(false);
    // From 40 rem: one row, scrolling sideways only if even that row is too narrow.
    const wide = mediaRuleBody(stylesheet, "min-width: 40rem", ".nav");
    expect(has(wide, "overflow-x: auto")).toBe(true);
    expect(
      has(
        mediaRuleBody(stylesheet, "min-width: 40rem", ".nav ul"),
        "flex-wrap: nowrap",
      ),
    ).toBe(true);
    // The hairline before « Se déconnecter » exists from 40 rem only.
    expect(has(ruleBody(stylesheet, ".nav-sep"), "display: none")).toBe(true);
    // Text 24 px apart: 8 px of gap plus 8 px of padding on each side of every item.
    expect(has(list, "column-gap: var(--space-2)")).toBe(true);
    expect(
      has(ruleBody(stylesheet, ".nav a"), "padding-inline: var(--space-2)"),
    ).toBe(true);
    expect(
      has(
        ruleBody(stylesheet, ".nav .btn--link"),
        "padding-inline: var(--space-2)",
      ),
    ).toBe(true);
    // 48 px targets on every row.
    expect(
      has(ruleBody(stylesheet, ".nav a"), "min-height: var(--control-h)"),
    ).toBe(true);
  });

  it("draws the focus ring inside the scrolling nav so it is never clipped", () => {
    const ring =
      /\.nav a:focus-visible,\s*\.nav \.btn--link:focus-visible\s*\{([^}]*)\}/.exec(
        withoutComments(stylesheet),
      )?.[1] ?? null;
    expect(has(ring, "outline-offset: calc(var(--ring-w) * -1)")).toBe(true);
  });
});

describe("the footer (D108, B7, T-07-12)", () => {
  it("default environment: sentence, then the links row with the security link only, then the theme form", async () => {
    const html = await get("/securite");
    const footer = footerOf(html);
    expect(footer.includes("n&#39;est pas affilié à Anthropic.")).toBe(true);
    expect(footerLinksOf(html)).toBe(
      '<div class="footer-links"><a href="/securite">Sécurité et confidentialité</a></div>',
    );
    expect(footer.includes("Mentions légales")).toBe(false);
    expect(/https?:\/\//.test(html)).toBe(false);
    const order = [
      footer.indexOf("<p>"),
      footer.indexOf('<div class="footer-links">'),
      footer.indexOf('<form method="post" action="/apparence"'),
    ];
    expect(order[0]).toBeGreaterThan(-1);
    expect(order[1]).toBeGreaterThan(order[0] as number);
    expect(order[2]).toBeGreaterThan(order[1] as number);
  });

  it("with the four publisher values filled: the legal notice link follows the security link and is the only absolute URL", async () => {
    const html = await getWithLegal("/securite");
    expect(footerLinksOf(html)).toBe(
      '<div class="footer-links"><a href="/securite">Sécurité et confidentialité</a><a href="https://hopbrief.com/mentions-legales">Mentions légales</a></div>',
    );
    expect(html.match(/https?:\/\/[^"'\s<>]+/g)).toEqual([
      "https://hopbrief.com/mentions-legales",
    ]);
  });

  it("with one publisher value missing: no legal notice link", async () => {
    const copy = {
      ...env,
      LEGAL_PUBLISHER: "Éditeur de test",
      LEGAL_ADDRESS: "1 rue de test, 75000 Paris",
      LEGAL_DIRECTOR: "Personne de test",
      LEGAL_CONTACT_EMAIL: "",
    } as unknown as Env;
    const response = await worker.fetch(
      new Request(`${BASE}/securite`, { headers: HTML }),
      copy,
      createExecutionContext(),
    );
    const html = await response.text();
    expect(html.includes("Mentions légales")).toBe(false);
    expect(/https?:\/\//.test(html)).toBe(false);
  });

  it("focus shell: no nav, the links row, no theme form", async () => {
    const html = await get("/connexion");
    expect(html.includes('<nav class="nav"')).toBe(false);
    expect(footerLinksOf(html)).toBe(
      '<div class="footer-links"><a href="/securite">Sécurité et confidentialité</a></div>',
    );
    expect(footerOf(html).includes('action="/apparence"')).toBe(false);
  });

  it("styles the footer: hairline, 24 and 32 px padding, a wrapping links row, 48 px targets", () => {
    const footer = ruleBody(stylesheet, ".site-footer");
    expect(has(footer, "border-top: 1px solid var(--color-rule)")).toBe(true);
    const wrap = ruleBody(stylesheet, ".site-footer .wrap");
    expect(has(wrap, "padding-block: var(--space-6) var(--space-8)")).toBe(
      true,
    );
    const links = ruleBody(stylesheet, ".footer-links");
    expect(has(links, "display: flex")).toBe(true);
    expect(has(links, "flex-wrap: wrap")).toBe(true);
    expect(has(links, "gap: var(--space-6)")).toBe(true);
    expect(
      has(
        ruleBody(stylesheet, ".site-footer a"),
        "min-height: var(--control-h)",
      ),
    ).toBe(true);
  });
});
