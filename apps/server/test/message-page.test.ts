// The recipient's message page in every state (UI-SPEC P15-A to P15-D; plan 03-08 task 1): a
// metadata-only decision page, single same-origin decisions, and one honest page per closed
// state. Nothing the sender wrote may appear before the acceptance.

import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decideMessage, getRecipientView } from "../src/core/messages.ts";
import { fmtDuration, TAINT_TTL_MS } from "../src/core/policy/egress.ts";
import { recallMessage } from "../src/core/sent.ts";
import { openMessageStep } from "../src/mcp/tools/open-message.ts";
import { NOT_FOUND_TEXT } from "../src/read/model-text.ts";
import { fmtDay, fr } from "../src/ui/page.tsx";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { BASE, captureConsole, signInTestUser } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
  sha256Hex,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  seedAcceptedMessage,
} from "./helpers/phase4.ts";
import { decode, freshEmail, h1Of, page, post } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const CANARY = "CANARY-03-08";
const NBSP = "\u00a0";

interface Person {
  id: string;
  email: string;
  name: string;
  cookie: string;
}

async function person(prefix: string, name = "Personne Test"): Promise<Person> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, name, cookie };
}

interface Sent {
  id: string;
  path: string;
  sha256: string;
  sizeChars: number;
  sizeBytes: number;
}

let tag = 0;

// One brief sent through the real tool. Every call carries its own text, so no send is a repeat.
async function sendTo(
  sender: ClaudeAccount,
  recipient: { email: string },
  extra = "",
): Promise<Sent> {
  tag += 1;
  const brief = sampleBrief(`${CANARY}-${tag}${extra}`);
  const result = await callTool(sender.token, "send_message", {
    to: recipient.email,
    ...brief,
  });
  expect(result.isError).toBe(false);
  const body = result.structured as Record<string, string | number>;
  const id = String(body.messageId);
  return {
    id,
    path: `/messages/${id}`,
    sha256: String(body.sha256),
    sizeChars: Number(body.sizeChars),
    sizeBytes: Number(body.sizeBytes),
  };
}

async function messageRow(id: string) {
  return env.DB.prepare(
    "SELECT state, accepted_at, refused_at, expires_at FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{
      state: string;
      accepted_at: number | null;
      refused_at: number | null;
      expires_at: number;
    }>();
}

function hasNav(html: string): boolean {
  return html.includes('<nav class="nav"');
}

function listItems(html: string): string[] {
  return [...html.matchAll(/<li>(.*?)<\/li>/gs)].map((m) => decode(m[1] ?? ""));
}

describe("the decision page and the decisions", () => {
  let alice: ClaudeAccount;
  let bruno: Person;
  let carole: Person;

  beforeAll(async () => {
    alice = await accountWithClaude("alice-p15", "Alice Expéditrice");
    bruno = await person("bruno-p15", "Bruno Destinataire");
    carole = await person("carole-p15");
    await insertContactPair(alice.id, bruno.id);
  });

  // Bruno has processed the mail of the earlier tests, and a fresh Alice takes over before the
  // daily cap on one recipient: the caps of 04-08 are tested in limits.test.ts, and this suite
  // sends more than they allow.
  beforeEach(async () => {
    const sentSoFar = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM message WHERE sender_id = ?1 AND recipient_id = ?2",
    )
      .bind(alice.id, bruno.id)
      .first<{ n: number }>();
    if ((sentSoFar?.n ?? 0) >= 6) {
      alice = await accountWithClaude("alice-p15-next", "Alice Expéditrice");
      await insertContactPair(alice.id, bruno.id);
    }
    const waiting = await env.DB.prepare(
      "SELECT id FROM message WHERE recipient_id = ?1 AND state = 'delivered'",
    )
      .bind(bruno.id)
      .all<{ id: string }>();
    for (const row of waiting.results) {
      await decideMessage(env.DB, row.id, bruno.id, "accepted", Date.now());
    }
  });

  it("shows who sent it and nothing of the text, in the focus shell", async () => {
    const sent = await sendTo(alice, bruno);
    const { response, html, text } = await page(sent.path, bruno.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Vous avez reçu un message");
    expect(hasNav(html)).toBe(false);
    expect(text).toContain("Message envoyé par");
    expect(text).toContain(alice.email);
    // Review pass 2: at 375 px the address broke at its hyphen. Local part and « @domain » are two
    // wrapping boxes with a break opportunity between them.
    const at = alice.email.lastIndexOf("@");
    expect(html).toContain(
      `<p class="account-name"><span class="addr-part">${alice.email.slice(0, at)}</span><wbr/><span class="addr-part">${alice.email.slice(at)}</span></p>`,
    );
    expect(text).toContain(`Adresse vérifiée par ${PRODUCT}`);
    // The chosen name sits in the inline box, beside its label.
    expect(text).toContain("Nom choisi par l'expéditeur, non vérifié");
    expect(html).toMatch(
      /class="untrusted untrusted--inline"[^>]*>Alice Expéditrice</,
    );
    expect(text).toContain("Dans vos contacts depuis le");
    expect(text).toContain("Reçu le");
    expect(text).toContain("Lisible jusqu'au");
    expect(text).toContain("Taille");
    expect(text).toContain(`${sent.sizeChars} caractères`);
    expect(text).toContain(
      "Le texte du message ne s'affiche pas avant votre décision.",
    );
    expect(text).toContain("Ce qui se passe ensuite");
    expect(text).toContain(
      "Acceptez seulement si vous attendiez un message de cette adresse.",
    );
    expect(html).toMatch(/btn--primary[^>]*>\s*Accepter ce message/);
    expect(html).toMatch(/btn--secondary[^>]*>\s*Refuser ce message/);
    // The two decision items of phase 3 still say nothing about Claude; the item that explains
    // reading in Claude sits between them (plan 04-10, asserted in its own test below).
    const consequences = listItems(html).filter((item) =>
      /^Si vous (acceptez|refusez)/.test(item),
    );
    expect(consequences).toHaveLength(2);
    for (const item of consequences) {
      expect(item).not.toMatch(/claude/i);
    }
    // Nothing the sender wrote: no title, no section, no canary, no text area.
    expect(html).not.toContain(CANARY);
    expect(html).not.toContain("Lancement du site");
    // The only text area is the fixed phrase of "Ouvrir dans Claude", never a sender text.
    expect(
      html.replace(/<textarea[^>]*id="ouvrir-claude"[\s\S]*?<\/textarea>/, ""),
    ).not.toContain("<textarea");
    expect(html).toContain("<title>Message reçu — ");
  });

  it("explains between the two decisions what a read in Claude changes, with the window from the constant", async () => {
    const sent = await sendTo(alice, bruno);
    const { html } = await page(sent.path, bruno.cookie);
    const items = listItems(html).filter((item) =>
      /^(Si vous (acceptez|refusez)|Une fois accepté)/.test(item),
    );
    expect(items).toHaveLength(3);
    expect(items[0]).toMatch(/^Si vous acceptez : /);
    expect(items[1]).toBe(
      `Une fois accepté, vous pouvez aussi demander à votre Claude de le lire. Il le reçoit comme un texte écrit par quelqu'un d'autre, et tout envoi qu'il demande ensuite attend votre confirmation, pendant ${fmtDuration(TAINT_TTL_MS)} après chaque lecture.`,
    );
    expect(items[2]).toMatch(/^Si vous refusez : /);
    expect(html).not.toContain(CANARY);
  });

  it("separates thousands of the size with a no-break space", async () => {
    // One message whose size passes 1 000 characters: the figure uses U+00A0.
    const long = "x".repeat(1100);
    tag += 1;
    const result = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief(`${CANARY}-big-${tag}`),
      context: `${long} ${CANARY}-big-${tag}`,
    });
    expect(result.isError).toBe(false);
    const size = Number(result.structured?.sizeChars);
    expect(size).toBeGreaterThan(1000);
    const path = `/messages/${result.structured?.messageId}`;
    const { html } = await page(path, bruno.cookie);
    const thousands = String(Math.floor(size / 1000));
    const rest = String(size % 1000).padStart(3, "0");
    expect(html).toContain(`${thousands}${NBSP}${rest} caractères`);
  });

  it("leaves out the chosen-name row for a sender without a name", async () => {
    const sent = await sendTo(alice, bruno);
    await env.DB.prepare('UPDATE "user" SET "name" = \'\' WHERE "id" = ?1')
      .bind(alice.id)
      .run();
    try {
      const { response, text } = await page(sent.path, bruno.cookie);
      expect(response.status).toBe(200);
      expect(text).not.toContain("Nom choisi par l'expéditeur");
      expect(text).toContain(alice.email);
    } finally {
      await env.DB.prepare('UPDATE "user" SET "name" = ?2 WHERE "id" = ?1')
        .bind(alice.id, alice.name)
        .run();
    }
  });

  it("accepts once: a second accept or a refuse afterwards changes nothing", async () => {
    const sent = await sendTo(alice, bruno);
    const accepted = await post(
      `${sent.path}/accepter`,
      {},
      { cookie: bruno.cookie },
    );
    expect(accepted.status).toBe(303);
    expect(accepted.headers.get("Location")).toBe(`${sent.path}?msg=accepte`);
    const row = await messageRow(sent.id);
    expect(row?.state).toBe("accepted");
    expect(row?.accepted_at).toBeGreaterThan(0);

    const reading = await page(`${sent.path}?msg=accepte`, bruno.cookie);
    expect(reading.text).toContain("Message accepté. Il s'affiche ci-dessous.");
    expect(h1Of(reading.html)).toBe("Message reçu");

    const again = await post(
      `${sent.path}/accepter`,
      {},
      { cookie: bruno.cookie },
    );
    expect(again.headers.get("Location")).toBe(`${sent.path}?msg=deja-traite`);
    const refuse = await post(
      `${sent.path}/refuser`,
      {},
      { cookie: bruno.cookie },
    );
    expect(refuse.headers.get("Location")).toBe(`${sent.path}?msg=deja-traite`);
    expect(await messageRow(sent.id)).toEqual(row);

    const info = await page(`${sent.path}?msg=deja-traite`, bruno.cookie);
    expect(info.text).toContain(
      "Ce message avait déjà été traité depuis un autre onglet ou un autre appareil.",
    );
    // The flash only comes from the query: a plain GET shows none.
    const plain = await page(sent.path, bruno.cookie);
    expect(plain.text).not.toContain("avait déjà été traité");
    expect(plain.text).not.toContain("Message accepté. Il s'affiche");
  });

  it("changes the message once under two parallel decisions", async () => {
    const sent = await sendTo(alice, bruno);
    const answers = await Promise.all([
      post(`${sent.path}/accepter`, {}, { cookie: bruno.cookie }),
      post(`${sent.path}/refuser`, {}, { cookie: bruno.cookie }),
    ]);
    const places = answers.map((r) => r.headers.get("Location") ?? "").sort();
    expect(places.filter((l) => l.endsWith("?msg=deja-traite"))).toHaveLength(
      1,
    );
    const row = await messageRow(sent.id);
    expect(["accepted", "refused"]).toContain(row?.state);
  });

  it("refuses: a closed page with no text and no name, and it cannot be accepted any more", async () => {
    const sent = await sendTo(alice, bruno);
    const refused = await post(
      `${sent.path}/refuser`,
      {},
      { cookie: bruno.cookie },
    );
    expect(refused.status).toBe(303);
    expect(refused.headers.get("Location")).toBe(sent.path);
    const { response, html, text } = await page(sent.path, bruno.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Message refusé");
    expect(hasNav(html)).toBe(true);
    expect(text).toContain(
      "Vous avez refusé ce message. Il reste fermé : il ne peut plus être accepté.",
    );
    expect(text).toContain("De");
    expect(text).toContain(alice.email);
    expect(text).toContain("Refusé le");
    expect(text).toContain("Retour aux messages");
    expect(html).toContain('href="/messages"');
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("untrusted");
    expect(html).not.toContain(CANARY);
    expect(text).not.toContain("Alice Expéditrice");

    const late = await post(
      `${sent.path}/accepter`,
      {},
      { cookie: bruno.cookie },
    );
    expect(late.headers.get("Location")).toBe(`${sent.path}?msg=deja-traite`);
    expect((await messageRow(sent.id))?.state).toBe("refused");
  });

  it("answers the same 404 to the sender, a stranger and an unknown id, naming the signed-in address", async () => {
    const sent = await sendTo(alice, bruno);
    const unknown = "/messages/msg_AAAAAAAAAAAAAAAAAAAAAA";
    const aliceCookie = await signInTestUser(alice.email, alice.name);
    const answers = [
      { who: alice, ...(await page(sent.path, aliceCookie)) },
      { who: carole, ...(await page(sent.path, carole.cookie)) },
      { who: bruno, ...(await page(unknown, bruno.cookie)) },
    ];
    for (const answer of answers) {
      expect(answer.response.status).toBe(404);
      expect(h1Of(answer.html)).toBe("Ce message est introuvable");
      expect(answer.text).toContain(answer.who.email);
      expect(hasNav(answer.html)).toBe(true);
      expect(answer.html).toContain('aria-current="page"');
      expect(answer.html).not.toContain(CANARY);
      // « Changer de compte » is a POST form back to the same URL.
      expect(answer.html).toMatch(
        /<form method="post" action="\/deconnexion">/,
      );
      expect(answer.text).toContain("Changer de compte");
    }
    expect(answers[0]?.html).toContain(`value="${sent.path}"`);
    expect(answers[2]?.html).toContain(`value="${unknown}"`);
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    const sent = await sendTo(alice, bruno);
    const { response } = await page(sent.path);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      `/connexion?next=${encodeURIComponent(sent.path)}`,
    );
  });

  it("refuses a decision without the same-origin proof", async () => {
    const sent = await sendTo(alice, bruno);
    const refused = await post(
      `${sent.path}/accepter`,
      {},
      { cookie: bruno.cookie, withOrigin: false },
    );
    expect(refused.status).toBe(403);
    const foreign = await post(
      `${sent.path}/refuser`,
      {},
      { cookie: bruno.cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    expect((await messageRow(sent.id))?.state).toBe("delivered");
  });

  it("ignores a decision by a stranger or by the sender", async () => {
    const sent = await sendTo(alice, bruno);
    const aliceCookie = await signInTestUser(alice.email, alice.name);
    for (const cookie of [carole.cookie, aliceCookie]) {
      const answer = await post(`${sent.path}/accepter`, {}, { cookie });
      expect(answer.status).toBe(303);
      expect(answer.headers.get("Location")).toBe(sent.path);
    }
    expect((await messageRow(sent.id))?.state).toBe("delivered");
  });

  it("answers « n'est plus disponible » for a purged message that carries no closed state", async () => {
    const sent = await sendTo(alice, bruno);
    await env.DB.prepare("UPDATE message SET ciphertext = NULL WHERE id = ?1")
      .bind(sent.id)
      .run();
    const before = await messageRow(sent.id);
    const { response, html, text } = await page(sent.path, bruno.cookie);
    expect(response.status).toBe(404);
    expect(h1Of(html)).toBe("Ce message n'est plus disponible");
    expect(text).toContain("Retour aux messages");
    expect(html).toContain('href="/messages"');
    expect(html).not.toContain(CANARY);
    // A decision on such a message changes nothing and lands on that page, with no flash.
    const decision = await post(
      `${sent.path}/accepter`,
      {},
      { cookie: bruno.cookie },
    );
    expect(decision.headers.get("Location")).toBe(sent.path);
    expect(await messageRow(sent.id)).toEqual(before);
  });

  it("shows nothing from a message whose hash no longer matches", async () => {
    const sent = await sendTo(alice, bruno);
    await post(`${sent.path}/accepter`, {}, { cookie: bruno.cookie });
    await env.DB.prepare("UPDATE message SET content_sha256 = ?1 WHERE id = ?2")
      .bind("0".repeat(64), sent.id)
      .run();
    const { response, html, text } = await page(sent.path, bruno.cookie);
    expect(response.status).toBe(500);
    expect(h1Of(html)).toBe("Ce message ne peut pas être affiché");
    expect(text).toContain(
      "Son contenu ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché.",
    );
    expect(html).not.toContain(CANARY);
    expect(html).not.toContain("<textarea");
  });

  it("writes ten GETs without changing any message row", async () => {
    const sent = await sendTo(alice, bruno);
    const before = await messageRow(sent.id);
    for (let index = 0; index < 10; index += 1) {
      const { response } = await page(sent.path, bruno.cookie);
      expect(response.status).toBe(200);
    }
    expect(await messageRow(sent.id)).toEqual(before);
  });

  it("logs the decisions without any message identifier", async () => {
    const capture = captureConsole();
    try {
      const first = await sendTo(alice, bruno);
      const second = await sendTo(alice, bruno);
      await post(`${first.path}/accepter`, {}, { cookie: bruno.cookie });
      await post(`${first.path}/accepter`, {}, { cookie: bruno.cookie });
      await post(`${second.path}/refuser`, {}, { cookie: bruno.cookie });
      await page(first.path, bruno.cookie);
      const text = capture.text();
      expect(text).toContain('"messageDecision":"accepted"');
      expect(text).toContain('"messageDecision":"refused"');
      expect(text).toContain('"messageDecision":"already_decided"');
      expect(text).not.toContain("msg_");
      expect(text).not.toContain(first.id);
    } finally {
      capture.restore();
    }
  });
});

// The sender of the reading tests: a hostile display name, and briefs full of markup.
const HOSTILE_NAME = "Alice CANARY-NAME <script>alert(1)</script> & co";
const MARKUP =
  "[x](https://evil.example) ![i](https://evil.example/p.png) <b>CANARY</b>";

function untrustedBox(html: string): string {
  return (
    /<section class="untrusted"[^>]*>[\s\S]*?<\/section>/.exec(html)?.[0] ?? ""
  );
}

function copyText(html: string): string {
  const match = /<textarea[^>]*id="copie"[^>]*>([\s\S]*?)<\/textarea>/.exec(
    html,
  );
  return decode(match?.[1] ?? "");
}

// What the page says outside the box, the inline names and the copy field.
function outsideConfinement(html: string): string {
  return html
    .replace(untrustedBox(html), "")
    .replace(/<textarea[\s\S]*?<\/textarea>/g, "")
    .replace(
      /<span class="untrusted untrusted--inline"[^>]*>[\s\S]*?<\/span>/g,
      "",
    );
}

describe("the reading page after the acceptance", () => {
  let alice: ClaudeAccount;
  let bruno: Person;
  let carole: Person;
  let hostile: Sent;
  let canonical: string;
  let html: string;
  let text: string;

  async function accept(sent: Sent, who: Person = bruno): Promise<void> {
    const answer = await post(
      `${sent.path}/accepter`,
      {},
      { cookie: who.cookie },
    );
    expect(answer.status).toBe(303);
  }

  beforeAll(async () => {
    alice = await accountWithClaude("alice-read", "Alice Lectrice");
    bruno = await person("bruno-read", "Bruno Lecteur");
    carole = await person("carole-read");
    await insertContactPair(alice.id, bruno.id);
    await env.DB.prepare('UPDATE "user" SET "name" = ?2 WHERE "id" = ?1')
      .bind(alice.id, HOSTILE_NAME)
      .run();
    const brief = {
      title: `Titre ${CANARY} <i>x</i>`,
      objective: MARKUP,
      context: `Ligne un\n\nLigne deux ${CANARY}`,
      decisions: "Aucune",
      constraints: "Aucune",
      open_questions: `Quoi ? ${CANARY}`,
    };
    const result = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...brief,
    });
    expect(result.isError).toBe(false);
    const body = result.structured as Record<string, string | number>;
    hostile = {
      id: String(body.messageId),
      path: `/messages/${body.messageId}`,
      sha256: String(body.sha256),
      sizeChars: Number(body.sizeChars),
      sizeBytes: Number(body.sizeBytes),
    };
    canonical = [
      `# ${brief.title}`,
      "",
      "## Objectif",
      brief.objective,
      "",
      "## Contexte",
      brief.context,
      "",
      "## Décisions",
      brief.decisions,
      "",
      "## Contraintes",
      brief.constraints,
      "",
      "## Questions ouvertes",
      brief.open_questions,
      "",
    ].join("\n");
    await accept(hostile);
    const shown = await page(hostile.path, bruno.cookie);
    expect(shown.response.status).toBe(200);
    html = shown.html;
    text = shown.text;
  });

  it("starts with the facts, the jump links and a target for each of them", () => {
    expect(h1Of(html)).toBe("Message reçu");
    expect(html).toContain('aria-current="page"');
    for (const term of [
      "De",
      "Nom choisi par l'expéditeur, non vérifié",
      "Reçu le",
      "Accepté le",
    ]) {
      expect(html).toContain(`<dt>${term.replace("'", "&#39;")}</dt>`);
    }
    expect(html).toMatch(/<nav class="jump" aria-label="Sur cette page">/);
    for (const [target, label] of [
      ["texte", "Texte du message"],
      ["copier", "Copier ou télécharger"],
      ["verification", "Vérifier l'empreinte"],
    ] as const) {
      expect(html).toMatch(
        new RegExp(`<a href="#${target}">${label.replace("'", "&#39;")}</a>`),
      );
      expect(html).toMatch(
        new RegExp(`<h2 id="${target}">${label.replace("'", "&#39;")}</h2>`),
      );
    }
    expect(text).toContain(
      "Ce texte est affiché tel qu'il a été reçu. Les liens ne sont pas cliquables et les images ne sont pas chargées.",
    );
    // Reading comes first: the page has no primary button.
    expect(html).not.toContain("btn--primary");
  });

  // Review fix 6 (2026-12-02): a SHA-256 fingerprint is computed from the text, it is not a
  // signature (nothing proves who wrote it); the page never calls it one.
  it("explains the fingerprint without calling it a signature", () => {
    expect(text).toContain(
      "L'empreinte SHA-256 est calculée à partir du texte : si une seule lettre change, elle change aussi.",
    );
    expect(text.toLowerCase()).not.toContain("signature");
  });

  it("puts the text in a labelled, unverified box with our headings only", () => {
    const box = untrustedBox(html);
    expect(box).not.toBe("");
    expect(box).toContain('role="group"');
    expect(box).toContain('aria-labelledby="untrusted-label"');
    expect(box).toMatch(/<p id="untrusted-label" class="untrusted-label">/);
    expect(decode(box)).toMatch(
      /Écrit par\s*<span class="untrusted-who" dir="auto">/,
    );
    expect(decode(box)).toContain(`${HOSTILE_NAME}</span>`);
    expect(decode(box)).toContain(", contenu non vérifié");
    const headings = [
      ...box.matchAll(/<h3 class="untrusted-heading">(.*?)<\/h3>/g),
    ].map((m) => decode(m[1] ?? ""));
    expect(headings).toEqual([
      "Titre",
      "Objectif",
      "Contexte",
      "Décisions",
      "Contraintes",
      "Questions ouvertes",
    ]);
    expect(box.match(/<p class="untrusted-text" dir="auto">/g)).toHaveLength(6);
    // A field of « Aucune » is shown as received.
    expect(box).toContain('dir="auto">Aucune</p>');
  });

  it("renders markup and links as literal text: no link, image or tag inside the box", () => {
    const box = untrustedBox(html);
    expect(box).not.toMatch(/<a[\s>]/);
    expect(box).not.toMatch(/<img[\s>]/);
    expect(box).not.toMatch(/<(?:button|form|input|script)[\s>]/);
    expect(box).toContain("[x](https://evil.example)");
    expect(box).toContain("![i](https://evil.example/p.png)");
    expect(box).toContain("&lt;b&gt;CANARY&lt;/b&gt;");
    expect(box).not.toContain("<b>");
    expect(html).not.toContain("<script");
    expect(html).not.toMatch(/<img[\s>]/);
    expect(html).not.toMatch(/\sstyle=/);
  });

  it("keeps everything the sender wrote inside the box, the inline names and the copy field", () => {
    const outside = outsideConfinement(html);
    for (const word of [
      CANARY,
      "CANARY-NAME",
      "evil.example",
      "Quoi ?",
      "Ligne deux",
    ]) {
      expect(outside, word).not.toContain(word);
    }
    expect(outside).not.toContain("Alice CANARY");
    expect(html).toContain("<title>Message reçu — ");
    expect(outside).not.toContain("<i>");
  });

  it("gives the copy field the exact canonical text, its label and its helper", () => {
    expect(copyText(html)).toBe(canonical);
    expect(copyText(html).startsWith("# ")).toBe(true);
    const field = /<textarea[^>]*>/.exec(html)?.[0] ?? "";
    for (const attribute of [
      'id="copie"',
      "readonly",
      'rows="12"',
      'spellcheck="false"',
      'autocomplete="off"',
      'wrap="soft"',
      'dir="auto"',
      'aria-describedby="copie-aide"',
    ]) {
      expect(field, attribute).toContain(attribute);
    }
    expect(field).toMatch(/class="[^"]*\bcopyfield\b/);
    expect(html).toContain(
      '<label for="copie">Texte complet, au format Markdown</label>',
    );
    expect(html).toMatch(/<p[^>]*id="copie-aide"[^>]*>/);
    expect(text).toContain(
      "Dans le cadre, sélectionnez tout le texte (Ctrl+A ou Cmd+A), puis copiez-le (Ctrl+C ou Cmd+C). Sur mobile, appuyez longuement dans le cadre.",
    );
  });

  it("offers the download as a secondary link-button", () => {
    expect(html).toMatch(
      new RegExp(
        `<a class="btn btn--secondary" href="${hostile.path}/original.md" download[^>]*>`,
      ),
    );
    expect(text).toContain("Télécharger le fichier .md");
  });

  it("shows both fingerprints, equal to the receipt, with the file size and the two commands", async () => {
    expect(await sha256Hex(canonical)).toBe(hostile.sha256);
    expect(text).toContain("Empreinte du reçu d'envoi");
    expect(text).toContain("Empreinte recalculée à l'affichage");
    expect(html.split(`>${hostile.sha256}</code>`)).toHaveLength(3);
    expect(text).toContain("Les deux empreintes sont identiques.");
    expect(text).toContain(`Taille du fichier : ${hostile.sizeBytes} octets.`);
    expect(text).toContain(
      "L'expéditeur a reçu cette même empreinte dans le reçu de son envoi : vous pouvez la lui demander pour comparer.",
    );
    expect(text).toContain("Calculer l'empreinte vous-même");
    expect(text).toContain(`shasum -a 256 brief-${hostile.id}.md`);
    expect(text).toContain(`certutil -hashfile brief-${hostile.id}.md SHA256`);
  });

  it("has no invisible-character warning when there is none", () => {
    expect(text).not.toContain("caractère invisible");
    expect(text).not.toContain("caractères invisibles");
    expect(html).not.toContain('class="marker"');
  });

  it("marks invisible and bidi characters in the box only, and leaves the copy and the hash intact", async () => {
    const hidden = "Titre \u202E\u200B caché \u{E0001} fin";
    const result = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief(`${CANARY}-hidden`),
      title: hidden,
    });
    expect(result.isError).toBe(false);
    const path = `/messages/${result.structured?.messageId}`;
    await post(`${path}/accepter`, {}, { cookie: bruno.cookie });
    const shown = await page(path, bruno.cookie);
    const box = untrustedBox(shown.html);
    expect(box).toContain('<span class="marker">[U+202E]</span>');
    expect(box).toContain('<span class="marker">[U+200B]</span>');
    expect(box).toContain('<span class="marker">[U+E0001]</span>');
    expect(box).not.toContain("\u202E");
    expect(shown.text).toContain(
      "Ce message contient 3 caractères invisibles.",
    );
    expect(shown.text).toContain(
      "Ils sont signalés par des repères comme [U+202E]",
    );
    // The copy field and the fingerprint keep the original characters.
    const copied = copyText(shown.html);
    expect(copied).toContain(hidden);
    expect(await sha256Hex(copied)).toBe(String(result.structured?.sha256));
  });

  it("uses the singular for one invisible character", async () => {
    const result = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief(`${CANARY}-one`),
      objective: "Un\u200Bseul repère",
    });
    const path = `/messages/${result.structured?.messageId}`;
    await post(`${path}/accepter`, {}, { cookie: bruno.cookie });
    const shown = await page(path, bruno.cookie);
    expect(shown.text).toContain("Ce message contient 1 caractère invisible.");
  });

  it("serves the file to the recipient with the exact canonical text and the safe headers", async () => {
    const response = await SELF.fetch(`${BASE}${hostile.path}/original.md`, {
      headers: { Cookie: bruno.cookie },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="brief-${hostile.id}.md"`,
    );
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.text();
    expect(body).toBe(canonical);
    expect(await sha256Hex(body)).toBe(hostile.sha256);
  });

  it("refuses the file before the acceptance, after a refusal, to the sender and to a stranger", async () => {
    const delivered = await sendTo(alice, bruno);
    const refused = await sendTo(alice, bruno);
    await post(`${refused.path}/refuser`, {}, { cookie: bruno.cookie });
    const aliceCookie = await signInTestUser(alice.email, "Alice Lectrice");
    const attempts: Array<[string, string]> = [
      [`${delivered.path}/original.md`, bruno.cookie],
      [`${refused.path}/original.md`, bruno.cookie],
      [`${hostile.path}/original.md`, aliceCookie],
      [`${hostile.path}/original.md`, carole.cookie],
      ["/messages/msg_AAAAAAAAAAAAAAAAAAAAAA/original.md", bruno.cookie],
    ];
    for (const [path, cookie] of attempts) {
      const response = await SELF.fetch(`${BASE}${path}`, {
        headers: { Cookie: cookie },
      });
      expect(response.status, path).toBe(404);
      expect(response.headers.get("Content-Disposition"), path).toBeNull();
      expect(response.headers.get("Content-Type"), path).toContain("text/html");
      const body = await response.text();
      expect(body, path).not.toContain(CANARY);
      expect(body, path).not.toContain("## Objectif");
    }
    const anonymous = await SELF.fetch(`${BASE}${hostile.path}/original.md`, {
      redirect: "manual",
    });
    expect(anonymous.status).toBe(404);
  });

  it("refuses the page and the file of an accepted message past its validity", async () => {
    const sent = await sendTo(alice, bruno);
    await accept(sent);
    await env.DB.prepare("UPDATE message SET expires_at = 1000 WHERE id = ?1")
      .bind(sent.id)
      .run();
    const shown = await page(sent.path, bruno.cookie);
    expect(shown.response.status).toBe(404);
    // The expired variant of 05-03 (UI-SPEC D49) replaces the phase-3 generic wording.
    expect(h1Of(shown.html)).toBe("Ce message a expiré");
    expect(shown.html).not.toContain("<textarea");
    const file = await SELF.fetch(`${BASE}${sent.path}/original.md`, {
      headers: { Cookie: bruno.cookie },
    });
    expect(file.status).toBe(404);
    expect(file.headers.get("Content-Disposition")).toBeNull();
  });

  it("refuses the file when the stored hash no longer matches", async () => {
    const sent = await sendTo(alice, bruno);
    await accept(sent);
    await env.DB.prepare("UPDATE message SET content_sha256 = ?1 WHERE id = ?2")
      .bind("1".repeat(64), sent.id)
      .run();
    const file = await SELF.fetch(`${BASE}${sent.path}/original.md`, {
      headers: { Cookie: bruno.cookie },
    });
    expect(file.status).toBe(500);
    expect(file.headers.get("Content-Disposition")).toBeNull();
    expect(await file.text()).not.toContain(CANARY);
  });
});

// Plan 04-10 (UI-SPEC D32 and « Deltas to phase-3 pages »): the reading page of a message that a
// connected Claude has read says so, and every reading page says how to read in Claude.
describe("the reading page of a message handed to Claude", () => {
  let sender: Person;
  let reader: Person;
  let readId: string;
  let acceptedId: string;
  let readAt: number;

  beforeAll(async () => {
    sender = await person("exp-claude", "Expéditeur Transmis");
    reader = await person("dest-claude", "Destinataire Transmis");
    readAt = Date.now() - 3_600_000;
    readId = await seedAcceptedMessage(sender.id, reader.id, {
      title: "Titre lu",
      body: "Corps lu",
      state: "read",
      createdAt: readAt - 10_000,
    });
    await env.DB.prepare("UPDATE message SET read_at = ?1 WHERE id = ?2")
      .bind(readAt, readId)
      .run();
    acceptedId = await seedAcceptedMessage(sender.id, reader.id, {
      title: "Titre accepté",
      body: "Corps accepté",
      state: "accepted",
    });
  });

  it("reports readAt in the recipient view, null while nothing was read", async () => {
    const read = await getRecipientView(env.DB, readId, reader.id, Date.now());
    expect(read.kind).toBe("accepted");
    if (read.kind === "accepted") {
      expect(read.meta.readAt).toBe(readAt);
    }
    const accepted = await getRecipientView(
      env.DB,
      acceptedId,
      reader.id,
      Date.now(),
    );
    expect(accepted.kind).toBe("accepted");
    if (accepted.kind === "accepted") {
      expect(accepted.meta.readAt).toBeNull();
    }
  });

  it("adds the fact « Transmis à votre Claude le » only once the message was read", async () => {
    const read = await page(`/messages/${readId}`, reader.cookie);
    expect(read.response.status).toBe(200);
    expect(read.html).toContain("<dt>Transmis à votre Claude le</dt>");
    const day = fmtDay(readAt);
    expect(read.text).toMatch(
      new RegExp(
        `Transmis à votre Claude le</dt><dd>[^>]*>${day} à \\d{2}:\\d{2}`,
      ),
    );
    const accepted = await page(`/messages/${acceptedId}`, reader.cookie);
    expect(accepted.response.status).toBe(200);
    expect(accepted.text).not.toContain("Transmis à votre Claude");
  });

  it("records the read of a real open_message call and then shows its date", async () => {
    const a = await accountWithClaude("alice-transmis", "Alice Transmise");
    const b = await accountWithClaude("bruno-transmis", "Bruno Transmis");
    await insertContactPair(a.id, b.id);
    const { id } = await acceptedMessage(a, b);
    expect((await page(`/messages/${id}`, b.cookie)).text).not.toContain(
      "Transmis à votre Claude",
    );
    const opened = await openMessage(b.token, id);
    expect(opened.isError).toBe(false);
    const after = await page(`/messages/${id}`, b.cookie);
    expect(after.text).toContain("Transmis à votre Claude le");
    expect(after.text).not.toMatch(/\blu\b/i);
  });

  it("ends every reading page with the section « Le lire dans Claude », before the way back", async () => {
    for (const id of [readId, acceptedId]) {
      const { html, text } = await page(`/messages/${id}`, reader.cookie);
      const section = html.indexOf('<h2 id="claude">Le lire dans Claude</h2>');
      expect(section).toBeGreaterThan(-1);
      expect(text).toContain(
        `Dites à votre Claude : « Lis mes messages ${env.PRODUCT_NAME}. » Il reçoit le texte comme écrit par quelqu'un d'autre, sans les images ni les liens, et ses envois suivants attendent votre confirmation.`,
      );
      const link = html.indexOf('<a class="btn btn--link" href="/installer">');
      expect(
        decode(
          /href="\/installer">([^<]*)</.exec(html.slice(section))?.[1] ?? "",
        ),
      ).toBe("Votre Claude n'est pas encore relié ? Voir l'installation");
      const back = html.indexOf(">Retour aux messages<");
      expect(link).toBeGreaterThan(section);
      expect(back).toBeGreaterThan(link);
      expect(html.indexOf('<h2 id="verification">')).toBeLessThan(section);
    }
  });

  it("gives the jump links a fourth entry that leads to the section", async () => {
    const { html } = await page(`/messages/${readId}`, reader.cookie);
    const nav = /<nav class="jump"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
    const targets = [...nav.matchAll(/<a href="(#[a-z]+)">([^<]*)<\/a>/g)].map(
      (match) => [match[1], decode(match[2] ?? "")],
    );
    expect(targets).toEqual([
      ["#texte", "Texte du message"],
      ["#copier", "Copier ou télécharger"],
      ["#verification", "Vérifier l'empreinte"],
      ["#claude", "Le lire dans Claude"],
    ]);
  });

  it("keeps the sender's text inside the unverified box and uses « lu » in no new string", async () => {
    const { html, text } = await page(`/messages/${readId}`, reader.cookie);
    const claudeSection = html.slice(html.indexOf('<h2 id="claude">'));
    expect(claudeSection).not.toContain("Corps lu");
    expect(claudeSection).not.toContain("Titre lu");
    expect(text).not.toMatch(/\bLu dans Claude\b|\ba été lu\b|\best lu\b/i);
  });
});

// The recipient's side of a closed message and the transparency lines (plan 05-03, UI-SPEC D48,
// D49, P15-A to P15-D). Seeded messages: the page reads rows, not the send tool.
describe("the recipient's closed-message pages and lines", () => {
  const SENDER_NAME = "Nom-Sensible CANARY-05-NAME";
  const SECRET = "CANARY-05-CLOSED-BODY";
  let sender: Person;
  let reader: Person;
  let stranger: Person;

  beforeAll(async () => {
    sender = await person("p5-cl-s", SENDER_NAME);
    reader = await person("p5-cl-r", "Destinataire Fermé");
    stranger = await person("p5-cl-x");
    await insertContactPair(sender.id, reader.id);
  });

  const seed = (
    state: "delivered" | "accepted" | "read" | "refused" = "accepted",
    extra: { createdAt?: number; expiresAt?: number } = {},
  ) =>
    seedAcceptedMessage(sender.id, reader.id, {
      title: `Titre ${SECRET}`,
      body: SECRET,
      state,
      ...extra,
    });

  const closedBody = (copy: string) => decode(fr(copy));

  function factTerms(html: string): string[] {
    return [...html.matchAll(/<dt>(.*?)<\/dt>/g)].map((m) =>
      decode(m[1] ?? ""),
    );
  }

  it("shows « Ce message a été rappelé » with the three facts, in the app shell, for a message recalled before or after its acceptance", async () => {
    for (const state of ["delivered", "accepted"] as const) {
      const id = await seed(state);
      const at = Date.now();
      expect((await recallMessage(env.DB, id, sender.id, at)).changed).toBe(
        true,
      );
      const { response, html, text } = await page(
        `/messages/${id}`,
        reader.cookie,
      );
      expect(response.status, state).toBe(404);
      expect(h1Of(html), state).toBe("Ce message a été rappelé");
      expect(hasNav(html), state).toBe(true);
      expect(html, state).toContain('aria-current="page"');
      expect(text, state).toContain(
        closedBody(
          `Son expéditeur l'a rappelé le ${fmtDay(at)}. Il ne peut plus être ouvert, ni sur le web ni dans Claude, et son texte a été effacé de ${PRODUCT}.`,
        ),
      );
      expect(factTerms(html), state).toEqual(["De", "Reçu le", "Rappelé le"]);
      expect(text, state).toContain(sender.email);
      expect(text, state).toContain("Retour aux messages");
      expect(html, state).toContain('href="/messages"');
      // No text, no title, no chosen name, no field.
      for (const forbidden of [SECRET, SENDER_NAME, "<textarea", "Accepter"]) {
        expect(html, `${state} ${forbidden}`).not.toContain(forbidden);
      }
      expect(text, state).not.toContain("n'est plus disponible");
    }
  });

  it("shows « Ce message a expiré » for a stored expired message, an accepted one past its validity and a delivered one past its validity", async () => {
    const past = Date.now() - 40 * 24 * 3600 * 1000;
    const ended = Date.now() - 2 * 24 * 3600 * 1000;
    const stored = await seed("accepted");
    await env.DB.prepare(
      "UPDATE message SET state = 'expired', expires_at = ?2, ciphertext = NULL WHERE id = ?1",
    )
      .bind(stored, ended)
      .run();
    const cases: Array<[string, string, number]> = [
      ["stored expired", stored, ended],
      [
        "accepted past validity",
        await seed("accepted", { createdAt: past }),
        past + 30 * 24 * 3600 * 1000,
      ],
      [
        "delivered past validity",
        await seed("delivered", { createdAt: past }),
        past + 30 * 24 * 3600 * 1000,
      ],
    ];
    for (const [label, id, expiresAt] of cases) {
      const { response, html, text } = await page(
        `/messages/${id}`,
        reader.cookie,
      );
      expect(response.status, label).toBe(404);
      expect(h1Of(html), label).toBe("Ce message a expiré");
      expect(hasNav(html), label).toBe(true);
      expect(text, label).toContain(
        closedBody(
          `Il n'est plus lisible depuis le ${fmtDay(expiresAt)}. Il ne peut plus être ouvert, ni sur le web ni dans Claude, et son texte est effacé de ${PRODUCT}. Demandez à l'expéditeur de vous le renvoyer si besoin.`,
        ),
      );
      expect(factTerms(html), label).toEqual(["De", "Reçu le", "Expiré le"]);
      expect(text, label).toContain("Retour aux messages");
      for (const forbidden of [SECRET, SENDER_NAME, "<textarea"]) {
        expect(html, `${label} ${forbidden}`).not.toContain(forbidden);
      }
    }
  });

  it("keeps a refused message on the refusal page whatever its ciphertext, and a purged open one on the generic copy", async () => {
    const refused = await seed("refused");
    await env.DB.prepare("UPDATE message SET ciphertext = NULL WHERE id = ?1")
      .bind(refused)
      .run();
    const shown = await page(`/messages/${refused}`, reader.cookie);
    expect(shown.response.status).toBe(200);
    expect(h1Of(shown.html)).toBe("Message refusé");

    const purged = await seed("delivered");
    await env.DB.prepare("UPDATE message SET ciphertext = NULL WHERE id = ?1")
      .bind(purged)
      .run();
    const generic = await page(`/messages/${purged}`, reader.cookie);
    expect(generic.response.status).toBe(404);
    expect(h1Of(generic.html)).toBe("Ce message n'est plus disponible");
  });

  it("gives the sender and a stranger the uniform not-found page, never the closed variant", async () => {
    const id = await seed("accepted");
    await recallMessage(env.DB, id, sender.id, Date.now());
    const asSender = await page(
      `/messages/${id}`,
      await signInTestUser(sender.email, sender.name),
    );
    const asStranger = await page(`/messages/${id}`, stranger.cookie);
    for (const answer of [asSender, asStranger]) {
      expect(answer.response.status).toBe(404);
      expect(h1Of(answer.html)).toBe("Ce message est introuvable");
      expect(answer.html).not.toContain("rappelé");
      expect(factTerms(answer.html)).toEqual([]);
    }
  });

  it("answers nothing of a closed message to open_message and the download route", async () => {
    const recalled = await seed("accepted");
    await recallMessage(env.DB, recalled, sender.id, Date.now());
    const expired = await seed("accepted", {
      createdAt: Date.now() - 40 * 24 * 3600 * 1000,
    });
    for (const id of [recalled, expired]) {
      const step = await openMessageStep(
        {
          db: env.DB,
          ring: () => keyringFromEnv(env),
          userId: reader.id,
          now: Date.now(),
          base: env.PUBLIC_BASE_URL,
          productName: PRODUCT,
        },
        { id },
      );
      expect(step.result.isError).toBe(true);
      expect(JSON.stringify(step.result)).toContain(NOT_FOUND_TEXT);
      expect(JSON.stringify(step.result)).not.toContain(SECRET);
      const file = await SELF.fetch(`${BASE}/messages/${id}/original.md`, {
        headers: { Cookie: reader.cookie },
      });
      expect(file.status).toBe(404);
      expect(file.headers.get("Content-Disposition")).toBeNull();
      expect(await file.text()).not.toContain(SECRET);
    }
  });

  it("changes nothing for an accept or a refuse on a closed message and lands on the variant page without a flash", async () => {
    const recalled = await seed("delivered");
    await recallMessage(env.DB, recalled, sender.id, Date.now());
    const expired = await seed("delivered", {
      createdAt: Date.now() - 40 * 24 * 3600 * 1000,
    });
    for (const id of [recalled, expired]) {
      const before = await messageRow(id);
      for (const action of ["accepter", "refuser"]) {
        const answer = await post(
          `/messages/${id}/${action}`,
          {},
          { cookie: reader.cookie },
        );
        expect(answer.status).toBe(303);
        expect(answer.headers.get("Location")).toBe(`/messages/${id}`);
      }
      expect(await messageRow(id)).toEqual(before);
    }
  });

  it("ends the consequence list of the decision page with the transparency item, whatever else it lists", async () => {
    const id = await seed("delivered");
    const { html } = await page(`/messages/${id}`, reader.cookie);
    const items = listItems(html);
    const item = items.indexOf(
      "L'expéditeur voit si vous acceptez ou refusez ce message, et quand il est transmis à votre Claude.",
    );
    expect(item).toBeGreaterThan(0);
    expect(items[item - 1]).toMatch(/^Si vous refusez : /);
    expect(
      items.slice(item + 1).filter((i) => /^(Si vous|Une fois)/.test(i)),
    ).toEqual([]);
  });

  it("replaces the contact-since fact by « Contact » once the sender is no longer an active contact", async () => {
    const id = await seed("delivered");
    const active = await page(`/messages/${id}`, reader.cookie);
    expect(factTerms(active.html)).toContain("Dans vos contacts depuis le");
    expect(factTerms(active.html)).not.toContain("Contact");
    const view = await getRecipientView(env.DB, id, reader.id, Date.now());
    expect(view.kind === "delivered" && view.meta.senderActive).toBe(true);

    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(reader.id, sender.id)
      .run();
    try {
      const gone = await page(`/messages/${id}`, reader.cookie);
      expect(factTerms(gone.html)).not.toContain("Dans vos contacts depuis le");
      expect(factTerms(gone.html)).toContain("Contact");
      expect(gone.html).toMatch(
        /<dt>Contact<\/dt><dd>Ne fait plus partie de vos contacts<\/dd>/,
      );
      expect(gone.text).toContain(
        "L'expéditeur voit si vous acceptez ou refusez ce message",
      );
      const goneView = await getRecipientView(
        env.DB,
        id,
        reader.id,
        Date.now(),
      );
      expect(goneView.kind === "delivered" && goneView.meta.senderActive).toBe(
        false,
      );
    } finally {
      await env.DB.prepare(
        "UPDATE contact SET status = 'active' WHERE owner_id = ?1 AND contact_user_id = ?2",
      )
        .bind(reader.id, sender.id)
        .run();
    }
  });

  it("tells the reader when the text will be erased and, until Claude has it, that the sender can recall", async () => {
    const accepted = await seed("accepted");
    const read = await seed("read");
    const stored = await env.DB.prepare(
      "SELECT expires_at FROM message WHERE id = ?1",
    )
      .bind(accepted)
      .first<{ expires_at: number }>();
    const erased = decode(
      fr(
        `Ce message sera effacé de ${PRODUCT} le ${fmtDay(Number(stored?.expires_at))}. Copiez-le ou téléchargez-le si vous souhaitez le garder.`,
      ),
    );
    const recall = decode(
      fr(
        "Tant que vous ne l'avez pas transmis à votre Claude, l'expéditeur peut le rappeler.",
      ),
    );

    const first = await page(`/messages/${accepted}`, reader.cookie);
    expect(factTerms(first.html)).toContain("Lisible jusqu'au");
    // Under « Copier ou télécharger », before the copy field: the expiry line, then the recall line.
    const heading = first.html.indexOf('<h2 id="copier">');
    const field = first.html.indexOf('id="copie"');
    expect(heading).toBeGreaterThan(-1);
    expect(field).toBeGreaterThan(heading);
    const between = decode(first.html.slice(heading, field));
    expect(between).toContain(erased);
    expect(between).toContain(recall);
    expect(between.indexOf(erased)).toBeLessThan(between.indexOf(recall));

    // Once handed to Claude: the expiry line stays, the recall line is gone.
    const handed = await page(`/messages/${read}`, reader.cookie);
    expect(factTerms(handed.html)).toContain("Lisible jusqu'au");
    expect(decode(handed.html)).toContain("Ce message sera effacé de");
    expect(decode(handed.html)).not.toContain("l'expéditeur peut le rappeler");
  });
});
