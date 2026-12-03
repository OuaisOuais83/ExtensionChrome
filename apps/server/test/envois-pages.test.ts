// The sender's pages of phase 5 (plan 05-02, SEND-04, UI-SPEC P22 to P24): /envois with its legend,
// its six states, its empty states, its 50-row limit and the held-sends line; /envois/:id with the
// identity card, the recall section by state, the text that was sent inside the Claude-written
// untrusted box after a hash check, and the SHA-256; the recall confirmation by state; the nav item
// and the sign-in return. States are created through the real routes and tools; the expired one by
// moving expires_at into the past while the stored state stays open (the read-time rule).
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.ts";
import { fmtDuration } from "../src/core/policy/egress.ts";
import { MESSAGE_TTL_MS } from "../src/core/send-message.ts";
import { fmtDay, fmtInt, fmtTime } from "../src/ui/page.tsx";
import { BASE } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  seedAcceptedMessage,
  setDisplayName,
  tableSnapshot,
} from "./helpers/phase4.ts";
import {
  keyCount,
  type MessageRow,
  messageRow,
  recallOnWeb,
  sendBrief,
} from "./helpers/phase5.ts";
import { deliveredSkill, skillPair } from "./helpers/phase9.ts";
import { decode, h1Of, post } from "./helpers/signin.ts";

const NBSP = String.fromCharCode(0xa0);
const BROWSER = { Accept: "text/html,application/xhtml+xml" };
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

// A real browser asks for text/html: the nav context (the held-sends count) is read only then.
async function browse(path: string, cookie?: string) {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { ...BROWSER, ...(cookie ? { Cookie: cookie } : {}) },
  });
  const html = await response.text();
  return { response, html, text: decode(html) };
}

function plain(text: string): string {
  return text.replaceAll(NBSP, " ");
}

// The text of a fragment: tags replaced by a space, entities decoded, white space collapsed.
function strip(html: string): string {
  return plain(decode(html.replace(/<[^>]*>/g, " ")))
    .replace(/\s+/g, " ")
    .trim();
}

function moment(ms: number): string {
  return plain(`${fmtDay(ms)} à ${fmtTime(ms)}`);
}

function day(ms: number): string {
  return plain(fmtDay(ms));
}

// The ListRow of the message `id` on the list page, or null; rows keep their order.
function rowsOf(html: string): string[] {
  return html.split('<li class="row card">').slice(1);
}

function rowOf(html: string, id: string): string {
  const row = rowsOf(html).find((item) =>
    item.includes(`href="/envois/${id}"`),
  );
  if (row === undefined) {
    throw new Error(`no row for ${id}`);
  }
  return row;
}

function rowTitle(row: string): string {
  return decode(/<h2 class="row-title">(.*?)<\/h2>/s.exec(row)?.[1] ?? "");
}

function tagHtml(html: string): string {
  return /<span class="tag[^"]*">.*?<\/span>/s.exec(html)?.[0] ?? "";
}

function tagWord(html: string): string {
  return strip(tagHtml(html));
}

// The shape of the icon inside a Tag, by a fragment of its path data.
const ICON_SHAPE = {
  mail: 'rect x="2" y="4"',
  check: 'd="M20 6 9 17l-5-5"',
  x: 'd="M18 6 6 18"',
  "undo-2": 'd="M9 14 4 9l5-5"',
  clock: 'd="M12 6v6l4 2"',
} as const;

function iconOf(html: string): keyof typeof ICON_SHAPE | null {
  const tag = tagHtml(html);
  for (const [name, fragment] of Object.entries(ICON_SHAPE)) {
    if (tag.includes(fragment)) {
      return name as keyof typeof ICON_SHAPE;
    }
  }
  return null;
}

// The facts of the first definition list, in order: [term, text of the value].
function factsOf(html: string): [string, string][] {
  const list = /<dl class="facts">(.*?)<\/dl>/s.exec(html)?.[1] ?? "";
  return [...list.matchAll(/<div><dt>(.*?)<\/dt><dd>(.*?)<\/dd><\/div>/gs)].map(
    (match) => [strip(match[1] ?? ""), strip(match[2] ?? "")],
  );
}

function factOf(html: string, term: string): string | undefined {
  return factsOf(html).find(([name]) => name === term)?.[1];
}

function hasButton(html: string, variant: string): boolean {
  return new RegExp(`class="btn btn--${variant}[" ]`).test(html);
}

// The text inside every .untrusted element, to prove where third-party text sits.
function outsideUntrusted(html: string): string {
  return html
    .replace(/<section class="untrusted"[\s\S]*?<\/section>/g, "")
    .replace(/<span class="untrusted untrusted--inline"[^>]*>.*?<\/span>/g, "");
}

describe("fmtDuration days", () => {
  it("renders the validity as a day count and keeps hours and minutes as they were", () => {
    expect(fmtDuration(MESSAGE_TTL_MS)).toBe("30 jours");
    expect(fmtDuration(2 * DAY)).toBe("2 jours");
    expect(fmtDuration(7 * DAY)).toBe("7 jours");
    // Phase 4 and 04.1 outputs: unchanged, the reminder interval stays « 24 heures ».
    expect(fmtDuration(2 * HOUR)).toBe("2 heures");
    expect(fmtDuration(HOUR)).toBe("1 heure");
    expect(fmtDuration(DAY)).toBe("24 heures");
    expect(fmtDuration(30 * 60 * 1000)).toBe("30 minutes");
    expect(fmtDuration(60 * 1000)).toBe("1 minute");
    // Not a whole number of days: hours, as before.
    expect(fmtDuration(2 * DAY + HOUR)).toBe("49 heures");
  });
});

describe("the sent pages", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let c: ClaudeAccount;
  const brief = (canary: string) => sampleBrief(canary);
  const ids: Record<string, string> = {};
  const rows: Record<string, MessageRow> = {};

  beforeAll(async () => {
    a = await accountWithClaude("p5-ep-a", "Alice Expéditrice");
    b = await accountWithClaude("p5-ep-b", "Bruno Lecteur");
    c = await accountWithClaude("p5-ep-c", "Carole Inconnue");
    await insertContactPair(a.id, b.id);

    ids.delivered = (await sendBrief(a, b.email, "CANARY-EP-DELIVERED")).id;
    ids.accepted = (
      await acceptedMessage(a, b, brief("CANARY-EP-ACCEPTED"))
    ).id;
    ids.read = (await acceptedMessage(a, b, brief("CANARY-EP-READ"))).id;
    expect((await openMessage(b.token, ids.read)).isError).toBe(false);
    ids.refused = (await sendBrief(a, b.email, "CANARY-EP-REFUSED")).id;
    expect(
      (await post(`/messages/${ids.refused}/refuser`, {}, { cookie: b.cookie }))
        .status,
    ).toBe(303);
    ids.recalled = (await sendBrief(a, b.email, "CANARY-EP-RECALLED")).id;
    expect((await recallOnWeb(a, ids.recalled)).status).toBe(303);
    // Expired: validity over, stored state still open and the ciphertext still there, as between
    // expires_at and the next hourly run.
    ids.expired = (await sendBrief(a, b.email, "CANARY-EP-EXPIRED")).id;

    // A chronological order that does not depend on the clock resolution: newest first.
    const base = Date.now();
    const order = [
      "delivered",
      "accepted",
      "read",
      "refused",
      "recalled",
      "expired",
    ];
    for (const [index, name] of order.entries()) {
      await env.DB.prepare("UPDATE message SET created_at = ?1 WHERE id = ?2")
        .bind(base - (index + 1) * 60_000, ids[name])
        .run();
    }
    await env.DB.prepare("UPDATE message SET expires_at = ?1 WHERE id = ?2")
      .bind(base - 1000, ids.expired)
      .run();
    for (const name of order) {
      rows[name] = (await messageRow(ids[name] as string)) as MessageRow;
    }
  });

  describe("/envois", () => {
    it("lists the six states at once, newest first, each by its word, icon and colour", async () => {
      const { response, html } = await browse("/envois", a.cookie);
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Messages envoyés");
      const found = rowsOf(html);
      const order = [
        "delivered",
        "accepted",
        "read",
        "refused",
        "recalled",
        "expired",
      ];
      expect(
        found.map((row) => /href="\/envois\/(msg_[^"]+)"/.exec(row)?.[1]),
      ).toEqual(order.map((name) => ids[name]));

      const expectations: Record<
        string,
        { word: string; icon: keyof typeof ICON_SHAPE; variant: string }
      > = {
        delivered: { word: "Livré", icon: "mail", variant: "neutral" },
        accepted: { word: "Accepté", icon: "check", variant: "ok" },
        read: { word: "Transmis à Claude", icon: "check", variant: "ok" },
        refused: { word: "Refusé", icon: "x", variant: "neutral" },
        recalled: { word: "Rappelé", icon: "undo-2", variant: "neutral" },
        expired: { word: "Expiré", icon: "clock", variant: "neutral" },
      };
      for (const [name, expected] of Object.entries(expectations)) {
        const row = rowOf(html, ids[name] as string);
        expect(rowTitle(row), name).toBe(b.email);
        expect(tagWord(row), name).toBe(expected.word);
        expect(iconOf(row), name).toBe(expected.icon);
        expect(tagHtml(row), name).toContain(`tag--${expected.variant}`);
        const data = rows[name] as MessageRow;
        const sentLine = `Envoyé le ${moment(data.created_at)} · ${fmtInt(
          (
            (await env.DB.prepare(
              "SELECT size_chars AS n FROM message WHERE id = ?1",
            )
              .bind(ids[name])
              .first<{ n: number }>()) as { n: number }
          ).n,
        )} caractères`;
        expect(strip(row), name).toContain(plain(sentLine));
        // Review pass 2: the « · » travels with the size, never dangling at the end of a line.
        expect(row, name).toContain('</time> · <span class="nobr">');
      }
    });

    it("tells each state on its own second meta line, with dates in Paris time", async () => {
      const { html } = await browse("/envois", a.cookie);
      const text = (name: string) => strip(rowOf(html, ids[name] as string));
      expect(text("delivered")).toContain(
        `Lisible jusqu'au ${day((rows.delivered as MessageRow).expires_at)}`,
      );
      expect(text("accepted")).toContain(
        `Accepté le ${moment((rows.accepted as MessageRow).accepted_at as number)}`,
      );
      expect(text("read")).toContain(
        `Transmis à Claude le ${moment((rows.read as MessageRow).read_at as number)}`,
      );
      expect(text("refused")).toContain(
        `Refusé le ${moment((rows.refused as MessageRow).refused_at as number)}`,
      );
      expect(text("recalled")).toContain(
        `Rappelé le ${moment((rows.recalled as MessageRow).recalled_at as number)}`,
      );
      // Expired by the clock, not by the stored word: a date without a time.
      expect(text("expired")).toContain(
        `Expiré le ${day((rows.expired as MessageRow).expires_at)}`,
      );
      expect(text("expired")).not.toContain(
        `Expiré le ${day((rows.expired as MessageRow).expires_at)} à`,
      );
    });

    it("never shows a brief title, an excerpt or a name on the list", async () => {
      const { html, text } = await browse("/envois", a.cookie);
      expect(html).not.toContain("CANARY-EP");
      expect(text).not.toContain(sampleBrief().title as string);
      expect(text).not.toContain("Bruno Lecteur");
      for (const row of rowsOf(html)) {
        expect(decode(row)).toContain(
          'Voir l\'envoi<span class="sr-only"> vers ',
        );
        expect(strip(row)).toContain(`Voir l'envoi vers ${b.email}`);
      }
    });

    it("has the lead with the validity from the constant, the closed legend and the timezone once", async () => {
      const { html, text } = await browse("/envois", a.cookie);
      expect(text).toContain(
        `Chaque message reste lisible ${fmtDuration(MESSAGE_TTL_MS)}, puis il est effacé.`,
      );
      expect(text).toContain("Vous pouvez rappeler un message tant que");
      const legend = /<details class="details">(.*?)<\/details>/s.exec(html);
      expect(legend).not.toBeNull();
      const [open] = /<details[^>]*>/.exec(html) ?? [""];
      expect(open).not.toContain("open");
      expect(strip(legend?.[1] ?? "")).toContain("Que signifient ces états ?");
      const items = [...(legend?.[1] ?? "").matchAll(/<li>(.*?)<\/li>/gs)].map(
        (match) => strip(match[1] ?? ""),
      );
      expect(items.map((item) => item.split(" : ")[0])).toEqual([
        "Livré",
        "Accepté",
        "Transmis à Claude",
        "Refusé",
        "Rappelé",
        "Expiré",
      ]);
      const handed = items[2] ?? "";
      expect(handed).toContain("pas si le texte a été lu en entier");
      expect(handed).toContain(env.PRODUCT_NAME);
      expect(items[5]).toContain(`sa durée de ${fmtDuration(MESSAGE_TTL_MS)}`);
      expect(text.split("Heures de Paris.")).toHaveLength(2);
      expect(html).not.toContain("danger");
    });
  });

  describe("the entry link to the skill deposit (plan 09-05, UI-SPEC D148)", () => {
    const LINK =
      '<a class="btn btn--link" href="/skills/envoyer">Envoyer une skill</a>';

    it("shows the secondary text link with sent messages, before the list, once", async () => {
      const { html } = await browse("/envois", a.cookie);
      expect(html.split(LINK)).toHaveLength(2);
      expect(html.indexOf(LINK)).toBeLessThan(
        html.indexOf('<ul class="rows">'),
      );
      expect(hasButton(html, "primary")).toBe(false);
    });

    it("shows it without any sent message too, and still one primary button for a user with no contact", async () => {
      const lonely = await accountWithClaude("p9-ep-lonely", "Personne Seule");
      const { html } = await browse("/envois", lonely.cookie);
      expect(html.split(LINK)).toHaveLength(2);
      expect(html.match(/class="btn btn--primary"/g)).toHaveLength(1);
    });
  });

  describe("/envois empty, limit and the held-sends line", () => {
    it("tells a user with no contact how to start, with the one primary button", async () => {
      const lonely = await accountWithClaude("p5-ep-lonely", "Personne Seule");
      const { response, html, text } = await browse("/envois", lonely.cookie);
      expect(response.status).toBe(200);
      expect(text).toContain("Aucun message envoyé pour le moment.");
      expect(text).toContain(
        "Pour envoyer un brief, dites à votre Claude : « Envoie ce brief à [nom du contact] ». Chaque message envoyé apparaît ici avec son état.",
      );
      expect(text).toContain(
        "Commencez par inviter une personne de confiance.",
      );
      expect(html.match(/class="btn btn--primary"/g)).toHaveLength(1);
      expect(html).toMatch(
        /<a class="btn btn--primary" href="\/contacts">Inviter un contact<\/a>/,
      );
      expect(rowsOf(html)).toHaveLength(0);
      expect(text).not.toContain("Heures de Paris.");
    });

    it("says what to tell Claude, without a button, to a user who has a contact", async () => {
      const withContact = await accountWithClaude("p5-ep-wc", "Avec Contact");
      const other = await accountWithClaude("p5-ep-wco", "Autre Contact");
      await insertContactPair(withContact.id, other.id);
      const { html, text } = await browse("/envois", withContact.cookie);
      expect(text).toContain("Aucun message envoyé pour le moment.");
      expect(text).toContain("dites à votre Claude");
      expect(text).not.toContain("Commencez par inviter");
      expect(hasButton(html, "primary")).toBe(false);
    });

    it("shows the 50 most recent of 51 with the note, and « 1 caractère » in the singular", async () => {
      const sender = await accountWithClaude("p5-ep-many", "Beaucoup Envoyé");
      const target = await accountWithClaude("p5-ep-manyt", "Cible");
      await insertContactPair(sender.id, target.id);
      const base = Date.now() - 100 * 60_000;
      const made: string[] = [];
      for (let index = 0; index < 51; index += 1) {
        made.push(
          await seedAcceptedMessage(sender.id, target.id, {
            title: `T${index}`,
            body: `B${index}`,
            state: "delivered",
            createdAt: base + index * 1000,
          }),
        );
      }
      await env.DB.prepare("UPDATE message SET size_chars = 1 WHERE id = ?1")
        .bind(made[50])
        .run();
      const { html, text } = await browse("/envois", sender.cookie);
      const found = rowsOf(html);
      expect(found).toHaveLength(50);
      // The oldest one is the one left out.
      expect(html).not.toContain(`/envois/${made[0]}"`);
      expect(html).toContain(`/envois/${made[50]}"`);
      expect(text).toContain("Les 50 messages les plus récents sont affichés.");
      expect(strip(found[0] ?? "")).toContain("· 1 caractère");
      expect(strip(found[0] ?? "")).not.toContain("1 caractères");
      expect(strip(found[1] ?? "")).toMatch(/· \d+ caractères/);
      // 50 rows, no note.
      await env.DB.prepare("DELETE FROM message WHERE id = ?1")
        .bind(made[0])
        .run();
      const exact = await browse("/envois", sender.cookie);
      expect(rowsOf(exact.html)).toHaveLength(50);
      expect(exact.text).not.toContain("Les 50 messages les plus récents");
    });

    it("carries the held-sends line only while a send is held, and survives a failing count", async () => {
      const owner = await accountWithClaude("p5-ep-held", "Retenu");
      const recipient = await accountWithClaude("p5-ep-heldr", "Destinataire");
      await insertContactPair(owner.id, recipient.id);
      await seedAcceptedMessage(owner.id, recipient.id, {
        title: "t",
        body: "b",
        state: "delivered",
      });
      const line =
        "Les envois qui attendent votre confirmation sont dans « Envois en attente ».";
      const none = await browse("/envois", owner.cookie);
      expect(none.text).not.toContain("Les envois qui attendent");

      const id = "b".repeat(32);
      await env.DB.prepare(
        `INSERT INTO pending_send (id, user_id, recipient_id, recipient_contact_id,
                content_sha256, size_chars, created_at, expires_at, status)
         VALUES (?1, ?2, ?3, 'ct_x', ?4, 10, ?5, ?6, 'pending')`,
      )
        .bind(
          id,
          owner.id,
          recipient.id,
          "a".repeat(64),
          Date.now() - 1000,
          Date.now() + 20 * 60_000,
        )
        .run();
      const held = await browse("/envois", owner.cookie);
      expect(strip(held.html)).toContain(line);
      expect(held.html).toMatch(
        /<a href="\/envois-en-attente">Envois en attente<\/a>/,
      );

      const broken = new Proxy(env.DB, {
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
      const response = await app.fetch(
        new Request(`${BASE}/envois`, {
          headers: { ...BROWSER, Cookie: owner.cookie },
        }),
        { ...env, DB: broken } as unknown as Env,
        {
          waitUntil() {},
          passThroughOnException() {},
        } as unknown as ExecutionContext,
      );
      const html = await response.text();
      expect(response.status).toBe(200);
      expect(decode(html)).not.toContain("Les envois qui attendent");
      expect(h1Of(html)).toBe("Messages envoyés");
      await env.DB.prepare("DELETE FROM pending_send WHERE id = ?1")
        .bind(id)
        .run();
    });

    it("wraps a 254-character e-mail and an 80-character name without a horizontal scroll", async () => {
      const sender = await accountWithClaude("p5-ep-long", "Longue");
      const target = await accountWithClaude("p5-ep-longt", "Cible Longue");
      await insertContactPair(sender.id, target.id);
      const email = `${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(8)}.example`;
      expect(email.length).toBeGreaterThanOrEqual(254);
      await env.DB.prepare('UPDATE "user" SET "email" = ?1 WHERE "id" = ?2')
        .bind(email, target.id)
        .run();
      const name = "N".repeat(80);
      await setDisplayName(target.id, name);
      const id = await seedAcceptedMessage(sender.id, target.id, {
        title: "t",
        body: "b",
        state: "delivered",
      });
      const list = await browse("/envois", sender.cookie);
      expect(rowTitle(rowOf(list.html, id))).toBe(email);
      const detail = await browse(`/envois/${id}`, sender.cookie);
      expect(detail.text).toContain(email);
      expect(detail.html).toContain(name);
      expect(detail.html).not.toContain(' style="');
      const css = await (await SELF.fetch(`${BASE}/assets/relay.css`)).text();
      for (const selector of [".row-title", ".account-name", ".facts dd"]) {
        const at = css.indexOf(`${selector} {`);
        expect(at, selector).toBeGreaterThan(-1);
        expect(css.slice(at, css.indexOf("}", at)), selector).toContain(
          "overflow-wrap: anywhere",
        );
      }
    });
  });

  describe("/envois/:id", () => {
    it("shows a delivered message: identity card, recall section, text in the Claude-written box, hash", async () => {
      const id = ids.delivered as string;
      const { response, html, text } = await browse(`/envois/${id}`, a.cookie);
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Message envoyé");
      expect(html).toContain(
        `<title>Message envoyé — ${env.PRODUCT_NAME}</title>`,
      );
      // Identity card: caption, verified e-mail, verifier, then the facts in order.
      const card =
        /<section class="card">(.*?)<\/section>/s.exec(html)?.[1] ?? "";
      expect(strip(card)).toContain(
        `Message envoyé à ${b.email} Adresse vérifiée par ${env.PRODUCT_NAME}`,
      );
      expect(card).toContain(`<p class="account-name">${b.email}</p>`);
      expect(factsOf(html).map(([term]) => term)).toEqual([
        "Nom choisi par ce contact, non vérifié",
        "Envoyé le",
        "Taille",
        "État",
        "Lisible jusqu'au",
      ]);
      expect(factOf(html, "Nom choisi par ce contact, non vérifié")).toBe(
        "Bruno Lecteur",
      );
      expect(html).toContain(
        '<span class="untrusted untrusted--inline" dir="auto">Bruno Lecteur</span>',
      );
      expect(factOf(html, "État")).toBe("Livré");
      expect(factOf(html, "Lisible jusqu'au")).toBe(
        day((rows.delivered as MessageRow).expires_at),
      );
      // Recall section.
      expect(html).toMatch(/<h2 id="rappel">Rappeler ce message<\/h2>/);
      expect(text).toContain(
        "Votre contact ne l'a pas encore accepté : il n'a pas vu le texte. Si vous le rappelez, il ne pourra jamais l'ouvrir.",
      );
      expect(html).toMatch(
        new RegExp(
          `<a class="btn btn--secondary" href="/envois/${id}/rappeler">Rappeler ce message</a>`,
        ),
      );
      // Jump links, in order.
      const jump = /<nav class="jump"[^>]*>(.*?)<\/nav>/s.exec(html)?.[1] ?? "";
      expect(
        [...jump.matchAll(/href="([^"]+)"/g)].map((match) => match[1]),
      ).toEqual(["#rappel", "#texte", "#empreinte"]);
      // The text, in the self-claude box only.
      expect(html).toMatch(/<h2 id="texte">Texte envoyé<\/h2>/);
      expect(text).toContain(
        "Voici le texte exact que votre contact reçoit. Les liens ne sont pas cliquables et les images ne sont pas chargées.",
      );
      const box =
        /<section class="untrusted"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
      expect(decode(box)).toContain(
        "Écrit par votre Claude, contenu non vérifié",
      );
      expect(box).not.toContain("untrusted-who");
      expect(box).not.toContain("<a ");
      expect(box).not.toContain("<img");
      const headings = [
        ...box.matchAll(/<h3 class="untrusted-heading">(.*?)<\/h3>/g),
      ].map((match) => match[1]);
      expect(headings).toEqual([
        "Titre",
        "Objectif",
        "Contexte",
        "Décisions",
        "Contraintes",
        "Questions ouvertes",
      ]);
      expect(decode(box).match(/CANARY-EP-DELIVERED/g)).toHaveLength(6);
      // Nothing of the text outside the box.
      expect(outsideUntrusted(html)).not.toContain("CANARY-EP");
      expect(outsideUntrusted(html)).not.toContain(
        sampleBrief().title as string,
      );
      // The hash.
      expect(html).toMatch(/<h2 id="empreinte">Empreinte<\/h2>/);
      expect(html).toContain("Empreinte SHA-256 du reçu");
      const stored = (
        (await env.DB.prepare(
          "SELECT content_sha256 AS h FROM message WHERE id = ?1",
        )
          .bind(id)
          .first<{ h: string }>()) as { h: string }
      ).h;
      expect(html).toMatch(
        new RegExp(
          `<code class="cmd" tabindex="0" id="empreinte-envoi">${stored}</code>`,
        ),
      );
      expect(text).toContain(
        "C'est l'empreinte de votre reçu d'envoi. Votre contact voit la même : si une seule lettre avait changé, elle serait différente.",
      );
      expect(text).toContain("Retour aux envois");
      expect(html).toContain('href="/envois"');
      expect(hasButton(html, "primary")).toBe(false);
      expect(hasButton(html, "danger")).toBe(false);
      expect(html).not.toContain("danger-outline");
    });

    it("tells an accepted message with the acceptance date and a recall button", async () => {
      const id = ids.accepted as string;
      const { html, text } = await browse(`/envois/${id}`, a.cookie);
      const accepted = (rows.accepted as MessageRow).accepted_at as number;
      expect(factOf(html, "État")).toBe("Accepté");
      expect(factOf(html, "Accepté le")).toBe(moment(accepted));
      expect(factOf(html, "Lisible jusqu'au")).toBe(
        day((rows.accepted as MessageRow).expires_at),
      );
      expect(text).toContain(
        `Votre contact l'a accepté le ${day(accepted)} : le texte s'est affiché sur sa page web, et il a pu le lire, le copier ou le télécharger.`,
      );
      expect(html).toContain(`href="/envois/${id}/rappeler"`);
      expect(decode(html)).toContain("CANARY-EP-ACCEPTED");
    });

    it("explains why a transmitted message cannot be recalled, and still shows the text", async () => {
      const id = ids.read as string;
      const { html, text } = await browse(`/envois/${id}`, a.cookie);
      const data = rows.read as MessageRow;
      expect(html).toMatch(/<h2 id="rappel">Rappel impossible<\/h2>/);
      expect(text).toContain(
        `Ce message a été transmis au Claude de votre contact le ${moment(data.read_at as number)}.`,
      );
      expect(text).toContain(
        `Votre contact peut encore le lire sur le web jusqu'au ${day(data.expires_at)}.`,
      );
      expect(html).not.toContain("/rappeler");
      expect(factOf(html, "État")).toBe("Transmis à Claude");
      expect(factOf(html, "Accepté le")).toBe(
        moment(data.accepted_at as number),
      );
      expect(factOf(html, "Transmis à Claude le")).toBe(
        moment(data.read_at as number),
      );
      const jump = /<nav class="jump"[^>]*>(.*?)<\/nav>/s.exec(html)?.[1] ?? "";
      expect(
        [...jump.matchAll(/href="([^"]+)"/g)].map((match) => match[1]),
      ).toEqual(["#texte", "#empreinte"]);
      expect(decode(html)).toContain("CANARY-EP-READ");
    });

    it.each([
      [
        "refused",
        "Refusé le",
        "Votre contact a refusé ce message sans voir le texte. Le texte n'est plus disponible ici.",
      ],
      [
        "recalled",
        "Rappelé le",
        "Vous avez rappelé ce message. Le texte a été effacé de",
      ],
      [
        "expired",
        "Expiré le",
        "Ce message n'est plus disponible : sa durée de validité est passée, ou le contact a pris fin avant que le destinataire l'accepte. Le texte est effacé de",
      ],
    ])(
      "a %s message has no recall section, no jump links, « Effacé » and no text, but its hash",
      async (name, dated, sentence) => {
        const id = ids[name] as string;
        const { html, text } = await browse(`/envois/${id}`, a.cookie);
        expect(html).not.toContain('id="rappel"');
        expect(html).not.toContain('class="jump"');
        expect(html).not.toContain("/rappeler");
        expect(html).not.toContain('class="untrusted"');
        expect(html).not.toContain("CANARY-EP");
        expect(factOf(html, "Texte")).toBe("Effacé");
        expect(factOf(html, dated)).toBeDefined();
        expect(text).toContain(sentence);
        expect(html).toMatch(/<h2 id="texte">Texte envoyé<\/h2>/);
        expect(html).toMatch(/<h2 id="empreinte">Empreinte<\/h2>/);
        expect(html).toContain("Empreinte SHA-256 du reçu");
      },
    );

    it("renders an expired message the same before and after the hourly run erased its bytes", async () => {
      const id = ids.expired as string;
      const before = await browse(`/envois/${id}`, a.cookie);
      expect(
        (await messageRow(id))?.ciphertext,
        "still present between expires_at and the run",
      ).not.toBeNull();
      const recalledId = ids.recalled as string;
      expect(factOf(before.html, "Texte")).toBe(
        factOf((await browse(`/envois/${recalledId}`, a.cookie)).html, "Texte"),
      );
      // Align the stored state and destroy the bytes like the maintenance run does.
      await env.DB.prepare(
        "UPDATE message SET state = 'expired', ciphertext = NULL, purged_at = ?2 WHERE id = ?1",
      )
        .bind(id, Date.now())
        .run();
      await env.DB.prepare("DELETE FROM message_key WHERE message_id = ?1")
        .bind(id)
        .run();
      const after = await browse(`/envois/${id}`, a.cookie);
      expect(strip(after.html.replace(/<time[^>]*>/g, ""))).toBe(
        strip(before.html.replace(/<time[^>]*>/g, "")),
      );
    });

    it("omits the chosen name for a recipient who is no longer an active contact, or has none", async () => {
      const sender = await accountWithClaude("p5-ep-nm", "Expéditeur");
      const named = await accountWithClaude("p5-ep-nmn", "Nommé Contact");
      const unnamed = await accountWithClaude("p5-ep-nmu", "Sans Nom");
      await insertContactPair(sender.id, named.id);
      await insertContactPair(sender.id, unnamed.id);
      const idNamed = await seedAcceptedMessage(sender.id, named.id, {
        title: "t",
        body: "b",
        state: "delivered",
      });
      const idUnnamed = await seedAcceptedMessage(sender.id, unnamed.id, {
        title: "t",
        body: "b",
        state: "delivered",
      });
      await setDisplayName(unnamed.id, "");
      const label = "Nom choisi par ce contact, non vérifié";
      expect(
        factOf((await browse(`/envois/${idNamed}`, sender.cookie)).html, label),
      ).toBe("Nommé Contact");
      expect(
        factOf(
          (await browse(`/envois/${idUnnamed}`, sender.cookie)).html,
          label,
        ),
      ).toBeUndefined();
      await env.DB.prepare(
        "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
      )
        .bind(sender.id, named.id)
        .run();
      const ended = await browse(`/envois/${idNamed}`, sender.cookie);
      expect(factOf(ended.html, label)).toBeUndefined();
      expect(ended.html).not.toContain("Nommé Contact");
      expect(ended.text).toContain(named.email);
    });

    it("warns about invisible characters above the text, marked inside it", async () => {
      const sender = await accountWithClaude(
        "p5-ep-inv",
        "Expéditeur Invisible",
      );
      const target = await accountWithClaude("p5-ep-invt", "Cible Invisible");
      await insertContactPair(sender.id, target.id);
      const id = await seedAcceptedMessage(sender.id, target.id, {
        title: "Titre‮abc",
        body: "corps​suite",
        state: "delivered",
      });
      const { html, text } = await browse(`/envois/${id}`, sender.cookie);
      expect(html).toContain('class="alert alert--warn"');
      expect(text).toContain("Ce texte contient 2 caractères invisibles.");
      expect(html).toContain('<span class="marker">[U+202E]</span>');
      expect(html).toContain('<span class="marker">[U+200B]</span>');
      expect(html.indexOf("alert--warn")).toBeLessThan(
        html.indexOf('id="texte"'),
      );
      // The clean messages carry no warning.
      expect(
        (await browse(`/envois/${ids.delivered}`, a.cookie)).html,
      ).not.toContain("alert--warn");
    });

    it("answers 500 and shows nothing of the text when the hash differs or the content cannot be opened", async () => {
      const sender = await accountWithClaude("p5-ep-bad", "Expéditeur Altéré");
      const target = await accountWithClaude("p5-ep-badt", "Cible Altérée");
      await insertContactPair(sender.id, target.id);
      const mismatch = await seedAcceptedMessage(sender.id, target.id, {
        title: "CANARY-EP-MISMATCH",
        body: "corps",
        state: "delivered",
      });
      await env.DB.prepare(
        "UPDATE message SET content_sha256 = ?1 WHERE id = ?2",
      )
        .bind("0".repeat(64), mismatch)
        .run();
      const damaged = await seedAcceptedMessage(sender.id, target.id, {
        title: "CANARY-EP-DAMAGED",
        body: "corps",
        state: "accepted",
      });
      const stored = (await env.DB.prepare(
        "SELECT ciphertext FROM message WHERE id = ?1",
      )
        .bind(damaged)
        .first<{ ciphertext: ArrayBuffer }>()) as { ciphertext: ArrayBuffer };
      const bytes = new Uint8Array(stored.ciphertext.slice(0));
      bytes[Math.floor(bytes.length / 2)] =
        (bytes[Math.floor(bytes.length / 2)] ?? 0) ^ 0xff;
      await env.DB.prepare("UPDATE message SET ciphertext = ?1 WHERE id = ?2")
        .bind(bytes.buffer, damaged)
        .run();
      for (const id of [mismatch, damaged]) {
        const { response, html, text } = await browse(
          `/envois/${id}`,
          sender.cookie,
        );
        expect(response.status, id).toBe(500);
        expect(h1Of(html)).toBe("Ce texte ne peut pas être affiché");
        expect(text).toContain(
          "Il ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché. Le rappel reste possible si l'état le permet.",
        );
        expect(html).not.toContain("CANARY-EP");
        expect(html).not.toContain('class="untrusted"');
        // The recall stays reachable while the state allows it; the way back is there.
        expect(html).toContain(`href="/envois/${id}/rappeler"`);
        expect(text).toContain("Retour aux envois");
        expect(html).toContain(
          `<title>Message envoyé — ${env.PRODUCT_NAME}</title>`,
        );
      }
    });

    it("answers one byte-identical 404 to the recipient, a stranger, an unknown and a malformed id", async () => {
      const id = ids.delivered as string;
      const unknown = "msg_AAAAAAAAAAAAAAAAAAAAAA";
      const answers = [
        { who: b, path: id, shown: id },
        { who: c, path: id, shown: id },
        { who: a, path: unknown, shown: unknown },
      ];
      const bodies: string[] = [];
      for (const answer of answers) {
        const { response, html, text } = await browse(
          `/envois/${answer.path}`,
          answer.who.cookie,
        );
        expect(response.status).toBe(404);
        expect(h1Of(html)).toBe("Ce message est introuvable");
        expect(text).toContain(
          `Il n'existe pas, ou il n'a pas été envoyé depuis le compte ${answer.who.email}.`,
        );
        expect(text).toContain("Changer de compte");
        expect(html).toMatch(/<form method="post" action="\/deconnexion">/);
        expect(html).not.toContain("CANARY-EP");
        bodies.push(
          html
            .replaceAll(answer.who.email, "{email}")
            .replaceAll(answer.shown, "{id}")
            .replace(/<title>.*?<\/title>/s, ""),
        );
      }
      expect(bodies[1]).toBe(bodies[0]);
      expect(bodies[2]).toBe(bodies[0]);
      const malformed = await browse("/envois/not-an-id", a.cookie);
      expect(malformed.response.status).toBe(404);
      expect(h1Of(malformed.html)).toBe("Ce message est introuvable");
    });
  });

  describe("without side effects and without red", () => {
    it("leaves every table identical after ten visits of the list and of each state", async () => {
      const tables = [
        "message",
        "message_key",
        "notification",
        "read_taint",
        "pending_send",
        "contact",
        "rate_bucket",
      ];
      const before = await tableSnapshot(tables);
      for (let visit = 0; visit < 10; visit += 1) {
        await browse("/envois", a.cookie);
        for (const id of Object.values(ids)) {
          await browse(`/envois/${id}`, a.cookie);
          await browse(`/envois/${id}/rappeler`, a.cookie);
        }
      }
      expect(await tableSnapshot(tables)).toBe(before);
    });

    it("uses no outlined danger, no solid danger and no primary button on the list and the detail pages", async () => {
      const pages = [
        "/envois",
        ...Object.values(ids).map((id) => `/envois/${id}`),
      ];
      for (const path of pages) {
        const { html } = await browse(path, a.cookie);
        expect(hasButton(html, "danger"), path).toBe(false);
        expect(hasButton(html, "primary"), path).toBe(false);
        expect(html, path).not.toContain("danger-outline");
        expect(html, path).not.toContain(' style="');
      }
    });

    it("keeps the key and the bytes of an open message while only reading it", async () => {
      expect(await keyCount(ids.delivered as string)).toBe(1);
      expect(
        (await messageRow(ids.delivered as string))?.ciphertext,
      ).not.toBeNull();
    });
  });

  describe("the recall confirmation", () => {
    it("restates the recipient, lists the delivered consequences, then the safe option before the red one", async () => {
      const id = ids.delivered as string;
      const { response, html, text } = await browse(
        `/envois/${id}/rappeler`,
        a.cookie,
      );
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Rappeler ce message ?");
      expect(html).toContain(
        `<title>Rappeler un message — ${env.PRODUCT_NAME}</title>`,
      );
      // Focus shell: no navigation.
      expect(html).not.toContain('<nav class="nav"');
      const card =
        /<section class="card">(.*?)<\/section>/s.exec(html)?.[1] ?? "";
      expect(strip(card)).toContain(
        `Ce message a été envoyé à ${b.email} Adresse vérifiée par ${env.PRODUCT_NAME}`,
      );
      expect(factsOf(html).map(([term]) => term)).toEqual([
        "Envoyé le",
        "Taille",
        "État",
      ]);
      expect(factOf(html, "État")).toBe("Livré");
      expect(html).toMatch(/<h2>Ce qui se passe si vous rappelez<\/h2>/);
      const items = [
        ...(
          /<ul class="scope-list">(.*?)<\/ul>/s.exec(html)?.[1] ?? ""
        ).matchAll(/<li>(.*?)<\/li>/gs),
      ].map((match) => strip(match[1] ?? ""));
      expect(items).toEqual([
        "Votre contact ne pourra jamais l'ouvrir, ni sur le web ni dans son Claude. Il n'a pas vu le texte.",
        `Le texte est effacé de ${env.PRODUCT_NAME} tout de suite : vous ne pourrez plus le revoir ici. L'empreinte reste dans votre historique.`,
        "Votre contact voit « Rappelé » à la place du message. Nous ne lui envoyons pas d'e-mail.",
        "Si son Claude l'ouvre avant que vous confirmiez, le rappel ne sera plus possible.",
        "Le rappel est définitif. Pour envoyer à nouveau ce brief, demandez à votre Claude de le renvoyer : il partira comme un nouveau message.",
      ]);
      expect(text).toContain(
        "Vérifiez le destinataire ci-dessus avant de rappeler.",
      );
      expect(html).toMatch(/<p class="verify">/);
      // The safe link first, then the form with the red button; same size classes, one red fill.
      const keep = html.indexOf("Garder le message");
      const form = html.indexOf(
        `<form method="post" action="/envois/${id}/rappeler"`,
      );
      expect(keep).toBeGreaterThan(-1);
      expect(form).toBeGreaterThan(keep);
      const keepClass =
        /<a class="([^"]*)" href="\/envois\/[^"]*">Garder le message<\/a>/.exec(
          html,
        )?.[1];
      const recallClass =
        /<button class="([^"]*)"[^>]*>Rappeler le message<\/button>/.exec(
          html,
        )?.[1];
      expect(keepClass).toContain("btn--secondary");
      expect(recallClass).toContain("btn--danger");
      expect(keepClass?.replace("btn--secondary", "").trim()).toBe(
        recallClass?.replace("btn--danger", "").trim(),
      );
      expect(html).toContain(`href="/envois/${id}"`);
      expect(html.match(/btn--danger/g)).toHaveLength(1);
      expect(hasButton(html, "primary")).toBe(false);
      expect(html).not.toContain("danger-outline");
      expect(html.slice(form, html.indexOf("</form>", form))).not.toContain(
        'type="hidden"',
      );
      expect(html).not.toContain("CANARY-EP");
    });

    it("names the acceptance date for an accepted message", async () => {
      const id = ids.accepted as string;
      const { html, text } = await browse(`/envois/${id}/rappeler`, a.cookie);
      const accepted = (rows.accepted as MessageRow).accepted_at as number;
      expect(factsOf(html).map(([term]) => term)).toEqual([
        "Envoyé le",
        "Taille",
        "État",
        "Accepté le",
      ]);
      expect(factOf(html, "Accepté le")).toBe(moment(accepted));
      expect(text).toContain(
        `Votre contact ne pourra plus l'ouvrir, ni sur le web ni dans son Claude. Il a pu voir le texte sur sa page web depuis le ${day(accepted)} : ce qu'il a déjà lu, copié ou téléchargé reste chez lui.`,
      );
      expect(text).not.toContain("Il n'a pas vu le texte.");
      expect(html.match(/<li>/g)).toHaveLength(5);
    });

    it("goes back to the message with a 303 when it is no longer recallable, and answers the 404 page for strangers", async () => {
      for (const name of ["read", "refused", "recalled", "expired"]) {
        const id = ids[name] as string;
        const { response } = await browse(`/envois/${id}/rappeler`, a.cookie);
        expect(response.status, name).toBe(303);
        expect(response.headers.get("Location"), name).toBe(`/envois/${id}`);
      }
      const id = ids.delivered as string;
      for (const [who, path] of [
        [b, id],
        [c, id],
        [a, "msg_AAAAAAAAAAAAAAAAAAAAAA"],
        [a, "not-an-id"],
      ] as const) {
        const { response, html } = await browse(
          `/envois/${path}/rappeler`,
          who.cookie,
        );
        expect(response.status).toBe(404);
        expect(h1Of(html)).toBe("Ce message est introuvable");
      }
    });
  });

  describe("the nav and the sign-in return", () => {
    function navOf(html: string): string[] {
      const nav = /<nav class="nav"[^>]*>(.*?)<\/nav>/s.exec(html)?.[1] ?? "";
      return [...nav.matchAll(/<li>(.*?)<\/li>/gs)].map((match) =>
        strip(match[1] ?? ""),
      );
    }

    it("puts « Messages envoyés » right after « Messages » for a signed-in user", async () => {
      const { html } = await browse("/messages", a.cookie);
      expect(navOf(html)).toEqual([
        "Messages",
        "Messages envoyés",
        "Contacts",
        "Assistants connectés",
        "Sécurité",
        "Se déconnecter",
      ]);
      expect(html).toContain('<a href="/envois">Messages envoyés</a>');
    });

    it("keeps the held-sends item after « Messages envoyés » and « Notifications » out of the nav", async () => {
      const owner = await accountWithClaude("p5-ep-nav", "Navigation");
      const other = await accountWithClaude("p5-ep-navo", "Autre Navigation");
      await insertContactPair(owner.id, other.id);
      const id = "c".repeat(32);
      await env.DB.prepare(
        `INSERT INTO pending_send (id, user_id, recipient_id, recipient_contact_id,
                content_sha256, size_chars, created_at, expires_at, status)
         VALUES (?1, ?2, ?3, 'ct_x', ?4, 10, ?5, ?6, 'pending')`,
      )
        .bind(
          id,
          owner.id,
          other.id,
          "a".repeat(64),
          Date.now() - 1000,
          Date.now() + 20 * 60_000,
        )
        .run();
      const { html } = await browse("/messages", owner.cookie);
      expect(navOf(html)).toEqual([
        "Messages",
        "Messages envoyés",
        "Envois en attente (1)",
        "Contacts",
        "Assistants connectés",
        "Sécurité",
        "Se déconnecter",
      ]);
      expect(navOf(html).join(" ")).not.toContain("Notifications");
      // /notifications stays reachable from /appareils (04.1 D94: no nav item for it).
      const devices = await browse("/appareils", owner.cookie);
      expect(devices.html).toContain('href="/notifications"');
      await env.DB.prepare("DELETE FROM pending_send WHERE id = ?1")
        .bind(id)
        .run();
    });

    it("marks « Messages envoyés » current on the list, on a message and on the 404 of a message", async () => {
      for (const path of [
        "/envois",
        `/envois/${ids.delivered}`,
        `/envois/${ids.recalled}`,
        `/envois/${ids.expired}`,
        "/envois/msg_AAAAAAAAAAAAAAAAAAAAAA",
      ]) {
        const { html } = await browse(path, a.cookie);
        expect(html, path).toContain(
          '<a href="/envois" aria-current="page">Messages envoyés</a>',
        );
        expect(html.match(/aria-current="page"/g), path).toHaveLength(1);
      }
      // Not on the pages of other items.
      const inbox = await browse("/messages", a.cookie);
      expect(inbox.html).not.toContain('aria-current="page">Messages envoyés');
    });

    it("leaves the signed-out nav as it was", async () => {
      const { html } = await browse("/installer");
      expect(navOf(html)).toEqual(["Installer", "Sécurité", "Se connecter"]);
      expect(html).not.toContain("Messages envoyés");
    });

    it("sends a visitor without a session to the sign-in page and back", async () => {
      const id = ids.delivered as string;
      for (const path of [
        "/envois",
        `/envois/${id}`,
        `/envois/${id}/rappeler`,
      ]) {
        const { response } = await browse(path);
        expect(response.status, path).toBe(302);
        expect(response.headers.get("Location"), path).toBe(
          `/connexion?next=${encodeURIComponent(path)}`,
        );
      }
      const sign = await browse(
        `/connexion?next=${encodeURIComponent(`/envois/${id}`)}`,
      );
      expect(sign.text).toContain(
        "Connectez-vous pour consulter vos messages envoyés.",
      );
      expect(sign.html.match(/class="alert alert--info"/g)).toHaveLength(1);
      const contact = await browse(
        `/connexion?next=${encodeURIComponent("/contacts/ct_Ab_-Cd0123456789XYZabc")}`,
      );
      expect(contact.text).toContain("Connectez-vous pour continuer.");
      expect(contact.text).not.toContain("messages envoyés");
    });
  });
});

// Plan 09-07 (UI-SPEC D134, D145, P82, P83): the sender's list and page of a skill carry the tag
// « Skill », the status words of a skill, the manifest and the numbered text, and no recall.
describe("the sender's pages of a skill", () => {
  it("lists a skill with its tag and status word, shows its manifest and text, and offers no recall", async () => {
    const pair = await skillPair("p9-07-envois");
    const delivered = await deliveredSkill(pair);
    const list = await browse("/envois", pair.a.cookie);
    const row = rowOf(list.html, delivered.messageId);
    expect(strip(row)).toMatch(/En attente de décision\s+Skill/);
    expect(strip(row)).not.toContain("Rappelé");
    const detail = await browse(
      `/envois/${delivered.messageId}`,
      pair.a.cookie,
    );
    expect(detail.response.status).toBe(200);
    expect(h1Of(detail.html)).toBe("Skill envoyée");
    expect(detail.text).toContain(delivered.sha256);
    expect(detail.html).toContain('id="L1"');
    expect(strip(detail.html)).not.toContain("Rappeler");
    expect(detail.html).not.toContain("/rappeler");
    // The confirmation page of a recall does not open for a skill.
    const confirm = await browse(
      `/envois/${delivered.messageId}/rappeler`,
      pair.a.cookie,
    );
    expect(confirm.response.status).toBe(303);
    expect(confirm.response.headers.get("Location")).toBe(
      `/envois/${delivered.messageId}`,
    );
  });
});
