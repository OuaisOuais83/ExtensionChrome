// Confinement of text written by other people (UI-SPEC D13 and D17, plan 03-10): a canary placed
// in the sender's display name, the title and every section of a brief may show up only inside
// `.untrusted` elements and the copy text area, never in our titles, headings, labels, tags,
// navigation or e-mails; before acceptance the page holds none of the brief; the stylesheet keeps
// third-party text at weight 400, body size and ink colour; GET never writes (the one-time link
// page is the documented exception, tested on its own terms).
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { testOutbox } from "../src/email/sender.ts";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import { accountWithClaude, countRows } from "./helpers/phase3.ts";
import {
  BRIEF_CANARY,
  buildJourney,
  invitationOf,
  type Journey,
  NAME_CANARY,
  person,
  sendBrief,
} from "./helpers/phase3-journey.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

// Splits a page into what lies outside every `.untrusted` element and text area, and the
// fragments that lie inside. A small tokenizer is enough: the HTML comes from hono/jsx, which
// escapes text and quotes attribute values.
function splitUntrusted(html: string): { outside: string; inside: string[] } {
  const inside: string[] = [];
  const text = html.replace(
    /<textarea\b[^>]*>[\s\S]*?<\/textarea>/g,
    (area) => {
      inside.push(area);
      return "";
    },
  );
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  const stack: string[] = [];
  let outside = "";
  let current = "";
  let skipFrom = -1;
  let cursor = 0;
  for (const match of text.matchAll(tag)) {
    const [full, slash, name = "", attributes = ""] = match;
    const chunk = text.slice(cursor, match.index);
    cursor = (match.index ?? 0) + full.length;
    if (skipFrom >= 0) {
      current += chunk;
    } else {
      outside += chunk;
    }
    const selfClosing =
      attributes.trimEnd().endsWith("/") || VOID_ELEMENTS.has(name);
    if (slash) {
      const position = stack.lastIndexOf(name);
      if (position >= 0) {
        stack.length = position;
      }
      if (skipFrom >= 0) {
        current += full;
        if (stack.length <= skipFrom) {
          inside.push(current);
          current = "";
          skipFrom = -1;
        }
      } else {
        outside += full;
      }
      continue;
    }
    const classes = /\bclass="([^"]*)"/.exec(attributes)?.[1]?.split(/\s+/);
    if (skipFrom < 0 && classes?.includes("untrusted")) {
      if (selfClosing) {
        inside.push(full);
      } else {
        skipFrom = stack.length;
        current = full;
        stack.push(name);
      }
      continue;
    }
    if (skipFrom >= 0) {
      current += full;
    } else {
      outside += full;
    }
    if (!selfClosing) {
      stack.push(name);
    }
  }
  outside += text.slice(cursor);
  return { outside, inside };
}

function expectConfined(label: string, html: string): void {
  const { outside, inside } = splitUntrusted(html);
  const visible = decode(outside);
  for (const canary of [NAME_CANARY, BRIEF_CANARY]) {
    expect(outside, `${label}: ${canary} outside the boxes`).not.toContain(
      canary,
    );
    expect(visible, `${label}: ${canary} outside the boxes`).not.toContain(
      canary,
    );
  }
  const title = /<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? "";
  expect(title, `${label}: title`).not.toMatch(/KANARI/);
  for (const fragment of inside) {
    expect(fragment, `${label}: link inside a box`).not.toMatch(/<a[\s>]/);
    expect(fragment, `${label}: image inside a box`).not.toMatch(/<img[\s>]/);
    expect(fragment, `${label}: script inside a box`).not.toMatch(
      /<script[\s>]/,
    );
  }
}

describe("D13: sender text stays inside the untrusted boxes", () => {
  let j: Journey;

  beforeAll(async () => {
    j = await buildJourney();
  });

  it("holds on every page that can show a name or a brief, with the canary found inside the boxes", async () => {
    const pages: { label: string; path: string; cookie: string }[] = [
      { label: "/contacts (Alice)", path: "/contacts", cookie: j.alice.cookie },
      { label: "/contacts (Bruno)", path: "/contacts", cookie: j.bruno.cookie },
      { label: "request", path: j.requestPath, cookie: j.alice.cookie },
      {
        label: "invitation",
        path: j.openInvitationPath,
        cookie: j.dora.cookie,
      },
      { label: "/messages (Bruno)", path: "/messages", cookie: j.bruno.cookie },
      { label: "/messages (Alice)", path: "/messages", cookie: j.alice.cookie },
      { label: "decision", path: j.delivered.path, cookie: j.bruno.cookie },
      { label: "reading", path: j.accepted.path, cookie: j.bruno.cookie },
      { label: "refused", path: j.refused.path, cookie: j.bruno.cookie },
      {
        label: "unavailable",
        path: j.unavailable.path,
        cookie: j.bruno.cookie,
      },
      { label: "corrupted", path: j.corrupted.path, cookie: j.bruno.cookie },
      {
        label: "unknown message",
        path: "/messages/msg_AAAAAAAAAAAAAAAAAAAAAA",
        cookie: j.bruno.cookie,
      },
    ];
    const found: Record<string, boolean> = {};
    for (const row of pages) {
      const { html } = await page(row.path, row.cookie);
      expectConfined(row.label, html);
      const { inside } = splitUntrusted(html);
      found[row.label] = inside.join("").includes(NAME_CANARY);
    }
    // Positive controls: the splitter does see the canary where it is allowed.
    expect(found).toMatchObject({
      "/contacts (Alice)": true,
      "/contacts (Bruno)": true,
      request: true,
      invitation: true,
      decision: true,
      reading: true,
    });
  });

  it("puts the title and the sections of an accepted brief only in the box and the copy field", async () => {
    const { html, response } = await page(j.accepted.path, j.bruno.cookie);
    expect(response.status).toBe(200);
    const { inside, outside } = splitUntrusted(html);
    expect(inside.join("")).toContain(BRIEF_CANARY);
    expect(outside).not.toContain(BRIEF_CANARY);
    expect(html).toContain("<textarea");
    expect(/<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html)?.[1]).toContain(
      BRIEF_CANARY,
    );
    expect(h1Of(html)).toBe("Message reçu");
    // <title> is the one fixed title of every variant.
    expect(decode(/<title>(.*?)<\/title>/.exec(html)?.[1] ?? "")).toBe(
      `Message reçu — ${PRODUCT}`,
    );
  });

  it("holds no title and no section of the brief before the acceptance", async () => {
    const { html, response } = await page(j.delivered.path, j.bruno.cookie);
    expect(response.status).toBe(200);
    expect(html).not.toContain(BRIEF_CANARY);
    for (const text of [
      "Lancement du site",
      "Mettre en ligne la page d'accueil",
      "Le client attend",
      "Hébergement statique choisi",
      "Livraison avant vendredi",
      "Quel nom de domaine",
    ]) {
      expect(decode(html)).not.toContain(text);
    }
    expect(html).not.toContain("<textarea");
    const closed = await page(j.refused.path, j.bruno.cookie);
    expect(closed.html).not.toContain(BRIEF_CANARY);
    expect(closed.html).not.toContain(NAME_CANARY);
  });

  it("keeps the canary out of the three e-mails of the journey", async () => {
    const sender = await accountWithClaude("mails-a", `${NAME_CANARY} Mailer`);
    const recipient = await person("mails-b", `${NAME_CANARY} Receveur`);
    const inviter = {
      id: sender.id,
      email: sender.email,
      name: sender.name,
      cookie: sender.cookie,
    };
    const { invitationPath } = await invitationOf(inviter);
    await post(`${invitationPath}/accepter`, {}, { cookie: recipient.cookie });
    const request = /\/contacts\/demandes\/[A-Za-z0-9_-]+/.exec(
      (await page("/contacts", sender.cookie)).html,
    )?.[0];
    expect(request).toBeDefined();
    const confirmed = await post(
      `${request}/confirmer`,
      {},
      { cookie: sender.cookie },
    );
    expect(confirmed.status).toBe(303);
    await sendBrief(sender, recipient);

    const subjects = {
      request: `Une personne a accepté votre invitation sur ${PRODUCT}`,
      confirmed: `Votre contact est confirmé sur ${PRODUCT}`,
      arrival: `Nouveau message sur ${PRODUCT}`,
    };
    const mail = (to: string, subject: string) =>
      testOutbox().filter(
        (candidate) => candidate.to === to && candidate.subject === subject,
      );
    await vi.waitFor(
      () => {
        expect(mail(sender.email, subjects.request)).toHaveLength(1);
        expect(mail(recipient.email, subjects.confirmed)).toHaveLength(1);
        expect(mail(recipient.email, subjects.arrival)).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    for (const message of [
      ...mail(sender.email, subjects.request),
      ...mail(recipient.email, subjects.confirmed),
      ...mail(recipient.email, subjects.arrival),
    ]) {
      const whole = `${message.subject}\n${message.text}\n${message.html}`;
      expect(whole).not.toContain(NAME_CANARY);
      expect(whole).not.toContain(BRIEF_CANARY);
      expect(whole).not.toMatch(/KANARI/);
    }
  });
});

// The rules of relay.css, flattened: comments removed, one entry per innermost `selectors { body }`.
function rulesOf(css: string): { selectors: string[]; body: string }[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: { selectors: string[]; body: string }[] = [];
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    rules.push({
      selectors: (match[1] ?? "").split(",").map((part) => part.trim()),
      body: match[2] ?? "",
    });
  }
  return rules;
}

function declaration(body: string, property: string): string | undefined {
  const found = new RegExp(`(?:^|;|\\s)${property}\\s*:\\s*([^;]+)`).exec(body);
  return found?.[1]?.trim();
}

describe("D17: sender text cannot imitate our emphasis", () => {
  const THIRD_PARTY = [
    ".untrusted-who",
    ".untrusted-text",
    ".untrusted--inline",
    ".copyfield",
  ];

  async function stylesheet() {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    return response.text();
  }

  function tokens(css: string): Map<string, string> {
    const map = new Map<string, string>();
    for (const rule of rulesOf(css)) {
      if (rule.selectors.includes(":root")) {
        for (const match of rule.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) {
          if (!map.has(match[1] ?? "")) {
            map.set(match[1] ?? "", (match[2] ?? "").trim());
          }
        }
      }
    }
    return map;
  }

  function resolve(value: string | undefined, known: Map<string, string>) {
    const variable = /^var\((--[\w-]+)\)$/.exec(value ?? "")?.[1];
    return variable ? known.get(variable) : value;
  }

  it("sets weight 400, body size and ink colour on each third-party selector", async () => {
    const css = await stylesheet();
    const known = tokens(css);
    expect(known.get("--weight-regular")).toBe("400");
    expect(known.get("--weight-bold")).toBe("700");
    expect(known.get("--text-base")).toBe("1rem");
    const rules = rulesOf(css);
    for (const selector of THIRD_PARTY) {
      const own = rules.filter(
        (rule) =>
          rule.selectors.includes(selector) &&
          declaration(rule.body, "font-weight") !== undefined,
      );
      expect(own.length, `${selector} sets a weight`).toBeGreaterThan(0);
      for (const rule of own) {
        expect(
          resolve(declaration(rule.body, "font-weight"), known),
          `${selector} weight`,
        ).toBe("400");
      }
      const sized = rules.filter(
        (rule) =>
          rule.selectors.includes(selector) &&
          declaration(rule.body, "font-size") !== undefined,
      );
      expect(sized.length, `${selector} sets a size`).toBeGreaterThan(0);
      for (const rule of sized) {
        expect(
          resolve(declaration(rule.body, "font-size"), known),
          `${selector} size`,
        ).toBe("1rem");
      }
      const coloured = rules.filter(
        (rule) =>
          rule.selectors.includes(selector) &&
          declaration(rule.body, "color") !== undefined,
      );
      expect(coloured.length, `${selector} sets a colour`).toBeGreaterThan(0);
      for (const rule of coloured) {
        expect(declaration(rule.body, "color"), `${selector} colour`).toBe(
          "var(--color-ink)",
        );
      }
    }
  });

  it("never lists a third-party selector in a rule that sets a bold weight", async () => {
    const css = await stylesheet();
    const known = tokens(css);
    for (const rule of rulesOf(css)) {
      const weight = resolve(declaration(rule.body, "font-weight"), known);
      if (weight === "700" || weight === "bold") {
        for (const selector of THIRD_PARTY) {
          expect(
            rule.selectors,
            `${selector} next to weight ${weight}`,
          ).not.toContain(selector);
        }
      }
    }
  });

  it("renders the sender's name in the third-party elements, not in a bold heading or tag", async () => {
    const j = await buildJourney();
    const decision = await page(j.delivered.path, j.bruno.cookie);
    expect(decision.html).toMatch(
      new RegExp(
        `class="untrusted untrusted--inline"[^>]*>${NAME_CANARY} Alice<`,
      ),
    );
    const reading = await page(j.accepted.path, j.bruno.cookie);
    expect(reading.html).toMatch(
      new RegExp(`class="untrusted-who"[^>]*>${NAME_CANARY} Alice<`),
    );
    // The name never sits in a heading, a tag, a button, a strong or a bold element of ours.
    for (const html of [decision.html, reading.html]) {
      const { outside } = splitUntrusted(html);
      expect(outside).not.toContain(NAME_CANARY);
    }
  });
});

describe("D13: invisible and bidi characters of a sender's name", () => {
  it("become visible markers in every box that shows the name, never a raw character", async () => {
    const j = await buildJourney();
    const hostile = "Zoé \u202eÉlodie\u200b Martin";
    await env.DB.prepare('UPDATE "user" SET "name" = ?1 WHERE "id" = ?2')
      .bind(hostile, j.alice.id)
      .run();
    for (const [label, path, cookie] of [
      ["decision", j.delivered.path, j.bruno.cookie],
      ["reading", j.accepted.path, j.bruno.cookie],
      ["landing", j.openInvitationPath, j.dora.cookie],
      ["request", j.requestPath, j.alice.cookie],
      ["contacts", "/contacts", j.bruno.cookie],
    ] as const) {
      const { html } = await page(path, cookie);
      expect(html, `${label}: raw bidi character`).not.toContain("\u202e");
      expect(html, `${label}: raw zero-width character`).not.toContain(
        "\u200b",
      );
    }
    const decision = await page(j.delivered.path, j.bruno.cookie);
    expect(decision.html).toContain('<span class="marker">[U+202E]</span>');
    const reading = await page(j.accepted.path, j.bruno.cookie);
    expect(reading.html).toMatch(
      /class="untrusted-who"[^>]*>Zoé <span class="marker">\[U\+202E\]<\/span>Élodie<span class="marker">\[U\+200B\]<\/span> Martin</,
    );
  });
});

const PHASE_3_TABLES = [
  "contact_invitation",
  "contact",
  "message",
  "message_key",
  "notification",
  "credit_ledger",
];

async function dump(): Promise<string> {
  const parts: unknown[] = [];
  for (const table of PHASE_3_TABLES) {
    const result = await env.DB.prepare(
      `SELECT * FROM ${table} ORDER BY rowid`,
    ).all();
    parts.push(result.results);
  }
  return JSON.stringify(parts);
}

describe("GET never writes", () => {
  it("leaves every table identical after ten GETs of the three decision pages", async () => {
    const j = await buildJourney();
    const before = await dump();
    for (let index = 0; index < 10; index += 1) {
      for (const [path, cookie] of [
        [j.openInvitationPath, j.dora.cookie],
        [j.delivered.path, j.bruno.cookie],
        [j.requestPath, j.alice.cookie],
      ] as const) {
        const { response } = await page(path, cookie);
        expect(response.status, path).toBe(200);
      }
    }
    expect(await dump()).toBe(before);
  });

  it("documents the one exception: the link page shows the link once and creates nothing on refresh", async () => {
    const capture = captureConsole();
    try {
      const owner = await person("ticket-a", "Titulaire Du Lien");
      const stranger = await person("ticket-b", "Autre Compte");
      const created = await post(
        "/contacts/invitations",
        {},
        { cookie: owner.cookie },
      );
      const location = created.headers.get("Location") ?? "";
      const ticket = location.slice("/contacts/invitations/lien/".length);
      const inviterRows = () =>
        countRows("contact_invitation", "inviter_id = ?1", [owner.id]);
      expect(await inviterRows()).toBe(1);

      const first = await page(location, owner.cookie);
      const link = /<code class="cmd" tabindex="0">([^<]*)<\/code>/.exec(
        first.html,
      )?.[1];
      expect(link).toBeDefined();
      expect(h1Of(first.html)).not.toBe("Ce lien a déjà été affiché");

      const second = await page(location, owner.cookie);
      expect(second.response.status).toBe(200);
      expect(h1Of(second.html)).toBe("Ce lien a déjà été affiché");
      const foreign = await page(location, stranger.cookie);
      expect(h1Of(foreign.html)).toBe("Ce lien a déjà été affiché");
      for (let refresh = 0; refresh < 3; refresh += 1) {
        await page(location, owner.cookie);
      }
      expect(await inviterRows()).toBe(1);

      const logged = capture.text();
      expect(logged).not.toContain(ticket);
      expect(logged).not.toContain(ticket.split(".")[1] ?? "never");
      expect(logged).not.toContain(decode(link ?? "never"));
      expect(logged).not.toContain(
        decode(link ?? "never").slice(`${BASE}/invitations/`.length),
      );
    } finally {
      capture.restore();
    }
  });
});
