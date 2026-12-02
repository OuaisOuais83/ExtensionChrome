// /contacts and the invitations that hold a brief (plan 06-08, INV-01, INV-04, UI-SPEC D62, D73,
// D74, D77, B3, B4): the section « Invitations avec un message », the requests that come from an
// invitation, the helper with the daily counter and the cap that applies, the flashes and the how-to
// line. The sender must never read a report, a suspension, an opt-out or a block: the rows, the
// helper and the requests are checked for that wording and for byte identity between the cases the
// sender must not tell apart. Large HTML strings are compared as booleans, never as a diff.
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.ts";
import { INVITE_LIMITS } from "../src/core/invite/config.ts";
import {
  invitationCounter,
  listSenderInvitations,
} from "../src/core/invite/sender.ts";
import contactsSource from "../src/pages/contacts.tsx?raw";
import { fmtDay, fmtTime } from "../src/ui/page.tsx";
import { BASE } from "./helpers/oauth-flow.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import {
  ageAccount,
  hintOf,
  seedClaimedInvitation,
  seedInvitation,
} from "./helpers/phase6.ts";
import { decode, freshEmail, page } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const NAME = "Alice Créatrice";
const DAY = 24 * 3600 * 1000;
const SECTION = "Invitations avec un message";
const FORBIDDEN_WORDS = /signal|suspen|opposition|bloqu/i;
const SERVICE_LIMIT =
  "Les invitations ne sont pas disponibles pour votre compte pour le moment.";

function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

// The section « Invitations avec un message »: from its heading to the end of its <section>.
function sectionOf(html: string): string {
  const start = html.indexOf(`<h2>${SECTION}</h2>`);
  if (start < 0) {
    return "";
  }
  return html.slice(start, html.indexOf("</section>", start));
}

// The first helper paragraph of the section, as plain text.
function helperOf(section: string): string {
  const match = /<p class="caption">([\s\S]*?)<\/p>/.exec(section);
  return visible(match?.[1] ?? "");
}

interface RowView {
  title: string;
  html: string;
  text: string;
}

function rowsOf(html: string): RowView[] {
  return [...html.matchAll(/<li class="row card">([\s\S]*?)<\/li>/g)].map(
    (match) => {
      const inner = match[1] ?? "";
      return {
        title: visible(
          /<h3 class="row-title">([\s\S]*?)<\/h3>/.exec(inner)?.[1] ?? "",
        ),
        html: inner,
        text: visible(inner),
      };
    },
  );
}

// What differs legitimately between two rows of two invitations: dates, ids, hint.
function shape(html: string, address: string): string {
  return html
    .replace(/<time datetime="[^"]*">[^<]*<\/time>/g, "<time/>")
    .replaceAll(hintOf(address), "{HINT}")
    .replace(/[0-9a-f]{32}/g, "{ID}");
}

async function contactsPage(cookie: string, query = "") {
  const result = await page(`/contacts${query}`, cookie);
  return { ...result, flat: visible(result.html) };
}

async function closedContactsPage(cookie: string) {
  const response = await app.request(
    `${BASE}/contacts`,
    { headers: { Cookie: cookie, Accept: "text/html" } },
    { ...env, INVITATIONS_ENABLED: "false" },
  );
  const html = await response.text();
  return { response, html, flat: visible(html) };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("/contacts without invitations", { timeout: 60_000 }, () => {
  it("has no section, and a how-to line while invitations are open", async () => {
    const empty = await person("ct-empty", NAME);
    const { response, html, flat } = await contactsPage(empty.cookie);
    expect(response.status).toBe(200);
    expect(html.includes(`<h2>${SECTION}</h2>`)).toBe(false);
    expect(flat).toContain(
      `Pour envoyer un brief à une personne qui n'est pas encore votre contact, dites à votre Claude : « Envoie ce brief à prenom@exemple.fr ». Vous recevrez un lien à lui transmettre ; ${PRODUCT} ne lui écrit pas. Le brief lui est remis quand vous avez confirmé le contact.`,
    );
    // The line sits under « Mes contacts », before the next section.
    const heading = html.indexOf("<h2>Mes contacts</h2>");
    const line = html.indexOf("Envoie ce brief à prenom@exemple.fr");
    expect(heading).toBeGreaterThan(-1);
    expect(line).toBeGreaterThan(heading);
  });

  it("shows neither the line nor a warning while invitations are closed and nothing exists", async () => {
    const empty = await person("ct-closed", NAME);
    const { response, html, flat } = await closedContactsPage(empty.cookie);
    expect(response.status).toBe(200);
    expect(flat.includes("prenom@exemple.fr")).toBe(false);
    expect(flat.includes("pas encore ouvertes")).toBe(false);
    expect(html.includes(`<h2>${SECTION}</h2>`)).toBe(false);
  });
});

describe("the section « Invitations avec un message »", {
  timeout: 90_000,
}, () => {
  let alice: Person;
  let invitee: Person;

  beforeAll(async () => {
    alice = await person("ct-a", NAME);
    await ageAccount(alice.id);
    invitee = await person("ct-i", "Personne Invitée");
  });

  it("lists one row per stored state, newest first, with the word, the title and the action of each", async () => {
    const owner = await person("ct-states", NAME);
    await ageAccount(owner.id);
    const t0 = Date.now() - 600_000;
    const make = (prefix: string, index: number) => {
      const address = freshEmail(prefix);
      return { address, createdAt: t0 + index * 1000 };
    };
    const pending = make("pend", 0);
    const pendingRow = await seedInvitation({
      senderId: owner.id,
      address: pending.address,
      createdAt: pending.createdAt,
    });
    const claimed = await seedClaimedInvitation({
      senderId: owner.id,
      address: freshEmail("clai"),
      inviteeId: invitee.id,
      createdAt: t0 + 1000,
    });
    const confirmed = make("conf", 2);
    const confirmedRow = await seedInvitation({
      senderId: owner.id,
      address: confirmed.address,
      state: "confirmed",
      claimedBy: invitee.id,
      createdAt: confirmed.createdAt,
    });
    await env.DB.prepare(
      `UPDATE brief_invitation SET invitee_hint = NULL, invitee_hmac = NULL,
              claimed_at = created_at, resolved_at = created_at WHERE id = ?1`,
    )
      .bind(confirmedRow.id)
      .run();
    const states: Record<string, { address: string; id: string }> = {};
    let index = 3;
    for (const [prefix, state] of [
      ["decl", "declined"],
      ["repo", "reported"],
      ["sdec", "sender_declined"],
      ["revo", "revoked"],
      ["expi", "expired"],
    ] as const) {
      const m = make(prefix, index);
      index += 1;
      const row = await seedInvitation({
        senderId: owner.id,
        address: m.address,
        state,
        createdAt: m.createdAt,
      });
      states[state] = { address: m.address, id: row.id };
    }
    const inert = make("iner", index);
    const inertRow = await seedInvitation({
      senderId: owner.id,
      address: inert.address,
      inert: 1,
      createdAt: inert.createdAt,
    });

    const { html } = await contactsPage(owner.cookie);
    const section = sectionOf(html);
    const rows = rowsOf(section);
    expect(rows.length).toBe(9);
    // After « Mes contacts », before the phase-3 « Invitations en attente » (a link of the owner).
    const contactsAt = html.indexOf("<h2>Mes contacts</h2>");
    const sectionAt = html.indexOf(`<h2>${SECTION}</h2>`);
    expect(sectionAt).toBeGreaterThan(contactsAt);
    // Newest first: inert, expired, revoked, sender_declined, reported, declined, confirmed, claimed, pending.
    expect(rows.map((row) => row.title)).toEqual([
      hintOf(inert.address),
      hintOf(states.expired?.address ?? ""),
      hintOf(states.revoked?.address ?? ""),
      hintOf(states.sender_declined?.address ?? ""),
      hintOf(states.reported?.address ?? ""),
      hintOf(states.declined?.address ?? ""),
      invitee.email,
      invitee.email,
      hintOf(pending.address),
    ]);
    const words = rows.map(
      (row) =>
        /En attente|À confirmer|Acceptée|Refusée|Non confirmée|Retirée|Expirée/.exec(
          row.text,
        )?.[0],
    );
    expect(words).toEqual([
      "En attente",
      "Expirée",
      "Retirée",
      "Non confirmée",
      "Refusée",
      "Refusée",
      "Acceptée",
      "À confirmer",
      "En attente",
    ]);
    const hint = (address: string) => hintOf(address);
    // Actions.
    expect(rows[0]?.html).toContain(`href="/partager/${inertRow.id}"`);
    expect(rows[0]?.text).toContain("Transmettre l'invitation");
    expect(rows[0]?.text).toContain(`envoyée à ${hint(inert.address)}`);
    expect(rows[8]?.html).toContain(`href="/partager/${pendingRow.id}"`);
    expect(rows[8]?.text).toContain("Transmettre l'invitation");
    expect(rows[7]?.html).toContain(
      `href="/contacts/demandes/${claimed.requestId}"`,
    );
    expect(rows[7]?.text).toContain("Examiner la demande");
    for (const at of [1, 2, 3, 4, 5, 6]) {
      expect(rows[at]?.text, String(at)).toContain("Voir l'invitation");
      expect(rows[at]?.html).toContain('href="/partager/');
    }
    expect(rows[6]?.html).toContain(`href="/partager/${confirmedRow.id}"`);
    // Meta lines.
    expect(rows[8]?.text).toMatch(/Envoyée le .* · 321 caractères/);
    // Review pass 2: the « · » travels with the size, never dangling at the end of a line.
    expect(rows[8]?.html).toContain(
      '</time> <span class="nobr">· 321 caractères</span>',
    );
    // Review nice-to-have (2026-12-02): two masked invitations to the same hint told apart by the
    // time of their creation.
    expect(rows[8]?.text).toContain(
      decode(
        `Envoyée le ${fmtDay(pending.createdAt)} à ${fmtTime(pending.createdAt)} · 321 caractères`,
      ),
    );
    expect(rows[8]?.text).toContain("Valable jusqu'au");
    expect(rows[6]?.text).toContain("Acceptée le");
    // A report and a refusal are the same row.
    const reportedRow = rows[4]?.html ?? "";
    const declinedRow = rows[5]?.html ?? "";
    expect(
      shape(reportedRow, states.reported?.address ?? "") ===
        shape(declinedRow, states.declined?.address ?? ""),
    ).toBe(true);
    // An inert row reads as a pending one, and no row names anything the sender must not learn.
    expect(rows[0]?.text.includes("En attente")).toBe(true);
    expect(FORBIDDEN_WORDS.test(visible(section))).toBe(false);
    // The caption of times of day is there for the dates shown with a time.
    expect(decode(html)).toContain("Heures de Paris.");
  });

  it("lists at most 50 rows and says so", async () => {
    const owner = await person("ct-many", NAME);
    await ageAccount(owner.id);
    const base = Date.now() - 3_000_000;
    for (let index = 0; index < 51; index += 1) {
      await seedInvitation({
        senderId: owner.id,
        createdAt: base + index * 1000,
      });
    }
    const listed = await listSenderInvitations(env.DB, owner.id, Date.now());
    expect(listed.rows.length).toBe(50);
    expect(listed.more).toBe(true);
    const { html } = await contactsPage(owner.cookie);
    const section = sectionOf(html);
    expect(rowsOf(section).length).toBe(50);
    expect(visible(section)).toContain("Les 50 plus récents sont affichés.");
  });

  it("states the count and the cap that applies, with the next possible time when the cap is reached", async () => {
    const aged = await person("ct-cap-aged", NAME);
    await ageAccount(aged.id);
    for (let index = 0; index < 3; index += 1) {
      await seedInvitation({
        senderId: aged.id,
        createdAt: Date.now() - 60_000 * (index + 1),
      });
    }
    const regular = await contactsPage(aged.cookie);
    expect(helperOf(sectionOf(regular.html))).toBe(
      `Invitations créées ces dernières 24 heures : 3 sur ${INVITE_LIMITS.perSenderPer24h}.`,
    );
    const counter = await invitationCounter(env.DB, aged, Date.now());
    expect(counter.count24h).toBe(3);
    expect(counter.cap).toBe(INVITE_LIMITS.perSenderPer24h);
    expect(counter.nextAt).toBeNull();
    expect(counter.serviceLimited).toBe(false);

    // An account younger than a day gets the smaller cap, and the helper shows the time at the cap.
    const young = await person("ct-cap-young", NAME);
    const created: number[] = [];
    for (
      let index = 0;
      index < INVITE_LIMITS.perYoungSenderPer24h - 1;
      index += 1
    ) {
      const at = Date.now() - 3_600_000 * (index + 2);
      created.push(at);
      await seedInvitation({ senderId: young.id, createdAt: at });
    }
    const below = await contactsPage(young.cookie);
    expect(helperOf(sectionOf(below.html))).toBe(
      `Invitations créées ces dernières 24 heures : ${INVITE_LIMITS.perYoungSenderPer24h - 1} sur ${INVITE_LIMITS.perYoungSenderPer24h}.`,
    );
    const last = Date.now() - 600_000;
    created.push(last);
    await seedInvitation({ senderId: young.id, createdAt: last });
    const atCap = await contactsPage(young.cookie);
    const oldest = Math.min(...created) + DAY;
    expect(helperOf(sectionOf(atCap.html))).toBe(
      `Invitations créées ces dernières 24 heures : ${INVITE_LIMITS.perYoungSenderPer24h} sur ${INVITE_LIMITS.perYoungSenderPer24h}. Prochaine invitation possible le ${fmtDay(oldest)} à ${fmtTime(oldest)}.`,
    );
    expect(atCap.flat).toContain("Heures de Paris.");
  });

  it("shows the flag-off warning under the heading while rows exist, and none while open", async () => {
    const owner = await person("ct-flag", NAME);
    await ageAccount(owner.id);
    await seedInvitation({ senderId: owner.id });
    const closed = await closedContactsPage(owner.cookie);
    const section = sectionOf(closed.html);
    expect(section).toContain("alert--warn");
    expect(visible(section)).toContain(
      "Les invitations ne sont pas encore ouvertes.",
    );
    expect(visible(section)).toContain(
      "Le lien ne s'ouvre pas pour le moment. Il pourra fonctionner avant sa date d'expiration si elles ouvrent.",
    );
    // The how-to line is for open invitations only.
    expect(closed.flat.includes("prenom@exemple.fr")).toBe(false);
    const open = await contactsPage(owner.cookie);
    expect(sectionOf(open.html).includes("alert--warn")).toBe(false);
  });

  it("carries no cap or duration literal in the page source", () => {
    expect(contactsSource.includes("24 heures")).toBe(false);
    expect(/sur\s+(10|3)\b/.test(contactsSource)).toBe(false);
    expect(contactsSource.includes("invitationCounter(")).toBe(true);
  });
});

describe("requests from an invitation", { timeout: 90_000 }, () => {
  let alice: Person;
  let invitee: Person;
  let other: Person;

  beforeAll(async () => {
    alice = await person("ct-req-a", NAME);
    await ageAccount(alice.id);
    invitee = await person("ct-req-i", "Personne Invitée");
    other = await person("ct-req-o", "Autre Personne");
  });

  it("lists a claimed invitation among the requests with the held brief, and a plain request without it", async () => {
    const claimed = await seedClaimedInvitation({
      senderId: alice.id,
      inviteeId: invitee.id,
    });
    const plainId = `inv_${btoa(
      String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "")}`;
    await env.DB.prepare(
      `INSERT INTO contact_invitation
         (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at, claimed_at)
       VALUES (?1, ?2, ?3, 'claimed', ?4, ?5, ?6, ?5)`,
    )
      .bind(
        plainId,
        alice.id,
        "ab".repeat(32),
        other.id,
        Date.now() - 1000,
        Date.now() + DAY,
      )
      .run();
    const { html, flat } = await contactsPage(alice.cookie);
    const start = html.indexOf("<h2>Demandes à confirmer</h2>");
    expect(start).toBeGreaterThan(-1);
    const requests = rowsOf(
      html.slice(start, html.indexOf("</section>", start)),
    );
    expect(requests.length).toBe(2);
    const fromInvite = requests.find((row) => row.title === invitee.email);
    const plain = requests.find((row) => row.title === other.email);
    expect(fromInvite?.text).toContain("À confirmer");
    expect(fromInvite?.text).toContain("A accepté le");
    expect(fromInvite?.text).toContain(
      "Avec un brief de 321 caractères, retenu jusqu'à votre confirmation",
    );
    expect(fromInvite?.html).toContain(
      `href="/contacts/demandes/${claimed.requestId}"`,
    );
    expect(fromInvite?.text).toContain("Examiner la demande");
    expect(plain?.text.includes("retenu jusqu'à votre confirmation")).toBe(
      false,
    );
    // The same invitation is in the section too, as « À confirmer ».
    const section = rowsOf(sectionOf(html));
    expect(
      section.some(
        (row) =>
          row.title === invitee.email && row.text.includes("À confirmer"),
      ),
    ).toBe(true);
    expect(flat).toContain("Heures de Paris.");
    expect(
      FORBIDDEN_WORDS.test(
        visible(html.slice(start, html.indexOf("</section>", start))),
      ),
    ).toBe(false);
  });

  it("never lists a silenced claim as a request or by the invitee's address, and shows it as pending", async () => {
    const owner = await person("ct-sil", NAME);
    await ageAccount(owner.id);
    const stranger = await person("ct-sil-i", "Personne Silencieuse");
    const silenced = await seedClaimedInvitation({
      senderId: owner.id,
      inviteeId: stranger.id,
      silenced: true,
    });
    const { html, flat } = await contactsPage(owner.cookie);
    expect(html.includes("<h2>Demandes à confirmer</h2>")).toBe(false);
    expect(html.includes(stranger.email)).toBe(false);
    expect(flat.includes("Personne Silencieuse")).toBe(false);
    expect(html.includes("/contacts/demandes/")).toBe(false);
    const rows = rowsOf(sectionOf(html));
    expect(rows.length).toBe(1);
    expect(rows[0]?.text).toContain("En attente");
    expect(rows[0]?.html).toContain(`href="/partager/${silenced.id}"`);
    expect(rows[0]?.text).toContain("Transmettre l'invitation");
  });

  it("drops an expired claim from the requests and shows it as expired, before any maintenance run", async () => {
    const owner = await person("ct-exp", NAME);
    await ageAccount(owner.id);
    const soon = Date.now() + 120_000;
    const claimed = await seedClaimedInvitation({
      senderId: owner.id,
      inviteeId: invitee.id,
      expiresAt: soon,
    });
    const before = await contactsPage(owner.cookie);
    expect(before.html.includes("<h2>Demandes à confirmer</h2>")).toBe(true);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 240_000);
    const { html } = await contactsPage(owner.cookie);
    expect(html.includes("<h2>Demandes à confirmer</h2>")).toBe(false);
    expect(html.includes(invitee.email)).toBe(false);
    const rows = rowsOf(sectionOf(html));
    expect(rows.length).toBe(1);
    expect(rows[0]?.text).toContain("Expirée");
    expect(rows[0]?.text).toContain("Voir l'invitation");
    expect(rows[0]?.html).toContain(`href="/partager/${claimed.id}"`);
    expect(rows[0]?.html.includes("/contacts/demandes/")).toBe(false);
    vi.useRealTimers();
    const stored = await env.DB.prepare(
      "SELECT state FROM brief_invitation WHERE id = ?1",
    )
      .bind(claimed.id)
      .first<{ state: string }>();
    expect(stored?.state).toBe("claimed");
  });
});

describe("flashes", { timeout: 60_000 }, () => {
  it("shows the three invitation flashes as status messages", async () => {
    const owner = await person("ct-flash", NAME);
    const cases: [string, string][] = [
      [
        "invitation-retiree",
        "Invitation retirée. Le lien ne fonctionne plus et le texte du brief est effacé.",
      ],
      [
        "invitation-confirmee",
        "Contact confirmé. Le brief a été remis à cette personne ; un e-mail la prévient.",
      ],
      [
        "invitation-non-confirmee",
        "Demande refusée. Le brief n'a pas été remis et son texte est effacé.",
      ],
    ];
    for (const [key, copy] of cases) {
      const { html, flat } = await contactsPage(owner.cookie, `?msg=${key}`);
      expect(flat, key).toContain(copy);
      expect(
        /<div class="alert alert--(success|info)" role="status"/.test(html),
        key,
      ).toBe(true);
      expect(FORBIDDEN_WORDS.test(copy)).toBe(false);
    }
    const unknown = await contactsPage(owner.cookie, "?msg=invitation-autre");
    expect(unknown.html.includes('role="status"')).toBe(false);
  });
});

// Last in the file on purpose: the breaker test seeds the rows of the last hour of the clock.
describe("the service limit", { timeout: 120_000 }, () => {
  it("shows one sentence, identical for a suspended account and for the global breaker", async () => {
    const suspended = await person("ct-susp", NAME);
    await ageAccount(suspended.id);
    const seededA = freshEmail("susp");
    await seedInvitation({ senderId: suspended.id, address: seededA });
    for (let index = 0; index < INVITE_LIMITS.reportsToSuspend; index += 1) {
      await env.DB.prepare(
        "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'spam', ?3)",
      )
        .bind(
          crypto.randomUUID().replaceAll("-", ""),
          suspended.id,
          Date.now() - DAY * (index + 1),
        )
        .run();
    }
    const viaReports = await contactsPage(suspended.cookie);
    const sectionA = sectionOf(viaReports.html);
    expect(helperOf(sectionA)).toBe(SERVICE_LIMIT);
    expect(sectionA.includes("Invitations créées")).toBe(false);
    expect(
      (await invitationCounter(env.DB, suspended, Date.now())).serviceLimited,
    ).toBe(true);

    const breakerHit = await person("ct-brk", NAME);
    await ageAccount(breakerHit.id);
    const seededB = freshEmail("susp");
    await seedInvitation({ senderId: breakerHit.id, address: seededB });
    const normal = await contactsPage(breakerHit.cookie);
    expect(helperOf(sectionOf(normal.html))).toContain(
      "Invitations créées ces dernières 24 heures",
    );

    const crowd = await person("ct-crowd", NAME);
    await ageAccount(crowd.id);
    for (let index = 0; index < INVITE_LIMITS.globalPerHour; index += 1) {
      await seedInvitation({
        senderId: crowd.id,
        createdAt: Date.now() - 1000 - index,
      });
    }
    const viaBreaker = await contactsPage(breakerHit.cookie);
    const sectionB = sectionOf(viaBreaker.html);
    expect(helperOf(sectionB)).toBe(SERVICE_LIMIT);
    expect(shape(sectionA, seededA) === shape(sectionB, seededB)).toBe(true);
    expect(FORBIDDEN_WORDS.test(visible(sectionA))).toBe(false);
    expect(FORBIDDEN_WORDS.test(visible(sectionB))).toBe(false);
  });
});
