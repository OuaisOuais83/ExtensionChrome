// The first half of CONT-01 (plan 03-06): an inviter creates a link that is displayed exactly
// once, caps and rate limits hold under concurrency, the invitee decides on a page that never
// writes on GET, and /contacts lists where each relationship stands. Expected copy is built from
// env.PRODUCT_NAME and the exported constants, never hardcoded.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  hashToken,
  INVITATION_CREATE_PER_MINUTE,
  INVITATION_OPEN_MAX,
  INVITATION_TTL_DAYS,
} from "../src/core/contacts.ts";
import { fmtDay, fmtTime, fr } from "../src/ui/page.tsx";
import { openTicket, parseKeyring, sealTicket } from "../src/vault/vault.ts";
import { BASE, captureConsole, signInTestUser } from "./helpers/oauth-flow.ts";
import { countRows, insertContactPair, sha256Hex } from "./helpers/phase3.ts";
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
  const match =
    /<code class="cmd" tabindex="0"(?: id="[a-z-]+")?>([^<]*)<\/code>/.exec(
      html,
    );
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
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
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
    expect(first.response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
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
      "Touchez le lien ou cliquez dessus pour le sélectionner, puis copiez-le.",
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
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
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

// ---------------------------------------------------------------------------------------------
// Task 2: the invitee's page, accept and refuse, and the lists of /contacts.
// ---------------------------------------------------------------------------------------------

const GONE_HEADING = "Cette invitation n'est plus valable";

// A link created through the real routes and read once, as the inviter would copy it.
async function newLink(
  inviter: Person,
): Promise<{ token: string; path: string }> {
  const created = await createLink(inviter);
  const shown = await page(
    created.headers.get("Location") ?? "",
    inviter.cookie,
  );
  const link = shownLink(shown.html) ?? "";
  const token = link.slice(`${BASE}/invitations/`.length);
  return { token, path: `/invitations/${token}` };
}

// An invitation with a token the test knows, in any state, written straight into the table.
async function seedKnown(
  inviterId: string,
  options: {
    state: string;
    inviteeId?: string;
    createdAt?: number;
    expiresAt?: number;
  },
): Promise<string> {
  const token = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO contact_invitation
       (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
  )
    .bind(
      `inv_${randomId22()}`,
      inviterId,
      await hashToken(token),
      options.state,
      options.inviteeId ?? null,
      options.createdAt ?? now - 1000,
      options.expiresAt ?? now + DAY_MS,
    )
    .run();
  return token;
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

async function seedContacts(
  ownerId: string,
  users: readonly { id: string }[],
  firstAt: number,
): Promise<void> {
  await env.DB.batch(
    users.map((user, index) =>
      env.DB.prepare(
        `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at)
         VALUES (?1, ?2, ?3, 'active', ?4)`,
      ).bind(`ct_${randomId22()}`, ownerId, user.id, firstAt + index * 1000),
    ),
  );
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

// The page without the inline boxes: what is left must never carry third-party text.
function outsideBoxes(html: string): string {
  return html.replace(
    /<span class="untrusted untrusted--inline" dir="auto">[\s\S]*?<\/span>/g,
    "",
  );
}

describe("GET /invitations/:token", () => {
  it("sends a visitor without a session to sign in, whatever the token", async () => {
    const a = await person("inv-gate");
    const { token } = await newLink(a);
    for (const candidate of [token, "A".repeat(43)]) {
      const { response } = await page(`/invitations/${candidate}`);
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe(
        `/connexion?next=${encodeURIComponent(`/invitations/${candidate}`)}`,
      );
    }
  });

  it("sends a session without a display name to the welcome step", async () => {
    const a = await person("inv-gate2");
    const { token } = await newLink(a);
    const { cookie } = await signIn(freshEmail("sans-nom"));
    const { response } = await page(`/invitations/${token}`, cookie);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      `/bienvenue?next=${encodeURIComponent(`/invitations/${token}`)}`,
    );
  });

  it("shows the inviter's verified identity first, the consequences, and two equal buttons", async () => {
    const a = await person("inv-a", "Alice Inviteuse");
    const b = await person("inv-b", "Bruno Invité");
    const { token, path } = await newLink(a);
    const row = (await invitationsOf(a.id))[0] as InvitationRow;
    const { response, html, text } = await page(path, b.cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(text).toContain(`<title>Invitation — ${env.PRODUCT_NAME}</title>`);
    expect(html).not.toContain('aria-label="Navigation principale"');
    expect(h1Of(html)).toBe("Invitation à devenir contact");
    const body = plain(html);
    // Identity card: order of the words on the page.
    const order = [
      "Invitation envoyée par",
      a.email,
      `Adresse vérifiée par ${env.PRODUCT_NAME}`,
      "Nom choisi par l'expéditeur, non vérifié",
      "Alice Inviteuse",
      "Invitation créée le",
      fmtDay(row.created_at),
      "Valable jusqu'au",
      fmtDay(row.expires_at),
      "Ce qui se passe si vous acceptez",
    ].map((part) => decode(part));
    let cursor = -1;
    for (const part of order) {
      const at = body.indexOf(part, cursor + 1);
      expect(at, `"${part}" after position ${cursor}`).toBeGreaterThan(cursor);
      cursor = at;
    }
    expect(html).toContain(
      '<span class="untrusted untrusted--inline" dir="auto">Alice Inviteuse</span>',
    );
    expect(text).toMatch(/<h2[^>]*>Ce qui se passe si vous acceptez<\/h2>/);
    for (const item of [
      "Cette personne devra confirmer de son côté : tant qu'elle ne l'a pas fait, aucun contact n'est créé.",
      "Une fois le contact confirmé, chacun de vous peut envoyer des briefs à l'autre.",
      "Vous déciderez d'accepter ou de refuser chaque message reçu de cette personne avant de pouvoir le lire.",
    ]) {
      expect(body).toContain(item);
    }
    expect(body).toContain(
      "Si vous refusez, l'invitation est fermée et le lien ne fonctionne plus.",
    );
    expect(body).toContain(
      "Vérifiez que vous connaissez cette personne avant d'accepter.",
    );
    expect(html).toContain(
      `<form method="post" action="/invitations/${token}/accepter"><button class="btn btn--primary" type="submit">Accepter l&#39;invitation</button></form>`,
    );
    expect(html).toContain(
      `<form method="post" action="/invitations/${token}/refuser"><button class="btn btn--secondary" type="submit">Refuser l&#39;invitation</button></form>`,
    );
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    expect(body).toContain(`Vous êtes connecté(e) avec ${b.email}.`);
    expect(html).toContain(
      `<form method="post" action="/deconnexion"><input type="hidden" name="next" value="/invitations/${token}"/><button class="btn btn--link" type="submit">Ce n&#39;est pas vous ? Changer de compte</button></form>`.replace(
        " ?",
        "\u00a0?",
      ),
    );
  });

  it("leaves every table identical after ten GETs", async () => {
    const a = await person("inv-ro-a");
    const b = await person("inv-ro-b");
    const { path } = await newLink(a);
    const before = await snapshot();
    for (let index = 0; index < 10; index += 1) {
      expect((await page(path, b.cookie)).response.status).toBe(200);
    }
    expect(await snapshot()).toBe(before);
  });

  it("omits the name row when the inviter has no display name", async () => {
    const a = await person("inv-nn-a");
    const b = await person("inv-nn-b");
    const { path } = await newLink(a);
    await env.DB.prepare('UPDATE "user" SET "name" = \'\' WHERE "id" = ?1')
      .bind(a.id)
      .run();
    const { html, text } = await page(path, b.cookie);
    expect(text).not.toContain("Nom choisi par l'expéditeur");
    expect(html).not.toContain("untrusted");
    expect(plain(html)).toContain(a.email);
  });

  it("answers the same 404 page for unknown, malformed, expired, declined and foreign-claimed links", async () => {
    const a = await person("inv-404-a");
    const b = await person("inv-404-b");
    const c = await person("inv-404-c");
    const now = Date.now();
    const expired = await seedKnown(a.id, {
      state: "open",
      createdAt: now - 8 * DAY_MS,
      expiresAt: now - DAY_MS,
    });
    const declined = await seedKnown(a.id, {
      state: "declined",
      inviteeId: c.id,
    });
    const claimed = await seedKnown(a.id, {
      state: "claimed",
      inviteeId: c.id,
    });
    const bodies: string[] = [];
    for (const token of [
      "B".repeat(43),
      "short",
      "C".repeat(44),
      expired,
      declined,
      claimed,
    ]) {
      const result = await page(`/invitations/${token}`, b.cookie);
      expect(result.response.status, token).toBe(404);
      expect(h1Of(result.html), token).toBe(GONE_HEADING);
      expect(result.html).not.toContain('aria-label="Navigation principale"');
      bodies.push(result.html);
    }
    expect(new Set(bodies).size).toBe(1);
    const sample = plain(bodies[0] ?? "");
    expect(sample).toContain(
      "Elle a peut-être expiré, déjà été utilisée ou été refusée. Demandez un nouveau lien à la personne qui vous l'a envoyé.",
    );
    expect(bodies[0]).toContain(
      '<a class="btn btn--primary" href="/messages">',
    );
    expect(sample).toContain("Aller aux messages");
  });

  it("tells the inviter that this is their own invitation", async () => {
    const a = await person("inv-own");
    const { path } = await newLink(a);
    const { response, html } = await page(path, a.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("C'est votre propre invitation");
    expect(plain(html)).toContain(
      "Ce lien est destiné à une autre personne. Envoyez-le-lui ; vous ne pouvez pas l'accepter vous-même.",
    );
    expect(html).toContain('<a class="btn btn--primary" href="/contacts">');
    expect(plain(html)).toContain("Revenir aux contacts");
    expect(html).not.toContain("/accepter");
  });

  it("tells someone already in contact with the inviter", async () => {
    const a = await person("inv-known-a");
    const b = await person("inv-known-b");
    const { path } = await newLink(a);
    await insertContactPair(a.id, b.id);
    const { response, html } = await page(path, b.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Vous êtes déjà en contact");
    expect(plain(html)).toContain(
      "Cette personne figure déjà dans vos contacts.",
    );
    expect(plain(html)).toContain("Voir mes contacts");
    expect(html).not.toContain("/accepter");
  });

  it("tells an invitee who already accepted that the inviter has to confirm", async () => {
    const a = await person("inv-again-a");
    const b = await person("inv-again-b");
    const { path } = await newLink(a);
    await post(`${path}/accepter`, {}, { cookie: b.cookie });
    const { response, html } = await page(path, b.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Vous avez déjà accepté cette invitation");
    expect(plain(html)).toContain(
      "Elle attend maintenant la confirmation de la personne qui vous a invité(e).",
    );
    expect(plain(html)).toContain("Voir mes contacts");
  });
});

describe("POST /invitations/:token/accepter and /refuser", () => {
  it("refuses a cross-site post and changes nothing", async () => {
    const a = await person("acc-csrf-a");
    const b = await person("acc-csrf-b");
    const { path } = await newLink(a);
    const before = await snapshot();
    for (const action of ["accepter", "refuser"]) {
      const response = await post(
        `${path}/${action}`,
        {},
        { cookie: b.cookie, withOrigin: false },
      );
      expect(response.status).toBe(403);
    }
    expect(await snapshot()).toBe(before);
  });

  it("sends a post without a session to sign in and changes nothing", async () => {
    const a = await person("acc-nosess");
    const { path } = await newLink(a);
    const before = await snapshot();
    const response = await post(`${path}/accepter`, {});
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toContain("/connexion?next=");
    expect(await snapshot()).toBe(before);
  });

  it("claims the invitation for the invitee and creates no contact (O1)", async () => {
    const a = await person("acc-a");
    const b = await person("acc-b");
    const { path } = await newLink(a);
    const response = await post(`${path}/accepter`, {}, { cookie: b.cookie });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/contacts?msg=invitation-acceptee",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const row = (await invitationsOf(a.id))[0] as InvitationRow;
    expect(row.state).toBe("claimed");
    expect(row.invitee_id).toBe(b.id);
    expect(row.claimed_at).not.toBeNull();
    expect(
      await countRows(
        "contact",
        "owner_id IN (?1, ?2) OR contact_user_id IN (?1, ?2)",
        [a.id, b.id],
      ),
    ).toBe(0);
    // The second post, from another tab, ends on /contacts with no flash and changes nothing.
    const before = await snapshot();
    const again = await post(`${path}/accepter`, {}, { cookie: b.cookie });
    expect(again.status).toBe(303);
    expect(again.headers.get("Location")).toBe("/contacts");
    expect(await snapshot()).toBe(before);
  });

  it("lets exactly one of two parallel posts win, and exactly one account claim", async () => {
    const a = await person("acc-par-a");
    const b = await person("acc-par-b");
    const c = await person("acc-par-c");
    const { path } = await newLink(a);
    const same = await Promise.all([
      post(`${path}/accepter`, {}, { cookie: b.cookie }),
      post(`${path}/accepter`, {}, { cookie: b.cookie }),
    ]);
    expect(same.map((r) => r.headers.get("Location")).sort()).toEqual([
      "/contacts",
      "/contacts?msg=invitation-acceptee",
    ]);

    const second = await newLink(a);
    const rivals = await Promise.all([
      post(`${second.path}/accepter`, {}, { cookie: b.cookie }),
      post(`${second.path}/accepter`, {}, { cookie: c.cookie }),
    ]);
    const winners = rivals.filter(
      (r) => r.headers.get("Location") === "/contacts?msg=invitation-acceptee",
    );
    expect(winners).toHaveLength(1);
    const claimed = (await invitationsOf(a.id)).filter(
      (r) => r.state === "claimed",
    );
    expect(claimed).toHaveLength(2);
    const last = (await invitationsOf(a.id)).at(-1) as InvitationRow;
    expect([b.id, c.id]).toContain(last.invitee_id);
  });

  it("does nothing when the inviter posts on their own link", async () => {
    const a = await person("acc-own");
    const { path } = await newLink(a);
    const before = await snapshot();
    for (const action of ["accepter", "refuser"]) {
      const response = await post(
        `${path}/${action}`,
        {},
        { cookie: a.cookie },
      );
      expect(response.status).toBe(303);
      expect(response.headers.get("Location")).toBe("/contacts");
    }
    expect(await snapshot()).toBe(before);
  });

  it("answers the invitation 404 page for a malformed token", async () => {
    const b = await person("acc-bad");
    const response = await post(
      "/invitations/nope/accepter",
      {},
      { cookie: b.cookie },
    );
    expect(response.status).toBe(404);
    expect(h1Of(await response.text())).toBe(GONE_HEADING);
  });

  it("closes the invitation on refusal and kills the link", async () => {
    const a = await person("ref-a");
    const b = await person("ref-b");
    const { path } = await newLink(a);
    const response = await post(`${path}/refuser`, {}, { cookie: b.cookie });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/contacts?msg=invitation-refusee",
    );
    const row = (await invitationsOf(a.id))[0] as InvitationRow;
    expect(row.state).toBe("declined");
    expect(row.invitee_id).toBe(b.id);
    expect(row.resolved_at).not.toBeNull();
    const dead = await page(path, b.cookie);
    expect(dead.response.status).toBe(404);
    expect(h1Of(dead.html)).toBe(GONE_HEADING);
    const accept = await post(`${path}/accepter`, {}, { cookie: b.cookie });
    expect(accept.headers.get("Location")).toBe("/contacts");
    expect(((await invitationsOf(a.id))[0] as InvitationRow).state).toBe(
      "declined",
    );
  });

  it("refuses an expired invitation without changing it", async () => {
    const a = await person("exp-a");
    const b = await person("exp-b");
    const now = Date.now();
    const token = await seedKnown(a.id, {
      state: "open",
      createdAt: now - 8 * DAY_MS,
      expiresAt: now - DAY_MS,
    });
    const response = await post(
      `/invitations/${token}/accepter`,
      {},
      { cookie: b.cookie },
    );
    expect(response.headers.get("Location")).toBe("/contacts");
    expect(((await invitationsOf(a.id))[0] as InvitationRow).state).toBe(
      "open",
    );
  });

  it("does not claim for someone already in contact with the inviter", async () => {
    const a = await person("dup-a");
    const b = await person("dup-b");
    const { path } = await newLink(a);
    await insertContactPair(a.id, b.id);
    const response = await post(`${path}/accepter`, {}, { cookie: b.cookie });
    expect(response.headers.get("Location")).toBe("/contacts");
    expect(((await invitationsOf(a.id))[0] as InvitationRow).state).toBe(
      "open",
    );
  });

  it("records the decision as a step and never logs the token", async () => {
    const capture = captureConsole();
    try {
      const a = await person("jr-a");
      const b = await person("jr-b");
      const c = await person("jr-c");
      const first = await newLink(a);
      const second = await newLink(a);
      await page(first.path, b.cookie);
      await post(`${first.path}/accepter`, {}, { cookie: b.cookie });
      await post(`${second.path}/refuser`, {}, { cookie: c.cookie });
      const text = capture.text();
      expect(text).not.toContain(first.token);
      expect(text).not.toContain(second.token);
      expect(text).toContain('"contactStep":"invitation_accepted"');
      expect(text).toContain('"contactStep":"invitation_declined"');
      expect(text).toContain('"route":"/invitations/:token"');
      expect(text).toContain('"route":"/invitations/:token/:action"');
    } finally {
      capture.restore();
    }
  });
});

describe("the lists of /contacts", () => {
  it("shows the invitee the invitation they accepted, waiting for confirmation", async () => {
    const a = await person("lst-a");
    const b = await person("lst-b");
    const { path } = await newLink(a);
    await post(`${path}/accepter`, {}, { cookie: b.cookie });
    const row = (await invitationsOf(a.id))[0] as InvitationRow;
    const { html, text } = await page(
      "/contacts?msg=invitation-acceptee",
      b.cookie,
    );
    expect(text).toMatch(/<h2[^>]*>Invitations acceptées<\/h2>/);
    expect(plain(html)).toContain(
      "Le contact apparaît dans « Mes contacts » dès que la personne l'a confirmé ; un e-mail vous prévient.",
    );
    expect(html).toContain(`<h3 class="row-title">${a.email}</h3>`);
    expect(html).toMatch(
      /<span class="tag tag--neutral"><svg[^>]*>(?:(?!<\/svg>)[\s\S])*M12 6v6l4 2[\s\S]*?<\/svg>En attente de confirmation<\/span>/,
    );
    expect(plain(html)).toContain(
      decode(
        `Acceptée le ${fmtDay(row.claimed_at ?? 0)} à ${fmtTime(row.claimed_at ?? 0)}`,
      ),
    );
    expect(plain(html)).toContain("Heures de Paris.");
    expect(html).toMatch(/<div class="alert alert--success" role="status">/);
    expect(plain(html)).toContain(
      "Invitation acceptée. L'autre personne doit maintenant la confirmer de son côté ; un e-mail vous prévient à ce moment-là, et le contact apparaît dans cette liste.",
    );
    // Not the inviter's, and no contact yet.
    expect(text).not.toContain("Invitations en attente");
    expect(plain(html)).toContain("Aucun contact pour le moment.");
  });

  it("shows the refusal flash and ignores an unknown message code", async () => {
    const b = await person("lst-flash");
    const refused = await page("/contacts?msg=invitation-refusee", b.cookie);
    expect(plain(refused.html)).toContain(
      "Invitation refusée. Le lien ne fonctionne plus.",
    );
    const unknown = await page("/contacts?msg=%3Cb%3Ex", b.cookie);
    expect(unknown.html).not.toContain("alert--success");
    expect(unknown.html).not.toContain("alert--info");
    expect(unknown.html).not.toContain("&lt;b&gt;x");
  });

  it("lists the links not used yet for the inviter, open and unexpired only", async () => {
    const a = await person("lst-pend");
    const b = await person("lst-pend-b");
    const now = Date.now();
    const open = await newLink(a);
    await seedKnown(a.id, {
      state: "open",
      createdAt: now - 9 * DAY_MS,
      expiresAt: now - 2 * DAY_MS,
    });
    await seedKnown(a.id, { state: "declined", inviteeId: b.id });
    await post(`${(await newLink(a)).path}/accepter`, {}, { cookie: b.cookie });
    const { html, text } = await page("/contacts", a.cookie);
    expect(text).toMatch(/<h2[^>]*>Invitations en attente<\/h2>/);
    // The invitation b accepted is a request to confirm (03-07), listed above this section.
    const pendingSection = html.slice(html.indexOf(">Invitations en attente<"));
    const rows = pendingSection.match(/<li class="row card">/g) ?? [];
    expect(rows).toHaveLength(1);
    const row = (await invitationsOf(a.id)).find(
      (r) => r.state === "open" && r.expires_at > now,
    ) as InvitationRow;
    expect(plain(html)).toContain(
      decode(`Lien d'invitation créé le ${fmtDay(row.created_at)}`),
    );
    expect(html).toMatch(
      /<span class="tag tag--neutral"><svg[^>]*>[\s\S]*?<\/svg>Pas encore utilisé<\/span>/,
    );
    expect(plain(html)).toContain(
      decode(`Valable jusqu'au ${fmtDay(row.expires_at)}`),
    );
    expect(html).not.toContain(open.token);
    expect(text).not.toContain("Invitations acceptées");
  });

  it("lists the confirmed contacts by verified e-mail, the chosen name only in a box", async () => {
    const a = await person("lst-ct");
    const since = Date.UTC(2026, 10, 3, 9, 30);
    const [named, unnamed] = await plainUsers("ami", ["Paul Ami", ""]);
    await seedContacts(a.id, [named, unnamed] as { id: string }[], since);
    const { html, text } = await page("/contacts", a.cookie);
    expect(html).toContain(`<h3 class="row-title">${named?.email}</h3>`);
    expect(html).toContain(`<h3 class="row-title">${unnamed?.email}</h3>`);
    expect(html).toMatch(
      /<span class="tag tag--ok"><svg[^>]*>[\s\S]*?M20 6 9 17l-5-5[\s\S]*?<\/svg>Contact<\/span>/,
    );
    expect(plain(html)).toContain(decode(`Contact depuis le ${fmtDay(since)}`));
    expect(html).toContain(
      '<span class="untrusted untrusted--inline" dir="auto">Paul Ami</span>',
    );
    // Exactly one name line: the contact without a name has none.
    // Review nice-to-have (2026-12-02): the full origin wording used elsewhere, not « Nom affiché ».
    expect(
      plain(html).match(/Nom choisi par cette personne, non vérifié :/g),
    ).toHaveLength(1);
    expect(plain(html)).not.toContain("Nom affiché");
    expect(plain(html)).toContain(
      `Chaque contact choisit son nom : il n'est pas vérifié. L'adresse e-mail, elle, est vérifiée par ${env.PRODUCT_NAME}.`,
    );
    expect(plain(html)).toContain(
      "Pour envoyer un brief, dites à votre Claude : « Envoie ce brief à [nom du contact] ».",
    );
    expect(plain(html)).not.toContain("Aucun contact pour le moment.");
    expect(text).not.toContain("Invitations en attente");
  });

  it("shows the 50 most recent rows of a section and a note when there are more", async () => {
    const a = await person("lst-50");
    const users = await plainUsers(
      "cinquante",
      Array.from({ length: 51 }, (_, index) => `Contact ${index}`),
    );
    const first = Date.UTC(2026, 9, 1);
    await seedContacts(a.id, users, first);
    const now = Date.now();
    await seedInvitations(a.id, 51, {
      createdAt: now - 5 * MINUTE_MS,
      expiresAt: now + DAY_MS,
    });
    const { html } = await page("/contacts", a.cookie);
    const contactsSection =
      /<h2[^>]*>Mes contacts<\/h2>([\s\S]*?)(?=<h2|$)/.exec(html)?.[1] ?? "";
    expect(contactsSection.match(/<li class="row card">/g)).toHaveLength(50);
    // The oldest contact is the one left out.
    expect(contactsSection).not.toContain(users[0]?.email ?? "never");
    expect(contactsSection).toContain(users[50]?.email ?? "never");
    expect(plain(contactsSection)).toContain(
      "Les 50 plus récents sont affichés.",
    );
    const pendingSection =
      /<h2[^>]*>Invitations en attente<\/h2>([\s\S]*?)(?=<h2|$)/.exec(
        html,
      )?.[1] ?? "";
    expect(pendingSection.match(/<li class="row card">/g)).toHaveLength(50);
    expect(plain(pendingSection)).toContain(
      "Les 50 plus récents sont affichés.",
    );
  });

  it("keeps a 50-row section free of the note", async () => {
    const a = await person("lst-exact");
    const users = await plainUsers(
      "exact",
      Array.from({ length: 50 }, (_, index) => `Ami ${index}`),
    );
    await seedContacts(a.id, users, Date.UTC(2026, 9, 1));
    const { html } = await page("/contacts", a.cookie);
    expect(html.match(/<li class="row card">/g)).toHaveLength(50);
    expect(plain(html)).not.toContain("Les 50 plus récents sont affichés.");
  });

  it("confines an 80-character name with markup and U+202E to the inline boxes", async () => {
    const hostile = `<b>CANARYNAME</b>\u202e${"x".repeat(80)}`.slice(0, 80);
    expect(hostile).toHaveLength(80);
    const a = await person("lst-host-a", "Alice");
    const b = await person("lst-host-b");
    await env.DB.prepare('UPDATE "user" SET "name" = ?1 WHERE "id" = ?2')
      .bind(hostile, a.id)
      .run();
    const { path } = await newLink(a);
    const landing = await page(path, b.cookie);
    expect(landing.html).not.toContain("<b>");
    expect(landing.html).toContain("&lt;b&gt;CANARYNAME&lt;/b&gt;");
    expect(outsideBoxes(landing.html)).not.toContain("CANARYNAME");
    expect(outsideBoxes(landing.html)).not.toContain("\u202e");
    // The same name as a contact of B.
    await insertContactPair(a.id, b.id);
    const listing = await page("/contacts", b.cookie);
    expect(listing.html).toContain("&lt;b&gt;CANARYNAME&lt;/b&gt;");
    expect(outsideBoxes(listing.html)).not.toContain("CANARYNAME");
    expect(outsideBoxes(listing.html)).not.toContain("\u202e");
    // Never in a heading, a tag, a button, the title or a flash.
    for (const result of [landing, listing]) {
      for (const tag of ["h1", "h2", "h3", "button", "title"]) {
        for (const match of result.html.matchAll(
          new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "g"),
        )) {
          expect(match[1]).not.toContain("CANARYNAME");
        }
      }
    }
  });
});
