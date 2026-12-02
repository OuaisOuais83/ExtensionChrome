// Contract of the landing's first screen (plan 07-07, UI-SPEC P55 §§ 1 and 2, « Landing shell »; decisions
// D97, D103, D105, D106, B16): the quiet header, the display headline with its one accent button,
// the product shown in situation and its arrival motion. Markup is read from the apex answer,
// rules from /assets/relay.css; large HTML is compared as booleans, never as a diff.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { fr } from "../src/ui/page.tsx";

const APEX = "https://hopbrief.com";

// The text of a string once the JSX renderer has escaped it.
function escaped(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function landing(): Promise<string> {
  const response = await SELF.fetch(`${APEX}/`, {
    redirect: "manual",
    headers: { Accept: "text/html" },
  });
  expect(response.status).toBe(200);
  return response.text();
}

async function stylesheet(): Promise<string> {
  const response = await SELF.fetch(`${APEX}/assets/relay.css`);
  expect(response.status).toBe(200);
  return response.text();
}

// One entry per innermost rule, with the media query it sits in (nested queries joined).
type Rule = { media: string; selectors: string[]; body: string };

function balancedBody(
  text: string,
  open: number,
): { body: string; end: number } {
  let depth = 0;
  let close = open;
  for (; close < text.length; close++) {
    if (text[close] === "{") depth++;
    if (text[close] === "}") {
      depth--;
      if (depth === 0) break;
    }
  }
  return { body: text.slice(open + 1, close), end: close + 1 };
}

function parse(css: string): {
  rules: Rule[];
  at: { header: string; body: string }[];
} {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  const at: { header: string; body: string }[] = [];
  const walk = (text: string, media: string) => {
    let cursor = 0;
    while (cursor < text.length) {
      const open = text.indexOf("{", cursor);
      if (open === -1) break;
      const header = text.slice(cursor, open).trim();
      const { body, end } = balancedBody(text, open);
      if (header.startsWith("@media")) {
        walk(body, `${media} ${header.slice(6).trim()}`.trim());
      } else if (header.startsWith("@")) {
        at.push({ header, body });
      } else {
        rules.push({
          media,
          selectors: header.split(",").map((part) => part.trim()),
          body,
        });
      }
      cursor = end;
    }
  };
  walk(source, "");
  return { rules, at };
}

function declarations(body: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const part of body.split(";")) {
    const colon = part.indexOf(":");
    if (colon === -1) continue;
    found.set(
      part.slice(0, colon).trim().toLowerCase(),
      part
        .slice(colon + 1)
        .trim()
        .replace(/\s+/g, " "),
    );
  }
  return found;
}

// The last value of a property for an exact selector, in the media query given ("" = none).
function ruleValue(
  rules: Rule[],
  selector: string,
  property: string,
  media = "",
): string | undefined {
  let found: string | undefined;
  for (const rule of rules) {
    if (rule.media !== media || !rule.selectors.includes(selector)) continue;
    const value = declarations(rule.body).get(property);
    if (value !== undefined) found = value;
  }
  return found;
}

const FROM_40 = "(min-width: 40rem)";
const FROM_48 = "(min-width: 48rem)";
const FROM_64 = "(min-width: 64rem)";

describe("the landing header (UI-SPEC Landing shell, N9)", () => {
  it("holds the logo and wordmark, then the three links and the secondary pill, in order", async () => {
    const html = await landing();
    expect(
      /<header class="site-header site-header--landing"><div class="wrap wrap--wide"><a class="wordmark" href="\/">/.test(
        html,
      ),
    ).toBe(true);
    const nav =
      /<nav class="nav" aria-label="Navigation principale">([\s\S]*?)<\/nav>/.exec(
        html,
      )?.[1] ?? "";
    const links = [
      ...nav.matchAll(/<a href="([^"]*)"(?: class="([^"]*)")?>([^<]*)<\/a>/g),
    ].map((match) => [match[3], match[1], match[2] ?? ""]);
    const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
    expect(links).toEqual([
      ["Comment ça marche", "/#comment-ca-marche", ""],
      ["Sécurité", `${base}/securite`, ""],
      ["Se connecter", `${base}/connexion`, ""],
      ["Créer un compte", `${base}/connexion?next=/installer`, "nav-cta"],
    ]);
  });

  it("opens main#contenu.landing on the hero section named by its title", async () => {
    const html = await landing();
    expect(
      /<main id="contenu" class="landing"[^>]*><div class="wrap wrap--wide"><section class="hero" aria-labelledby="hero-titre">/.test(
        html,
      ),
    ).toBe(true);
    expect(html.includes('<a class="skip-link" href="#contenu">')).toBe(true);
  });
});

describe("the hero (D97, D106, UI-SPEC P55 § 1)", () => {
  it("reads title, lead, buttons and note with the UI-SPEC copy, in order", async () => {
    const html = await landing();
    const hero =
      /<section class="hero"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    const title = hero.indexOf('<h1 id="hero-titre" class="hero-title">');
    const lead = hero.indexOf('<p class="hero-lead">');
    const actions = hero.indexOf('<div class="hero-actions">');
    const note = hero.indexOf('<p class="hero-note">');
    expect(title).toBeGreaterThan(-1);
    expect(lead).toBeGreaterThan(title);
    expect(actions).toBeGreaterThan(lead);
    expect(note).toBeGreaterThan(actions);
    expect(
      hero.includes(fr("Envoyez un brief de votre Claude à celui de Paul.")),
    ).toBe(true);
    expect(
      hero.includes(
        escaped(
          fr(
            "Sans fichier .md copié-collé, sans mail, sans Drive : vous le demandez à votre Claude, et Paul le retrouve dans le sien après l'avoir accepté.",
          ),
        ),
      ),
    ).toBe(true);
    expect(
      hero.includes(
        fr(
          "Se branche sur Claude comme un connecteur : ni extension, ni terminal.",
        ),
      ),
    ).toBe(true);
    const buttons = [
      ...hero.matchAll(/<a class="(btn btn--[a-z]+)"[^>]*>([^<]*)<\/a>/g),
    ].map((match) => [match[1], match[2]]);
    expect(buttons).toEqual([
      ["btn btn--primary", "Créer un compte"],
      ["btn btn--secondary", "Voir comment ça marche"],
    ]);
  });

  it("has exactly one accent button and one h1 on the page (D106)", async () => {
    const html = await landing();
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it("sets the headline at the display size, tight, left aligned and balanced", async () => {
    const { rules } = parse(await stylesheet());
    const title = (property: string) =>
      ruleValue(rules, ".hero-title", property);
    expect(title("font-size")).toBe("var(--text-display)");
    expect(title("line-height")).toBe("var(--lh-hero)");
    expect(title("letter-spacing")).toBe("-0.035em");
    expect(title("max-width")).toBe("22ch");
    expect(title("text-wrap")).toBe("balance");
    expect(title("overflow-wrap")).toBe("anywhere");
    expect(title("min-width")).toBe("0");
  });

  it("sets the lead muted at the lead measure and the note small and faint", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".hero-lead", "max-width")).toBe(
      "var(--measure-lead)",
    );
    expect(ruleValue(rules, ".hero-lead", "color")).toBe("var(--color-muted)");
    expect(ruleValue(rules, ".hero-note", "font-size")).toBe("var(--text-sm)");
    expect(ruleValue(rules, ".hero-note", "color")).toBe("var(--color-faint)");
  });

  it("stacks the buttons below 40 rem and puts them in a row from 40 rem", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".hero-actions", "display")).toBe("flex");
    expect(ruleValue(rules, ".hero-actions", "flex-direction")).toBe("column");
    expect(ruleValue(rules, ".hero-actions", "flex-direction", FROM_40)).toBe(
      "row",
    );
    // The buttons are full width by default and auto width from 40 rem (the phase 2 rule).
    expect(ruleValue(rules, ".btn", "width")).toBe("100%");
    expect(ruleValue(rules, ".btn", "width", FROM_40)).toBe("auto");
  });

  it("pads the top by 64 px, then 96 px from 40 rem", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".hero", "padding-top")).toBe("var(--space-16)");
    expect(ruleValue(rules, ".hero", "padding-top", FROM_40)).toBe(
      "var(--space-24)",
    );
  });
});

describe("the landing shell rules (UI-SPEC Landing shell, Typography)", () => {
  it("caps the wide wrap at the site width with gutters of 16, 32 then 48 px", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".wrap--wide", "max-width")).toContain(
      "var(--w-site)",
    );
    expect(ruleValue(rules, ".wrap--wide", "max-width")).toContain(
      "var(--space-4)",
    );
    expect(ruleValue(rules, ".wrap--wide", "max-width", FROM_40)).toContain(
      "var(--space-8)",
    );
    expect(ruleValue(rules, ".wrap--wide", "max-width", FROM_64)).toContain(
      "var(--space-12)",
    );
    expect(
      ruleValue(rules, ".wrap--wide", "padding-inline-start", FROM_64),
    ).toContain("var(--space-12)");
  });

  it("keeps the logo and the pill below 48 rem and shows every link from 48 rem", async () => {
    const { rules } = parse(await stylesheet());
    const selector = ".site-header--landing .nav li:not(:last-child)";
    expect(ruleValue(rules, selector, "display")).toBe("none");
    expect(ruleValue(rules, selector, "display", FROM_48)).toBe("flex");
    expect(ruleValue(rules, ".site-header--landing .wrap", "flex-wrap")).toBe(
      "nowrap",
    );
  });

  it("sets the landing h2 at the Display size, tight, balanced, 24ch", async () => {
    const { rules } = parse(await stylesheet());
    const h2 = (property: string) => ruleValue(rules, ".landing h2", property);
    expect(h2("font-size")).toBe("var(--text-xl)");
    expect(h2("line-height")).toBe("var(--lh-display)");
    expect(h2("letter-spacing")).toBe("-0.02em");
    expect(h2("max-width")).toBe("24ch");
    expect(h2("text-wrap")).toBe("balance");
  });

  it("spaces the sections by 64, 96 then 128 px", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".section", "margin-block-start")).toBe(
      "var(--space-16)",
    );
    expect(ruleValue(rules, ".section", "margin-block-start", FROM_40)).toBe(
      "var(--space-24)",
    );
    expect(ruleValue(rules, ".section", "margin-block-start", FROM_64)).toBe(
      "var(--space-32)",
    );
  });

  it("keeps the page from scrolling sideways and nothing sticky or fixed", async () => {
    const css = await stylesheet();
    const { rules } = parse(css);
    expect(ruleValue(rules, "html", "overflow-x")).toBe("clip");
    expect(ruleValue(rules, "body", "overflow-x")).toBe("clip");
    expect(css).not.toMatch(/position:\s*(?:sticky|fixed)/);
  });

  it("never uses the 20 px heading size on a rule of the landing", async () => {
    const { rules } = parse(await stylesheet());
    const LANDING = [
      "site-header--landing",
      "wrap--wide",
      "landing",
      "section",
      "section-head",
      "hero",
      "demo",
      "chat",
    ];
    const offenders = rules
      .filter((rule) =>
        rule.selectors.some((selector) =>
          LANDING.some((name) =>
            new RegExp(`\\.${name}(?![\\w-])`).test(selector),
          ),
        ),
      )
      .filter((rule) => rule.body.includes("var(--text-lg)"))
      .map((rule) => rule.selectors.join(", "));
    expect(offenders).toEqual([]);
  });
});

// The stage of the mock: from its opening tag to the figcaption that follows it.
function stageOf(html: string): string {
  const start = html.indexOf('<div class="demo-stage"');
  const end = html.indexOf("<figcaption", start);
  return start === -1 || end === -1 ? "" : html.slice(start, end);
}

describe("the product in situation (D103, UI-SPEC P55 § 2)", () => {
  it("renders section > figure.demo after the hero, the stage hidden and inert", async () => {
    const html = await landing();
    const hero = html.indexOf('<section class="hero"');
    const demo = html.indexOf(
      '<section class="section" aria-labelledby="demo-legende"><figure class="demo">',
    );
    expect(hero).toBeGreaterThan(-1);
    expect(demo).toBeGreaterThan(html.indexOf("</section>", hero));
    expect(
      /<div class="demo-stage" aria-hidden="true" inert(?:="")?>/.test(html),
    ).toBe(true);
    expect(stageOf(html).match(/<div class="demo-panel">/g)).toHaveLength(2);
  });

  it("describes the whole scene in the figcaption, once visible and once for screen readers", async () => {
    const html = await landing();
    const caption =
      /<figcaption>([\s\S]*?)<\/figcaption>/.exec(html)?.[1] ?? "";
    expect(
      caption.includes(
        '<span id="demo-legende">Un brief envoyé par Léa, reçu puis accepté par Paul.</span>',
      ),
    ).toBe(true);
    expect(
      caption.includes(
        `<span class="sr-only">${escaped(
          fr(
            "Illustration. Léa demande à son Claude d'envoyer un brief à Paul. Paul voit l'adresse vérifiée de Léa et la taille du message, l'accepte, puis demande à son Claude de le lire. HopBrief le remet à ce Claude étiqueté comme contenu non vérifié.",
          ),
        )}</span>`,
      ),
    ).toBe(true);
  });

  it("shows Léa's generic chat: her request, the tool line with the brand mark, the answer", async () => {
    const stage = stageOf(await landing());
    const lea = stage.slice(0, stage.indexOf('<div class="demo-panel">', 10));
    expect(
      lea.includes(
        '<p class="demo-caption">Chez Léa, dans sa conversation avec Claude</p>',
      ),
    ).toBe(true);
    const order = [
      '<div class="chat-msg chat-msg--user">Envoie le brief de la refonte du site à Paul.</div>',
      '<div class="chat-tool">',
      escaped(fr("HopBrief : brief envoyé à paul@atelier-sud.example")),
      `<div class="chat-msg">${escaped(
        "C'est fait. Paul verra le brief dans ses messages HopBrief et décidera de l'accepter.",
      )}</div>`,
    ].map((part) => lea.indexOf(part));
    expect(order.every((at) => at > -1)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(
      /<div class="chat-tool"><svg class="brand-mark" viewBox="0 0 32 32" width="16" height="16"/.test(
        lea,
      ),
    ).toBe(true);
  });

  it("shows Paul's decision card, his request and the real Untrusted box, as three steps", async () => {
    const stage = stageOf(await landing());
    const paul = stage.slice(stage.lastIndexOf('<div class="demo-panel">'));
    expect(
      paul.includes(
        '<p class="demo-caption">Chez Paul, sur HopBrief puis dans son Claude</p>',
      ),
    ).toBe(true);
    const steps = paul.split('<div class="demo-step">').slice(1);
    expect(steps).toHaveLength(3);
    const [card, ask, untrusted] = steps as [string, string, string];
    expect(card.startsWith('<section class="card">')).toBe(true);
    expect(
      card.includes("<p><strong>Vous avez reçu un message</strong></p>"),
    ).toBe(true);
    expect(card.includes("<dt>De</dt>")).toBe(true);
    expect(card.includes("lea@studio-nord.example")).toBe(true);
    expect(card.includes('<span class="tag tag--ok"><svg class="icon"')).toBe(
      true,
    );
    expect(card.includes("Adresse vérifiée</span>")).toBe(true);
    expect(card.includes("<dt>Taille</dt>")).toBe(true);
    expect(card.includes("<dd>1 240 caractères</dd>")).toBe(true);
    expect(
      card.includes(escaped("Le texte s'affiche après votre accord.")),
    ).toBe(true);
    expect(
      card.includes(
        '<span class="btn btn--secondary">Accepter ce message</span>',
      ),
    ).toBe(true);
    expect(
      card.includes(
        '<span class="btn btn--secondary">Refuser ce message</span>',
      ),
    ).toBe(true);
    expect(ask.includes("chat-msg chat-msg--user")).toBe(true);
    expect(ask.includes("Lis mes messages HopBrief.")).toBe(true);
    expect(untrusted.startsWith('<div class="untrusted">')).toBe(true);
    expect(untrusted.includes("contenu non vérifié</p>")).toBe(true);
    expect(untrusted.includes('<span class="untrusted-who"')).toBe(true);
    expect(untrusted.includes(">Léa</span>")).toBe(true);
    expect(
      untrusted.includes('<p class="untrusted-heading">Objectif</p>'),
    ).toBe(true);
    expect(untrusted.includes('<div class="untrusted-parts">')).toBe(true);
    expect(untrusted.includes('<div class="untrusted-part">')).toBe(true);
    expect(
      untrusted.includes(
        escaped(
          "Refondre la page d'accueil avant le 15 janvier, en gardant les textes actuels.",
        ),
      ),
    ).toBe(true);
  });

  it("holds nothing to focus, read as a heading or load inside the stage (T-07-18, T-07-19)", async () => {
    const stage = stageOf(await landing());
    expect(stage.length).toBeGreaterThan(500);
    const tags = new Set(
      [...stage.matchAll(/<([a-z][a-z0-9]*)[\s>/]/g)].map((match) => match[1]),
    );
    for (const forbidden of [
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "a",
      "button",
      "input",
      "textarea",
      "select",
      "form",
      "img",
      "script",
      "iframe",
    ]) {
      expect(tags.has(forbidden), forbidden).toBe(false);
    }
    expect(/\sid=/.test(stage)).toBe(false);
    expect(/\stabindex=/.test(stage)).toBe(false);
    const svgClasses = [...stage.matchAll(/<svg class="([^"]*)"/g)].map(
      (match) => match[1],
    );
    expect(svgClasses.length).toBeGreaterThan(0);
    for (const name of svgClasses) {
      expect(["brand-mark", "icon"]).toContain(name);
    }
  });

  it("keeps the single accent button and shows only the reserved .example addresses (T-07-17)", async () => {
    const html = await landing();
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    const addresses = html.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
    expect(addresses.length).toBeGreaterThanOrEqual(3);
    for (const address of addresses) {
      expect(address, address).toMatch(/\.example$/);
    }
  });
});

describe("the frame, the chat and the arrival motion (D103, D105)", () => {
  it("frames the figure on the surface with a hairline, 12 px corners and the raised shadow", async () => {
    const { rules } = parse(await stylesheet());
    const demo = (property: string, media = "") =>
      ruleValue(rules, ".demo", property, media);
    expect(demo("background")).toBe("var(--color-surface)");
    expect(demo("border")).toBe("1px solid var(--color-rule)");
    expect(demo("border-radius")).toBe("var(--radius-lg)");
    expect(demo("box-shadow")).toBe("var(--shadow-raised)");
    expect(demo("padding")).toBe("var(--space-4)");
    expect(demo("padding", FROM_40)).toBe("var(--space-6)");
    expect(demo("padding", FROM_64)).toBe("var(--space-8)");
  });

  it("stacks the panels, then puts them in 5fr and 7fr from 64 rem", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".demo-stage", "display")).toBe("grid");
    expect(ruleValue(rules, ".demo-stage", "grid-template-columns")).toBe(
      "minmax(0, 1fr)",
    );
    expect(
      ruleValue(rules, ".demo-stage", "grid-template-columns", FROM_64),
    ).toBe("minmax(0, 5fr) minmax(0, 7fr)");
    expect(ruleValue(rules, ".demo-stage", "gap", FROM_64)).toBe(
      "var(--space-6)",
    );
  });

  it("styles the captions, the chat and its three shapes with tokens", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".demo-caption", "font-size")).toBe(
      "var(--text-sm)",
    );
    expect(ruleValue(rules, ".demo-caption", "color")).toBe(
      "var(--color-muted)",
    );
    expect(ruleValue(rules, ".chat", "display")).toBe("flex");
    expect(ruleValue(rules, ".chat", "flex-direction")).toBe("column");
    expect(ruleValue(rules, ".chat", "gap")).toBe("var(--space-2)");
    expect(ruleValue(rules, ".chat-msg", "font-size")).toBe("var(--text-sm)");
    expect(ruleValue(rules, ".chat-msg", "color")).toBe("var(--color-ink)");
    const user = (property: string) =>
      ruleValue(rules, ".chat-msg--user", property);
    expect(user("background")).toBe("var(--color-raised)");
    expect(user("border-radius")).toBe("var(--radius-lg)");
    expect(user("align-self")).toBe("flex-end");
    expect(user("max-width")).toBe("85%");
    expect(user("padding")).toBe("var(--space-3) var(--space-4)");
    const tool = (property: string) => ruleValue(rules, ".chat-tool", property);
    expect(tool("border")).toBe("1px solid var(--color-rule)");
    expect(tool("border-radius")).toBe("var(--radius-pill)");
    expect(tool("font-size")).toBe("var(--text-sm)");
    expect(tool("color")).toBe("var(--color-muted)");
    expect(ruleValue(rules, ".chat-tool .brand-mark", "width")).toBe("1rem");
    expect(ruleValue(rules, ".demo figcaption", "font-size")).toBe(
      "var(--text-sm)",
    );
    expect(ruleValue(rules, ".demo figcaption", "color")).toBe(
      "var(--color-muted)",
    );
  });

  it("makes the three steps fade and rise once, at 300, 700 and 1100 ms", async () => {
    const { rules, at } = parse(await stylesheet());
    const frames =
      at.find((entry) => entry.header === "@keyframes arrive")?.body ?? "";
    const from = /from\s*\{([^}]*)\}/.exec(frames)?.[1] ?? "";
    expect(declarations(from).get("opacity")).toBe("0");
    expect(declarations(from).get("transform")).toBe(
      "translateY(var(--space-2))",
    );
    expect(ruleValue(rules, ".demo-step", "animation")).toBe(
      "arrive var(--dur-arrive) var(--ease-out) both",
    );
    expect(
      ruleValue(rules, ".demo-step:nth-of-type(1)", "animation-delay"),
    ).toBe("300ms");
    expect(
      ruleValue(rules, ".demo-step:nth-of-type(2)", "animation-delay"),
    ).toBe("700ms");
    expect(
      ruleValue(rules, ".demo-step:nth-of-type(3)", "animation-delay"),
    ).toBe("1100ms");
  });

  it("removes every motion under prefers-reduced-motion: reduce", async () => {
    const { rules } = parse(await stylesheet());
    expect(
      ruleValue(
        rules,
        ".demo-step",
        "animation",
        "(prefers-reduced-motion: reduce)",
      ),
    ).toBe("none");
  });

  it("never lets a rule of the landing, the mock or the chat target an .untrusted* class (B16)", async () => {
    const { rules } = parse(await stylesheet());
    const offenders = rules
      .flatMap((rule) => rule.selectors)
      .filter(
        (selector) =>
          /\.(?:demo|chat|landing|hero|section)(?![\w-])/.test(selector) &&
          /\.untrusted/.test(selector),
      );
    expect(offenders).toEqual([]);
  });
});
