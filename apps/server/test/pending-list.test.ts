// The list of held sends and its nav item (plan 04-09, UI-SPEC P19, D26): every open request is
// reachable without a link written by Claude, nothing from the payload appears outside the
// confirmation page's box, a failing count never breaks a page and every decision lands back on
// the list with a status message. Pending requests are seeded directly (sealed under pnd_<id> like
// holdSend does) so that every state is reachable.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  type Brief,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
} from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.ts";
import {
  countOpenPendings,
  pendingSubject,
} from "../src/core/policy/egress.ts";
import { fmtDay, fmtInt, fmtTime } from "../src/ui/page.tsx";
import { keyringFromEnv, seal } from "../src/vault/vault.ts";
import { BASE, signInTestUser } from "./helpers/oauth-flow.ts";
import { accountWithClaude, insertContactPair } from "./helpers/phase3.ts";
import { setDisplayName } from "./helpers/phase4.ts";
import { heldSkill, sampleSkill, skillPair } from "./helpers/phase9.ts";
import { heldList, listOf, plainBrief } from "./helpers/phase10.ts";
import { decode, freshEmail, page, post } from "./helpers/signin.ts";

const NBSP = String.fromCharCode(0xa0);
const CANARY = "CANARY-04-LIST";
const NAME_CANARY = "CANARY-04-NAMEZ";
const BROWSER = { Accept: "text/html,application/xhtml+xml" };

function plain(text: string): string {
  return text.replaceAll(NBSP, " ");
}

function moment(ms: number): string {
  return plain(`${fmtDay(ms)} à ${fmtTime(ms)}`);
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

let briefCounter = 0;

function briefOf(canary: string): Brief {
  briefCounter += 1;
  return {
    title: `Reprise du dossier ${canary}`,
    objective: `Répondre au client ${canary}`,
    context: `Le client attend une réponse ${canary}`,
    decisions: "Aucune",
    constraints: `Avant vendredi ${canary} n°${briefCounter}`,
    openQuestions: "Aucune",
  };
}

interface Person {
  id: string;
  email: string;
  cookie: string;
}

async function user(prefix: string, name = "Personne Test"): Promise<Person> {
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

interface Seed {
  owner: Person;
  recipient: Person;
  contactId: string;
  status?: "pending" | "confirmed" | "refused" | "expired";
  createdAt?: number;
  expiresAt?: number;
}

interface Seeded {
  id: string;
  sizeChars: number;
  createdAt: number;
  expiresAt: number;
}

async function seedPending(seed: Seed): Promise<Seeded> {
  const id = randomHex32();
  const brief = briefOf(CANARY);
  const digest = await briefDigest(canonicalBriefMarkdown(brief));
  const status = seed.status ?? "pending";
  const createdAt = seed.createdAt ?? Date.now() - 5 * 60 * 1000;
  const expiresAt = seed.expiresAt ?? Date.now() + 25 * 60 * 1000;
  let ciphertext: ArrayBuffer | null = null;
  let wrapRef: string | null = null;
  let wrap: ArrayBuffer | null = null;
  if (status === "pending") {
    const sealed = await seal(
      await keyringFromEnv(env),
      pendingSubject(id),
      JSON.stringify({ v: CANON_VERSION, ...brief }),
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
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8, ?9, ?10, ?11, ?12, ?13, NULL)`,
  )
    .bind(
      id,
      seed.owner.id,
      seed.recipient.id,
      seed.contactId,
      digest.sha256,
      digest.sizeChars,
      ciphertext,
      wrapRef,
      wrap,
      createdAt,
      expiresAt,
      status,
      status === "pending" ? null : createdAt + 1000,
    )
    .run();
  return { id, sizeChars: digest.sizeChars, createdAt, expiresAt };
}

function get(
  path: string,
  cookie?: string,
  extra: Record<string, string> = {},
) {
  return SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { ...BROWSER, ...(cookie ? { Cookie: cookie } : {}), ...extra },
  });
}

async function htmlOf(path: string, cookie?: string) {
  const response = await get(path, cookie);
  const html = await response.text();
  return { response, html, text: decode(html) };
}

function h1Of(html: string): string {
  return decode(/<h1[^>]*>(.*?)<\/h1>/s.exec(html)?.[1] ?? "");
}

// The text of a fragment, tags replaced by a space and white space collapsed.
function strip(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

// The label of the nav item, or null when the nav has none.
function navItem(html: string): string | null {
  const match =
    /<a href="\/envois-en-attente"[^>]*>(Envois en attente \(\d+\))<\/a>/.exec(
      html,
    );
  return match?.[1] ?? null;
}

describe("the list of held sends", () => {
  let owner: Person;
  let first: Person;
  let second: Person;
  let firstContact: string;
  let secondContact: string;
  let stranger: Person;

  beforeAll(async () => {
    owner = await user("p4-pl-o", "Bruno Décideur");
    first = await user("p4-pl-1", `Alice ${NAME_CANARY}`);
    second = await user("p4-pl-2", "Camille Seconde");
    await setDisplayName(first.id, `Alice ${NAME_CANARY}`);
    firstContact = (await insertContactPair(first.id, owner.id)).bToA;
    secondContact = (await insertContactPair(second.id, owner.id)).bToA;
    stranger = await user("p4-pl-s");
  });

  function seedFor(
    who: Person,
    contactId: string,
    over: Partial<Seed> = {},
  ): Promise<Seeded> {
    return seedPending({
      owner,
      recipient: who,
      contactId,
      ...over,
    });
  }

  async function closeAll(): Promise<void> {
    await env.DB.prepare(
      "UPDATE pending_send SET status = 'refused', ciphertext = NULL, wrap = NULL, wrap_ref = NULL WHERE user_id = ?1 AND status = 'pending'",
    )
      .bind(owner.id)
      .run();
  }

  describe("with nothing to decide", () => {
    it("shows the empty state, no primary button and no nav item", async () => {
      await closeAll();
      const shown = await htmlOf("/envois-en-attente", owner.cookie);
      expect(shown.response.status).toBe(200);
      expect(h1Of(shown.html)).toBe("Envois en attente");
      expect(shown.html).toContain("<title>Envois en attente — ");
      expect(shown.text).toContain(
        "Votre Claude a demandé ces envois après avoir lu un message reçu. Aucun ne part sans votre confirmation.",
      );
      expect(shown.text).toContain("Aucun envoi en attente.");
      expect(shown.text).toContain(
        "Quand votre Claude demande un envoi après avoir lu un message reçu, il apparaît ici, et il ne part qu'avec votre confirmation.",
      );
      expect(shown.html).toContain('href="/messages"');
      expect(shown.text).toContain("Aller aux messages");
      expect(shown.html).not.toContain("btn--primary");
      expect(shown.html).not.toContain('class="rows"');
      expect(navItem(shown.html)).toBeNull();
      for (const path of ["/messages", "/contacts", "/installer"]) {
        const other = await htmlOf(path, owner.cookie);
        expect(navItem(other.html), path).toBeNull();
      }
    });

    it("sends the same headers as every page", async () => {
      const response = await get("/envois-en-attente", owner.cookie);
      expect(response.headers.get("Cache-Control")).toBe(
        "no-store, no-transform",
      );
      expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(response.headers.get("X-Frame-Options")).toBe("DENY");
      const html = await response.text();
      expect(html).not.toContain("<style");
      expect(html).not.toContain("style=");
      expect(html).not.toContain("<script");
    });
  });

  describe("with open requests", () => {
    it("lists them newest first with the verified e-mail, the facts and the action", async () => {
      await closeAll();
      const older = await seedFor(first, firstContact, {
        createdAt: Date.now() - 20 * 60 * 1000,
        expiresAt: Date.now() + 10 * 60 * 1000,
      });
      const newer = await seedFor(second, secondContact, {
        createdAt: Date.now() - 2 * 60 * 1000,
        expiresAt: Date.now() + 28 * 60 * 1000,
      });
      const shown = await htmlOf("/envois-en-attente", owner.cookie);
      expect(shown.response.status).toBe(200);
      expect(shown.html).toContain('<ul class="rows">');
      expect(shown.html).not.toContain("btn--primary");
      expect(shown.text).not.toContain("Aucun envoi en attente.");
      const rowsHtml = shown.html.slice(
        shown.html.indexOf('<ul class="rows">'),
      );
      expect(rowsHtml.indexOf(second.email)).toBeGreaterThan(-1);
      expect(rowsHtml.indexOf(second.email)).toBeLessThan(
        rowsHtml.indexOf(first.email),
      );
      expect(shown.html).toMatch(
        new RegExp(`<h2 class="row-title">${second.email}</h2>`),
      );
      expect(shown.text.split("À confirmer").length - 1).toBe(2);
      const size = `${fmtInt(newer.sizeChars)} ${newer.sizeChars < 2 ? "caractère" : "caractères"}`;
      expect(strip(shown.html)).toContain(
        `Préparé le ${moment(newer.createdAt)} · ${plain(size)}`,
      );
      // Review pass 2: the « · » travels with the size, never dangling at the end of a line.
      expect(shown.html).toContain('</time> · <span class="nobr">');
      expect(strip(shown.html)).toContain(
        `Valable jusqu'au ${moment(newer.expiresAt)}`,
      );
      expect(strip(shown.html)).toContain(
        `Valable jusqu'au ${moment(older.expiresAt)}`,
      );
      expect(shown.html).toContain(`href="/confirmer/${newer.id}"`);
      expect(shown.html).toContain(`href="/confirmer/${older.id}"`);
      expect(shown.text).toContain(
        `Examiner l'envoi<span class="sr-only"> vers ${second.email}</span>`,
      );
      expect(shown.text).toContain("Heures de Paris.");
      expect(shown.html).toContain(
        `datetime="${new Date(newer.createdAt).toISOString()}"`,
      );
    });

    it("shows « Envois en attente (n) » right after « Messages envoyés » on every signed-in page", async () => {
      const count = await countOpenPendings(env.DB, owner.id, Date.now());
      expect(count).toBe(2);
      for (const path of [
        "/messages",
        "/contacts",
        "/installer",
        "/appareils",
      ]) {
        const shown = await htmlOf(path, owner.cookie);
        expect(shown.response.status, path).toBe(200);
        expect(navItem(shown.html), path).toBe("Envois en attente (2)");
        expect(shown.html, path).toMatch(
          /Messages<\/a><\/li><li><a href="\/envois">Messages envoyés<\/a><\/li><li><a href="\/envois-en-attente"[^>]*>Envois en attente \(2\)<\/a><\/li><li><a href="\/contacts"/,
        );
      }
    });

    it("keeps the item out of the focus shell, the sign-in page and another account's pages", async () => {
      const other = await htmlOf("/messages", stranger.cookie);
      expect(navItem(other.html)).toBeNull();
      const visitor = await htmlOf("/installer");
      expect(navItem(visitor.html)).toBeNull();
      const securite = await htmlOf("/securite");
      expect(navItem(securite.html)).toBeNull();
      const secured = await htmlOf("/securite", owner.cookie);
      expect(navItem(secured.html)).toBe("Envois en attente (2)");
    });

    it("never shows a name or any text of the payload, on the list or in the nav", async () => {
      for (const path of [
        "/envois-en-attente",
        "/messages",
        "/contacts",
        "/installer",
        "/appareils",
      ]) {
        const shown = await htmlOf(path, owner.cookie);
        const nav = /<nav class="nav".*?<\/nav>/s.exec(shown.html)?.[0] ?? "";
        expect(nav, path).toContain("Envois en attente (2)");
        // The payload is nowhere; a contact's own name may appear on the contact book, but never
        // in the nav or on the list.
        expect(shown.text, path).not.toContain(CANARY);
        expect(nav, path).not.toContain(NAME_CANARY);
        expect(nav, path).not.toContain("untrusted");
      }
      const list = await htmlOf("/envois-en-attente", owner.cookie);
      expect(list.text).not.toContain(NAME_CANARY);
      expect(list.html).not.toContain("untrusted");
    });

    it("marks the item current on the list and on the app-shell pages of a request", async () => {
      const list = await htmlOf("/envois-en-attente", owner.cookie);
      expect(list.html).toMatch(
        /<a href="\/envois-en-attente" aria-current="page">Envois en attente \(2\)<\/a>/,
      );
      expect(list.html.match(/aria-current="page"/g)?.length).toBe(1);
      const decided = await seedFor(first, firstContact, { status: "refused" });
      const decidedPage = await htmlOf(
        `/confirmer/${decided.id}`,
        owner.cookie,
      );
      expect(decidedPage.response.status).toBe(200);
      expect(decidedPage.html).toMatch(
        /<a href="\/envois-en-attente" aria-current="page">Envois en attente \(2\)<\/a>/,
      );
      const unknown = await htmlOf(
        `/confirmer/${"0".repeat(32)}`,
        owner.cookie,
      );
      expect(unknown.response.status).toBe(404);
      expect(unknown.html).toMatch(
        /<a href="\/envois-en-attente" aria-current="page">/,
      );
    });

    it("does not list decided, expired or another account's requests, and the count follows", async () => {
      await closeAll();
      const open = await seedFor(first, firstContact);
      const done = await seedFor(second, secondContact, {
        status: "confirmed",
      });
      const cancelled = await seedFor(second, secondContact, {
        status: "refused",
      });
      const swept = await seedFor(second, secondContact, { status: "expired" });
      const late = await seedFor(second, secondContact, {
        expiresAt: Date.now() - 1000,
      });
      const foreign = await seedPending({
        owner: stranger,
        recipient: owner,
        contactId: (await insertContactPair(owner.id, stranger.id)).aToB,
      });
      const shown = await htmlOf("/envois-en-attente", owner.cookie);
      expect(shown.html).toContain(`href="/confirmer/${open.id}"`);
      for (const hidden of [done, cancelled, swept, late, foreign]) {
        expect(shown.html).not.toContain(hidden.id);
      }
      expect(shown.html.match(/class="row card"/g)?.length).toBe(1);
      expect(navItem((await htmlOf("/messages", owner.cookie)).html)).toBe(
        "Envois en attente (1)",
      );
      expect(navItem((await htmlOf("/messages", stranger.cookie)).html)).toBe(
        "Envois en attente (1)",
      );
      // The expired request was closed when the list was read.
      const state = await env.DB.prepare(
        "SELECT status, ciphertext FROM pending_send WHERE id = ?1",
      )
        .bind(late.id)
        .first<{ status: string; ciphertext: unknown }>();
      expect(state?.status).toBe("expired");
      expect(state?.ciphertext).toBeNull();
    });
  });

  describe("after a decision", () => {
    const FLASHES = {
      envoye:
        "Envoi confirmé. Le message est parti ; votre contact doit maintenant l'accepter avant de pouvoir le lire.",
      annule: "Envoi annulé. Rien n'est parti.",
      "deja-traite":
        "Cet envoi avait déjà été traité depuis un autre onglet ou un autre appareil.",
    } as const;

    it("lands on the list with the confirmation message", async () => {
      await closeAll();
      const seeded = await seedFor(first, firstContact);
      const sent = await post(
        `/confirmer/${seeded.id}/envoyer`,
        {},
        { cookie: owner.cookie },
      );
      expect(sent.status).toBe(303);
      expect(sent.headers.get("Location")).toBe(
        "/envois-en-attente?msg=envoye",
      );
      const shown = await htmlOf(
        sent.headers.get("Location") ?? "",
        owner.cookie,
      );
      expect(shown.text).toContain(FLASHES.envoye);
      expect(shown.html).toContain('role="status"');
      expect(shown.text).toContain("Aucun envoi en attente.");
    });

    it("lands on the list with the cancellation message", async () => {
      const seeded = await seedFor(second, secondContact);
      const cancelled = await post(
        `/confirmer/${seeded.id}/annuler`,
        {},
        { cookie: owner.cookie },
      );
      expect(cancelled.status).toBe(303);
      expect(cancelled.headers.get("Location")).toBe(
        "/envois-en-attente?msg=annule",
      );
      const shown = await htmlOf(
        cancelled.headers.get("Location") ?? "",
        owner.cookie,
      );
      expect(shown.text).toContain(FLASHES.annule);
      expect(shown.html).toContain('role="status"');
    });

    it("answers a second decision, or a request closed elsewhere, with the already-handled message", async () => {
      const seeded = await seedFor(first, firstContact);
      await post(
        `/confirmer/${seeded.id}/annuler`,
        {},
        { cookie: owner.cookie },
      );
      for (const action of ["annuler", "envoyer"]) {
        const again = await post(
          `/confirmer/${seeded.id}/${action}`,
          {},
          { cookie: owner.cookie },
        );
        expect(again.status).toBe(303);
        expect(again.headers.get("Location")).toBe(
          "/envois-en-attente?msg=deja-traite",
        );
      }
      const shown = await htmlOf(
        "/envois-en-attente?msg=deja-traite",
        owner.cookie,
      );
      expect(shown.text).toContain(FLASHES["deja-traite"]);
    });

    it("shows no message for an unknown value of msg", async () => {
      const shown = await htmlOf(
        "/envois-en-attente?msg=<b>x</b>",
        owner.cookie,
      );
      expect(shown.response.status).toBe(200);
      expect(shown.html).not.toContain('role="status"');
      expect(shown.html).not.toContain("<b>x");
      const proto = await htmlOf(
        "/envois-en-attente?msg=__proto__",
        owner.cookie,
      );
      expect(proto.html).not.toContain('role="status"');
    });
  });

  describe("when the count cannot be read", () => {
    function brokenEnv(): Env {
      const db = new Proxy(env.DB, {
        get(target, property) {
          const value = Reflect.get(target, property, target);
          if (property === "prepare") {
            return (sql: string) => {
              if (sql.includes("pending_send")) {
                throw new Error("D1_ERROR: simulated failure");
              }
              return target.prepare(sql);
            };
          }
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      return { ...env, DB: db } as unknown as Env;
    }

    it("renders a signed-in page normally, without the nav item", async () => {
      await seedFor(first, firstContact);
      const healthy = await htmlOf("/messages", owner.cookie);
      expect(navItem(healthy.html)).not.toBeNull();
      const response = await app.fetch(
        new Request(`${BASE}/messages`, {
          headers: { ...BROWSER, Cookie: owner.cookie },
        }),
        brokenEnv(),
        {
          waitUntil() {},
          passThroughOnException() {},
        } as unknown as ExecutionContext,
      );
      const html = await response.text();
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Messages");
      expect(navItem(html)).toBeNull();
      expect(html).toContain('class="nav"');
    });
  });

  describe("without a session", () => {
    it("redirects a visitor to the sign-in page, and the page names the reason", async () => {
      const response = await get("/envois-en-attente");
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe(
        "/connexion?next=%2Fenvois-en-attente",
      );
      const sign = await htmlOf("/connexion?next=%2Fenvois-en-attente");
      expect(sign.text).toContain(
        "Connectez-vous pour consulter vos envois en attente.",
      );
    });

    it("ignores an MCP bearer token", async () => {
      const response = await get("/envois-en-attente", undefined, {
        Authorization: "Bearer not-a-session",
      });
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe(
        "/connexion?next=%2Fenvois-en-attente",
      );
    });
  });
});

// Plan 09-04 (UI-SPEC D134): a held skill is listed with the plain Skill tag after the status tag, and
// nothing of the skill (name, description, text) reaches the list.
describe("a held skill in the list", () => {
  it("carries the Skill tag after the status tag and shows no text of the skill", async () => {
    const { a, b } = await skillPair("p9-list");
    await heldSkill(a, b, sampleSkill("liste-skill"));
    const list = await page("/envois-en-attente", a.cookie);
    expect(list.response.status).toBe(200);
    const row = list.html.slice(list.html.indexOf(b.email));
    expect(row).toContain('<span class="tag">Skill</span>');
    expect(row.indexOf("À confirmer")).toBeLessThan(
      row.indexOf('<span class="tag">Skill</span>'),
    );
    expect(list.html).not.toContain("liste-skill");
    expect(list.html).not.toContain("Relance les clients");
  });
});

describe("a held list send in the list (plan 10-09, D166)", () => {
  it("shows « Liste (n membres) » and the tag « Liste » after the status tag, with no member address and no list name", async () => {
    const owner = await accountWithClaude("pl-list-o", "Propriétaire");
    const one = await accountWithClaude("pl-list-1", "Premier");
    const two = await accountWithClaude("pl-list-2", "Second");
    const list = await listOf(owner, [one, two], "équipe de test");
    await heldList(owner, list.name, plainBrief("pl-list"));
    const shown = await page("/envois-en-attente", owner.cookie);
    expect(shown.response.status).toBe(200);
    expect(plain(shown.text)).toContain("Liste (2 membres)");
    expect(shown.text).toContain("À confirmer");
    expect(shown.html).toMatch(
      /class="tag[^"]*"[^>]*>(?:<[^>]+>)*\s*Liste\s*</,
    );
    expect(shown.text).not.toContain(one.email);
    expect(shown.text).not.toContain(two.email);
    expect(shown.text).not.toContain("équipe de test");
  });
});
