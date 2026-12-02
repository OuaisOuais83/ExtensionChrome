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
import {
  buildHeldJourney,
  fillSendBucket,
  HELD_CANARY_LIST,
  type HeldJourney,
} from "./helpers/phase4-journey.ts";
import {
  browse,
  buildPhase5Journey,
  PART_CANARY_LIST,
  type Phase5Journey,
} from "./helpers/phase5-journey.ts";
import {
  buildPhase6World,
  INVITEE_CANARY,
  type Phase6World,
  SENDER_NAME,
} from "./helpers/phase6-journey.ts";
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

// Phase 4 (plan 04-12): the held payload and the names around it. Every canary of every part of
// the held text and of every display name.
const ALL_CANARIES = [NAME_CANARY, BRIEF_CANARY, ...HELD_CANARY_LIST];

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
    // The only text area is the fixed phrase of "Ouvrir dans Claude", never a sender text.
    expect(
      html.replace(/<textarea[^>]*id="ouvrir-claude"[\s\S]*?<\/textarea>/, ""),
    ).not.toContain("<textarea");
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
      const link =
        /<code class="cmd" tabindex="0"(?: id="[a-z-]+")?>([^<]*)<\/code>/.exec(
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

// Phase 4 (plan 04-12, UI trust consideration): the text that would leave and every name chosen by
// another person appear only inside `.untrusted` elements of the confirmation page.
function expectHeldConfined(label: string, html: string): void {
  const { outside, inside } = splitUntrusted(html);
  const visible = decode(outside);
  for (const canary of ALL_CANARIES) {
    expect(outside, `${label}: ${canary} outside the boxes`).not.toContain(
      canary,
    );
    expect(visible, `${label}: ${canary} outside the boxes`).not.toContain(
      canary,
    );
  }
  const title = /<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? "";
  expect(title, `${label}: title`).not.toMatch(/KANARI/);
  // Not in our headings, nor in the attributes that assistive technology reads.
  for (const heading of html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/g)) {
    expect(heading[1], `${label}: heading`).not.toMatch(/KANARI/);
  }
  for (const attribute of html.matchAll(
    /\b(aria-label|aria-description|alt|title)="([^"]*)"/g,
  )) {
    expect(attribute[2], `${label}: ${attribute[1]}`).not.toMatch(/KANARI/);
  }
  for (const fragment of inside) {
    expect(fragment, `${label}: link inside a box`).not.toMatch(/<a[\s>]/);
    expect(fragment, `${label}: image inside a box`).not.toMatch(/<img[\s>]/);
    expect(fragment, `${label}: script inside a box`).not.toMatch(
      /<script[\s>]/,
    );
    expect(fragment, `${label}: form inside a box`).not.toMatch(
      /<(form|button|input)[\s>]/,
    );
  }
}

describe("phase 4: the held text and every name stay inside the untrusted boxes", () => {
  let h: HeldJourney;

  beforeAll(async () => {
    h = await buildHeldJourney("p4c");
  });

  it("holds on every state of the confirmation page, with each canary found inside the box where it is allowed", async () => {
    const decision = [
      { label: "pending", path: h.pending.path },
      { label: "same sender", path: h.sameSender.path },
      { label: "invisible characters", path: h.invisible.path },
    ];
    for (const row of decision) {
      const { html, response } = await page(row.path, h.b.cookie);
      expect(response.status, row.label).toBe(200);
      expectHeldConfined(row.label, html);
      const { inside } = splitUntrusted(html);
      const boxes = inside.join("");
      // Positive control: the splitter finds every part of the payload inside the box.
      for (const canary of HELD_CANARY_LIST) {
        expect(boxes, `${row.label}: ${canary} inside`).toContain(canary);
      }
      // The recipient's display name is third-party text: inside the box, never elsewhere.
      expect(boxes, `${row.label}: name inside`).toContain(NAME_CANARY);
      // The message that was read is not shown here at all.
      expect(html, `${row.label}: read message`).not.toContain(BRIEF_CANARY);
    }
  });

  it("renders the self-written variant: our fixed label, no .untrusted-who, no heading or text of the payload outside", async () => {
    const { html } = await page(h.pending.path, h.b.cookie);
    expect(html).not.toContain("untrusted-who");
    const label =
      /<p id="untrusted-label" class="untrusted-label">([\s\S]*?)<\/p>/.exec(
        html,
      )?.[1];
    expect(decode(label ?? "").replace(/<[^>]*>/g, "")).toContain(
      "Écrit par votre Claude, contenu non vérifié",
    );
    expect(label ?? "").not.toMatch(/KANARI/);
    // The phase-3 sender variant, for contrast, does render the slot.
    const sender = await page(
      `/messages/${await openedMessageId(h)}`,
      h.b.cookie,
    );
    expect(sender.html).toContain("untrusted-who");
  });

  it("keeps the payload and the names off every page that does not show the text", async () => {
    // Decided, expired, unknown and mismatching requests: no box, no canary anywhere.
    for (const row of [
      { label: "confirmed", path: h.confirmed.path },
      { label: "cancelled", path: h.cancelled.path },
      { label: "expired", path: h.expired.path },
      { label: "unknown", path: `/confirmer/${"0".repeat(32)}` },
      { label: "mismatch", path: h.mismatch.path },
    ]) {
      const { html } = await page(row.path, h.b.cookie);
      expect(html, `${row.label}: box`).not.toContain("untrusted");
      for (const canary of ALL_CANARIES) {
        expect(html, `${row.label}: ${canary}`).not.toContain(canary);
      }
    }
  });

  it("keeps the payload and the names out of the list rows and the navigation, whichever page carries them", async () => {
    for (const row of [
      { label: "list (b)", path: "/envois-en-attente", cookie: h.b.cookie },
      {
        label: "list (empty)",
        path: "/envois-en-attente",
        cookie: h.empty.cookie,
      },
      {
        label: "list (flash)",
        path: "/envois-en-attente?msg=envoye",
        cookie: h.b.cookie,
      },
      { label: "/messages (b)", path: "/messages", cookie: h.b.cookie },
      { label: "/contacts (b)", path: "/contacts", cookie: h.b.cookie },
    ]) {
      const { html } = await page(row.path, row.cookie);
      const { outside } = splitUntrusted(html);
      for (const canary of HELD_CANARY_LIST) {
        expect(html, `${row.label}: ${canary}`).not.toContain(canary);
      }
      expect(outside, `${row.label}: name`).not.toContain("KANARIBRIEF");
      if (row.path.startsWith("/envois-en-attente")) {
        // The list never carries the recipient's chosen name, not even inside a box.
        expect(html, `${row.label}: name`).not.toContain(NAME_CANARY);
        expect(html, `${row.label}: box`).not.toContain("untrusted");
      }
      // The conditional nav item shows a count, nothing written by anybody.
      const nav = /<nav class="nav"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
      expect(nav, `${row.label}: nav`).not.toMatch(/KANARI/);
    }
  });

  it("holds on the refused POST responses that show the request again", async () => {
    await fillSendBucket(h.atCap.userId);
    const capped = await post(
      `${h.atCap.path}/envoyer`,
      {},
      { cookie: h.atCap.cookie },
    );
    const html = await capped.text();
    expect(capped.status).toBe(409);
    expectHeldConfined("cap", html);
    expect(splitUntrusted(html).inside.join("")).toContain(HELD_CANARY_LIST[0]);
    const gone = await post(
      `${h.recipientGone.path}/envoyer`,
      {},
      { cookie: h.recipientGone.cookie },
    );
    const goneHtml = await gone.text();
    expect(gone.status).toBe(409);
    for (const canary of ALL_CANARIES) {
      expect(goneHtml, `gone: ${canary}`).not.toContain(canary);
    }
  });

  it("keeps the payload, the recipient and every name out of the e-mail of a held send", async () => {
    const subject = `Un envoi attend votre confirmation sur ${PRODUCT}`;
    await vi.waitFor(
      () => {
        expect(
          testOutbox().filter(
            (mail) => mail.to === h.b.email && mail.subject === subject,
          ),
        ).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    // Only the e-mails of the held sends: the arrival e-mail of the message that was read names
    // its sender by design (phase 3) and is covered by its own test above.
    const held = testOutbox().filter(
      (candidate) =>
        candidate.to === h.b.email && candidate.subject === subject,
    );
    expect(held).toHaveLength(1);
    for (const mail of held) {
      const whole = `${mail.subject}\n${mail.text}\n${mail.html}`;
      for (const canary of ALL_CANARIES) {
        expect(whole, `${mail.subject}: ${canary}`).not.toContain(canary);
      }
      expect(whole).not.toContain(h.c.email);
      expect(whole).not.toContain(h.a.email);
      expect(whole).not.toContain(h.pending.id);
    }
  });
});

// The accepted message of the held journey: the phase-3 box that names a sender, to prove the
// self-written variant is a different rendering and not the absence of the component.
async function openedMessageId(h: HeldJourney): Promise<string> {
  const { html } = await page("/messages", h.b.cookie);
  const id = /\/messages\/(msg_[A-Za-z0-9_-]{22})/.exec(html)?.[1];
  if (!id) {
    throw new Error("no accepted message listed");
  }
  return id;
}

// Phase 5 (plan 05-09, UI-SPEC « Post-build review gate » item 2): the text a sender's Claude wrote
// and the names other people chose stay inside `.untrusted` elements on the sender's pages, and
// nowhere else, with the six parts of a brief and the display names carrying a canary each. The
// blocked-contact page and row render no display name at all.
describe("phase 5: Claude-written sent text and contact names stay inside the untrusted boxes", () => {
  let p: Phase5Journey;

  beforeAll(async () => {
    p = await buildPhase5Journey("p5c");
  });

  // Nothing written by another person outside a box: no canary of a name or of a brief part in the
  // visible text, the attributes (aria-label included) or the title; no link, image, script or
  // form control inside a box.
  function confined(label: string, html: string): void {
    const { outside, inside } = splitUntrusted(html);
    expect(outside, `${label}: a canary outside the boxes`).not.toMatch(
      /KANARI/,
    );
    expect(decode(outside), `${label}: a canary outside the boxes`).not.toMatch(
      /KANARI/,
    );
    const title = /<title>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? "";
    expect(title, `${label}: title`).not.toMatch(/KANARI/);
    for (const label2 of html.matchAll(/aria-label="([^"]*)"/g)) {
      expect(label2[1], `${label}: aria-label`).not.toMatch(/KANARI/);
    }
    const nav = /<nav class="nav"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
    expect(nav, `${label}: nav`).not.toMatch(/KANARI/);
    for (const fragment of inside) {
      expect(fragment, `${label}: link inside a box`).not.toMatch(/<a[\s>]/);
      expect(fragment, `${label}: image inside a box`).not.toMatch(/<img[\s>]/);
      expect(fragment, `${label}: script inside a box`).not.toMatch(
        /<script[\s>]/,
      );
    }
  }

  it("keeps every canary off /envois, inside the boxes or not, in every state of the list", async () => {
    for (const [label, path, cookie] of [
      ["/envois (six states and a corrupted one)", "/envois", p.a.cookie],
      ["/envois (recipient)", "/envois", p.b.cookie],
      ["/envois (empty)", "/envois", p.d.cookie],
      ["/envois (51 messages)", "/envois", p.s.cookie],
      ["/envois (flash)", "/envois?msg=rappele", p.a.cookie],
    ] as const) {
      const { response, html } = await browse(path, cookie);
      expect(response.status, label).toBe(200);
      confined(label, html);
      expect(html, `${label}: a box on the list`).not.toContain("untrusted");
    }
  });

  it("puts the six parts and the recipient's name of a sent message only inside the boxes of /envois/:id", async () => {
    for (const name of ["delivered", "accepted", "read"] as const) {
      const id = p.ids[name];
      const { response, html } = await browse(`/envois/${id}`, p.a.cookie);
      expect(response.status, name).toBe(200);
      confined(`/envois/:id ${name}`, html);
      // Positive control: the splitter finds each canary where it is allowed.
      const boxes = splitUntrusted(html).inside.join("");
      for (const canary of PART_CANARY_LIST) {
        expect(boxes, `${name}: ${canary} inside`).toContain(canary);
      }
      expect(boxes, `${name}: the chosen name inside`).toContain(NAME_CANARY);
    }
  });

  it("keeps the other states, the flashes and the confirmation page clean", async () => {
    for (const [label, path] of [
      ["refused", `/envois/${p.ids.refused}`],
      ["recalled", `/envois/${p.ids.recalled}`],
      ["expired", `/envois/${p.ids.expired}`],
      ["recalled with its flash", `/envois/${p.ids.recalled}?msg=rappele`],
      ["read with its flash", `/envois/${p.ids.read}?msg=rappel-impossible`],
      ["unknown", `/envois/msg_AAAAAAAAAAAAAAAAAAAAAA`],
      ["recall of a delivered message", `/envois/${p.ids.delivered}/rappeler`],
      ["recall of an accepted message", `/envois/${p.ids.accepted}/rappeler`],
    ] as const) {
      const { html } = await browse(path, p.a.cookie);
      confined(label, html);
    }
    // An erased text leaves nothing of the brief on the page, in a box or not.
    for (const name of ["recalled", "expired"] as const) {
      const { html } = await browse(`/envois/${p.ids[name]}`, p.a.cookie);
      for (const canary of PART_CANARY_LIST) {
        expect(html, `${name}: ${canary}`).not.toContain(canary);
      }
    }
    // The 500 of a message whose hash differs shows nothing of the text.
    const corrupted = await browse(`/envois/${p.ids.corrupted}`, p.a.cookie);
    expect(corrupted.response.status).toBe(500);
    for (const canary of PART_CANARY_LIST) {
      expect(corrupted.html).not.toContain(canary);
    }
  });

  it("puts the contact's chosen name only inside an inline box on /contacts and /contacts/:id", async () => {
    for (const [label, path] of [
      ["/contacts", "/contacts"],
      ["/contacts/:id", `/contacts/${p.ctB}`],
      ["/contacts/:id/supprimer", `/contacts/${p.ctB}/supprimer`],
      ["/contacts/:id/bloquer", `/contacts/${p.ctB}/bloquer`],
      ["/contacts (flash)", "/contacts?msg=contact-bloque"],
    ] as const) {
      const { response, html } = await browse(path, p.a.cookie);
      expect(response.status, label).toBe(200);
      confined(label, html);
    }
    const detail = await browse(`/contacts/${p.ctB}`, p.a.cookie);
    expect(splitUntrusted(detail.html).inside.join("")).toContain(NAME_CANARY);
  });

  it("renders no display name for a blocked person: not on the contact page, not in the row, not on the link page", async () => {
    const detail = await browse(`/contacts/${p.ctH}`, p.a.cookie);
    expect(detail.response.status).toBe(200);
    expect(detail.html).not.toMatch(/KANARI/);
    expect(detail.html).toContain(p.h.email);

    const list = await browse("/contacts", p.a.cookie);
    const start = list.html.indexOf("<h2>Contacts bloqués</h2>");
    expect(start).toBeGreaterThan(-1);
    const section = list.html.slice(
      start,
      list.html.indexOf("</section>", start),
    );
    expect(section).toContain(p.h.email);
    expect(section).not.toMatch(/KANARI/);
    expect(section).not.toContain("untrusted");

    // The link the blocked person created, opened by the blocker.
    const link = await browse(p.hLinkPath, p.a.cookie);
    expect(link.response.status).toBe(200);
    expect(h1Of(link.html)).toBe("Vous avez bloqué cette personne");
    expect(link.html).not.toMatch(/KANARI/);
  });

  it("keeps the brief and every name off the recipient's pages that no longer show a text", async () => {
    for (const [label, name] of [
      ["delivered", "delivered"],
      ["refused", "refused"],
      ["recalled", "recalled"],
      ["expired", "expired"],
    ] as const) {
      const { html } = await browse(`/messages/${p.ids[name]}`, p.b.cookie);
      for (const canary of PART_CANARY_LIST) {
        expect(html, `${label}: ${canary}`).not.toContain(canary);
      }
      confined(`/messages/:id ${label}`, html);
    }
    const list = await browse("/messages", p.b.cookie);
    for (const canary of PART_CANARY_LIST) {
      expect(list.html, `/messages: ${canary}`).not.toContain(canary);
    }
    confined("/messages", list.html);
  });
});

// Phase 6 (plan 06-12, UI-SPEC gate 3, T-06-58): the sender's name, the chosen names of the invited
// people and every part of a held brief stay inside `.untrusted` elements on every page of the
// invitation family and out of both e-mail variants. The pre-proof landing holds exactly the five
// allow-listed facts; the decision page and the sender's confirmation page hold no brief text.
const INVITE_CANARIES = [NAME_CANARY, BRIEF_CANARY, INVITEE_CANARY];

// The sender's own share page proposes a text that carries the sender's own display name in the
// WhatsApp and e-mail links (the sender's own words, never another person's): those two links are
// the one place where a name is not inside a box, and nothing else of the page is exempt.
function withoutShareLinks(html: string): string {
  return html
    .replace(/href="https:\/\/wa\.me\/[^"]*"/g, 'href="{WA}"')
    .replace(/href="mailto:[^"]*"/g, 'href="{MAIL}"');
}

function expectPhase6Confined(
  label: string,
  rendered: string,
  options: { shareLinks?: boolean } = {},
): void {
  const html = options.shareLinks ? withoutShareLinks(rendered) : rendered;
  expectHeldConfined(label, html);
  const { outside, inside } = splitUntrusted(html);
  expect(
    outside,
    `${label}: ${INVITEE_CANARY} outside the boxes`,
  ).not.toContain(INVITEE_CANARY);
  expect(html, `${label}: sender address in clear`).not.toContain("mailto:");
  // Our titles, headings, buttons, tags, alerts, flashes, the navigation and every aria-label:
  // all of it is « outside », so one search of the remainder covers them. The few pieces named by
  // the contract are also read one by one.
  for (const [what, pattern] of [
    ["button", /<button\b[\s\S]*?<\/button>/g],
    ["link", /<a\b[\s\S]*?<\/a>/g],
    ["tag", /<span class="tag\b[\s\S]*?<\/span>/g],
    ["alert", /<div class="alert\b[\s\S]*?<\/div>/g],
    ["status", /<[a-z]+[^>]*role="(?:status|alert)"[\s\S]*?<\/[a-z]+>/g],
    ["nav", /<nav\b[\s\S]*?<\/nav>/g],
  ] as const) {
    for (const piece of outside.matchAll(pattern)) {
      expect(piece[0], `${label}: ${what}`).not.toMatch(/KANARI/);
    }
  }
  for (const fragment of inside) {
    expect(fragment, `${label}: link inside a box`).not.toMatch(/<a[\s>]/);
    expect(fragment, `${label}: image inside a box`).not.toMatch(/<img[\s>]/);
  }
}

describe("phase 6: the names and the brief of an invitation stay inside the untrusted boxes", () => {
  let w: Phase6World;
  beforeAll(async () => {
    w = await buildPhase6World("tc6");
  });

  const pages = (): { label: string; path: string; cookie?: string }[] => [
    { label: "landing", path: `/i/${w.pending.token}` },
    {
      label: "landing, other session",
      path: `/i/${w.pending.token}`,
      cookie: w.stranger.cookie,
    },
    {
      label: "decision",
      path: `/i/${w.proven.token}`,
      cookie: w.proven.cookie,
    },
    {
      label: "decision, blocked sender",
      path: `/i/${w.blocked.token}`,
      cookie: w.blocker.cookie,
    },
    {
      label: "own invitation",
      path: `/i/${w.pending.token}`,
      cookie: w.sender.cookie,
    },
    { label: "neutral", path: `/i/${"f".repeat(40)}` },
    { label: "refuse", path: `/i/${w.pending.token}/refuser` },
    {
      label: "refuse, proven",
      path: `/i/${w.proven.token}/refuser`,
      cookie: w.proven.cookie,
    },
    { label: "report", path: `/i/${w.pending.token}/signaler` },
    {
      label: "report, proven",
      path: `/i/${w.proven.token}/signaler`,
      cookie: w.proven.cookie,
    },
    { label: "backup code", path: "/invitation" },
    { label: "outcome", path: "/invitation-fermee?motif=signalee" },
    ...[
      ["guide W1", w.claimed],
      ["guide W2", w.claimedWithClaude],
      ["guide R1", w.confirmed],
      ["guide R2", w.confirmedWithClaude],
    ].map(([label, claim]) => ({
      label: String(label),
      path: `/premiers-pas/${(claim as typeof w.claimed).invitationId}`,
      cookie: (claim as typeof w.claimed).cookie,
    })),
    {
      label: "guide E",
      path: `/premiers-pas/${w.ended.id}`,
      cookie: w.ended.inviteeCookie,
    },
    ...[
      w.pending.invitationId,
      w.claimed.invitationId,
      w.confirmed.invitationId,
      w.declined.id,
      w.reported.id,
      w.senderDeclined.id,
      w.revoked.id,
      w.expiredStored.id,
      w.expiredRead.id,
    ].map((id, index) => ({
      label: `share ${index}`,
      path: `/partager/${id}`,
      cookie: w.sender.cookie,
    })),
    {
      label: "retire",
      path: `/partager/${w.pending.invitationId}/retirer`,
      cookie: w.sender.cookie,
    },
    {
      label: "confirmation",
      path: `/contacts/demandes/${w.claimed.requestId}`,
      cookie: w.sender.cookie,
    },
    { label: "/contacts", path: "/contacts", cookie: w.sender.cookie },
    { label: "/envois", path: "/envois", cookie: w.sender.cookie },
    {
      label: "/envois/:id",
      path: `/envois/${w.pending.messageId}`,
      cookie: w.sender.cookie,
    },
    { label: "/securite", path: "/securite", cookie: w.sender.cookie },
  ];

  it("keeps the canaries of both names and of every brief part inside the boxes on every page of the family", async () => {
    for (const { label, path, cookie } of pages()) {
      const { response, html } = await browse(path, cookie);
      expect(response.status, label).toBeLessThan(600);
      expectPhase6Confined(label, html, {
        shareLinks: label.startsWith("share ") || label === "/contacts",
      });
    }
  });

  it("holds exactly the five allow-listed facts before proof, the name only in the inline box, and no address", async () => {
    const { html } = await browse(`/i/${w.pending.token}`);
    const main = /<main[\s\S]*?<\/main>/.exec(html)?.[0] ?? "";
    expect(main).not.toBe("");
    const terms = [...main.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>/g)].map((m) =>
      decode((m[1] ?? "").replace(/<[^>]+>/g, "")).trim(),
    );
    expect(terms).toEqual([
      "Nom choisi par l'expéditeur, non vérifié",
      "Contenu",
      "Taille",
      "Envoyé le",
      "Lien valable jusqu'au",
    ]);
    const inline = [
      ...html.matchAll(
        /<span class="untrusted untrusted--inline"[^>]*>([\s\S]*?)<\/span>/g,
      ),
    ].map((m) => m[1]);
    expect(inline).toEqual([SENDER_NAME]);
    expect(html).not.toContain(BRIEF_CANARY);
    expect(html).not.toContain(w.sender.email);
    expect(html).not.toContain(w.pending.address);
    // The format example of the address field is not an address of anyone.
    const shown = html.replace(/placeholder="[^"]*"/g, "");
    expect(shown.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? []).toEqual([]);
    // Signed in with another address: that address, and only inside the own-account notice.
    const other = await browse(`/i/${w.pending.token}`, w.stranger.cookie);
    const noticed = other.html.replace(
      /<[^>]*data-own-account[^>]*>[\s\S]*?<\/[^>]+>/,
      "",
    );
    expect(other.html).toContain(w.stranger.email);
    expect(noticed.includes(w.stranger.email)).toBe(false);
    expect(
      noticed
        .replace(/placeholder="[^"]*"/g, "")
        .match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [],
    ).toEqual([]);
  });

  it("holds no brief text on the decision page and on the sender's confirmation page, which names the invitee only in a box", async () => {
    const decision = await browse(`/i/${w.proven.token}`, w.proven.cookie);
    for (const part of ["Lancement du site", "Mettre en ligne", BRIEF_CANARY]) {
      expect(decision.html, `decision: ${part}`).not.toContain(part);
    }
    const confirmation = await browse(
      `/contacts/demandes/${w.claimed.requestId}`,
      w.sender.cookie,
    );
    for (const part of ["Lancement du site", "Mettre en ligne", BRIEF_CANARY]) {
      expect(confirmation.html, `confirmation: ${part}`).not.toContain(part);
    }
    const { inside } = splitUntrusted(confirmation.html);
    expect(inside.join(" ")).toContain(`Inès ${INVITEE_CANARY}`);
    // The verified address of the invitee is ours to show, in full, outside any box.
    expect(confirmation.html).toContain(w.claimed.address);
  });

  it("writes no name and no brief text into the two e-mail variants", () => {
    const addresses = new Set([
      w.sender.email,
      w.claimed.address,
      w.confirmed.address,
      w.confirmedWithClaude.address,
    ]);
    const mails = testOutbox().filter((mail) => addresses.has(mail.to));
    // The request mail of every claim and the confirmation mail of the two confirmed ones.
    expect(mails.length).toBeGreaterThanOrEqual(5);
    for (const mail of mails) {
      for (const field of [mail.subject, mail.text, mail.html]) {
        for (const canary of INVITE_CANARIES) {
          expect(field, `${mail.subject}: ${canary}`).not.toContain(canary);
        }
        expect(field).not.toContain("Lancement du site");
      }
    }
  });
});
