// The contact management pages of phase 5 (plan 05-05, CONT-02, UI-SPEC P25 to P28, D44 to D46,
// D51): /contacts and its deltas (« Gérer le contact », « Contacts bloqués », three flashes),
// /contacts/:id (active and blocked), the two confirmation pages, the three POSTs with their
// same-origin check and double submit, the 404 that is no oracle, long text, and the button order
// of the gate 7. Contacts are plain accounts joined by rows; the core is proven by contact-end.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { endContact } from "../src/core/contacts.ts";
import { testOutbox } from "../src/email/sender.ts";
import { fmtDay, fr } from "../src/ui/page.tsx";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import { insertContactPair } from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  type ContactAction,
  contactIdOf,
  endContactOnWeb,
} from "./helpers/phase5.ts";
import { decode, h1Of, post } from "./helpers/signin.ts";

const NBSP = String.fromCharCode(0xa0);
const BROWSER = { Accept: "text/html,application/xhtml+xml" };

async function browse(path: string, cookie?: string) {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { ...BROWSER, ...(cookie ? { Cookie: cookie } : {}) },
  });
  const html = await response.text();
  return { response, html, text: decode(html) };
}

function strip(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function flat(text: string): string {
  return fr(text).replaceAll(NBSP, " ");
}

function day(ms: number): string {
  return fmtDay(ms).replaceAll(NBSP, " ");
}

function outsideBoxes(html: string): string {
  return html.replace(
    /<span class="untrusted untrusted--inline" dir="auto">[\s\S]*?<\/span>/g,
    "",
  );
}

function rowsOf(html: string): string[] {
  return html.split('<li class="row card">').slice(1);
}

function sectionOf(html: string, heading: string): string {
  const start = html.indexOf(`<h2>${heading}</h2>`);
  if (start === -1) {
    return "";
  }
  const end = html.indexOf("</section>", start);
  return html.slice(start, end);
}

// The items of the page's consequence or difference list (the navigation rows are not in it).
function listItems(html: string): string[] {
  const list = /<ul class="scope-list">(.*?)<\/ul>/s.exec(html)?.[1] ?? "";
  return [...list.matchAll(/<li>(.*?)<\/li>/gs)].map((match) =>
    strip(match[1] ?? ""),
  );
}

const TABLES = [
  "contact",
  "message",
  "message_key",
  "notification",
  "contact_invitation",
  "read_taint",
  "pending_send",
];

const FLASH = {
  "contact-supprime":
    "Contact supprimé. Vous ne pouvez plus vous envoyer de messages l'un à l'autre, et ses messages qui attendaient votre décision sont fermés. Les messages déjà acceptés restent lisibles jusqu'à leur expiration.",
  "contact-bloque":
    "Contact bloqué. Cette personne ne peut plus vous envoyer de message, et ses messages qui attendaient votre décision sont fermés. Les messages déjà acceptés restent lisibles jusqu'à leur expiration.",
  "contact-debloque":
    "Contact débloqué. Elle ne redevient pas votre contact pour autant : il faudra une invitation acceptée de chaque côté. Une invitation que vous avez déjà reçue d'elle et qui est encore valable peut servir.",
} as const;

const DELETE_ITEMS = [
  "Cette personne disparaît de vos contacts, et vous des siens.",
  "Aucun de vous deux ne peut plus envoyer de message à l'autre.",
  "Ses messages qui attendent encore votre décision sont fermés : ils ne pourront plus être ouverts et leur texte est effacé. De son côté, ils apparaissent comme expirés.",
  "Les messages que vous avez déjà acceptés restent lisibles jusqu'à leur expiration. Ceux que vous lui avez envoyés ne changent pas : depuis « Messages envoyés », vous pouvez rappeler ceux qu'elle n'a pas encore transmis à son Claude.",
  "Une demande de contact en cours entre vous est fermée.",
  "Nous ne la prévenons pas, mais elle verra que vous ne figurez plus dans ses contacts : juste après, elle voit la même chose que si vous l'aviez bloquée.",
  "Chacun de vous pourra inviter l'autre à nouveau. Si vous acceptez une de ses invitations, elle saura que vous ne l'aviez pas bloquée ; si vous n'y répondez pas, elle ne pourra pas savoir pourquoi.",
];

const BLOCK_ITEMS = [
  "Cette personne disparaît de vos contacts, et vous des siens.",
  "Elle ne peut plus vous envoyer de message. Si elle vous envoie un nouveau lien d'invitation, vous ne pourrez pas l'accepter tant qu'elle reste bloquée ; de son côté, l'invitation reste simplement sans réponse.",
  "Ses messages qui attendent encore votre décision sont fermés : ils ne pourront plus être ouverts et leur texte est effacé. De son côté, ils apparaissent comme expirés.",
  "Les messages que vous avez déjà acceptés restent lisibles jusqu'à leur expiration. Ceux que vous lui avez envoyés ne changent pas : depuis « Messages envoyés », vous pouvez rappeler ceux qu'elle n'a pas encore transmis à son Claude.",
  "Une demande de contact en cours entre vous est fermée.",
  "Nous ne la prévenons pas. Juste après, elle voit la même chose qu'après une suppression. Ensuite, ses nouvelles invitations restent sans réponse ; comme une invitation peut aussi rester sans réponse après une suppression, ce silence ne lui apprend pas que vous l'avez bloquée.",
  "Vous pourrez la débloquer depuis « Contacts ».",
  "Les messages que vous lui avez envoyés avant le blocage restent chez elle : elle peut encore les accepter ou les refuser, et vous voyez sa décision. Pour les retirer, rappelez-les depuis « Messages envoyés », avant ou après le blocage, tant qu'ils ne sont pas transmis à son Claude.",
];

const HELPER =
  "Une personne bloquée ne peut plus vous envoyer de message, et vous ne pouvez pas accepter ses invitations. Nous ne la prévenons pas. Juste après, elle voit la même chose qu'après une suppression ; ensuite, ses nouvelles invitations restent sans réponse, ce qui peut aussi arriver après une suppression. Si vous la débloquez et acceptez une de ses invitations, elle saura qu'elle n'est plus bloquée.";

interface Other {
  person: Person;
  ct: string;
  oCt: string;
}

describe("contact management pages", () => {
  let v: Person;
  let stranger: Person;

  beforeAll(async () => {
    v = await person("p5-cp-v", "Viva Gestion");
    stranger = await person("p5-cp-s", "Samuel Etranger");
  });

  afterEach(() => {
    captureConsole().restore();
  });

  async function newContact(name: string, owner: Person = v): Promise<Other> {
    const other = await person("p5-cp-o", name);
    const ids = await insertContactPair(owner.id, other.id);
    return { person: other, ct: ids.aToB, oCt: ids.bToA };
  }

  describe("/contacts", () => {
    it("gives every contact row a secondary « Gérer le contact » with the e-mail for a screen reader, and no blocked section while nobody is blocked", async () => {
      const lonely = await person("p5-cp-lonely", "Seule Personne");
      const a = await newContact("Alice Une", lonely);
      const b = await newContact("Bruno Deux", lonely);
      const { html, text } = await browse("/contacts", lonely.cookie);
      for (const entry of [a, b]) {
        expect(html).toContain(
          `<a class="btn btn--secondary" href="/contacts/${entry.ct}">Gérer le contact<span class="sr-only"> ${entry.person.email}</span></a>`,
        );
      }
      expect(text).not.toContain("Contacts bloqués");
      expect(html).not.toMatch(/<h2[^>]*>Contacts bloqués<\/h2>/);
    });

    it("lists the blocked people last, by the verified e-mail with the tag, the date and the helper, never a name", async () => {
      const owner = await person("p5-cp-bl", "Maitre Liste");
      const request = await newContact("Premier Demandeur", owner);
      const keeper = await newContact("Contact Gardé", owner);
      const blocked = await newContact("Nom Secret Bloqué", owner);
      const at = Date.UTC(2026, 10, 20, 10, 0, 0);
      await endContact(env.DB, owner.id, blocked.ct, "blocked", at);
      // A pending link and a claimed request make every section render before « Contacts bloqués ».
      await post("/contacts/invitations", {}, { cookie: owner.cookie });
      const { html, text } = await browse("/contacts", owner.cookie);
      const headings = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(
        (match) => decode(match[1] ?? ""),
      );
      expect(headings.at(-1)).toBe("Contacts bloqués");
      expect(headings.indexOf("Mes contacts")).toBeLessThan(
        headings.indexOf("Invitations en attente"),
      );
      expect(headings.indexOf("Invitations en attente")).toBeLessThan(
        headings.indexOf("Contacts bloqués"),
      );
      const section = sectionOf(html, "Contacts bloqués");
      const row = rowsOf(section)[0] ?? "";
      expect(row).toContain(
        `<h3 class="row-title">${blocked.person.email}</h3>`,
      );
      expect(row).toMatch(
        /<span class="tag tag--neutral"><svg[^>]*>[\s\S]*?<circle cx="12" cy="12" r="10"[\s\S]*?<\/svg>Bloqué<\/span>/,
      );
      expect(strip(row)).toContain(`Bloqué le ${day(at)}`);
      expect(row).toContain(
        `<a class="btn btn--secondary" href="/contacts/${blocked.ct}">Gérer le contact<span class="sr-only"> ${blocked.person.email}</span></a>`,
      );
      expect(strip(section)).toContain(flat(HELPER));
      // The blocked person left « Mes contacts »; their chosen name appears nowhere.
      expect(sectionOf(html, "Mes contacts")).not.toContain(
        blocked.person.email,
      );
      expect(sectionOf(html, "Mes contacts")).toContain(keeper.person.email);
      expect(text).not.toContain("Nom Secret Bloqué");
      expect(request.person.email).toBeTruthy();
    });

    it("shows each of the three flashes as a status with its exact copy, and ignores any other key", async () => {
      for (const [key, copy] of Object.entries(FLASH)) {
        const { html } = await browse(`/contacts?msg=${key}`, v.cookie);
        expect(html).toMatch(/<div class="alert alert--info" role="status"/);
        expect(strip(html)).toContain(flat(copy));
      }
      const unknown = await browse("/contacts?msg=contact-inconnu", v.cookie);
      expect(unknown.html).not.toContain('role="status"');
    });
  });

  describe("GET /contacts/:id", () => {
    it("shows an active contact: identity card, the two secondary entry actions, the messages links, no red", async () => {
      const entry = await newContact("Olivia Choisie");
      const { response, html, text } = await browse(
        `/contacts/${entry.ct}`,
        v.cookie,
      );
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Gérer un contact");
      expect(html).toContain(
        `<title>Gérer un contact — ${env.PRODUCT_NAME}</title>`,
      );
      const card =
        /<section class="card">(.*?)<\/section>/s.exec(html)?.[1] ?? "";
      expect(strip(card)).toContain(
        `Contact ${entry.person.email} Adresse vérifiée par ${env.PRODUCT_NAME}`,
      );
      expect(card).toContain(
        `<p class="account-name">${entry.person.email}</p>`,
      );
      const terms = [...card.matchAll(/<dt>(.*?)<\/dt>/g)].map((match) =>
        decode(match[1] ?? ""),
      );
      expect(terms).toEqual([
        "Nom choisi par ce contact, non vérifié",
        "Contact depuis le",
      ]);
      expect(card).toContain(
        '<span class="untrusted untrusted--inline" dir="auto">Olivia Choisie</span>',
      );
      expect(outsideBoxes(html)).not.toContain("Olivia Choisie");
      expect(html).toContain("<h2>Supprimer ou bloquer</h2>");
      expect(listItems(html)).toEqual([
        flat(
          "Supprimer : vous ne pourrez plus vous envoyer de messages. Chacun de vous pourra inviter l'autre à nouveau plus tard.",
        ),
        flat(
          "Bloquer : cette personne ne pourra plus vous envoyer de message, ni vous faire accepter une nouvelle invitation, tant que vous ne l'aurez pas débloquée.",
        ),
      ]);
      const del = html.indexOf(
        `<a class="btn btn--secondary" href="/contacts/${entry.ct}/supprimer">Supprimer ce contact</a>`,
      );
      const block = html.indexOf(
        `<a class="btn btn--secondary" href="/contacts/${entry.ct}/bloquer">Bloquer ce contact</a>`,
      );
      expect(del).toBeGreaterThan(-1);
      expect(block).toBeGreaterThan(del);
      expect(html).toContain("<h2>Messages échangés</h2>");
      expect(strip(html)).toContain(
        flat(
          "Vos envois sont dans « Messages envoyés », les messages reçus dans « Messages ».",
        ),
      );
      expect(html).toContain('<a href="/envois">Messages envoyés</a>');
      expect(html).toContain('<a href="/messages">Messages</a>');
      expect(text).toContain("Revenir aux contacts");
      // The app shell, with « Contacts » current.
      expect(html).toMatch(/href="\/contacts"[^>]*aria-current="page"/);
      // Gate 7: the entry actions are secondary, no red, nothing primary.
      expect(html).not.toContain("btn--danger");
      expect(html).not.toContain("btn--primary");
      expect(response.headers.get("Cache-Control")).toBe(
        "no-store, no-transform",
      );
    });

    it("omits the chosen name when there is none, and shows no name for a blocked person", async () => {
      const entry = await newContact("Nom Cache Ensuite");
      await env.DB.prepare('UPDATE "user" SET "name" = \'\' WHERE "id" = ?1')
        .bind(entry.person.id)
        .run();
      const bare = await browse(`/contacts/${entry.ct}`, v.cookie);
      expect(bare.html).not.toContain("Nom choisi par ce contact");
      const named = await newContact("Marie Visible");
      const at = Date.UTC(2026, 10, 21, 8, 30, 0);
      await endContact(env.DB, v.id, named.ct, "blocked", at);
      const { response, html, text } = await browse(
        `/contacts/${named.ct}`,
        v.cookie,
      );
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Contact bloqué");
      expect(html).toContain(
        `<title>Contact bloqué — ${env.PRODUCT_NAME}</title>`,
      );
      expect(html).toContain(
        `<p class="account-name">${named.person.email}</p>`,
      );
      expect(strip(html)).toContain(`Bloqué le ${day(at)}`);
      expect(html).not.toContain("Marie Visible");
      expect(text).not.toContain("Nom choisi par ce contact");
      expect(html).toContain("<h2>Débloquer</h2>");
      expect(strip(html)).toContain(
        flat(
          "Si vous débloquez cette personne, vous pourrez de nouveau accepter ses invitations. Elle ne redevient pas votre contact pour autant : il faudra une invitation acceptée de chaque côté. Une invitation que vous avez déjà reçue d'elle et qui est encore valable peut servir.",
        ),
      );
      expect(html).toContain(
        `<form method="post" action="/contacts/${named.ct}/debloquer"><button class="btn btn--secondary" type="submit">Débloquer ce contact</button></form>`,
      );
      expect(html).not.toContain("btn--danger");
      expect(html).not.toContain("btn--primary");
    });

    it("answers one 404 for a removed, an unknown, a foreign and a malformed id, and sends a signed-out visitor to sign in", async () => {
      const gone = await newContact("Partie Vite");
      await endContact(env.DB, v.id, gone.ct, "removed", Date.now());
      const mine = await newContact("Contact Visible");
      const foreignId = mine.ct;
      const unknown = "ct_AAAAAAAAAAAAAAAAAAAAAA";
      const answers = [
        await browse(`/contacts/${gone.ct}`, v.cookie),
        await browse(`/contacts/${unknown}`, v.cookie),
        await browse(`/contacts/${foreignId}`, stranger.cookie),
        await browse("/contacts/pas-un-id", v.cookie),
        // The other person's own row of a removed pair is removed too.
        await browse(`/contacts/${gone.oCt}`, gone.person.cookie),
      ];
      for (const answer of answers) {
        expect(answer.response.status).toBe(404);
        expect(h1Of(answer.html)).toBe("Ce contact n'existe plus");
        expect(strip(answer.html)).toContain(
          "Il a déjà été supprimé, ou il n'est pas lié à votre compte.",
        );
        expect(answer.html).toContain("Voir mes contacts");
        expect(answer.html).toContain('href="/contacts"');
        expect(answer.html).not.toContain(mine.person.email);
      }
      const bodies = answers.slice(0, 4).map((answer) => answer.html);
      // Same page byte for byte once the viewer's own address is out (the nav carries none).
      expect(
        new Set(bodies.map((html) => html.replace(/<title>.*?<\/title>/, "")))
          .size,
      ).toBeLessThanOrEqual(2);
      for (const path of [
        `/contacts/${mine.ct}`,
        `/contacts/${mine.ct}/supprimer`,
        `/contacts/${mine.ct}/bloquer`,
      ]) {
        const out = await browse(path);
        expect(out.response.status).toBe(302);
        expect(out.response.headers.get("Location")).toBe(
          `/connexion?next=${encodeURIComponent(path)}`,
        );
      }
    });

    it("renders the same 404 body for the four ids", async () => {
      const gone = await newContact("Partie Encore");
      await endContact(env.DB, v.id, gone.ct, "removed", Date.now());
      const bodies = [
        (await browse(`/contacts/${gone.ct}`, v.cookie)).html,
        (await browse("/contacts/ct_AAAAAAAAAAAAAAAAAAAAAA", v.cookie)).html,
        (await browse(`/contacts/${gone.ct}`, stranger.cookie)).html,
        (await browse("/contacts/xx", v.cookie)).html,
      ];
      const hidden = (html: string) =>
        html.replace(
          /<input type="hidden" name="next" value="[^"]*"\s*\/?>/g,
          "",
        );
      // The only difference allowed is the signed-in account's own address, if the page shows it.
      const unified = bodies.map((html) =>
        hidden(html)
          .replaceAll(v.email, "{me}")
          .replaceAll(stranger.email, "{me}"),
      );
      expect(new Set(unified).size).toBe(1);
    });
  });

  describe("the confirmation pages", () => {
    it("restates the person and every consequence of a delete, the safe link first, then the red button", async () => {
      const entry = await newContact("Gaston Quitte");
      const { response, html } = await browse(
        `/contacts/${entry.ct}/supprimer`,
        v.cookie,
      );
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Supprimer ce contact ?");
      expect(html).toContain(
        `<title>Supprimer un contact — ${env.PRODUCT_NAME}</title>`,
      );
      // Focus shell: no navigation.
      expect(html).not.toContain('<nav class="nav"');
      expect(html).toContain(
        `<p class="account-name">${entry.person.email}</p>`,
      );
      expect(strip(html)).toContain(`Adresse vérifiée par ${env.PRODUCT_NAME}`);
      expect(html).toContain("<h2>Ce qui se passe si vous supprimez</h2>");
      expect(listItems(html)).toEqual(DELETE_ITEMS.map(flat));
      expect(decode(html)).toContain(
        `<p class="verify">${fr("Vérifiez l'adresse ci-dessus avant de supprimer.")}</p>`,
      );
      const keep = html.indexOf(
        `<a class="btn btn--secondary" href="/contacts/${entry.ct}">Garder ce contact</a>`,
      );
      const form = html.indexOf(
        `<form method="post" action="/contacts/${entry.ct}/supprimer">`,
      );
      expect(keep).toBeGreaterThan(-1);
      expect(form).toBeGreaterThan(keep);
      expect(html).toContain(
        '<button class="btn btn--danger" type="submit">Supprimer le contact</button>',
      );
      expect(html.match(/btn--danger/g)).toHaveLength(1);
      expect(html).not.toContain("btn--primary");
      expect(html).not.toContain("danger-outline");
      expect(html).not.toContain("autofocus");
      expect(html).not.toContain('type="hidden"');
    });

    it("restates the person and every consequence of a block, the same layout", async () => {
      const entry = await newContact("Hector Bloque");
      const { response, html } = await browse(
        `/contacts/${entry.ct}/bloquer`,
        v.cookie,
      );
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Bloquer ce contact ?");
      expect(html).toContain(
        `<title>Bloquer un contact — ${env.PRODUCT_NAME}</title>`,
      );
      expect(html).not.toContain('<nav class="nav"');
      expect(html).toContain("<h2>Ce qui se passe si vous bloquez</h2>");
      expect(listItems(html)).toEqual(BLOCK_ITEMS.map(flat));
      expect(decode(html)).toContain(
        `<p class="verify">${fr("Vérifiez l'adresse ci-dessus avant de bloquer.")}</p>`,
      );
      const keep = html.indexOf(
        `<a class="btn btn--secondary" href="/contacts/${entry.ct}">Garder ce contact</a>`,
      );
      const form = html.indexOf(
        `<form method="post" action="/contacts/${entry.ct}/bloquer">`,
      );
      expect(keep).toBeGreaterThan(-1);
      expect(form).toBeGreaterThan(keep);
      expect(html).toContain(
        '<button class="btn btn--danger" type="submit">Bloquer le contact</button>',
      );
      expect(html.match(/btn--danger/g)).toHaveLength(1);
      expect(html).not.toContain("btn--primary");
      expect(html).not.toContain("danger-outline");
      expect(html).not.toContain("autofocus");
    });

    it("sends a blocked row back to its page with a 303 and answers the 404 for any other id", async () => {
      const entry = await newContact("Ida Bloquee");
      await endContact(env.DB, v.id, entry.ct, "blocked", Date.now());
      for (const action of ["supprimer", "bloquer"]) {
        const out = await browse(`/contacts/${entry.ct}/${action}`, v.cookie);
        expect(out.response.status).toBe(303);
        expect(out.response.headers.get("Location")).toBe(
          `/contacts/${entry.ct}`,
        );
        const foreign = await browse(
          `/contacts/${entry.ct}/${action}`,
          stranger.cookie,
        );
        expect(foreign.response.status).toBe(404);
        expect(h1Of(foreign.html)).toBe("Ce contact n'existe plus");
        const malformed = await browse(`/contacts/zzz/${action}`, v.cookie);
        expect(malformed.response.status).toBe(404);
      }
    });

    it("changes nothing on ten GETs of the three pages", async () => {
      const entry = await newContact("Jules Lecteur");
      const before = await tableSnapshot(TABLES);
      for (let round = 0; round < 10; round += 1) {
        for (const path of [
          `/contacts/${entry.ct}`,
          `/contacts/${entry.ct}/supprimer`,
          `/contacts/${entry.ct}/bloquer`,
        ]) {
          expect((await browse(path, v.cookie)).response.status).toBe(200);
        }
      }
      expect(await tableSnapshot(TABLES)).toBe(before);
    });
  });

  describe("the POSTs", () => {
    it("deletes after a same-origin POST, answers 303 with the flash, and e-mails nobody", async () => {
      const entry = await newContact("Karim Supprime");
      const outbox = testOutbox().length;
      const response = await endContactOnWeb(v, entry.ct, "supprimer");
      expect(response.status).toBe(303);
      expect(response.headers.get("Location")).toBe(
        "/contacts?msg=contact-supprime",
      );
      const rows = await env.DB.prepare(
        "SELECT owner_id, status FROM contact WHERE owner_id IN (?1, ?2) AND contact_user_id IN (?1, ?2)",
      )
        .bind(v.id, entry.person.id)
        .all<{ owner_id: string; status: string }>();
      expect(rows.results.map((row) => row.status)).toEqual([
        "removed",
        "removed",
      ]);
      expect(testOutbox().length).toBe(outbox);
      const landed = await browse(
        response.headers.get("Location") ?? "",
        v.cookie,
      );
      expect(strip(landed.html)).toContain(flat(FLASH["contact-supprime"]));
      expect(landed.html).not.toContain(entry.person.email);
    });

    it("blocks, shows the person under « Contacts bloqués », and unblocks into a removed row", async () => {
      const entry = await newContact("Laure Bloquee");
      const blocked = await endContactOnWeb(v, entry.ct, "bloquer");
      expect(blocked.status).toBe(303);
      expect(blocked.headers.get("Location")).toBe(
        "/contacts?msg=contact-bloque",
      );
      const list = await browse("/contacts?msg=contact-bloque", v.cookie);
      expect(strip(list.html)).toContain(flat(FLASH["contact-bloque"]));
      expect(sectionOf(list.html, "Contacts bloqués")).toContain(
        entry.person.email,
      );
      const rowAfterBlock = await env.DB.prepare(
        "SELECT status FROM contact WHERE id = ?1",
      )
        .bind(entry.ct)
        .first<{ status: string }>();
      expect(rowAfterBlock?.status).toBe("blocked");
      const unblocked = await endContactOnWeb(v, entry.ct, "debloquer");
      expect(unblocked.status).toBe(303);
      expect(unblocked.headers.get("Location")).toBe(
        "/contacts?msg=contact-debloque",
      );
      const rowAfter = await env.DB.prepare(
        "SELECT status, status_at FROM contact WHERE id = ?1",
      )
        .bind(entry.ct)
        .first<{ status: string; status_at: number }>();
      expect(rowAfter?.status).toBe("removed");
      expect(rowAfter?.status_at).toBeGreaterThan(0);
      const landed = await browse("/contacts?msg=contact-debloque", v.cookie);
      expect(strip(landed.html)).toContain(flat(FLASH["contact-debloque"]));
      // No contact came back: the person is neither in the list nor reachable.
      expect(landed.html).not.toContain(entry.person.email);
    });

    it("refuses a POST without a same-origin header with the 403 page, changes nothing and logs the refusal", async () => {
      const entry = await newContact("Marc Forge");
      const blocked = await newContact("Nina Forge");
      await endContact(env.DB, v.id, blocked.ct, "blocked", Date.now());
      const before = await tableSnapshot(TABLES);
      const sink = captureConsole();
      try {
        for (const [ct, action] of [
          [entry.ct, "supprimer"],
          [entry.ct, "bloquer"],
          [blocked.ct, "debloquer"],
        ] as const) {
          const none = await endContactOnWeb(v, ct, action, { origin: null });
          expect(none.status).toBe(403);
          const foreign = await endContactOnWeb(v, ct, action, {
            origin: "https://evil.example",
          });
          expect(foreign.status).toBe(403);
          const noOrigin = await post(
            `/contacts/${ct}/${action}`,
            {},
            { cookie: v.cookie, withOrigin: false },
          );
          expect(noOrigin.status).toBe(403);
        }
        const logged = sink.lines
          .filter((line) => line.startsWith("{"))
          .map((line) => JSON.parse(line) as Record<string, unknown>)
          .filter((line) => line.event === "contact_change");
        expect(logged.length).toBeGreaterThanOrEqual(9);
        for (const line of logged) {
          expect(line.changeOutcome).toBe("origin_refused");
        }
      } finally {
        sink.restore();
      }
      expect(await tableSnapshot(TABLES)).toBe(before);
      // A browser that sends Sec-Fetch-Site: same-origin is accepted.
      const ok = await endContactOnWeb(v, entry.ct, "supprimer", {
        origin: null,
        fetchSite: "same-origin",
      });
      expect(ok.status).toBe(303);
    });

    it("changes nothing the second time and lands on /contacts without a flash", async () => {
      const del = await newContact("Oscar Double");
      const blk = await newContact("Paula Double");
      const first = await endContactOnWeb(v, del.ct, "supprimer");
      expect(first.headers.get("Location")).toBe(
        "/contacts?msg=contact-supprime",
      );
      const firstBlock = await endContactOnWeb(v, blk.ct, "bloquer");
      expect(firstBlock.headers.get("Location")).toBe(
        "/contacts?msg=contact-bloque",
      );
      const firstUnblock = await endContactOnWeb(v, blk.ct, "debloquer");
      expect(firstUnblock.headers.get("Location")).toBe(
        "/contacts?msg=contact-debloque",
      );
      const before = await tableSnapshot(TABLES);
      for (const [ct, action] of [
        [del.ct, "supprimer"],
        [del.ct, "bloquer"],
        [blk.ct, "bloquer"],
        [blk.ct, "debloquer"],
        [del.ct, "debloquer"],
      ] as [string, ContactAction][]) {
        const again = await endContactOnWeb(v, ct, action);
        expect(again.status).toBe(303);
        expect(again.headers.get("Location")).toBe("/contacts");
      }
      expect(await tableSnapshot(TABLES)).toBe(before);
    });

    it("ignores another account's contact id, a malformed id and a signed-out POST", async () => {
      const entry = await newContact("Quentin Protege");
      const before = await tableSnapshot(TABLES);
      for (const action of ["supprimer", "bloquer", "debloquer"] as const) {
        const foreign = await endContactOnWeb(stranger, entry.ct, action);
        expect(foreign.status).toBe(303);
        expect(foreign.headers.get("Location")).toBe("/contacts");
        const malformed = await endContactOnWeb(v, "pas-un-id", action);
        expect(malformed.status).toBe(303);
        expect(malformed.headers.get("Location")).toBe("/contacts");
        const signedOut = await post(`/contacts/${entry.ct}/${action}`, {});
        expect(signedOut.status).toBe(302);
        expect(signedOut.headers.get("Location")).toContain("/connexion?next=");
      }
      expect(await tableSnapshot(TABLES)).toBe(before);
    });

    it("logs the change with enum fields only: no id, address or name", async () => {
      const entry = await newContact("Rita Journal");
      const sink = captureConsole();
      try {
        await endContactOnWeb(v, entry.ct, "bloquer");
        await endContactOnWeb(v, entry.ct, "debloquer");
        await endContactOnWeb(v, entry.ct, "debloquer");
        const text = sink.text();
        expect(text).not.toContain(entry.ct);
        expect(text).not.toContain(entry.person.email);
        expect(text).not.toContain("Rita Journal");
        expect(text).not.toContain(v.email);
        const logged = sink.lines
          .filter((line) => line.startsWith("{"))
          .map((line) => JSON.parse(line) as Record<string, unknown>)
          .filter((line) => line.event === "contact_change");
        expect(
          logged.map((line) => [line.contactChange, line.changeOutcome]),
        ).toEqual([
          ["blocked", "changed"],
          ["unblocked", "changed"],
          ["unblocked", "unchanged"],
        ]);
        // Templates, never the raw path.
        const requests = sink.lines
          .filter((line) => line.startsWith("{"))
          .map((line) => JSON.parse(line) as Record<string, unknown>)
          .filter((line) => typeof line.route === "string")
          .map((line) => line.route);
        for (const route of requests) {
          expect(route).not.toContain("ct_");
        }
      } finally {
        sink.restore();
      }
    });
  });

  describe("long text", () => {
    it("wraps a 254-character e-mail and an 80-character name on the pages and in the blocked rows", async () => {
      const entry = await newContact("Court");
      const long = `${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(8)}.example`;
      expect(long.length).toBeGreaterThanOrEqual(254);
      const name = "N".repeat(80);
      await env.DB.prepare(
        'UPDATE "user" SET "email" = ?1, "name" = ?2 WHERE "id" = ?3',
      )
        .bind(long, name, entry.person.id)
        .run();
      const page = await browse(`/contacts/${entry.ct}`, v.cookie);
      expect(page.text).toContain(long);
      expect(page.html).toContain(name);
      for (const action of ["supprimer", "bloquer"]) {
        const confirm = await browse(
          `/contacts/${entry.ct}/${action}`,
          v.cookie,
        );
        expect(confirm.text).toContain(long);
        expect(confirm.html).not.toContain(' style="');
      }
      expect(page.html).not.toContain(' style="');
      await endContact(env.DB, v.id, entry.ct, "blocked", Date.now());
      const list = await browse("/contacts", v.cookie);
      expect(sectionOf(list.html, "Contacts bloqués")).toContain(long);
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

  describe("button order (gate 7)", () => {
    it("never places a destructive control before its safe link and never uses a primary or outlined danger button", async () => {
      const entry = await newContact("Sacha Ordre");
      const pages = [
        await browse(`/contacts/${entry.ct}`, v.cookie),
        await browse(`/contacts/${entry.ct}/supprimer`, v.cookie),
        await browse(`/contacts/${entry.ct}/bloquer`, v.cookie),
      ];
      for (const { html } of pages) {
        expect(html).not.toContain("btn--primary");
        expect(html).not.toContain("danger-outline");
      }
      expect(pages[0]?.html).not.toContain("btn--danger");
      for (const { html } of pages.slice(1)) {
        const buttons = [...html.matchAll(/class="(btn btn--[a-z-]+)"/g)].map(
          (match) => match[1],
        );
        expect(buttons).toEqual(["btn btn--secondary", "btn btn--danger"]);
      }
      // The ids the pages link to are the viewer's own contact ids.
      expect(await contactIdOf(v.id, entry.person.id)).toBe(entry.ct);
    });
  });
});
