// Contract of the landing's first screen (plan 07-07, UI-SPEC P55 §§ 1 and 2, « Landing shell »; decisions
// D97, D103, D105, D106, B16): the quiet header, the display headline with its one accent button,
// the product shown in situation and its arrival motion. Markup is read from the apex answer,
// rules from /assets/relay.css; large HTML is compared as booleans, never as a diff.

import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import { Hono } from "hono";
import { jsx } from "hono/jsx";
import { describe, expect, it } from "vitest";
import { fmtDuration, TAINT_TTL_MS } from "../src/core/policy/egress.ts";
import { MESSAGE_TTL_MS } from "../src/core/send-message.ts";
import { FREE_PLAN_SENTENCE } from "../src/pages/installer.tsx";
import {
  FREE_PLAN_CONFIRMED,
  LandingPage,
  landingGet,
} from "../src/site/landing.tsx";
import { FIG_PATHS } from "../src/ui/figures.tsx";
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
    const lea = stage.slice(0, stage.lastIndexOf('<div class="demo-panel">'));
    expect(
      lea.includes(
        '<p class="demo-caption">Chez Léa, dans sa conversation avec Claude</p>',
      ),
    ).toBe(true);
    const order = [
      '<div class="chat-msg chat-msg--user">Envoie le brief de la refonte du site à Paul.</div>',
      '<div class="chat-tool">',
      // The address never breaks at its hyphen (review nice-to-have, 2026-12-02).
      `${escaped(fr("HopBrief : brief envoyé à "))}<span class="nobr">paul@atelier-sud.example</span>`,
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
    expect(addresses.length).toBeGreaterThanOrEqual(2);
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

  // Review pass 2, fix 3 (2026-12-02): at 1440 Léa's panel left about 390 px empty under « C'est
  // fait… ». Her short thread takes the narrower column and the middle of the stage's height; her
  // caption stays at the top. Stacked (under 64 rem) nothing changes.
  it("stacks the panels, then puts them in 4fr and 8fr from 64 rem, Léa's thread centred", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".demo-stage", "display")).toBe("grid");
    expect(ruleValue(rules, ".demo-stage", "grid-template-columns")).toBe(
      "minmax(0, 1fr)",
    );
    expect(
      ruleValue(rules, ".demo-stage", "grid-template-columns", FROM_64),
    ).toBe("minmax(0, 4fr) minmax(0, 8fr)");
    expect(
      ruleValue(
        rules,
        ".demo-panel:first-child",
        "grid-template-rows",
        FROM_64,
      ),
    ).toBe("auto 1fr");
    expect(
      ruleValue(rules, ".demo-panel:first-child .chat", "align-self", FROM_64),
    ).toBe("center");
    expect(
      ruleValue(rules, ".demo-panel:first-child .chat", "align-self"),
    ).toBeUndefined();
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

// The sections of the page, in DOM order (sections are never nested on the landing).
function sectionsOf(html: string): string[] {
  return [...html.matchAll(/<section [^>]*>[\s\S]*?<\/section>/g)].map(
    (match) => match[0],
  );
}

const PRODUCT = env.PRODUCT_NAME;

const PILLARS: { title: string; body: string; figure: string }[] = [
  {
    title: "Simple",
    body: "Dites « envoie ce brief à Paul » à votre Claude. Pas de fichier à exporter, pas de lien à copier.",
    figure: FIG_PATHS.simple.line,
  },
  {
    title: "Fiable",
    body: "Paul reçoit exactement le texte envoyé, avec une empreinte pour le vérifier. Vous voyez s'il est livré, accepté, puis transmis à son Claude.",
    figure: FIG_PATHS.fiable.line,
  },
  {
    title: "Sûr",
    body: `Paul voit qui l'envoie avant de l'ouvrir. ${PRODUCT} remet le brief à son Claude étiqueté « contenu non vérifié », et retient tout envoi demandé depuis son compte après cette lecture jusqu'à sa confirmation.`,
    figure: FIG_PATHS.sur.line,
  },
];

describe("the three pillars (D104, UI-SPEC P55 § 3)", () => {
  it("follows the demo with the section heading and three figure-led articles in order", async () => {
    const html = await landing();
    const sections = sectionsOf(html);
    expect(sections[1]?.includes('aria-labelledby="demo-legende"')).toBe(true);
    const pillars = sections[2] ?? "";
    expect(
      /^<section class="section pillars" aria-labelledby="piliers-titre">/.test(
        pillars,
      ),
    ).toBe(true);
    expect(
      pillars.includes(
        `<div class="section-head"><h2 id="piliers-titre">${fr("Simple à envoyer, fiable à l&#39;arrivée, sûr à ouvrir")}</h2></div>`,
      ),
    ).toBe(true);
    const articles = [
      ...pillars.matchAll(/<article class="pillar">[\s\S]*?<\/article>/g),
    ].map((match) => match[0]);
    expect(articles).toHaveLength(3);
    PILLARS.forEach((pillar, index) => {
      const article = articles[index] ?? "";
      const svg = article.indexOf('<svg class="fig"');
      const title = article.indexOf("<h3>");
      const body = article.indexOf("<p>");
      expect(svg).toBeGreaterThan(-1);
      expect(title).toBeGreaterThan(svg);
      expect(body).toBeGreaterThan(title);
      expect(article.includes(`<h3>${pillar.title}</h3>`)).toBe(true);
      expect(article.includes(`<p>${escaped(fr(pillar.body))}</p>`)).toBe(true);
      expect(article.includes(pillar.figure)).toBe(true);
    });
  });

  it("draws a different figure in each pillar", async () => {
    const html = await landing();
    const pillars = sectionsOf(html)[2] ?? "";
    const distinct = new Set(
      PILLARS.map((pillar) => pillars.includes(pillar.figure)),
    );
    expect([...distinct]).toEqual([true]);
    expect(new Set(PILLARS.map((pillar) => pillar.figure)).size).toBe(3);
  });

  it("lays the pillars out in one column, two from 40 rem and three from 64 rem, without cards", async () => {
    const { rules } = parse(await stylesheet());
    const group = ".pillars .section-head + div";
    expect(ruleValue(rules, group, "display")).toBe("grid");
    expect(ruleValue(rules, group, "grid-template-columns")).toBe(
      "minmax(0, 1fr)",
    );
    expect(ruleValue(rules, group, "gap")).toBe("var(--space-16)");
    expect(ruleValue(rules, group, "grid-template-columns", FROM_40)).toBe(
      "repeat(2, minmax(0, 1fr))",
    );
    expect(ruleValue(rules, group, "grid-template-columns", FROM_64)).toBe(
      "repeat(3, minmax(0, 1fr))",
    );
    expect(
      ruleValue(rules, ".pillar + .pillar", "border-inline-start", FROM_64),
    ).toBe("1px solid var(--color-rule)");
    expect(
      ruleValue(rules, ".pillar + .pillar", "padding-inline", FROM_64),
    ).toBe("var(--space-8)");
    // D104: no box and no fill around a pillar.
    for (const property of [
      "background",
      "border",
      "box-shadow",
      "border-radius",
    ]) {
      expect(ruleValue(rules, ".pillar", property)).toBeUndefined();
    }
  });

  // Review nice-to-have (2026-12-02): stacked on a phone the three figures took about 1000 px; they
  // stay at 10 rem there and grow back to the 15 rem of .fig from 40 rem.
  it("keeps the figures at 10 rem on a phone, 15 rem from 40 rem", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".pillar .fig", "max-width")).toBe("10rem");
    expect(ruleValue(rules, ".pillar .fig", "max-width", FROM_40)).toBe(
      "15rem",
    );
  });

  it("puts 24 px between the figure and the title and mutes the paragraph", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".pillar", "display")).toBe("grid");
    expect(ruleValue(rules, ".pillar", "gap")).toBe("var(--space-3)");
    expect(ruleValue(rules, ".pillar .fig", "margin-block-end")).toBe(
      "var(--space-3)",
    );
    expect(ruleValue(rules, ".pillar p", "color")).toBe("var(--color-muted)");
  });
});

const STEPS: { title: string; body: string }[] = [
  {
    title: "Créez votre compte et reliez votre Claude",
    body: "Un compte sans mot de passe, puis le connecteur à ajouter dans Claude. Le guide d'installation montre chaque étape.",
  },
  {
    title: "Ajoutez vos contacts",
    body: "Vous envoyez un lien d'invitation, la personne l'accepte, vous confirmez. Seuls les contacts confirmés des deux côtés échangent des briefs.",
  },
  {
    title: "Demandez à votre Claude d'envoyer",
    body: "« Envoie ce brief à Paul. » Paul voit le message arriver, l'accepte, puis demande à son Claude de le lire.",
  },
];

describe("how it works (UI-SPEC P55 § 4)", () => {
  it("carries the anchor the hero links to, with three steps titled by their verb", async () => {
    const html = await landing();
    const how = sectionsOf(html)[3] ?? "";
    expect(
      /^<section class="section" id="comment-ca-marche" aria-labelledby="comment-titre">/.test(
        how,
      ),
    ).toBe(true);
    expect(how.includes('<h2 id="comment-titre">Comment ça marche</h2>')).toBe(
      true,
    );
    const items = [...how.matchAll(/<li class="how-step">[\s\S]*?<\/li>/g)].map(
      (match) => match[0],
    );
    expect(items).toHaveLength(3);
    expect(how.includes('<ol class="how-steps">')).toBe(true);
    STEPS.forEach((step, index) => {
      const item = items[index] ?? "";
      expect(
        item.startsWith(
          `<li class="how-step"><span class="how-num">${index + 1}</span>`,
        ),
      ).toBe(true);
      expect(item.includes(`<h3>${escaped(fr(step.title))}</h3>`)).toBe(true);
      expect(item.includes(`<p>${escaped(fr(step.body))}</p>`)).toBe(true);
    });
  });

  it("then links to the install guide of the application", async () => {
    const html = await landing();
    const how = sectionsOf(html)[3] ?? "";
    const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
    expect(
      how.includes(
        `<p><a href="${base}/installer">Lire le guide d&#39;installation</a></p>`,
      ),
    ).toBe(true);
  });

  it("lists the steps without markers, stacked then in three columns from 64 rem", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".how-steps", "list-style")).toBe("none");
    expect(ruleValue(rules, ".how-steps", "grid-template-columns")).toBe(
      "minmax(0, 1fr)",
    );
    expect(
      ruleValue(rules, ".how-steps", "grid-template-columns", FROM_64),
    ).toBe("repeat(3, minmax(0, 1fr))");
  });

  // Review pass 2 nice-to-have (2026-12-02): pass 1 reserved two lines for every title from 64 rem,
  // so a one-line title left a blank line before its text. Now the number spans the title and the
  // text rows at the top, each title is balanced and its first line centred on the number, and the
  // text follows the end of its own title at the same 8 px gap in every column and at every width.
  it("puts the text right after its title, the number spanning both rows, titles balanced", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".how-num", "grid-row")).toBe("1 / span 2");
    expect(ruleValue(rules, ".how-num", "align-self")).toBe("start");
    expect(ruleValue(rules, ".how-step h3", "text-wrap")).toBe("balance");
    expect(ruleValue(rules, ".how-step h3", "align-self")).toBe("start");
    expect(ruleValue(rules, ".how-step h3", "padding-block-start")).toBe(
      "calc((2rem - 1lh) / 2)",
    );
    expect(ruleValue(rules, ".how-step", "row-gap")).toBe("var(--space-2)");
    expect(
      ruleValue(rules, ".how-step h3", "min-height", FROM_64),
    ).toBeUndefined();
  });

  it("draws the number in a 2 rem circle with a hairline, tabular", async () => {
    const { rules } = parse(await stylesheet());
    const num = (property: string) => ruleValue(rules, ".how-num", property);
    expect(num("width")).toBe("2rem");
    expect(num("height")).toBe("2rem");
    expect(num("border")).toBe("1px solid var(--color-rule)");
    expect(num("border-radius")).toBe("50%");
    expect(num("font-variant-numeric")).toBe("tabular-nums");
  });
});

const TRUST_FIXED = [
  "Seuls les contacts confirmés des deux côtés peuvent vous écrire.",
  "Avant d'accepter, vous voyez l'adresse vérifiée de l'expéditeur et la taille du message, jamais le texte.",
  `${PRODUCT} remet chaque brief à votre Claude encadré et étiqueté comme contenu non vérifié, séparé de vos propres demandes.`,
];

describe("what protects the recipient (D110, UI-SPEC P55 § 5)", () => {
  it("names the section and leads with the product name from the environment", async () => {
    const html = await landing();
    const trust = sectionsOf(html)[4] ?? "";
    expect(
      /^<section class="section trust" id="securite" aria-labelledby="securite-titre">/.test(
        trust,
      ),
    ).toBe(true);
    expect(
      trust.includes(
        `<div class="section-head"><h2 id="securite-titre">Ce qui protège le Claude de Paul</h2><p>${escaped(fr(`Un brief vient de quelqu'un d'autre. ${PRODUCT} le traite comme tel, de l'envoi à la lecture.`))}</p></div>`,
      ),
    ).toBe(true);
  });

  it("lists five protections, each opened by the check icon, built from the real constants", async () => {
    const html = await landing();
    const trust = sectionsOf(html)[4] ?? "";
    const list =
      /<ul class="trust-list">([\s\S]*?)<\/ul>/.exec(trust)?.[1] ?? "";
    const items = [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(
      (match) => match[1] ?? "",
    );
    expect(items).toHaveLength(5);
    for (const item of items) {
      expect(item.startsWith('<svg class="icon"')).toBe(true);
    }
    const texts = items.map((item) => item.replace(/<[^>]*>/g, ""));
    expect(texts.slice(0, 3)).toEqual(
      TRUST_FIXED.map((text) => escaped(fr(text))),
    );
    // The fourth is computed from the imported constant, never typed as « 2 heures ».
    expect(texts[3]).toBe(
      escaped(
        fr(
          `Pendant ${fmtDuration(TAINT_TTL_MS)} après la lecture d'un brief, ${PRODUCT} retient tout envoi demandé depuis votre compte jusqu'à votre confirmation sur une page de ${PRODUCT}.`,
        ),
      ),
    );
    // The fifth is the confidentiality statement of the service, word for word.
    expect(texts[4]).toBe(escaped(CONFIDENTIALITY_STATEMENT_FR));
  });

  it("then links to the security page of the application", async () => {
    const html = await landing();
    const trust = sectionsOf(html)[4] ?? "";
    const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
    expect(
      trust.includes(
        `<p><a href="${base}/securite">Tout lire sur la page Sécurité</a></p>`,
      ),
    ).toBe(true);
  });

  it("makes each item a row with the icon in the ok colour, and splits head and list from 64 rem", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".trust-list", "list-style")).toBe("none");
    expect(ruleValue(rules, ".trust-list li", "display")).toBe("flex");
    expect(ruleValue(rules, ".trust-list li", "gap")).toBe("var(--space-3)");
    expect(ruleValue(rules, ".trust-list .icon", "color")).toBe(
      "var(--color-ok)",
    );
    expect(ruleValue(rules, ".trust", "grid-template-columns", FROM_64)).toBe(
      "minmax(0, 5fr) minmax(0, 7fr)",
    );
  });
});

// --- Task 2 (plan 07-08): the questions, the closing call, the footer and the honesty rules. ---

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

function decode(text: string): string {
  return text
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

// The text of a fragment, tags removed with nothing put in their place.
function plain(fragment: string): string {
  return decode(fragment.replace(/<[^>]*>/g, ""));
}

// What a person reads on the page: no script, no style, tags replaced by a space.
function visibleText(html: string): string {
  return decode(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
      .replace(/<[^>]*>/g, " "),
  );
}

type Variant = { invitationsOpen: boolean; freePlanConfirmed: boolean };
const VARIANTS: Variant[] = [
  { invitationsOpen: true, freePlanConfirmed: true },
  { invitationsOpen: true, freePlanConfirmed: false },
  { invitationsOpen: false, freePlanConfirmed: true },
  { invitationsOpen: false, freePlanConfirmed: false },
];

async function render(variant: Partial<Variant> = {}): Promise<string> {
  const node = jsx(LandingPage, {
    productName: PRODUCT,
    publicBaseUrl: BASE,
    invitationsOpen: variant.invitationsOpen ?? false,
    ...(variant.freePlanConfirmed === undefined
      ? {}
      : { freePlanConfirmed: variant.freePlanConfirmed }),
  });
  return String(await node.toString());
}

function faqOf(html: string): {
  question: string;
  answer: string;
  answerHtml: string;
  closed: boolean;
  summary: string;
}[] {
  const faq =
    sectionsOf(html).find((section) =>
      /^<section class="section faq"/.test(section),
    ) ?? "";
  return [...faq.matchAll(/<details([^>]*)>([\s\S]*?)<\/details>/g)].map(
    (match) => {
      const inner = match[2] ?? "";
      const body = /<div class="details-body">([\s\S]*?)<\/div>$/.exec(inner);
      return {
        question: plain(/<h3>([\s\S]*?)<\/h3>/.exec(inner)?.[1] ?? ""),
        answer: plain(body?.[1] ?? ""),
        answerHtml: body?.[1] ?? "",
        closed: !/\bopen\b/.test(match[1] ?? ""),
        summary: /<summary>([\s\S]*?)<\/summary>/.exec(inner)?.[1] ?? "",
      };
    },
  );
}

const DAYS = MESSAGE_TTL_MS / (24 * 3600 * 1000);

// The answer of the item added by plan 11-07 (UI-SPEC D179): plain text of the paragraph, the link
// text last.
const OTHER_ASSISTANTS_QUESTION =
  "Mon contact utilise ChatGPT ou Le Chat : ça marche ?";
const OTHER_ASSISTANTS_ANSWER = `Oui, avec ChatGPT Business, Enterprise ou Edu sur le web, et avec Le Chat de Mistral. Les protections sont les mêmes, car elles sont sur le serveur de ${PRODUCT}. Copilot et Gemini ne sont pas encore pris en charge. Voir les guides`;

function faqExpected(variant: Variant): [string, string][] {
  return [
    [
      "Quel abonnement Claude faut-il ?",
      variant.freePlanConfirmed
        ? `${PRODUCT} s'ajoute à Claude comme connecteur personnalisé. ${FREE_PLAN_SENTENCE} Le guide d'installation indique comment l'ajouter selon votre situation.`
        : `${PRODUCT} s'ajoute à Claude comme connecteur personnalisé. Le guide d'installation indique comment l'ajouter selon votre situation.`,
    ],
    [OTHER_ASSISTANTS_QUESTION, OTHER_ASSISTANTS_ANSWER],
    [
      "La personne doit-elle avoir un compte ?",
      variant.invitationsOpen
        ? "Non. Si elle n'a pas de compte, vous recevez un lien à lui transmettre. Elle prouve son adresse, accepte, et lit le brief dans son Claude ou sur le web."
        : "Oui, pour l'instant : vous échangez avec vos contacts confirmés. L'envoi à une personne sans compte, par lien d'invitation, ouvrira plus tard.",
    ],
    [
      `${PRODUCT} peut-il lire mes conversations ?`,
      `Non. ${PRODUCT} ne reçoit que ce que vous demandez à votre Claude d'envoyer, et ce que vos contacts vous envoient. Il n'a pas accès à vos autres conversations.`,
    ],
    [
      "Et si un brief contient des instructions piégées ?",
      `${PRODUCT} remet le brief au Claude du destinataire étiqueté comme contenu non vérifié, et retient tout envoi demandé depuis son compte après cette lecture jusqu'à sa confirmation. Aucune protection n'est parfaite : la page Sécurité détaille ce qui est couvert et ce qui ne l'est pas.`,
    ],
    [
      "Combien de temps un brief reste-t-il disponible ?",
      `${DAYS} jours après l'envoi, puis il expire. Tant que le destinataire ne l'a pas transmis à son Claude, vous pouvez aussi le rappeler.`,
    ],
    [
      "Combien ça coûte ?",
      "Pendant la phase de test, l'envoi n'est pas facturé.",
    ],
    [
      `${PRODUCT} est-il un produit d'Anthropic ?`,
      `Non. ${PRODUCT} fonctionne avec Claude, mais n'est pas affilié à Anthropic.`,
    ],
  ];
}

describe("the questions (D110, UI-SPEC P55 § 6)", () => {
  it("is the fifth section, with eight closed disclosures named by h3 questions and a chevron", async () => {
    const html = await render();
    const faq = sectionsOf(html)[5] ?? "";
    expect(
      /^<section class="section faq" id="questions" aria-labelledby="questions-titre">/.test(
        faq,
      ),
    ).toBe(true);
    expect(
      faq.includes(
        '<div class="section-head"><h2 id="questions-titre">Questions fréquentes</h2></div>',
      ),
    ).toBe(true);
    const items = faqOf(html);
    expect(items).toHaveLength(8);
    for (const item of items) {
      expect(item.closed).toBe(true);
      // Plain text, or text whose hyphenated inversions sit in a no-wrap span (review fix 8).
      expect(
        /^<h3>(?:[^<]+|<span class="nobr">[^<]+<\/span>)+<\/h3><svg class="icon"/.test(
          item.summary,
        ),
      ).toBe(true);
    }
  });

  it("asks and answers every question with the UI-SPEC copy, in four variants", async () => {
    for (const variant of VARIANTS) {
      const items = faqOf(await render(variant));
      const expected = faqExpected(variant);
      expect(items.map((item) => item.question)).toEqual(
        expected.map(([question]) => fr(question)),
      );
      expect(items.map((item) => item.answer)).toEqual(
        expected.map(([, answer]) => fr(answer)),
      );
    }
  });

  it("links « guide d'installation » of the first answer to the install guide", async () => {
    const [first] = faqOf(await render());
    expect(
      first?.answerHtml.includes(
        `Le <a href="${BASE}/installer">guide d&#39;installation</a> indique`,
      ),
    ).toBe(true);
  });

  it("shows the Free-plan sentence only when FREE_PLAN_CONFIRMED is true, once, after the first sentence (B10)", async () => {
    expect(FREE_PLAN_CONFIRMED).toBe(false);
    const absent = await render();
    expect(absent.includes(escaped(FREE_PLAN_SENTENCE))).toBe(false);
    expect(visibleText(absent)).not.toContain("plan gratuit");
    expect(absent.includes("[À CONFIRMER")).toBe(false);
    const shown = await render({ freePlanConfirmed: true });
    expect(shown.split(escaped(FREE_PLAN_SENTENCE))).toHaveLength(2);
    const first = faqOf(shown)[0]?.answer ?? "";
    expect(first.indexOf(FREE_PLAN_SENTENCE)).toBe(
      fr(`${PRODUCT} s'ajoute à Claude comme connecteur personnalisé. `).length,
    );
    expect(shown.includes("[À CONFIRMER")).toBe(false);
  });

  it("adds the question about ChatGPT and Le Chat right after the subscription one, with its link built from the configured app base (D179)", async () => {
    const items = faqOf(await render());
    expect(items[0]?.question).toBe(fr("Quel abonnement Claude faut-il ?"));
    expect(items[1]?.question).toBe(fr(OTHER_ASSISTANTS_QUESTION));
    expect(items[1]?.answer).toBe(fr(OTHER_ASSISTANTS_ANSWER));
    expect(
      items[1]?.answerHtml.includes(
        `<a href="${BASE}/assistants">Voir les guides</a>`,
      ),
    ).toBe(true);
    expect(items[1]?.answerHtml.split("<a ")).toHaveLength(2);
    // Built from the configured base, never hard-coded.
    const other = await jsx(LandingPage, {
      productName: PRODUCT,
      publicBaseUrl: "https://app.example.test",
      invitationsOpen: false,
    }).toString();
    expect(
      faqOf(String(other))[1]?.answerHtml.includes(
        '<a href="https://app.example.test/assistants">Voir les guides</a>',
      ),
    ).toBe(true);
  });

  it("lets the real route follow the invitations flag of the environment", async () => {
    const app = new Hono<{ Bindings: Env }>().get("/", landingGet);
    const closed = await app.request(
      "/",
      { headers: { Accept: "text/html" } },
      { ...env, INVITATIONS_ENABLED: "false" },
    );
    const closedItems = faqOf(await closed.text());
    expect(closedItems[2]?.answer.startsWith("Oui, pour l'instant")).toBe(true);
    const open = await app.request(
      "/",
      { headers: { Accept: "text/html" } },
      { ...env, INVITATIONS_ENABLED: "true" },
    );
    const openItems = faqOf(await open.text());
    expect(openItems[2]?.answer.startsWith("Non. Si elle n'a pas")).toBe(true);
  });

  // Review fix 8 (2026-12-02): at 375 px « reste-t-il » broke into « reste-t- / il ». Geist has no
  // non-breaking hyphen (U+2011), so each hyphenated word of a question sits in a no-wrap span.
  it("never breaks a question at the hyphen of « reste-t-il », « peut-il », « doit-elle »", async () => {
    const items = faqOf(await render());
    const hyphenated = items.flatMap((item) => {
      const h3 = /<h3>([\s\S]*?)<\/h3>/.exec(item.summary)?.[1] ?? "";
      const outside = h3.replace(/<span class="nobr">[^<]+<\/span>/g, "");
      expect(/\p{L}-\p{L}/u.test(outside), h3).toBe(false);
      return [...h3.matchAll(/<span class="nobr">([^<]+)<\/span>/g)].map(
        (match) => match[1],
      );
    });
    expect(hyphenated).toEqual([
      "faut-il",
      "doit-elle",
      "peut-il",
      "reste-t-il",
      "est-il",
    ]);
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".nobr", "white-space")).toBe("nowrap");
  });

  it("states the lifetime from MESSAGE_TTL_MS and the price as a test phase without a figure", async () => {
    const items = faqOf(await render());
    expect(Number.isInteger(DAYS)).toBe(true);
    expect(items[5]?.answer.startsWith(`${DAYS} jours après l'envoi`)).toBe(
      true,
    );
    expect(items[6]?.answer).toBe(
      "Pendant la phase de test, l'envoi n'est pas facturé.",
    );
  });
});

describe("the closing call (D106, UI-SPEC P55 § 7)", () => {
  it("closes on the heading and one secondary button to the account creation", async () => {
    const html = await render();
    const sections = sectionsOf(html);
    expect(sections).toHaveLength(7);
    expect(sections[6]).toBe(
      `<section class="section closing" aria-labelledby="closing-titre"><h2 id="closing-titre">Le prochain brief part de votre Claude.</h2><a class="btn btn--secondary" href="${BASE}/connexion?next=/installer">Créer un compte</a></section>`,
    );
  });
});

describe("the footer (Ft2, UI-SPEC P55 § 8)", () => {
  it("shows the logo and sentence, then the three links, then the theme form", async () => {
    const html = await landing();
    const footer =
      /<footer class="site-footer">([\s\S]*?)<\/footer>/.exec(html)?.[1] ?? "";
    const wordmark = footer.indexOf('<a class="wordmark" href="/">');
    // D108 / Ft2 (review pass 2, fix 4): the brief's short sentence on the public site; the app
    // footer keeps its locked phase-2 sentence. Logo and sentence share one row.
    const sentence = footer.indexOf(
      "<p>Fonctionne avec Claude. Non affilié à Anthropic.</p>",
    );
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
    const links = footer.indexOf('<div class="footer-links">');
    const form = footer.indexOf('<form method="post" action="/apparence"');
    expect(wordmark).toBeGreaterThan(-1);
    expect(sentence).toBeGreaterThan(wordmark);
    expect(links).toBeGreaterThan(sentence);
    expect(form).toBeGreaterThan(links);
    expect(
      footer
        .slice(wordmark)
        .startsWith('<a class="wordmark" href="/"><svg class="brand-mark"'),
    ).toBe(true);
    expect(footer.includes(`<span>${PRODUCT}</span>`)).toBe(true);
    const row =
      /<div class="footer-links">([\s\S]*?)<\/div>/.exec(footer)?.[1] ?? "";
    expect(
      [...row.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((match) => [
        match[2],
        match[1],
      ]),
    ).toEqual([
      ["Sécurité et confidentialité", `${BASE}/securite`],
      // Owner waiver 2026-12-02: « Mentions légales » is shown only once the four publisher values
      // are resolved; the test environment leaves them empty.
      ["Se connecter", `${BASE}/connexion`],
    ]);
    // No copyright line, no social row, no column.
    const text = plain(footer).toLowerCase();
    for (const word of ["©", "copyright", "twitter", "linkedin", "github"]) {
      expect(text.includes(word)).toBe(false);
    }
  });

  it("stacks the footer rows 16 px apart and keeps the sentence small and muted", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".site-footer .wrap--wide", "gap")).toBe(
      "var(--space-4)",
    );
    expect(ruleValue(rules, ".site-footer", "font-size")).toBe(
      "var(--text-sm)",
    );
    expect(ruleValue(rules, ".site-footer", "color")).toBe(
      "var(--color-muted)",
    );
  });
});

describe("the questions and the closing section rules (D97, UI-SPEC « Landing shell »)", () => {
  it("lists the questions in a column of at most 48 rem, left aligned", async () => {
    const { rules } = parse(await stylesheet());
    const list = ".faq .section-head + div";
    expect(ruleValue(rules, list, "display")).toBe("grid");
    expect(ruleValue(rules, list, "gap")).toBe("var(--space-3)");
    expect(ruleValue(rules, list, "max-width")).toBe("48rem");
    expect(ruleValue(rules, list, "margin-inline")).toBeUndefined();
  });

  it("sets the question at body size, bold, inline with its chevron", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".faq summary h3", "font-size")).toBe(
      "var(--text-base)",
    );
    expect(ruleValue(rules, ".faq summary h3", "font-weight")).toBe(
      "var(--weight-bold)",
    );
    expect(ruleValue(rules, ".faq summary h3", "min-width")).toBe("0");
  });

  it("puts a hairline above the closing section, the heading left and the button right from 40 rem", async () => {
    const { rules } = parse(await stylesheet());
    expect(ruleValue(rules, ".closing", "border-top")).toBe(
      "1px solid var(--color-rule)",
    );
    expect(ruleValue(rules, ".closing", "display")).toBe("grid");
    expect(ruleValue(rules, ".closing", "display", FROM_40)).toBe("flex");
    expect(ruleValue(rules, ".closing", "justify-content", FROM_40)).toBe(
      "space-between",
    );
    expect(ruleValue(rules, ".closing", "align-items", FROM_40)).toBe("center");
  });

  it("renders exactly four sizes on the landing and never the 20 px heading token (D97)", async () => {
    const { rules } = parse(await stylesheet());
    const LANDING =
      /\.(?:landing|hero|demo|chat|pillar|how-|trust|faq|closing|section|site-header--landing)/;
    const sizes = new Set<string>();
    for (const rule of rules) {
      if (!rule.selectors.some((selector) => LANDING.test(selector))) continue;
      expect(rule.body.includes("var(--text-lg)")).toBe(false);
      const size = declarations(rule.body).get("font-size");
      if (size !== undefined) sizes.add(size);
    }
    expect([...sizes].sort()).toEqual(
      [
        "var(--text-base)",
        "var(--text-display)",
        "var(--text-sm)",
        "var(--text-xl)",
      ].sort(),
    );
  });
});

// The rules that hold on the whole page, in every variant and on the real route.
function checkPage(html: string): void {
  // Outline: one h1, five h2, fourteen h3, no skipped level.
  const levels = [...html.matchAll(/<h([1-6])[ >]/g)].map((match) =>
    Number(match[1]),
  );
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  expect(levels.filter((level) => level === 2)).toHaveLength(5);
  expect(levels.filter((level) => level === 3)).toHaveLength(14);
  expect(levels).toHaveLength(20);
  let previous = 0;
  for (const level of levels) {
    expect(level - previous).toBeLessThanOrEqual(1);
    previous = level;
  }
  // Every aria-labelledby resolves to an id of the page, and ids are unique.
  const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((match) => match[1]);
  expect(new Set(ids).size).toBe(ids.length);
  for (const match of html.matchAll(/aria-labelledby="([^"]*)"/g)) {
    expect(ids).toContain(match[1]);
  }
  // One accent-filled button.
  expect(html.match(/btn--primary/g)).toHaveLength(1);
  // Every link stays on this page or goes to the application.
  const allowed = new Set([
    "/",
    "/#comment-ca-marche",
    "#comment-ca-marche",
    "#contenu",
    "/mentions-legales",
    `${BASE}/connexion`,
    `${BASE}/connexion?next=/installer`,
    `${BASE}/installer`,
    `${BASE}/assistants`,
    `${BASE}/securite`,
  ]);
  const hrefs = [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map(
    (match) => match[1] ?? "",
  );
  expect(hrefs.length).toBeGreaterThan(10);
  expect(hrefs.filter((href) => !allowed.has(href))).toEqual([]);
  // Honesty and voice rules over everything a person reads, the screen-reader text included.
  const text = visibleText(html);
  expect(text.includes("\u2014")).toBe(false);
  expect(text.includes("\u2013")).toBe(false);
  const lower = text.toLowerCase();
  for (const phrase of [
    "un clic",
    "bout en bout",
    "révolution",
    "sans effort",
    "en toute simplicité",
    "!",
    "€",
    "desktop",
    "mobile",
    "iphone",
    "android",
    "claude code",
    "claude.ai",
    "[à compléter",
    "[à confirmer",
  ]) {
    expect(lower.includes(phrase), phrase).toBe(false);
  }
}

describe("the whole page tells nothing that is not shipped (D110, D116, D117, T-07-20, T-07-21)", () => {
  it("holds the outline, the links, the single accent and the honesty rules in four variants", async () => {
    for (const variant of VARIANTS) {
      checkPage(await render(variant));
    }
  });

  it("holds them on the real route too", async () => {
    checkPage(await landing());
  });

  it("names no price and no plan, and says the test phase is free of charge", async () => {
    const text = visibleText(await render());
    expect(
      text.includes("Pendant la phase de test, l'envoi n'est pas facturé."),
    ).toBe(true);
    expect(/\d\s*(?:€|euros?|\$)/.test(text)).toBe(false);
  });
});

describe("legal link under the owner waiver (2026-12-02)", () => {
  it("routes the site hosts with empty publisher values only while the waiver is set", async () => {
    const { siteDeployProblems } = await import("../src/site/config.ts");
    const routes = [{ pattern: "hopbrief.com", custom_domain: true }];
    const base = {
      PUBLIC_BASE_URL: "https://app.hopbrief.com",
      SITE_BASE_URL: "https://hopbrief.com",
      SITE_HOSTS: "hopbrief.com,www.hopbrief.com",
    };
    expect(siteDeployProblems(base, routes)).toEqual(["legal_unresolved"]);
    expect(
      siteDeployProblems(
        { ...base, SITE_LEGAL_WAIVER: "owner-2026-12-02" },
        routes,
      ),
    ).toEqual([]);
  });
});
