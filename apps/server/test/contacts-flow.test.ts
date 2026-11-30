// The first half of CONT-01 (plan 03-06): an inviter creates a link that is displayed exactly
// once, caps and rate limits hold under concurrency, the invitee decides on a page that never
// writes on GET, and /contacts lists where each relationship stands. Expected copy is built from
// env.PRODUCT_NAME and the exported constants, never hardcoded.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INVITATION_CREATE_PER_MINUTE,
  INVITATION_OPEN_MAX,
  INVITATION_TTL_DAYS,
} from "../src/core/contacts.ts";
import { fmtDay, fr } from "../src/ui/page.tsx";
import { openTicket, parseKeyring, sealTicket } from "../src/vault/vault.ts";
import { BASE, captureConsole, signInTestUser } from "./helpers/oauth-flow.ts";
import { countRows, sha256Hex } from "./helpers/phase3.ts";
import {
  decode,
  freshEmail,
  h1Of,
  page,
  post,
  signIn,
} from "./helpers/signin.ts";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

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

// The visible text of a fragment: tags removed, entities and no-break spaces decoded, runs of
// whitespace collapsed. Assertions read like the page.
function plain(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

interface InvitationRow {
  id: string;
  inviter_id: string;
  token_hash: string;
  state: string;
  invitee_id: string | null;
  created_at: number;
  expires_at: number;
  displayed_at: number | null;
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

// Rows written straight into the table, bypassing the caps (they are what the caps count).
async function seedInvitations(
  inviterId: string,
  count: number,
  options: { createdAt: number; expiresAt: number; state?: string },
): Promise<void> {
  const statements = [];
  for (let index = 0; index < count; index += 1) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO contact_invitation (id, inviter_id, token_hash, state, created_at, expires_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      ).bind(
        `inv_${randomId22()}`,
        inviterId,
        randomHex64(),
        options.state ?? "open",
        options.createdAt - index,
        options.expiresAt,
      ),
    );
  }
  await env.DB.batch(statements);
}

function createLink(who: Person): Promise<Response> {
  return post("/contacts/invitations", {}, { cookie: who.cookie });
}

function ticketOf(response: Response): string {
  const location = response.headers.get("Location") ?? "";
  return location.slice("/contacts/invitations/lien/".length);
}

// The link block of the one-time page: the only code.cmd.
function shownLink(html: string): string | null {
  const match = /<code class="cmd" tabindex="0">([^<]*)<\/code>/.exec(html);
  return match?.[1] ? decode(match[1]) : null;
}

function capSentence(): string {
  return `Vous avez déjà ${INVITATION_OPEN_MAX} invitations en attente. Attendez qu'elles soient acceptées ou qu'elles expirent pour en créer une autre.`;
}

const RATE_SENTENCE =
  "Trop de demandes pour le moment. Patientez une minute, puis recommencez.";

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /contacts", () => {
  it("sends a visitor without a session to the sign-in page, then back", async () => {
    const { response } = await page("/contacts");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "/connexion?next=%2Fcontacts",
    );
  });

  it("sends a session without a display name to the welcome step", async () => {
    const email = freshEmail("sansnom");
    const { cookie } = await signIn(email);
    const { response } = await page("/contacts", cookie);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "/bienvenue?next=%2Fcontacts",
    );
  });

  it("shows the invitation form and the empty contact list to a named account", async () => {
    const a = await person("liste");
    const { response, html, text } = await page("/contacts", a.cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(html).toMatch(
      /<a href="\/contacts" aria-current="page">Contacts<\/a>/,
    );
    expect(h1Of(html)).toBe("Contacts");
    expect(text).toContain(
      "Un contact est une personne avec qui vous échangez des briefs. Il n'existe qu'une fois l'invitation acceptée par la personne invitée, puis confirmée par vous.",
    );
    expect(text).toMatch(/<h2[^>]*>Inviter un contact<\/h2>/);
    expect(plain(html)).toContain(
      `Créez un lien et envoyez-le à la personne de votre choix. Si elle n'a pas encore de compte, elle en crée un en ouvrant le lien. Le lien est valable ${INVITATION_TTL_DAYS} jours et ne sert qu'une fois.`,
    );
    expect(html).toMatch(
      /<form method="post" action="\/contacts\/invitations"><button class="btn btn--primary" type="submit">Créer un lien d&#39;invitation<\/button><\/form>/,
    );
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    expect(html).not.toMatch(/<button[^>]*disabled/);
    expect(text).toMatch(/<h2[^>]*>Mes contacts<\/h2>/);
    expect(plain(html)).toContain("Aucun contact pour le moment.");
    expect(plain(html)).toContain(
      "Invitez une personne de confiance pour pouvoir lui envoyer un brief. Créez un lien d'invitation ci-dessus.",
    );
    expect(text).not.toContain("Invitations en attente");
    expect(text).not.toContain("Invitations acceptées");
    expect(text).not.toContain("Chaque contact choisit son nom");
  });

  it("titles the page « Contacts — {product} »", async () => {
    const a = await person("titre");
    const { text } = await page("/contacts", a.cookie);
    expect(text).toContain(`<title>Contacts — ${env.PRODUCT_NAME}</title>`);
  });
});

describe("POST /contacts/invitations", () => {
  it("refuses a post without Origin and without Sec-Fetch-Site and writes nothing", async () => {
    const a = await person("csrf");
    const response = await post(
      "/contacts/invitations",
      {},
      { cookie: a.cookie, withOrigin: false },
    );
    expect(response.status).toBe(403);
    expect(await invitationsOf(a.id)).toHaveLength(0);
  });

  it("sends a post without a session to the sign-in page and writes nothing", async () => {
    const before = await countRows("contact_invitation");
    const response = await post("/contacts/invitations", {});
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "/connexion?next=%2Fcontacts",
    );
    expect(await countRows("contact_invitation")).toBe(before);
  });

  it("creates one open invitation, stores only the hash, and redirects to the one-time page", async () => {
    const a = await person("creer");
    const response = await createLink(a);
    expect(response.status).toBe(303);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("Location")).toMatch(
      /^\/contacts\/invitations\/lien\/[a-z0-9]{1,16}\.[A-Za-z0-9_-]{20,400}$/,
    );
    const rows = await invitationsOf(a.id);
    expect(rows).toHaveLength(1);
    const row = rows[0] as InvitationRow;
    expect(row.state).toBe("open");
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.expires_at - row.created_at).toBe(INVITATION_TTL_DAYS * DAY_MS);
    expect(row.displayed_at).toBeNull();
    expect(row.invitee_id).toBeNull();
  });

  it("is also reachable with Sec-Fetch-Site same-origin and no Origin", async () => {
    const a = await person("secfetch");
    const response = await post(
      "/contacts/invitations",
      {},
      {
        cookie: a.cookie,
        withOrigin: false,
        headers: { "Sec-Fetch-Site": "same-origin" },
      },
    );
    expect(response.status).toBe(303);
  });
});

describe("the one-time link page", () => {
  it("shows the link once, with its share buttons, and marks it displayed", async () => {
    const a = await person("lien");
    const created = await createLink(a);
    const location = created.headers.get("Location") ?? "";
    const first = await page(location, a.cookie);
    expect(first.response.status).toBe(200);
    expect(first.response.headers.get("cache-control")).toBe("no-store");
    expect(first.response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(h1Of(first.html)).toBe("Votre lien d'invitation");
    expect(first.text).toContain(
      `<title>Votre lien d'invitation — ${env.PRODUCT_NAME}</title>`,
    );
    const row = (await invitationsOf(a.id))[0] as InvitationRow;
    const link = shownLink(first.html);
    expect(link).toMatch(new RegExp(`^${BASE}/invitations/[A-Za-z0-9_-]{43}$`));
    const token = (link ?? "").slice(`${BASE}/invitations/`.length);
    expect(await sha256Hex(token)).toBe(row.token_hash);
    const body = plain(first.html);
    expect(body).toContain(
      `Envoyez ce lien à la personne que vous invitez. Il est valable jusqu'au ${fmtDay(row.expires_at)} et ne peut servir qu'une fois.`,
    );
    expect(body).toContain("Ce lien n'est affiché qu'une seule fois.");
    expect(body).toContain(
      "Si vous quittez cette page sans l'avoir copié ou envoyé, créez-en un autre depuis « Contacts ».",
    );
    expect(first.html).toMatch(/<div class="alert alert--warn"/);
    expect(body).toContain("Lien à envoyer");
    expect(body).toContain(
      "Touchez ou cliquez le lien pour le sélectionner, puis copiez-le.",
    );
    expect(first.text).toMatch(/<h2[^>]*>Ou l'envoyer directement<\/h2>/);

    const shareText = fr(
      `Je vous invite à devenir mon contact sur ${env.PRODUCT_NAME} : ${link}`,
    );
    const whatsapp = /href="(https:\/\/wa\.me\/\?text=[^"]*)"/.exec(first.html);
    expect(whatsapp).not.toBeNull();
    expect(new URL(decode(whatsapp?.[1] ?? "")).searchParams.get("text")).toBe(
      shareText,
    );
    expect(first.html).toMatch(
      /<a class="btn btn--secondary" href="https:\/\/wa\.me\/[^"]*" target="_blank" rel="noopener noreferrer">/,
    );
    expect(body).toContain("Envoyer par WhatsApp");
    expect(body).toContain("(s'ouvre dans un nouvel onglet)");

    const mailto = /href="(mailto:[^"]*)"/.exec(first.html);
    expect(mailto).not.toBeNull();
    const mailUrl = new URL(decode(mailto?.[1] ?? ""));
    expect(mailUrl.searchParams.get("subject")).toBe(
      `Invitation sur ${env.PRODUCT_NAME}`,
    );
    expect(mailUrl.searchParams.get("body")).toBe(shareText);
    expect(body).toContain("Envoyer par e-mail");

    expect(body).toContain(
      "Le lien donne accès à cette invitation : envoyez-le seulement à la personne concernée. Même si quelqu'un d'autre l'ouvre, aucun contact n'est créé sans votre confirmation.",
    );
    expect(body).toContain(
      "Quand la personne aura accepté, vous recevrez un e-mail, puis vous confirmerez depuis « Contacts ».",
    );
    expect(first.html).toMatch(
      /<a class="btn btn--link" href="\/contacts">Revenir aux contacts<\/a>/,
    );
    expect(first.html).not.toContain("btn--primary");

    const after = (await invitationsOf(a.id))[0] as InvitationRow;
    expect(after.displayed_at).not.toBeNull();
  });

  it("answers « déjà affiché » the second time, without the link and without a second invitation", async () => {
    const a = await person("deux");
    const location = (await createLink(a)).headers.get("Location") ?? "";
    const first = await page(location, a.cookie);
    expect(shownLink(first.html)).not.toBeNull();
    const second = await page(location, a.cookie);
    expect(second.response.status).toBe(200);
    expect(h1Of(second.html)).toBe("Ce lien a déjà été affiché");
    expect(second.text).toContain(
      `<title>Lien déjà affiché — ${env.PRODUCT_NAME}</title>`,
    );
    expect(plain(second.html)).toContain(
      "Pour votre sécurité, un lien d'invitation ne s'affiche qu'une seule fois, et cette page ne peut plus le montrer. Créez-en un nouveau si vous en avez encore besoin.",
    );
    expect(second.html).not.toMatch(/\/invitations\/[A-Za-z0-9_-]{43}/);
    expect(second.html).not.toContain("wa.me");
    expect(second.html).not.toContain("mailto:");
    expect(second.html.match(/btn--primary/g)).toHaveLength(1);
    expect(second.html).toMatch(
      /<form method="post" action="\/contacts\/invitations"><button class="btn btn--primary" type="submit">Créer un nouveau lien<\/button><\/form>/,
    );
    expect(second.html).toMatch(
      /<a class="btn btn--link" href="\/contacts">Revenir aux contacts<\/a>/,
    );
    expect(await invitationsOf(a.id)).toHaveLength(1);
  });

  it("shows « déjà affiché » to another account and keeps the link for its owner", async () => {
    const a = await person("proprio");
    const b = await person("autre");
    const location = (await createLink(a)).headers.get("Location") ?? "";
    const foreign = await page(location, b.cookie);
    expect(h1Of(foreign.html)).toBe("Ce lien a déjà été affiché");
    expect(shownLink(foreign.html)).toBeNull();
    const row = (await invitationsOf(a.id))[0] as InvitationRow;
    expect(row.displayed_at).toBeNull();
    const own = await page(location, a.cookie);
    expect(shownLink(own.html)).not.toBeNull();
  });

  it("shows « déjà affiché » without a session, and a ticket cannot be replayed signed out", async () => {
    const a = await person("sanssession");
    const location = (await createLink(a)).headers.get("Location") ?? "";
    const { response } = await page(location);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "/connexion?next=%2Fcontacts",
    );
    expect(
      ((await invitationsOf(a.id))[0] as InvitationRow).displayed_at,
    ).toBeNull();
  });

  it("shows « déjà affiché » for a tampered ticket and for malformed values", async () => {
    const a = await person("alteration");
    const location = (await createLink(a)).headers.get("Location") ?? "";
    const dot = location.indexOf(".");
    const middle = dot + 30;
    const swapped = location[middle] === "A" ? "B" : "A";
    const tampered = `${location.slice(0, middle)}${swapped}${location.slice(middle + 1)}`;
    for (const path of [
      tampered,
      "/contacts/invitations/lien/x",
      "/contacts/invitations/lien/t1.%20%20",
      `/contacts/invitations/lien/${"a".repeat(80)}`,
    ]) {
      const result = await page(path, a.cookie);
      expect(result.response.status).toBe(200);
      expect(h1Of(result.html)).toBe("Ce lien a déjà été affiché");
    }
    expect(
      ((await invitationsOf(a.id))[0] as InvitationRow).displayed_at,
    ).toBeNull();
    const genuine = await page(location, a.cookie);
    expect(shownLink(genuine.html)).not.toBeNull();
  });

  it("shows « déjà affiché » for a ticket opened 11 minutes later", async () => {
    const a = await person("expire");
    const location = (await createLink(a)).headers.get("Location") ?? "";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11 * MINUTE_MS);
    const late = await page(location, a.cookie);
    expect(h1Of(late.html)).toBe("Ce lien a déjà été affiché");
    expect(shownLink(late.html)).toBeNull();
    expect(
      ((await invitationsOf(a.id))[0] as InvitationRow).displayed_at,
    ).toBeNull();
  });

  it("lets only one of two concurrent opens of the same ticket show the link", async () => {
    const a = await person("onglets");
    const location = (await createLink(a)).headers.get("Location") ?? "";
    const results = await Promise.all([
      page(location, a.cookie),
      page(location, a.cookie),
      page(location, a.cookie),
    ]);
    expect(results.filter((r) => shownLink(r.html) !== null)).toHaveLength(1);
  });
});

describe("caps and rate limits", () => {
  it("disables the button with its reason at the cap, and answers 409 with the sentence", async () => {
    const a = await person("plafond");
    const now = Date.now();
    await seedInvitations(a.id, INVITATION_OPEN_MAX, {
      createdAt: now - 10 * MINUTE_MS,
      expiresAt: now + DAY_MS,
    });
    const listing = await page("/contacts", a.cookie);
    expect(listing.html).toMatch(
      /<button class="btn btn--primary" type="submit" disabled[^>]*>Créer un lien d&#39;invitation<\/button>/,
    );
    expect(plain(listing.html)).toContain(capSentence());
    const response = await createLink(a);
    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const html = await response.text();
    expect(html).toMatch(/<div class="alert alert--error" role="alert"/);
    expect(plain(html)).toContain(capSentence());
    expect(await invitationsOf(a.id)).toHaveLength(INVITATION_OPEN_MAX);
  });

  it("does not count expired or closed invitations against the cap", async () => {
    const a = await person("expirees");
    const now = Date.now();
    await seedInvitations(a.id, INVITATION_OPEN_MAX, {
      createdAt: now - 10 * MINUTE_MS,
      expiresAt: now - 1000,
    });
    await seedInvitations(a.id, 3, {
      createdAt: now - 10 * MINUTE_MS,
      expiresAt: now + DAY_MS,
      state: "declined",
    });
    const response = await createLink(a);
    expect(response.status).toBe(303);
  });

  it("allows five creations in a minute and answers 429 with Retry-After on the sixth", async () => {
    const a = await person("minute");
    for (let index = 0; index < INVITATION_CREATE_PER_MINUTE; index += 1) {
      expect((await createLink(a)).status).toBe(303);
    }
    const sixth = await createLink(a);
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get("Retry-After")).toBe("60");
    expect(plain(await sixth.text())).toContain(RATE_SENTENCE);
    expect(await invitationsOf(a.id)).toHaveLength(
      INVITATION_CREATE_PER_MINUTE,
    );
  });

  it("holds the per-minute limit under eight parallel requests", async () => {
    const a = await person("parallele");
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => createLink(a)),
    );
    const statuses = answers.map((answer) => answer.status).sort();
    expect(statuses).toEqual([303, 303, 303, 303, 303, 429, 429, 429]);
    expect(await invitationsOf(a.id)).toHaveLength(5);
  });

  it("holds the open-invitation cap under parallel requests", async () => {
    const a = await person("parallele-plafond");
    const now = Date.now();
    await seedInvitations(a.id, INVITATION_OPEN_MAX - 1, {
      createdAt: now - 10 * MINUTE_MS,
      expiresAt: now + DAY_MS,
    });
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => createLink(a)),
    );
    const statuses = answers.map((answer) => answer.status).sort();
    expect(statuses).toEqual([303, 409, 409, 409]);
    const open = (await invitationsOf(a.id)).filter(
      (row) => row.state === "open",
    );
    expect(open).toHaveLength(INVITATION_OPEN_MAX);
  });
});

describe("logs", () => {
  it("never carry the raw token, the ticket or an invitation id, and record the steps", async () => {
    const capture = captureConsole();
    try {
      const a = await person("journal");
      const created = await createLink(a);
      const location = created.headers.get("Location") ?? "";
      const ticket = ticketOf(created);
      const first = await page(location, a.cookie);
      const link = shownLink(first.html) ?? "";
      const token = link.slice(`${BASE}/invitations/`.length);
      await page(location, a.cookie);
      const row = (await invitationsOf(a.id))[0] as InvitationRow;
      const text = capture.text();
      expect(token).toHaveLength(43);
      expect(text).not.toContain(token);
      expect(text).not.toContain(ticket);
      expect(text).not.toContain(ticket.split(".")[1] ?? "never");
      expect(text).not.toContain("inv_");
      expect(text).not.toContain(row.id);
      expect(text).not.toContain(row.token_hash);
      expect(text).toContain('"contactStep":"invitation_created"');
      expect(text).toContain('"contactStep":"invitation_displayed"');
      expect(text).toContain('"contactStep":"invitation_display_refused"');
      expect(text).toContain('"route":"/contacts/invitations/lien/:ticket"');
    } finally {
      capture.restore();
    }
  });

  it("record the cap and the rate limit as steps", async () => {
    const capture = captureConsole();
    try {
      const a = await person("journal-plafonds");
      const now = Date.now();
      await seedInvitations(a.id, INVITATION_OPEN_MAX, {
        createdAt: now - 10 * MINUTE_MS,
        expiresAt: now + DAY_MS,
      });
      await createLink(a);
      const b = await person("journal-minute");
      for (let index = 0; index <= INVITATION_CREATE_PER_MINUTE; index += 1) {
        await createLink(b);
      }
      const text = capture.text();
      expect(text).toContain('"contactStep":"cap_reached"');
      expect(text).toContain('"contactStep":"rate_limited"');
    } finally {
      capture.restore();
    }
  });
});

describe("display tickets of the vault", () => {
  it("open only for their purpose and their person, and never throw", async () => {
    const ring = await parseKeyring(env.VAULT_KEYRING);
    const ticket = await sealTicket(ring, "invite-display", "user-a", "secret");
    expect(ticket).toMatch(/^t1\.[A-Za-z0-9_-]{20,400}$/);
    expect(await openTicket(ring, "invite-display", "user-a", ticket)).toBe(
      "secret",
    );
    expect(
      await openTicket(ring, "invite-display", "user-b", ticket),
    ).toBeNull();
    expect(
      await openTicket(ring, "other-purpose", "user-a", ticket),
    ).toBeNull();
    expect(
      await openTicket(
        ring,
        "invite-display",
        "user-a",
        ticket.replace("t1.", "zz."),
      ),
    ).toBeNull();
    for (const bad of ["", "t1.", "t1.AAAA", "nodot", `t1.${"A".repeat(60)}`]) {
      expect(
        await openTicket(ring, "invite-display", "user-a", bad),
      ).toBeNull();
    }
  });

  it("differ on every call, so the same link never yields the same ticket", async () => {
    const ring = await parseKeyring(env.VAULT_KEYRING);
    const first = await sealTicket(ring, "invite-display", "user-a", "same");
    const second = await sealTicket(ring, "invite-display", "user-a", "same");
    expect(first).not.toBe(second);
  });
});
