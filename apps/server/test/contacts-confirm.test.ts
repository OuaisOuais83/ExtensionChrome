// The second half of CONT-01 (plan 03-07): the inviter confirms or refuses the request the invitee
// made by accepting; a contact exists only after that, as two directed rows written by one D1
// batch. Expected copy is built from env.PRODUCT_NAME, never hardcoded.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmRequest, rejectRequest } from "../src/core/contacts.ts";
import { fmtDay, fmtTime } from "../src/ui/page.tsx";
import { BASE, captureConsole, signInTestUser } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import { decode, freshEmail, h1Of, page, post } from "./helpers/signin.ts";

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

function randomId22(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomHex64(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function plain(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

interface InvitationRow {
  id: string;
  inviter_id: string;
  state: string;
  invitee_id: string | null;
  created_at: number;
  claimed_at: number | null;
  resolved_at: number | null;
}

async function invitationsOf(inviterId: string): Promise<InvitationRow[]> {
  const result = await env.DB.prepare(
    "SELECT * FROM contact_invitation WHERE inviter_id = ?1 ORDER BY created_at, id",
  )
    .bind(inviterId)
    .all<InvitationRow>();
  return result.results;
}

interface ContactRow {
  id: string;
  owner_id: string;
  contact_user_id: string;
  status: string;
  invitation_id: string | null;
  created_at: number;
}

async function contactsBetween(
  aId: string,
  bId: string,
): Promise<ContactRow[]> {
  const result = await env.DB.prepare(
    `SELECT * FROM contact
      WHERE (owner_id = ?1 AND contact_user_id = ?2) OR (owner_id = ?2 AND contact_user_id = ?1)
      ORDER BY owner_id`,
  )
    .bind(aId, bId)
    .all<ContactRow>();
  return result.results;
}

function shownLink(html: string): string | null {
  const match = /<code class="cmd" tabindex="0">([^<]*)<\/code>/.exec(html);
  return match?.[1] ? decode(match[1]) : null;
}

// A link created and read once, as the inviter would copy it.
async function newLink(inviter: Person): Promise<{ path: string }> {
  const created = await post(
    "/contacts/invitations",
    {},
    { cookie: inviter.cookie },
  );
  const shown = await page(
    created.headers.get("Location") ?? "",
    inviter.cookie,
  );
  const link = shownLink(shown.html) ?? "";
  return { path: `/invitations/${link.slice(`${BASE}/invitations/`.length)}` };
}

// B accepted A's link: the invitation is claimed and waits for A. Returns its id.
async function claimedRequest(a: Person, b: Person): Promise<string> {
  const { path } = await newLink(a);
  const accepted = await post(`${path}/accepter`, {}, { cookie: b.cookie });
  expect(accepted.headers.get("Location")).toBe(
    "/contacts?msg=invitation-acceptee",
  );
  const row = (await invitationsOf(a.id)).at(-1) as InvitationRow;
  return row.id;
}

async function snapshot(): Promise<string> {
  const parts: unknown[] = [];
  for (const table of [
    "contact_invitation",
    "contact",
    "notification",
    "message",
  ]) {
    const result = await env.DB.prepare(
      `SELECT * FROM ${table} ORDER BY rowid`,
    ).all();
    parts.push(result.results);
  }
  return JSON.stringify(parts);
}

function outsideBoxes(html: string): string {
  return html.replace(
    /<span class="untrusted untrusted--inline" dir="auto">[\s\S]*?<\/span>/g,
    "",
  );
}

async function plainUsers(
  prefix: string,
  names: readonly string[],
): Promise<{ id: string; email: string; name: string }[]> {
  const users = names.map((name) => ({
    id: `u_${crypto.randomUUID().replaceAll("-", "")}`,
    email: freshEmail(prefix),
    name,
  }));
  const stamp = new Date().toISOString();
  await env.DB.batch(
    users.map((user) =>
      env.DB.prepare(
        `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
         VALUES (?1, ?2, ?3, 1, ?4, ?4)`,
      ).bind(user.id, user.name, user.email, stamp),
    ),
  );
  return users;
}

const GONE_HEADING = "Cette demande n'existe plus";
const NO_MORE = "Les 50 plus récents sont affichés.";

afterEach(() => {
  vi.useRealTimers();
});

describe("« Demandes à confirmer » on /contacts", () => {
  it("shows the request first, with the verified e-mail, the tag, the date and the link to examine it", async () => {
    const a = await person("dem-a");
    const b = await person("dem-b", "Brigitte Choisie");
    const id = await claimedRequest(a, b);
    const row = (await invitationsOf(a.id))[0] as InvitationRow;
    const { html, text } = await page("/contacts", a.cookie);
    const requests = text.indexOf("Demandes à confirmer");
    expect(text).toMatch(/<h2[^>]*>Demandes à confirmer<\/h2>/);
    expect(requests).toBeGreaterThan(-1);
    expect(requests).toBeLessThan(text.indexOf("Inviter un contact"));
    expect(html).toContain(`<h3 class="row-title">${b.email}</h3>`);
    expect(html).toMatch(
      /<span class="tag tag--attention"><svg[^>]*>[\s\S]*?M19 21v-2[\s\S]*?<\/svg>À confirmer<\/span>/,
    );
    expect(plain(html)).toContain(
      decode(
        `A accepté le ${fmtDay(row.claimed_at ?? 0)} à ${fmtTime(row.claimed_at ?? 0)}`,
      ),
    );
    expect(html).toContain(
      '<span class="untrusted untrusted--inline" dir="auto">Brigitte Choisie</span>',
    );
    expect(plain(html)).toContain("Nom affiché : Brigitte Choisie");
    expect(html).toMatch(
      new RegExp(
        `<a class="btn btn--secondary" href="/contacts/demandes/${id}">Examiner la demande<span class="sr-only"> de ${b.email.replace(/[.+]/g, "\\$&")}</span></a>`,
      ),
    );
    expect(plain(html)).toContain("Heures de Paris.");
    // One primary button only, still the invitation form's.
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    // The requester's name never leaves its box.
    expect(outsideBoxes(html)).not.toContain("Brigitte Choisie");
  });

  it("leaves the section, heading included, out of the page when there is no request", async () => {
    const a = await person("dem-none-a");
    const b = await person("dem-none-b");
    const before = await page("/contacts", a.cookie);
    expect(before.text).not.toContain("Demandes à confirmer");
    expect(before.text).not.toContain("À confirmer");
    await claimedRequest(a, b);
    // The invitee sees the invitation they accepted, never a request to confirm.
    const invitee = await page("/contacts", b.cookie);
    expect(invitee.text).not.toContain("Demandes à confirmer");
    expect(invitee.text).toMatch(/<h2[^>]*>Invitations acceptées<\/h2>/);
  });

  it("has no « Nom affiché » line for a requester without a display name", async () => {
    const a = await person("dem-noname-a");
    const b = await person("dem-noname-b");
    await claimedRequest(a, b);
    await env.DB.prepare('UPDATE "user" SET "name" = \'\' WHERE "id" = ?1')
      .bind(b.id)
      .run();
    const { html, text } = await page("/contacts", a.cookie);
    expect(html).toContain(`<h3 class="row-title">${b.email}</h3>`);
    expect(text).not.toContain("Nom affiché");
    expect(text).not.toContain("undefined");
  });

  it("lists at most 50 requests, newest first, with the limit note", async () => {
    const a = await person("dem-many");
    const requesters = await plainUsers(
      "dem-demandeur",
      Array.from({ length: 51 }, (_, index) => `Demandeur ${index}`),
    );
    const base = Date.now() - 3_600_000;
    await env.DB.batch(
      requesters.map((user, index) =>
        env.DB.prepare(
          `INSERT INTO contact_invitation
             (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at, claimed_at)
           VALUES (?1, ?2, ?3, 'claimed', ?4, ?5, ?6, ?7)`,
        ).bind(
          `inv_${randomId22()}`,
          a.id,
          randomHex64(),
          user.id,
          base,
          base + 86_400_000,
          base + index * 1000,
        ),
      ),
    );
    const { html } = await page("/contacts", a.cookie);
    const rows = html.match(/<li class="row card">/g) ?? [];
    expect(rows).toHaveLength(50);
    expect(plain(html)).toContain(NO_MORE);
    // Newest first: the last claimed (index 50) leads, the oldest (index 0) is cut.
    expect(html.indexOf(requesters[50]?.email ?? "")).toBeGreaterThan(-1);
    expect(html.indexOf(requesters[50]?.email ?? "")).toBeLessThan(
      html.indexOf(requesters[49]?.email ?? ""),
    );
    expect(html).not.toContain(`>${requesters[0]?.email}<`);
  });

  it("keeps the fixed order: requests, invitation form, contacts, pending links, accepted invitations", async () => {
    const a = await person("dem-ordre-a");
    const b = await person("dem-ordre-b");
    const c = await person("dem-ordre-c");
    const d = await person("dem-ordre-d");
    await claimedRequest(a, b);
    // A confirmed contact (c) and a link not used yet.
    const idC = await claimedRequest(a, c);
    expect((await confirmRequest(env.DB, idC, a.id, Date.now())).changed).toBe(
      true,
    );
    await newLink(a);
    // An invitation A accepted from d.
    const fromD = await newLink(d);
    await post(`${fromD.path}/accepter`, {}, { cookie: a.cookie });
    const { text } = await page("/contacts", a.cookie);
    const order = [
      "Demandes à confirmer",
      "Inviter un contact",
      "Mes contacts",
      "Invitations en attente",
      "Invitations acceptées",
    ].map((heading) => text.indexOf(`>${heading}</h2>`));
    expect(order.every((position) => position > -1)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
  });
});

describe("GET /contacts/demandes/:id", () => {
  it("sends a visitor without a session to sign in, then back", async () => {
    const a = await person("get-gate-a");
    const b = await person("get-gate-b");
    const id = await claimedRequest(a, b);
    const { response } = await page(`/contacts/demandes/${id}`);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      `/connexion?next=${encodeURIComponent(`/contacts/demandes/${id}`)}`,
    );
  });

  it("shows the inviter the identity card first, the consequences and the two decisions", async () => {
    const a = await person("get-a");
    const b = await person("get-b", "Brigitte Choisie");
    const id = await claimedRequest(a, b);
    const row = (await invitationsOf(a.id))[0] as InvitationRow;
    const { response, html, text } = await page(
      `/contacts/demandes/${id}`,
      a.cookie,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(text).toContain(
      `<title>Confirmer un contact — ${env.PRODUCT_NAME}</title>`,
    );
    expect(h1Of(html)).toBe("Confirmer ce contact ?");
    // Focus shell: no navigation of the app.
    expect(html).not.toContain('aria-current="page"');
    const flat = plain(html);
    const sentence = flat.indexOf("Cette personne a accepté votre invitation");
    expect(sentence).toBeGreaterThan(-1);
    expect(sentence).toBeLessThan(flat.indexOf(b.email));
    expect(html).toContain(`<p class="account-name">${b.email}</p>`);
    expect(flat).toContain(`Adresse vérifiée par ${env.PRODUCT_NAME}`);
    expect(flat).toContain("Nom choisi par cette personne, non vérifié");
    expect(html).toContain(
      '<span class="untrusted untrusted--inline" dir="auto">Brigitte Choisie</span>',
    );
    expect(flat).toContain(
      decode(
        `A accepté le ${fmtDay(row.claimed_at ?? 0)} à ${fmtTime(row.claimed_at ?? 0)}`,
      ),
    );
    expect(text).toMatch(/<h2[^>]*>Ce qui se passe si vous confirmez<\/h2>/);
    for (const item of [
      "Cette personne apparaît dans vos contacts, et vous dans les siens.",
      "Vous pourrez vous envoyer des briefs l'un à l'autre.",
      "Vous déciderez d'accepter ou de refuser chaque message reçu de cette personne avant de pouvoir le lire.",
    ]) {
      expect(flat).toContain(item);
    }
    expect(flat).toContain(
      "Si vous refusez, la demande est fermée et cette personne ne devient pas votre contact.",
    );
    expect(flat).toContain(
      "Vérifiez que cette adresse est bien celle de la personne que vous avez invitée.",
    );
    expect(html).toContain(
      `<form method="post" action="/contacts/demandes/${id}/confirmer"><button class="btn btn--primary" type="submit">Confirmer ce contact</button></form>`,
    );
    expect(html).toContain(
      `<form method="post" action="/contacts/demandes/${id}/refuser"><button class="btn btn--secondary" type="submit">Refuser cette demande</button></form>`,
    );
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    expect(html).not.toContain("btn--danger");
  });

  it("confines a hostile chosen name to its box and omits the row without a name", async () => {
    const a = await person("get-host-a");
    const b = await person("get-host-b", "<script>alert(1)</script>");
    const id = await claimedRequest(a, b);
    const hostile = await page(`/contacts/demandes/${id}`, a.cookie);
    expect(hostile.html).not.toContain("<script>alert(1)");
    expect(hostile.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(outsideBoxes(hostile.html)).not.toContain("alert(1)");
    await env.DB.prepare('UPDATE "user" SET "name" = \'\' WHERE "id" = ?1')
      .bind(b.id)
      .run();
    const anonymous = await page(`/contacts/demandes/${id}`, a.cookie);
    expect(anonymous.text).not.toContain("Nom choisi par cette personne");
    expect(anonymous.html).toContain(`<p class="account-name">${b.email}</p>`);
  });

  it("answers one 404 for the invitee, a stranger, an unknown id, an open invitation and a handled one", async () => {
    const a = await person("get-404-a");
    const b = await person("get-404-b");
    const c = await person("get-404-c");
    const id = await claimedRequest(a, b);
    await newLink(a);
    const openId = (await invitationsOf(a.id)).at(-1) as InvitationRow;
    const confirmedId = await claimedRequest(a, c);
    await confirmRequest(env.DB, confirmedId, a.id, Date.now());
    const rejectedUser = await person("get-404-d");
    const rejectedId = await claimedRequest(a, rejectedUser);
    await rejectRequest(env.DB, rejectedId, a.id, Date.now());
    const cases: [string, string][] = [
      [`/contacts/demandes/${id}`, b.cookie],
      [`/contacts/demandes/${id}`, c.cookie],
      [`/contacts/demandes/inv_${randomId22()}`, a.cookie],
      ["/contacts/demandes/pas-un-identifiant", a.cookie],
      [`/contacts/demandes/${openId.id}`, a.cookie],
      [`/contacts/demandes/${confirmedId}`, a.cookie],
      [`/contacts/demandes/${rejectedId}`, a.cookie],
    ];
    const bodies = new Set<string>();
    for (const [path, cookie] of cases) {
      const { response, html } = await page(path, cookie);
      expect(response.status).toBe(404);
      expect(h1Of(html)).toBe(GONE_HEADING);
      expect(plain(html)).toContain(
        "Elle a déjà été traitée, ou elle n'est pas liée à votre compte.",
      );
      expect(html).toContain('href="/contacts"');
      expect(plain(html)).toContain("Voir mes contacts");
      bodies.add(html);
    }
    // No oracle: the six answers of the same viewer's account are one page.
    expect(bodies.size).toBeLessThanOrEqual(2);
  });

  it("never writes: ten GETs leave every table identical", async () => {
    const a = await person("get-idem-a");
    const b = await person("get-idem-b");
    const id = await claimedRequest(a, b);
    const before = await snapshot();
    for (let index = 0; index < 10; index += 1) {
      const { response } = await page(`/contacts/demandes/${id}`, a.cookie);
      expect(response.status).toBe(200);
    }
    expect(await snapshot()).toBe(before);
  });
});

describe("POST /contacts/demandes/:id/confirmer and /refuser", () => {
  it("refuses a cross-site post and changes nothing", async () => {
    const a = await person("post-csrf-a");
    const b = await person("post-csrf-b");
    const id = await claimedRequest(a, b);
    const before = await snapshot();
    for (const action of ["confirmer", "refuser"]) {
      const response = await post(
        `/contacts/demandes/${id}/${action}`,
        {},
        { cookie: a.cookie, withOrigin: false },
      );
      expect(response.status).toBe(403);
    }
    expect(await snapshot()).toBe(before);
  });

  it("sends a post without a session to sign in and changes nothing", async () => {
    const a = await person("post-nosess-a");
    const b = await person("post-nosess-b");
    const id = await claimedRequest(a, b);
    const before = await snapshot();
    const response = await post(`/contacts/demandes/${id}/confirmer`, {});
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toContain("/connexion?next=");
    expect(await snapshot()).toBe(before);
  });

  it("creates exactly two directed contact rows in both books, then ends quietly on a repeat", async () => {
    const a = await person("conf-a", "Alice Inviteuse");
    const b = await person("conf-b", "Brigitte Choisie");
    const id = await claimedRequest(a, b);
    const response = await post(
      `/contacts/demandes/${id}/confirmer`,
      {},
      { cookie: a.cookie },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/contacts?msg=contact-confirme",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const invitation = (await invitationsOf(a.id))[0] as InvitationRow;
    expect(invitation.state).toBe("confirmed");
    expect(invitation.resolved_at).not.toBeNull();
    const rows = await contactsBetween(a.id, b.id);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.id).toMatch(/^ct_[A-Za-z0-9_-]{22}$/);
      expect(row.status).toBe("active");
      expect(row.invitation_id).toBe(id);
    }
    expect(
      rows.map((row) => [row.owner_id, row.contact_user_id]).sort(),
    ).toEqual(
      [
        [a.id, b.id],
        [b.id, a.id],
      ].sort(),
    );

    // Both books show the other person, and the invitation is gone from B's accepted list.
    const mine = await page("/contacts?msg=contact-confirme", a.cookie);
    expect(mine.html).toContain(`<h3 class="row-title">${b.email}</h3>`);
    expect(mine.text).not.toContain("Demandes à confirmer");
    expect(plain(mine.html)).toContain(
      "Contact confirmé. Cette personne peut désormais vous envoyer des messages, et vous pouvez lui en envoyer.",
    );
    expect(mine.html).toMatch(/<div class="alert alert--success"/);
    const theirs = await page("/contacts", b.cookie);
    expect(theirs.html).toContain(`<h3 class="row-title">${a.email}</h3>`);
    expect(theirs.text).not.toContain("Invitations acceptées");

    // A second post (another tab): no flash, nothing new.
    const before = await snapshot();
    const again = await post(
      `/contacts/demandes/${id}/confirmer`,
      {},
      { cookie: a.cookie },
    );
    expect(again.status).toBe(303);
    expect(again.headers.get("Location")).toBe("/contacts");
    expect(await snapshot()).toBe(before);
    expect(await contactsBetween(a.id, b.id)).toHaveLength(2);
    // The request page is gone for good.
    expect(
      (await page(`/contacts/demandes/${id}`, a.cookie)).response.status,
    ).toBe(404);
  });

  it("refuses a request without creating anything", async () => {
    const a = await person("ref-a");
    const b = await person("ref-b");
    const id = await claimedRequest(a, b);
    const response = await post(
      `/contacts/demandes/${id}/refuser`,
      {},
      { cookie: a.cookie },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/contacts?msg=demande-refusee",
    );
    const invitation = (await invitationsOf(a.id))[0] as InvitationRow;
    expect(invitation.state).toBe("rejected");
    expect(invitation.resolved_at).not.toBeNull();
    expect(await contactsBetween(a.id, b.id)).toHaveLength(0);
    const shown = await page("/contacts?msg=demande-refusee", a.cookie);
    expect(plain(shown.html)).toContain(
      "Demande refusée. Cette personne n'est pas devenue votre contact.",
    );
    expect(shown.html).toMatch(/<div class="alert alert--info"/);
    expect(shown.text).not.toContain("Demandes à confirmer");
    // Closed for good: neither a repeat nor a late confirmation does anything.
    const before = await snapshot();
    const repeat = await post(
      `/contacts/demandes/${id}/refuser`,
      {},
      { cookie: a.cookie },
    );
    expect(repeat.headers.get("Location")).toBe("/contacts");
    const late = await post(
      `/contacts/demandes/${id}/confirmer`,
      {},
      { cookie: a.cookie },
    );
    expect(late.headers.get("Location")).toBe("/contacts");
    expect(await snapshot()).toBe(before);
  });

  it("does nothing for the invitee, a stranger or an unknown id", async () => {
    const a = await person("idor-a");
    const b = await person("idor-b");
    const c = await person("idor-c");
    const id = await claimedRequest(a, b);
    const before = await snapshot();
    for (const who of [b, c]) {
      for (const action of ["confirmer", "refuser"]) {
        const response = await post(
          `/contacts/demandes/${id}/${action}`,
          {},
          { cookie: who.cookie },
        );
        expect(response.status).toBe(303);
        expect(response.headers.get("Location")).toBe("/contacts");
      }
    }
    for (const unknown of [`inv_${randomId22()}`, "pas-un-identifiant"]) {
      const response = await post(
        `/contacts/demandes/${unknown}/confirmer`,
        {},
        { cookie: a.cookie },
      );
      expect(response.headers.get("Location")).toBe("/contacts");
    }
    expect(await snapshot()).toBe(before);
  });

  it("writes no contact row when the request was refused in between", async () => {
    const a = await person("race-a");
    const b = await person("race-b");
    const id = await claimedRequest(a, b);
    expect((await rejectRequest(env.DB, id, a.id, Date.now())).changed).toBe(
      true,
    );
    expect((await confirmRequest(env.DB, id, a.id, Date.now())).changed).toBe(
      false,
    );
    expect(await contactsBetween(a.id, b.id)).toHaveLength(0);
    expect((await invitationsOf(a.id))[0]?.state).toBe("rejected");
  });

  it("never leaves half a contact: parallel confirm and refuse end consistent", async () => {
    for (let round = 0; round < 3; round += 1) {
      const a = await person(`race2-a${round}`);
      const b = await person(`race2-b${round}`);
      const id = await claimedRequest(a, b);
      await Promise.all([
        post(`/contacts/demandes/${id}/confirmer`, {}, { cookie: a.cookie }),
        post(`/contacts/demandes/${id}/refuser`, {}, { cookie: a.cookie }),
        post(`/contacts/demandes/${id}/confirmer`, {}, { cookie: a.cookie }),
      ]);
      const invitation = (await invitationsOf(a.id))[0] as InvitationRow;
      const rows = await contactsBetween(a.id, b.id);
      if (invitation.state === "confirmed") {
        expect(rows).toHaveLength(2);
      } else {
        expect(invitation.state).toBe("rejected");
        expect(rows).toHaveLength(0);
      }
    }
  });

  it("keeps exactly two rows when two tabs confirm at once", async () => {
    const a = await person("twin-a");
    const b = await person("twin-b");
    const id = await claimedRequest(a, b);
    const answers = await Promise.all([
      post(`/contacts/demandes/${id}/confirmer`, {}, { cookie: a.cookie }),
      post(`/contacts/demandes/${id}/confirmer`, {}, { cookie: a.cookie }),
    ]);
    expect(answers.map((r) => r.headers.get("Location")).sort()).toEqual([
      "/contacts",
      "/contacts?msg=contact-confirme",
    ]);
    expect(await contactsBetween(a.id, b.id)).toHaveLength(2);
  });

  it("records the step in the log without any identifier or address", async () => {
    const capture = captureConsole();
    try {
      const a = await person("log-a");
      const b = await person("log-b");
      const id = await claimedRequest(a, b);
      await page(`/contacts/demandes/${id}`, a.cookie);
      await post(
        `/contacts/demandes/${id}/confirmer`,
        {},
        { cookie: a.cookie },
      );
      const c = await person("log-c");
      const second = await claimedRequest(a, c);
      await post(
        `/contacts/demandes/${second}/refuser`,
        {},
        { cookie: a.cookie },
      );
      const text = capture.text();
      expect(text).toContain('"contactStep":"request_confirmed"');
      expect(text).toContain('"contactStep":"request_rejected"');
      expect(text).toContain('"route":"/contacts/demandes/:id"');
      expect(text).toContain('"route":"/contacts/demandes/:id/:action"');
      expect(text).not.toContain(id);
      expect(text).not.toContain(second);
      expect(text).not.toContain("inv_");
      expect(text).not.toContain(b.email);
      expect(text).not.toContain(a.email);
    } finally {
      capture.restore();
    }
  });
});

describe("a contact made by this flow", () => {
  it("lets both Claudes send a brief only once the inviter confirmed", async () => {
    const alice = await accountWithClaude("flux-a", "Alice Inviteuse");
    const bruno = await accountWithClaude("flux-b", "Bruno Invité");
    const id = await claimedRequest(alice, bruno);

    const early = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief(),
    });
    expect(early.isError).toBe(true);
    expect(await countRows("message", "sender_id = ?1", [alice.id])).toBe(0);

    await post(
      `/contacts/demandes/${id}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    const forward = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief("aller"),
    });
    expect(forward.isError).toBe(false);
    expect(forward.structured?.status).toBe("sent");
    const back = await callTool(bruno.token, "send_message", {
      to: alice.email,
      ...sampleBrief("retour"),
    });
    expect(back.isError).toBe(false);
    expect(back.structured?.status).toBe("sent");
  });
});
