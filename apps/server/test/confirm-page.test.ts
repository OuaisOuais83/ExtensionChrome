// The outbound confirmation page (plan 04-07, UI-SPEC P18): every state of /confirmer/:id, the
// order of its twelve steps, what is allowed to carry third-party text, the decided pages that never
// show the text again, the capability cases of the gate and the log line of each POST outcome.
// Pending requests are seeded directly (sealed under pnd_<id> exactly like holdSend does) so that
// every state, size and content is reachable; the end-to-end held send stays in read-tracer.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  type Brief,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
} from "@relay/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fmtDuration,
  pendingSubject,
  TAINT_TTL_MS,
} from "../src/core/policy/egress.ts";
import {
  type CAP_NUMBER,
  LIMITS,
  nextWindowStart,
  windowStart,
} from "../src/core/policy/limits.ts";
import { fmtDay, fmtInt, fmtTime } from "../src/ui/page.tsx";
import { keyringFromEnv, seal } from "../src/vault/vault.ts";
import { BASE, captureConsole, signInTestUser } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  seedAcceptedMessage,
  setDisplayName,
  tableSnapshot,
} from "./helpers/phase4.ts";
import {
  addressHtml,
  decode,
  freshEmail,
  h1Of,
  page,
  post,
  signIn,
} from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const NBSP = String.fromCharCode(0xa0);
const RLO = String.fromCodePoint(0x202e);
const ZWSP = String.fromCodePoint(0x200b);
const CANARY = "CANARY-04-CONFIRM";
const NAME_CANARY = "CANARY-04-NAME";

// What the page shows for a fixed string, as the decoded text of the test reads it.
function plain(text: string): string {
  return text.replaceAll(NBSP, " ");
}

function moment(ms: number): string {
  return plain(`${fmtDay(ms)} à ${fmtTime(ms)}`);
}

function characters(count: number): string {
  return plain(`${fmtInt(count)} ${count < 2 ? "caractère" : "caractères"}`);
}

function randomHex32(): string {
  let out = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

// Every brief is unique: an open request is unique per user, recipient and text.
let briefCounter = 0;

function briefOf(canary: string, over: Partial<Brief> = {}): Brief {
  briefCounter += 1;
  return {
    title: `Reprise du dossier ${canary}`,
    objective: `Répondre au client ${canary}`,
    context: `Le client attend une réponse.\nSecond paragraphe ${canary}`,
    decisions: `Aucune`,
    constraints: `Avant vendredi ${canary} n°${briefCounter}`,
    openQuestions: `Aucune`,
    ...over,
  };
}

interface Seed {
  userId: string;
  recipientId: string;
  contactId: string;
  brief: Brief;
  status?: "pending" | "confirmed" | "refused" | "expired";
  createdAt?: number;
  expiresAt?: number;
  decidedAt?: number | null;
  sourceSenderId?: string | null;
  sizeChars?: number;
  sha256?: string;
  idemKey?: string | null;
  unreadable?: boolean;
}

interface Seeded {
  id: string;
  canonical: string;
  sha256: string;
  sizeChars: number;
  createdAt: number;
  expiresAt: number;
}

async function seedPending(seed: Seed): Promise<Seeded> {
  const id = randomHex32();
  const canonical = canonicalBriefMarkdown(seed.brief);
  const digest = await briefDigest(canonical);
  const status = seed.status ?? "pending";
  const createdAt = seed.createdAt ?? Date.now() - 5 * 60 * 1000;
  const expiresAt = seed.expiresAt ?? Date.now() + 25 * 60 * 1000;
  let ciphertext: ArrayBuffer | null = null;
  let wrapRef: string | null = null;
  let wrap: ArrayBuffer | null = null;
  if (status === "pending" && seed.unreadable !== true) {
    const sealed = await seal(
      await keyringFromEnv(env),
      pendingSubject(id),
      JSON.stringify({ v: CANON_VERSION, ...seed.brief }),
    );
    const first = sealed.wraps[0];
    if (!first) {
      throw new Error("no wrap");
    }
    ciphertext = blob(sealed.ciphertext);
    wrapRef = first.keyRef;
    wrap = blob(first.wrapped);
  }
  await env.DB.prepare(
    `INSERT INTO pending_send
       (id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars, idem_key,
        ciphertext, wrap_ref, wrap, created_at, expires_at, status, decided_at, source_sender_id)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
  )
    .bind(
      id,
      seed.userId,
      seed.recipientId,
      seed.contactId,
      seed.sha256 ?? digest.sha256,
      seed.sizeChars ?? digest.sizeChars,
      seed.idemKey ?? null,
      ciphertext,
      wrapRef,
      wrap,
      createdAt,
      expiresAt,
      status,
      seed.decidedAt ?? (status === "pending" ? null : createdAt + 1000),
      seed.sourceSenderId ?? null,
    )
    .run();
  return {
    id,
    canonical,
    sha256: digest.sha256,
    sizeChars: digest.sizeChars,
    createdAt,
    expiresAt,
  };
}

const VOID = new Set([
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

function hasUntrustedClass(attributes: string): boolean {
  const classes = /\sclass="([^"]*)"/.exec(attributes)?.[1] ?? "";
  return classes.split(/\s+/).includes("untrusted");
}

// A small tag walker: the HTML with every element whose class list contains the token
// « untrusted » removed (outside), and those elements apart (inside).
function splitUntrusted(html: string): { outside: string; inside: string[] } {
  const inside: string[] = [];
  let outside = "";
  let cursor = 0;
  let depth = 0;
  let start = 0;
  for (const match of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const raw = match[0];
    const closing = match[1] === "/";
    const name = (match[2] ?? "").toLowerCase();
    const attributes = match[3] ?? "";
    const at = match.index ?? 0;
    const selfClosed = attributes.endsWith("/") || VOID.has(name);
    if (depth === 0) {
      if (!closing && hasUntrustedClass(attributes)) {
        outside += html.slice(cursor, at);
        start = at;
        if (selfClosed) {
          inside.push(raw);
          cursor = at + raw.length;
        } else {
          depth = 1;
        }
      }
      continue;
    }
    if (closing) {
      depth -= 1;
    } else if (!selfClosed) {
      depth += 1;
    }
    if (depth === 0) {
      inside.push(html.slice(start, at + raw.length));
      cursor = at + raw.length;
    }
  }
  outside += html.slice(cursor);
  return { outside, inside };
}

// The text of a fragment, tags replaced by a space and white space collapsed.
function strip(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function getWith(path: string, headers: Record<string, string>) {
  return SELF.fetch(`${BASE}${path}`, { redirect: "manual", headers });
}

interface PendingState {
  status: string;
  message_id: string | null;
  ciphertext: ArrayBuffer | null;
  wrap: ArrayBuffer | null;
  decided_at: number | null;
}

function stateOf(id: string): Promise<PendingState | null> {
  return env.DB.prepare(
    "SELECT status, message_id, ciphertext, wrap, decided_at FROM pending_send WHERE id = ?1",
  )
    .bind(id)
    .first<PendingState>();
}

async function simpleUser(prefix: string, name = "Personne Test") {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, cookie };
}

// The pending_decision lines the console guard let through, parsed.
function decisions(capture: { lines: string[] }): Record<string, unknown>[] {
  return capture.lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((entry) => entry.event === "pending_decision");
}

let capture: ReturnType<typeof captureConsole> | null = null;
afterEach(() => {
  capture?.restore();
  capture = null;
});

describe("confirmation page", () => {
  let a: ClaudeAccount; // the recipient of the held sends
  let b: ClaudeAccount; // the person who decides
  let bToA: string; // b's contact id for a
  let contactSince: number;
  let stranger: { id: string; email: string; cookie: string };

  function seedFor(brief: Brief, over: Partial<Seed> = {}): Promise<Seeded> {
    return seedPending({
      userId: b.id,
      recipientId: a.id,
      contactId: bToA,
      brief,
      sourceSenderId: a.id,
      ...over,
    });
  }

  beforeAll(async () => {
    a = await accountWithClaude("p4-cf-a", "Alice Destinataire");
    b = await accountWithClaude("p4-cf-b", "Bruno Décideur");
    const pair = await insertContactPair(a.id, b.id);
    bToA = pair.bToA;
    const row = await env.DB.prepare(
      "SELECT created_at FROM contact WHERE id = ?1",
    )
      .bind(bToA)
      .first<{ created_at: number }>();
    contactSince = row?.created_at ?? 0;
    stranger = await simpleUser("p4-cf-s");
  });

  describe("the pending page", () => {
    let seeded: Seeded;
    let shown: Awaited<ReturnType<typeof page>>;

    beforeAll(async () => {
      await setDisplayName(a.id, `Alice ${NAME_CANARY}`);
      seeded = await seedFor(briefOf(CANARY));
      shown = await page(`/confirmer/${seeded.id}`, b.cookie);
    });

    it("answers 200 in the focus shell, with the static title", () => {
      expect(shown.response.status).toBe(200);
      expect(h1Of(shown.html)).toBe("Confirmer cet envoi ?");
      expect(shown.html).not.toContain('class="nav"');
      const title = /<title>(.*?)<\/title>/s.exec(shown.html)?.[1] ?? "";
      expect(decode(title)).toBe(`Confirmer un envoi — ${PRODUCT}`);
    });

    it("shows the twelve steps in the order of the specification", () => {
      const text = shown.text;
      const order = [
        "Confirmer cet envoi ?",
        `Après chaque lecture, ${PRODUCT} attend votre accord`,
        "Cet envoi est destiné à",
        addressHtml(a.email),
        `Adresse vérifiée par ${PRODUCT}`,
        "Nom choisi par ce contact, non vérifié",
        "Dans vos contacts depuis le",
        "Après la lecture d'un message de",
        "Préparé le",
        "Valable jusqu'au",
        "Taille",
        "Texte qui serait envoyé",
        "Voici le texte exact, tel qu'il partirait.",
        "Écrit par votre Claude, contenu non vérifié",
        "Détails techniques",
        "Ce qui se passe ensuite",
        `Vous confirmez l'envoi de ce texte (${characters(seeded.sizeChars)}) à ${a.email}.`,
        "Annuler l'envoi",
        "Confirmer l'envoi",
        `Vous êtes connecté(e) avec ${b.email}.`,
        "Ce n'est pas vous ? Changer de compte",
        "Pourquoi cette confirmation ?",
        "Heures de Paris.",
      ];
      let previous = -1;
      for (const item of order) {
        const at = text.indexOf(item, previous + 1);
        expect(at, `« ${item} » after position ${previous}`).toBeGreaterThan(
          previous,
        );
        previous = at;
      }
    });

    it("states the facts of the request with the verified addresses", () => {
      const { outside } = splitUntrusted(shown.html);
      const facts = strip(outside);
      expect(facts).toContain(
        `Dans vos contacts depuis le ${plain(fmtDay(contactSince))}`,
      );
      expect(facts).toContain(`Après la lecture d'un message de ${a.email}`);
      expect(facts).toContain(`Préparé le ${moment(seeded.createdAt)}`);
      expect(facts).toContain(`Valable jusqu'au ${moment(seeded.expiresAt)}`);
      expect(facts).toContain(`Taille ${characters(seeded.sizeChars)}`);
      expect(shown.text).toContain(
        `la demande expire le ${moment(seeded.expiresAt)} et rien n'est envoyé`,
      );
    });

    it("explains the three outcomes", () => {
      expect(shown.text).toContain(
        `Si vous confirmez : le message part vers ${a.email}, exactement comme il est affiché. Il ne peut plus être modifié, et votre contact doit l'accepter avant de pouvoir le lire.`,
      );
      expect(shown.text).toContain(
        "Si vous annulez : rien n'est envoyé et cette demande est fermée.",
      );
    });

    it("labels the text with one fixed run and no third-party label element", () => {
      const label =
        /<p id="untrusted-label" class="untrusted-label">(.*?)<\/p>/s.exec(
          shown.html,
        )?.[1];
      expect(label).toBeDefined();
      expect(strip(label ?? "").trim()).toBe(
        "Écrit par votre Claude, contenu non vérifié",
      );
      expect(label).not.toContain("<span");
      expect(shown.html).not.toContain("untrusted-who");
      expect(shown.html).toContain('role="group"');
      expect(shown.html).toContain('aria-labelledby="untrusted-label"');
      for (const heading of [
        "Titre",
        "Objectif",
        "Contexte",
        "Décisions",
        "Contraintes",
        "Questions ouvertes",
      ]) {
        expect(shown.html).toContain(
          `<h3 class="untrusted-heading">${heading}</h3>`,
        );
      }
    });

    it("lets third-party text appear only inside untrusted elements", () => {
      const { outside, inside } = splitUntrusted(shown.html);
      expect(shown.html).toContain(NAME_CANARY);
      expect(shown.html).toContain(CANARY);
      expect(outside).not.toContain(NAME_CANARY);
      expect(outside).not.toContain(CANARY);
      expect(inside.join("")).toContain(NAME_CANARY);
      expect(inside.join("")).toContain(CANARY);
      // The six parts and the name.
      for (const part of [
        `Reprise du dossier ${CANARY}`,
        `Répondre au client ${CANARY}`,
        `Second paragraphe ${CANARY}`,
        `Avant vendredi ${CANARY}`,
      ]) {
        expect(strip(inside.join(""))).toContain(part);
      }
    });

    it("holds no link, image, form or control inside an untrusted element", () => {
      const { inside } = splitUntrusted(shown.html);
      expect(inside.length).toBeGreaterThanOrEqual(2);
      for (const fragment of inside) {
        expect(fragment).not.toMatch(
          /<(a|img|form|button|input|textarea|select|iframe|script)[\s>/]/i,
        );
      }
    });

    it("has exactly one primary button, cancel first, equal size classes, nothing destructive", () => {
      const html = shown.html;
      expect([...html.matchAll(/btn--primary/g)]).toHaveLength(1);
      expect(html).not.toContain("btn--danger");
      const cancelForm = html.indexOf(
        `<form method="post" action="/confirmer/${seeded.id}/annuler">`,
      );
      const sendForm = html.indexOf(
        `<form method="post" action="/confirmer/${seeded.id}/envoyer">`,
      );
      expect(cancelForm).toBeGreaterThan(-1);
      expect(sendForm).toBeGreaterThan(cancelForm);
      const cancelClass =
        /<button class="([^"]*)"/.exec(html.slice(cancelForm, sendForm))?.[1] ??
        "";
      const sendClass =
        /<button class="([^"]*)"/.exec(html.slice(sendForm))?.[1] ?? "";
      expect(cancelClass).toContain("btn--secondary");
      expect(sendClass).toContain("btn--primary");
      const sizeOf = (value: string) =>
        value
          .split(/\s+/)
          .filter((token) => !/^btn--(primary|secondary)$/.test(token))
          .join(" ");
      expect(sizeOf(cancelClass)).toBe(sizeOf(sendClass));
      // The two decisions are real submit buttons, no text link, no hidden field, no script.
      expect(html).not.toContain('type="hidden" name="decision"');
      expect(html).not.toContain("<script");
    });

    it("adds no shortcut around the confirmation and no extra friction", () => {
      expect(shown.text).not.toMatch(
        /toujours confirmer|tout confirmer|lever la protection|souvenir de mon choix|se souvenir/i,
      );
      expect(shown.html).not.toContain('type="checkbox"');
      expect(shown.html).not.toContain('type="text"');
      expect(shown.html).not.toContain("autofocus");
      expect(shown.text).not.toMatch(/captcha|saisissez le code|attendez \d+/i);
    });

    it("keeps the technical details and the reason closed, with the runtime durations", () => {
      const details = [...shown.html.matchAll(/<details[^>]*>/g)];
      expect(details).toHaveLength(2);
      for (const tag of details) {
        expect(tag[0]).not.toContain("open");
      }
      expect(shown.text).toContain("Empreinte SHA-256 du texte");
      expect(shown.html).toContain(seeded.sha256);
      expect(shown.text).toContain(
        "Touchez l'empreinte ou cliquez dessus pour la sélectionner, puis copiez-la.",
      );
      expect(shown.text).toContain(
        "Cette empreinte figurera dans le reçu de l'envoi et sera la même chez votre contact : si une seule lettre change, elle change aussi.",
      );
      expect(shown.text).toContain(
        `pendant ${fmtDuration(TAINT_TTL_MS)} après chaque lecture, vos envois attendent votre confirmation sur cette page.`,
      );
      expect(shown.text).toContain(
        "Un agent qui pilote votre navigateur reste toutefois une limite connue de ce contrôle.",
      );
      expect(shown.html).toContain('href="/securite#limites"');
      expect(shown.text).toContain("Lire les limites de ce contrôle");
    });

    it("offers to change account, coming back to this very page", () => {
      expect(shown.html).toContain('action="/deconnexion"');
      expect(shown.html).toContain(
        `<input type="hidden" name="next" value="/confirmer/${seeded.id}"`,
      );
    });

    it("sets the headers of the other pages", () => {
      const headers = shown.response.headers;
      expect(headers.get("Cache-Control")).toBe("no-store, no-transform");
      expect(headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(headers.get("X-Frame-Options")).toBe("DENY");
    });
  });

  describe("the warnings", () => {
    it("warns about the sender of the message read only when the recipient is that sender", async () => {
      const same = await seedFor(briefOf("same-sender"), {
        sourceSenderId: a.id,
      });
      const other = await seedFor(briefOf("other-sender"), {
        sourceSenderId: stranger.id,
      });
      const none = await seedFor(briefOf("no-sender"), {
        sourceSenderId: null,
      });
      const warning =
        "Ce contact est l'expéditeur du message que votre Claude a lu.";
      const withWarning = await page(`/confirmer/${same.id}`, b.cookie);
      expect(withWarning.text).toContain(warning);
      expect(withWarning.text).toContain(
        "Votre Claude propose de lui renvoyer ce texte. Vérifiez qu'il ne contient rien que vous ne souhaitiez lui transmettre.",
      );
      expect(withWarning.html).toContain("alert alert--warn");
      const another = await page(`/confirmer/${other.id}`, b.cookie);
      expect(another.text).not.toContain(warning);
      expect(strip(another.html)).toContain(
        `Après la lecture d'un message de ${stranger.email}`,
      );
      const absent = await page(`/confirmer/${none.id}`, b.cookie);
      expect(absent.text).not.toContain(warning);
      expect(absent.text).not.toContain("Après la lecture d'un message de");
    });

    it("counts the invisible characters, marks them in the box only and sends the text unchanged", async () => {
      const brief = briefOf("invisible", {
        context: `avant${RLO}milieu${ZWSP}après`,
      });
      const seeded = await seedFor(brief);
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(shown.text).toContain(
        "Ce texte contient 2 caractères invisibles.",
      );
      expect(shown.text).toContain(
        "Certains peuvent changer le sens de lecture du texte. Ils sont signalés par des repères comme [U+202E] dans le texte ci-dessous. Le texte envoyé sera identique à l'original, sans ces repères.",
      );
      const { outside, inside } = splitUntrusted(shown.html);
      expect(outside).not.toContain('class="marker"');
      const markers = [
        ...inside.join("").matchAll(/<span class="marker">([^<]*)<\/span>/g),
      ];
      expect(markers.map((marker) => marker[1])).toEqual([
        "[U+202E]",
        "[U+200B]",
      ]);
      expect(shown.html).toContain("alert alert--warn");

      const sent = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      expect(sent.status).toBe(303);
      const row = await env.DB.prepare(
        "SELECT m.content_sha256 AS sha FROM pending_send p JOIN message m ON m.id = p.message_id WHERE p.id = ?1",
      )
        .bind(seeded.id)
        .first<{ sha: string }>();
      expect(row?.sha).toBe(seeded.sha256);
    });

    it("says « 1 caractère invisible » for one, and shows no warning for none", async () => {
      const one = await seedFor(briefOf("one", { context: `a${RLO}b` }));
      const shownOne = await page(`/confirmer/${one.id}`, b.cookie);
      expect(shownOne.text).toContain(
        "Ce texte contient 1 caractère invisible.",
      );
      const zero = await seedFor(briefOf("zero"));
      const shownZero = await page(`/confirmer/${zero.id}`, b.cookie);
      expect(shownZero.text).not.toContain("Ce texte contient");
    });
  });

  describe("the content of the boxes", () => {
    it("renders a text of 20 000 characters in full, with no way to shorten it", async () => {
      const long = "x".repeat(19990);
      const brief: Brief = {
        title: "Long texte",
        objective: "o",
        context: `${long} FIN-DU-TEXTE-04`,
        decisions: "d",
        constraints: "c",
        openQuestions: "q",
      };
      const seeded = await seedFor(brief);
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(shown.response.status).toBe(200);
      expect(shown.html).toContain(long);
      expect(shown.html).toContain("FIN-DU-TEXTE-04");
      expect(shown.text).not.toMatch(/lire la suite|afficher plus|voir plus/i);
      expect(shown.html).not.toContain("<textarea");
      expect(shown.html).not.toContain("<script");
      expect(shown.text).toContain(
        `(${characters(seeded.sizeChars)}) à ${a.email}`,
      );
    });

    it("escapes the text: markup, links and images stay text", async () => {
      const seeded = await seedFor(
        briefOf("escape", {
          context:
            '<img src=x onerror=alert(1)> [lien](https://evil.example) ![i](https://evil.example/p.png) <a href="https://evil.example">cliquez</a>',
        }),
      );
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(shown.html).not.toContain("<img");
      expect(shown.html).not.toContain('href="https://evil.example"');
      expect(shown.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
      expect(shown.html).toContain("[lien](https://evil.example)");
    });

    it("omits the rows of a missing display name, and puts a long name and a long address in wrapping elements", async () => {
      const long = await simpleUser("p4-cf-long");
      const longEmail = `${"x".repeat(240)}@relay.invalid`;
      expect(longEmail).toHaveLength(254);
      await env.DB.prepare(
        'UPDATE "user" SET "email" = ?1, "name" = ?2 WHERE "id" = ?3',
      )
        .bind(longEmail, "N".repeat(80), long.id)
        .run();
      const pair = await insertContactPair(b.id, long.id);
      const seeded = await seedPending({
        userId: b.id,
        recipientId: long.id,
        contactId: pair.aToB,
        brief: briefOf("long"),
        sourceSenderId: null,
      });
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(shown.response.status).toBe(200);
      // Review pass 2: the local part and « @domain » are two wrapping boxes with a break
      // opportunity between them, so the address never breaks at a hyphen when it fits.
      expect(shown.html).toContain(
        `<p class="account-name"><span class="addr-part">${"x".repeat(240)}</span><wbr/><span class="addr-part">@relay.invalid</span></p>`,
      );
      expect(shown.html).toContain("N".repeat(80));
      const css = await (await SELF.fetch(`${BASE}/assets/relay.css`)).text();
      for (const selector of [
        ".account-name",
        ".facts dd",
        ".untrusted--inline",
      ]) {
        const rule = new RegExp(
          `${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`,
        ).exec(css)?.[1];
        expect(rule, selector).toBeDefined();
        expect(rule).toContain("overflow-wrap");
      }
      expect(css).toMatch(/\.facts > div\s*\{[^}]*min-width: 0/);

      // No chosen name: the row is omitted, never a placeholder.
      await env.DB.prepare('UPDATE "user" SET "name" = \'\' WHERE "id" = ?1')
        .bind(long.id)
        .run();
      const unnamed = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(unnamed.text).not.toContain("Nom choisi par ce contact");
      expect(unnamed.text).not.toMatch(/Non renseigné|Aucun nom|Inconnu/i);
    });

    it("keeps a part that only says « Aucune », in canonical order", async () => {
      const seeded = await seedFor(briefOf("aucune"));
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      const { inside } = splitUntrusted(shown.html);
      const text = strip(inside.join(""));
      const order = [
        "Titre",
        "Objectif",
        "Contexte",
        "Décisions",
        "Aucune",
        "Contraintes",
        "Questions ouvertes",
      ];
      let previous = -1;
      for (const item of order) {
        const at = text.indexOf(item, previous + 1);
        expect(at, item).toBeGreaterThan(previous);
        previous = at;
      }
    });

    it("reads « 1 caractère » and « 2 caractères » through the plural helper", async () => {
      const one = await seedFor(briefOf("size-one"), { sizeChars: 1 });
      const two = await seedFor(briefOf("size-two"), { sizeChars: 2 });
      const shownOne = await page(`/confirmer/${one.id}`, b.cookie);
      const shownTwo = await page(`/confirmer/${two.id}`, b.cookie);
      expect(strip(shownOne.html)).toContain("Taille 1 caractère");
      expect(shownOne.text).toContain(`(1 caractère) à ${a.email}`);
      expect(strip(shownTwo.html)).toContain("Taille 2 caractères");
    });
  });

  describe("the decided pages", () => {
    function expectPlainDecidedPage(
      shown: Awaited<ReturnType<typeof page>>,
      heading: string,
    ) {
      expect(h1Of(shown.html)).toBe(heading);
      expect(shown.html).toContain('class="nav"');
      expect(shown.html).not.toContain("btn--primary");
      expect(shown.html).not.toContain("untrusted");
      expect(shown.text).not.toContain(CANARY);
      expect(shown.text).not.toContain("Confirmer l'envoi");
    }

    it("shows a confirmed request with its departure date, never the text again", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const sent = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      expect(sent.status).toBe(303);
      expect(sent.headers.get("Location")).toBe(
        "/envois-en-attente?msg=envoye",
      );
      const message = await env.DB.prepare(
        "SELECT m.created_at AS at FROM pending_send p JOIN message m ON m.id = p.message_id WHERE p.id = ?1",
      )
        .bind(seeded.id)
        .first<{ at: number }>();
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(shown.response.status).toBe(200);
      expectPlainDecidedPage(shown, "Cet envoi a déjà été confirmé");
      expect(shown.text).toContain(
        `Il est parti le ${moment(message?.at ?? 0)}. Il n'y a plus rien à faire.`,
      );
      expect(shown.text).toContain("Destinataire");
      expect(shown.text).toContain(a.email);
      expect(strip(shown.html)).toContain(
        `Taille ${characters(seeded.sizeChars)}`,
      );
      expect(shown.html).toContain('href="/messages"');
      expect(shown.text).toContain("Retour aux messages");
    });

    it("shows a cancelled request", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const cancelled = await post(
        `/confirmer/${seeded.id}/annuler`,
        {},
        { cookie: b.cookie },
      );
      expect(cancelled.status).toBe(303);
      expect(cancelled.headers.get("Location")).toBe(
        "/envois-en-attente?msg=annule",
      );
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(shown.response.status).toBe(200);
      expectPlainDecidedPage(shown, "Cet envoi a été annulé");
      expect(shown.text).toContain(
        "Rien n'est parti. Si vous en avez encore besoin, demandez à votre Claude de le préparer à nouveau.",
      );
    });

    it("shows an expired request, whether the sweep ran or not, and writes the expiry", async () => {
      const past = Date.now() - 60 * 1000;
      const open = await seedFor(briefOf(CANARY), { expiresAt: past });
      const swept = await seedFor(briefOf(CANARY), {
        status: "expired",
        expiresAt: past,
      });
      for (const seeded of [open, swept]) {
        const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
        expect(shown.response.status).toBe(200);
        expectPlainDecidedPage(shown, "Cette demande a expiré");
        expect(shown.text).toContain(
          `Elle n'était valable que jusqu'au ${moment(past)}. Rien n'est parti. Demandez à votre Claude de préparer l'envoi à nouveau.`,
        );
      }
      const state = await stateOf(open.id);
      expect(state?.status).toBe("expired");
      expect(state?.ciphertext).toBeNull();
      expect(state?.wrap).toBeNull();
    });

    it("lands on the expired page when the request expires while the page is open", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const before = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(h1Of(before.html)).toBe("Confirmer cet envoi ?");
      await env.DB.prepare(
        "UPDATE pending_send SET expires_at = ?1 WHERE id = ?2",
      )
        .bind(Date.now() - 1000, seeded.id)
        .run();
      const messages = await countRows("message", "sender_id = ?1", [b.id]);
      const late = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      expect(late.status).toBe(303);
      expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(
        messages,
      );
      const after = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(h1Of(after.html)).toBe("Cette demande a expiré");
    });

    it("answers 409 when the recipient is no longer a contact, closes the request and sends nothing", async () => {
      const gone = await simpleUser("p4-cf-gone");
      const pair = await insertContactPair(b.id, gone.id);
      const seeded = await seedPending({
        userId: b.id,
        recipientId: gone.id,
        contactId: pair.aToB,
        brief: briefOf(CANARY),
      });
      await env.DB.prepare(
        "UPDATE contact SET status = 'removed' WHERE id = ?1",
      )
        .bind(pair.aToB)
        .run();
      const messages = await countRows("message", "sender_id = ?1", [b.id]);
      const refused = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      const html = await refused.text();
      expect(refused.status).toBe(409);
      expect(h1Of(html)).toBe("Cet envoi ne peut plus partir");
      expect(decode(html)).toContain(
        "Ce destinataire n'est plus l'un de vos contacts. Rien n'est parti.",
      );
      expect(html).toContain('href="/contacts"');
      expect(decode(html)).toContain("Voir mes contacts");
      expect(html).not.toContain("btn--primary");
      expect(decode(html)).not.toContain(CANARY);
      expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(
        messages,
      );
      const state = await stateOf(seeded.id);
      expect(state?.status).toBe("refused");
      expect(state?.ciphertext).toBeNull();
      const again = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(again.response.status).toBe(200);
      expect(h1Of(again.html)).toBe("Cet envoi a été annulé");
    });

    it("refuses to display a text whose hash differs, and nothing can be sent", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      await env.DB.prepare(
        "UPDATE pending_send SET content_sha256 = ?1 WHERE id = ?2",
      )
        .bind("a".repeat(64), seeded.id)
        .run();
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(shown.response.status).toBe(500);
      expect(h1Of(shown.html)).toBe("Ce texte ne peut pas être affiché");
      expect(shown.text).toContain(
        "Il ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché et rien n'est envoyé. Demandez à votre Claude de préparer l'envoi à nouveau.",
      );
      expect(shown.text).not.toContain(CANARY);
      expect(shown.html).not.toContain("untrusted");
      expect(shown.html).not.toContain("btn--primary");
      // The sentence is in an error alert directly under the title.
      const afterTitle = shown.html.slice(
        shown.html.indexOf("</h1>") + "</h1>".length,
      );
      expect(
        afterTitle.trimStart().startsWith('<div class="alert alert--error"'),
      ).toBe(true);
      expect(afterTitle).toContain('role="alert"');
      expect(shown.text).toContain("Retour aux messages");

      const messages = await countRows("message", "sender_id = ?1", [b.id]);
      const sent = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      expect(sent.status).toBe(500);
      expect(decode(await sent.text())).not.toContain(CANARY);
      expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(
        messages,
      );
      expect((await stateOf(seeded.id))?.status).toBe("pending");
    });

    it("shows the same page when the sealed payload cannot be opened", async () => {
      const seeded = await seedFor(briefOf(CANARY), { unreadable: true });
      const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
      expect(shown.response.status).toBe(500);
      expect(h1Of(shown.html)).toBe("Ce texte ne peut pas être affiché");
      expect(shown.text).not.toContain(CANARY);
    });
  });

  describe("the uniform 404", () => {
    it("is the same page for an unknown, a foreign and a malformed id, naming the signed-in address", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const unknown = await page(`/confirmer/${"0".repeat(32)}`, b.cookie);
      const foreign = await page(`/confirmer/${seeded.id}`, stranger.cookie);
      const malformed = await page("/confirmer/pas-un-identifiant", b.cookie);
      const foreignAgain = await page(
        `/confirmer/${"1".repeat(32)}`,
        stranger.cookie,
      );
      for (const attempt of [unknown, foreign, malformed, foreignAgain]) {
        expect(attempt.response.status).toBe(404);
        expect(h1Of(attempt.html)).toBe("Cet envoi est introuvable");
        expect(attempt.text).not.toContain(CANARY);
        expect(attempt.html).not.toContain("btn--primary");
        expect(attempt.text).toContain("Changer de compte");
      }
      expect(unknown.text).toContain(
        `Il n'existe pas, ou il n'est pas lié au compte ${b.email}. Si vous avez plusieurs comptes, connectez-vous avec celui de votre Claude.`,
      );
      expect(foreign.text).toContain(`au compte ${stranger.email}`);
      // Same bytes once the address and the requested id are set aside.
      const normalise = (value: string, email: string) =>
        value
          .replaceAll(email, "EMAIL")
          .replace(/\/confirmer\/[0-9a-f]{32}/g, "/confirmer/ID");
      expect(normalise(foreign.html, stranger.email)).toBe(
        normalise(foreignAgain.html, stranger.email),
      );
      expect(normalise(unknown.html, b.email)).toBe(
        normalise(
          (await page(`/confirmer/${"2".repeat(32)}`, b.cookie)).html,
          b.email,
        ),
      );
      expect(h1Of(malformed.html)).toBe(h1Of(unknown.html));
      // The action posts to /deconnexion and comes back to this URL.
      expect(unknown.html).toContain('action="/deconnexion"');
      expect(unknown.html).toContain(
        `<input type="hidden" name="next" value="/confirmer/${"0".repeat(32)}"`,
      );
    });
  });

  describe("sessions and tokens", () => {
    it("sends a visitor without a session to the sign-in page, and ignores a bearer token", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const expected = `/connexion?next=${encodeURIComponent(`/confirmer/${seeded.id}`)}`;
      const visitor = await page(`/confirmer/${seeded.id}`);
      expect(visitor.response.status).toBe(302);
      expect(visitor.response.headers.get("Location")).toBe(expected);
      const bearer = await getWith(`/confirmer/${seeded.id}`, {
        Authorization: `Bearer ${b.token}`,
      });
      expect(bearer.status).toBe(302);
      expect(bearer.headers.get("Location")).toBe(expected);
      const bearerPost = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { headers: { Authorization: `Bearer ${b.token}` } },
      );
      expect(bearerPost.status).toBe(302);
      expect((await stateOf(seeded.id))?.status).toBe("pending");
    });

    it("gives a 404 to the bearer of one account holding the cookie of another", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const mixed = await getWith(`/confirmer/${seeded.id}`, {
        Authorization: `Bearer ${b.token}`,
        Cookie: stranger.cookie,
      });
      expect(mixed.status).toBe(404);
      expect(decode(await mixed.text())).not.toContain(CANARY);
    });

    it("sends a session without a name to the welcome step, coming back here", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const unnamed = await signIn();
      const response = await page(`/confirmer/${seeded.id}`, unnamed.cookie);
      expect(response.response.status).toBe(302);
      expect(response.response.headers.get("Location")).toBe(
        `/bienvenue?next=${encodeURIComponent(`/confirmer/${seeded.id}`)}`,
      );
    });
  });

  describe("the capabilities of the gate", () => {
    it("leaves the tables identical after ten GETs", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const before = await tableSnapshot(["pending_send", "message"]);
      for (let index = 0; index < 10; index += 1) {
        const shown = await page(`/confirmer/${seeded.id}`, b.cookie);
        expect(shown.response.status).toBe(200);
      }
      expect(await tableSnapshot(["pending_send", "message"])).toBe(before);
    });

    it("refuses a foreign Origin with a 403 and changes nothing", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const before = await tableSnapshot(["pending_send", "message"]);
      for (const action of ["envoyer", "annuler"]) {
        const refused = await post(
          `/confirmer/${seeded.id}/${action}`,
          {},
          { cookie: b.cookie, headers: { Origin: "https://evil.example" } },
        );
        expect(refused.status).toBe(403);
        const missing = await post(
          `/confirmer/${seeded.id}/${action}`,
          {},
          { cookie: b.cookie, withOrigin: false },
        );
        expect(missing.status).toBe(403);
      }
      expect(await tableSnapshot(["pending_send", "message"])).toBe(before);
    });

    it("sends one message for two simultaneous confirmations", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      capture = captureConsole();
      const both = await Promise.all([
        post(`/confirmer/${seeded.id}/envoyer`, {}, { cookie: b.cookie }),
        post(`/confirmer/${seeded.id}/envoyer`, {}, { cookie: b.cookie }),
      ]);
      expect(both.map((response) => response.status)).toEqual([303, 303]);
      expect(
        await countRows(
          "message",
          "id = (SELECT message_id FROM pending_send WHERE id = ?1)",
          [seeded.id],
        ),
      ).toBe(1);
      expect((await stateOf(seeded.id))?.status).toBe("confirmed");
      const lines = decisions(capture).map((entry) => entry.pendingDecision);
      expect([...lines].sort()).toEqual(["already_decided", "confirmed"]);
    });

    it("keeps a confirmed request confirmed when it is cancelled afterwards", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      await post(`/confirmer/${seeded.id}/envoyer`, {}, { cookie: b.cookie });
      const messages = await countRows("message", "sender_id = ?1", [b.id]);
      const cancel = await post(
        `/confirmer/${seeded.id}/annuler`,
        {},
        { cookie: b.cookie },
      );
      expect(cancel.status).toBe(303);
      expect((await stateOf(seeded.id))?.status).toBe("confirmed");
      expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(
        messages,
      );
    });

    it("sends nothing when a cancelled request is confirmed afterwards", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      await post(`/confirmer/${seeded.id}/annuler`, {}, { cookie: b.cookie });
      const messages = await countRows("message", "sender_id = ?1", [b.id]);
      const confirm = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      expect(confirm.status).toBe(303);
      expect((await stateOf(seeded.id))?.status).toBe("refused");
      expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(
        messages,
      );
    });

    it("lets another account decide nothing", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      const messages = await countRows("message");
      const attempt = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: stranger.cookie },
      );
      expect(attempt.status).toBe(404);
      const cancel = await post(
        `/confirmer/${seeded.id}/annuler`,
        {},
        { cookie: stranger.cookie },
      );
      expect(cancel.status).toBe(404);
      expect(await countRows("message")).toBe(messages);
      expect((await stateOf(seeded.id))?.status).toBe("pending");
    });
  });

  describe("the log line of each decision", () => {
    function exactlyOne(
      lines: Record<string, unknown>[],
      value: string,
      status: number,
    ) {
      expect(lines).toEqual([
        {
          event: "pending_decision",
          pendingDecision: value,
          method: "POST",
          route: "/confirmer/:id/:action",
          status,
        },
      ]);
    }

    it("logs confirmed, then already_decided, then cancelled, one line per POST", async () => {
      const seeded = await seedFor(briefOf(CANARY));
      capture = captureConsole();
      await post(`/confirmer/${seeded.id}/envoyer`, {}, { cookie: b.cookie });
      exactlyOne(decisions(capture), "confirmed", 303);
      capture.lines.length = 0;
      await post(`/confirmer/${seeded.id}/envoyer`, {}, { cookie: b.cookie });
      exactlyOne(decisions(capture), "already_decided", 303);
      capture.lines.length = 0;

      const second = await seedFor(briefOf("second"));
      await post(`/confirmer/${second.id}/annuler`, {}, { cookie: b.cookie });
      exactlyOne(decisions(capture), "cancelled", 303);
      capture.lines.length = 0;
      await post(`/confirmer/${second.id}/annuler`, {}, { cookie: b.cookie });
      exactlyOne(decisions(capture), "already_decided", 303);
      expect(capture.text()).not.toContain(CANARY);
      expect(capture.text()).not.toContain(seeded.id);
      expect(capture.text()).not.toContain(a.email);
    });

    it("logs expired, origin_refused, not_found, recipient_invalid and content_mismatch", async () => {
      capture = captureConsole();
      const expired = await seedFor(briefOf(CANARY), {
        expiresAt: Date.now() - 1000,
      });
      await post(`/confirmer/${expired.id}/envoyer`, {}, { cookie: b.cookie });
      exactlyOne(decisions(capture), "expired", 303);
      capture.lines.length = 0;

      const open = await seedFor(briefOf(CANARY));
      const refused = await post(
        `/confirmer/${open.id}/annuler`,
        {},
        { cookie: b.cookie, headers: { Origin: "https://evil.example" } },
      );
      expect(refused.status).toBe(403);
      exactlyOne(decisions(capture), "origin_refused", 403);
      capture.lines.length = 0;

      const missing = await post(
        `/confirmer/${"3".repeat(32)}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      expect(missing.status).toBe(404);
      exactlyOne(decisions(capture), "not_found", 404);
      capture.lines.length = 0;

      const tampered = await seedFor(briefOf(CANARY));
      await env.DB.prepare(
        "UPDATE pending_send SET content_sha256 = ?1 WHERE id = ?2",
      )
        .bind("b".repeat(64), tampered.id)
        .run();
      const mismatch = await post(
        `/confirmer/${tampered.id}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      expect(mismatch.status).toBe(500);
      exactlyOne(decisions(capture), "content_mismatch", 500);
      capture.lines.length = 0;

      const gone = await simpleUser("p4-cf-gone2");
      const pair = await insertContactPair(b.id, gone.id);
      const orphan = await seedPending({
        userId: b.id,
        recipientId: gone.id,
        contactId: pair.aToB,
        brief: briefOf(CANARY),
      });
      await env.DB.prepare(
        "UPDATE contact SET status = 'removed' WHERE id = ?1",
      )
        .bind(pair.aToB)
        .run();
      const invalid = await post(
        `/confirmer/${orphan.id}/envoyer`,
        {},
        { cookie: b.cookie },
      );
      expect(invalid.status).toBe(409);
      exactlyOne(decisions(capture), "recipient_invalid", 409);
      expect(capture.text()).not.toContain(CANARY);
    });

    it("logs duplicate when the same text had already been sent", async () => {
      const c = await accountWithClaude("p4-cf-c", "Clara Émettrice");
      const d = await accountWithClaude("p4-cf-d", "Denis Destinataire");
      const pair = await insertContactPair(c.id, d.id);
      const brief = sampleBrief("CANARY-04-DUP");
      const sent = await callTool(c.token, "send_message", {
        to: d.email,
        ...brief,
      });
      expect(sent.isError).toBe(false);
      expect(sent.structured?.status).toBe("sent");
      const seeded = await seedPending({
        userId: c.id,
        recipientId: d.id,
        contactId: pair.aToB,
        brief: {
          title: String(brief.title),
          objective: String(brief.objective),
          context: String(brief.context),
          decisions: String(brief.decisions),
          constraints: String(brief.constraints),
          openQuestions: String(brief.open_questions),
        },
      });
      capture = captureConsole();
      const before = await countRows("message", "sender_id = ?1", [c.id]);
      const confirmed = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: c.cookie },
      );
      expect(confirmed.status).toBe(303);
      exactlyOne(decisions(capture), "duplicate", 303);
      expect(await countRows("message", "sender_id = ?1", [c.id])).toBe(before);
      expect((await stateOf(seeded.id))?.status).toBe("confirmed");
    });
  });
});

// A held send confirmed beyond a cap of the account (plan 04-08, UI-SPEC « Limit at confirmation »):
// the same caps as the tool, a 409 page, the request kept, the time when a retry is possible.
describe("a cap at confirmation", () => {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const LEAD = "L'envoi n'a pas pu partir.";
  let recipient: { id: string; email: string; cookie: string };

  beforeAll(async () => {
    recipient = await simpleUser("p4-cap-r");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // A decider with an active contact to the shared recipient and a request held for it.
  async function held(
    prefix: string,
    at: { createdAt: number; expiresAt: number },
  ) {
    const decider = await simpleUser(prefix);
    const pair = await insertContactPair(decider.id, recipient.id);
    const seeded = await seedPending({
      userId: decider.id,
      recipientId: recipient.id,
      contactId: pair.aToB,
      brief: briefOf(CANARY),
      ...at,
    });
    return { decider, seeded };
  }

  // « à partir de 15:00 », or « à partir de demain 00:00 » when the Paris day is another one.
  function fromText(retryAt: number, now: number): string {
    return `${fmtDay(retryAt) === fmtDay(now) ? "" : "demain "}${fmtTime(retryAt)}`;
  }

  function bucket(key: string, start: number, count: number) {
    return env.DB.prepare(
      "INSERT INTO rate_bucket(key, window_start, count) VALUES (?1, ?2, ?3)",
    )
      .bind(key, start, count)
      .run();
  }

  async function countOf(key: string, start: number): Promise<number> {
    const row = await env.DB.prepare(
      "SELECT count FROM rate_bucket WHERE key = ?1 AND window_start = ?2",
    )
      .bind(key, start)
      .first<{ count: number }>();
    return row?.count ?? 0;
  }

  function limitLines(lines: string[]): Record<string, unknown>[] {
    return lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.event === "rate_limit");
  }

  // What every refused confirmation shows and keeps, whatever the code.
  async function expectRefusedPage(
    response: Response,
    seeded: Seeded,
    sentences: string[],
  ): Promise<string> {
    expect(response.status).toBe(409);
    const html = await response.text();
    const text = plain(strip(html));
    expect(text).toContain(LEAD);
    for (const sentence of sentences) {
      expect(text).toContain(plain(sentence));
    }
    // An Alert error first in <main>, focused, before the heading.
    const mainAt = html.indexOf("<main");
    const alertAt = html.indexOf('role="alert"');
    expect(mainAt).toBeGreaterThan(-1);
    expect(alertAt).toBeGreaterThan(mainAt);
    expect(alertAt).toBeLessThan(html.indexOf("<h1"));
    const tag = /<div class="alert alert--error"[^>]*>/.exec(html)?.[0] ?? "";
    expect(tag).toContain('tabindex="-1"');
    expect(tag).toContain("autofocus");
    // The request is kept and can be confirmed again: its form is there, its button enabled.
    expect(html).toContain(`action="/confirmer/${seeded.id}/envoyer"`);
    expect(html).not.toMatch(/<button[^>]*disabled/);
    const state = await stateOf(seeded.id);
    expect(state?.status).toBe("pending");
    expect(state?.ciphertext).not.toBeNull();
    expect(html).not.toMatch(/https?:\/\/(?!localhost)/);
    return text;
  }

  it("refuses at the hourly cap, shows the retry hour and keeps the request", async () => {
    const t = windowStart(Date.now(), "hour") + 50 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t);
    const { decider, seeded } = await held("p4-cap-h", {
      createdAt: t - 5 * MINUTE,
      expiresAt: t + 25 * MINUTE,
    });
    await bucket(
      `u:${decider.id}:send:hour`,
      windowStart(t, "hour"),
      LIMITS.sendsPerHour,
    );
    capture = captureConsole();
    const response = await post(
      `/confirmer/${seeded.id}/envoyer`,
      {},
      { cookie: decider.cookie },
    );
    const next = nextWindowStart(t, "hour");
    await expectRefusedPage(response, seeded, [
      "Votre compte a atteint sa limite de 10 envois par heure.",
      `Rien n'est parti. Vous pourrez confirmer à nouveau à partir de ${fromText(next, t)}, tant que cette demande reste valable.`,
    ]);
    expect(await countRows("message", "sender_id = ?1", [decider.id])).toBe(0);
    expect(
      await countOf(`u:${decider.id}:send:hour`, windowStart(t, "hour")),
    ).toBe(10);
    // One decision line and one cap line, codes only.
    expect(decisions(capture)).toEqual([
      {
        event: "pending_decision",
        pendingDecision: "refused_cap",
        method: "POST",
        route: "/confirmer/:id/:action",
        status: 409,
      },
    ]);
    expect(limitLines(capture.lines)).toEqual([
      { event: "rate_limit", limitCode: "limite_envois_heure" },
    ]);
    expect(capture.text()).not.toContain(CANARY);
    expect(capture.text()).not.toContain(seeded.id);

    // When the window opens, the same request goes through.
    vi.setSystemTime(next + MINUTE);
    const retried = await post(
      `/confirmer/${seeded.id}/envoyer`,
      {},
      { cookie: decider.cookie },
    );
    expect(retried.status).toBe(303);
    expect((await stateOf(seeded.id))?.status).toBe("confirmed");
    expect(await countRows("message", "sender_id = ?1", [decider.id])).toBe(1);
  });

  it("says the request will have expired when the retry is after its validity", async () => {
    const t = windowStart(Date.now(), "hour") + 10 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t);
    const { decider, seeded } = await held("p4-cap-e", {
      createdAt: t - 5 * MINUTE,
      expiresAt: t + 25 * MINUTE,
    });
    await bucket(
      `u:${decider.id}:send:hour`,
      windowStart(t, "hour"),
      LIMITS.sendsPerHour,
    );
    const response = await post(
      `/confirmer/${seeded.id}/envoyer`,
      {},
      { cookie: decider.cookie },
    );
    await expectRefusedPage(response, seeded, [
      "Votre compte a atteint sa limite de 10 envois par heure.",
      "Rien n'est parti. Cette demande aura expiré : demandez à votre Claude de préparer l'envoi à nouveau.",
    ]);
  });

  it("uses « demain » for a daily retry that falls on another Paris day", async () => {
    // Noon UTC: the next UTC midnight is the next day in Paris. A real request lives 30 minutes, so
    // this validity is seeded to reach it.
    const t = windowStart(Date.now(), "day") + 12 * HOUR;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t);
    const next = nextWindowStart(t, "day");
    const cases: {
      code: keyof typeof CAP_NUMBER;
      seed: (id: string, recipientId: string) => Promise<unknown>;
      sentence: string;
    }[] = [
      {
        code: "limite_envois_jour",
        seed: (id) =>
          bucket(`u:${id}:send:day`, windowStart(t, "day"), LIMITS.sendsPerDay),
        sentence: "Votre compte a atteint sa limite de 30 envois par jour.",
      },
      {
        code: "limite_destinataire",
        seed: (id, recipientId) =>
          bucket(
            `u:${id}:to:${recipientId}:day`,
            windowStart(t, "day"),
            LIMITS.sendsPerRecipientPerDay,
          ),
        sentence:
          "Votre compte a atteint sa limite de 10 envois par jour vers ce contact.",
      },
      {
        code: "limite_destinataires_jour",
        seed: async (id) => {
          for (
            let index = 0;
            index < LIMITS.distinctRecipientsPerDay;
            index += 1
          ) {
            await env.DB.prepare(
              "INSERT INTO send_fanout(sender, day, recipient) VALUES (?1, ?2, ?3)",
            )
              .bind(id, windowStart(t, "day"), `other-${index}`)
              .run();
          }
        },
        sentence:
          "Votre compte a atteint sa limite de 10 destinataires différents par jour.",
      },
    ];
    for (const entry of cases) {
      const { decider, seeded } = await held(
        `p4-cap-${entry.code.slice(7, 12)}`,
        {
          createdAt: t - 5 * MINUTE,
          expiresAt: next + HOUR,
        },
      );
      await entry.seed(decider.id, recipient.id);
      capture = captureConsole();
      const response = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: decider.cookie },
      );
      await expectRefusedPage(response, seeded, [
        entry.sentence,
        `Rien n'est parti. Vous pourrez confirmer à nouveau à partir de demain ${fmtTime(next)}, tant que cette demande reste valable.`,
      ]);
      expect(limitLines(capture.lines)).toEqual([
        { event: "rate_limit", limitCode: entry.code },
      ]);
      capture.restore();
      capture = null;
    }
  });

  it("names the hour without « demain » when the retry is the same Paris day", async () => {
    // 23:40 UTC is past midnight in Paris: the next UTC midnight is later the same Paris day.
    const t = windowStart(Date.now(), "day") + 23 * HOUR + 40 * MINUTE;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t);
    const { decider, seeded } = await held("p4-cap-s", {
      createdAt: t - 5 * MINUTE,
      expiresAt: t + 25 * MINUTE,
    });
    await bucket(
      `u:${decider.id}:send:day`,
      windowStart(t, "day"),
      LIMITS.sendsPerDay,
    );
    const response = await post(
      `/confirmer/${seeded.id}/envoyer`,
      {},
      { cookie: decider.cookie },
    );
    const next = nextWindowStart(t, "day");
    expect(fmtDay(next)).toBe(fmtDay(t));
    const text = await expectRefusedPage(response, seeded, [
      "Votre compte a atteint sa limite de 30 envois par jour.",
      `Rien n'est parti. Vous pourrez confirmer à nouveau à partir de ${fmtTime(next)}, tant que cette demande reste valable.`,
    ]);
    expect(text).not.toContain("à partir de demain");
  });

  it("refuses when five messages of the account already wait at the contact", async () => {
    const { decider, seeded } = await held("p4-cap-w", {
      createdAt: Date.now() - 5 * MINUTE,
      expiresAt: Date.now() + 25 * MINUTE,
    });
    for (let index = 0; index < LIMITS.waitingPerRecipient; index += 1) {
      await seedAcceptedMessage(decider.id, recipient.id, {
        title: `En attente ${index}`,
        body: "texte",
        state: "delivered",
      });
    }
    capture = captureConsole();
    const response = await post(
      `/confirmer/${seeded.id}/envoyer`,
      {},
      { cookie: decider.cookie },
    );
    await expectRefusedPage(response, seeded, [
      "5 messages de votre compte attendent déjà l'acceptation de ce contact.",
      "Rien n'est parti. Vous pourrez confirmer à nouveau quand ce contact aura traité vos messages, tant que cette demande reste valable.",
    ]);
    expect(await countRows("message", "sender_id = ?1", [decider.id])).toBe(5);
    expect(limitLines(capture.lines)).toEqual([
      { event: "rate_limit", limitCode: "limite_en_attente_destinataire" },
    ]);
    // The slots of the refused confirmation were given back.
    expect(
      await countOf(
        `u:${decider.id}:send:hour`,
        windowStart(Date.now(), "hour"),
      ),
    ).toBe(0);
  });

  it("takes one slot for two simultaneous confirmations and none for a closed request", async () => {
    const { decider, seeded } = await held("p4-cap-c", {
      createdAt: Date.now() - 5 * MINUTE,
      expiresAt: Date.now() + 25 * MINUTE,
    });
    const both = await Promise.all([
      post(`/confirmer/${seeded.id}/envoyer`, {}, { cookie: decider.cookie }),
      post(`/confirmer/${seeded.id}/envoyer`, {}, { cookie: decider.cookie }),
    ]);
    expect(both.map((response) => response.status)).toEqual([303, 303]);
    const start = windowStart(Date.now(), "hour");
    expect(await countOf(`u:${decider.id}:send:hour`, start)).toBe(1);

    // A request cancelled before the confirmation: nothing is taken for it.
    const second = await seedPending({
      userId: decider.id,
      recipientId: recipient.id,
      contactId:
        (
          await env.DB.prepare(
            "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
          )
            .bind(decider.id, recipient.id)
            .first<{ id: string }>()
        )?.id ?? "",
      brief: briefOf("second"),
      status: "refused",
    });
    const closed = await post(
      `/confirmer/${second.id}/envoyer`,
      {},
      { cookie: decider.cookie },
    );
    expect(closed.status).toBe(303);
    expect(await countOf(`u:${decider.id}:send:hour`, start)).toBe(1);
  });
});
