// The decision page and the claim of an invitation (plan 06-05, UI-SPEC P35, P35-X, D57, D76,
// decision P11): after proof the invited person decides on metadata only, the claim is bound to
// the invited mailbox, two claims at once have one winner, and the two directions of a block behave
// as phase 5 promised without telling the blocked party. Unique e-mails, large HTML strings are
// compared as booleans, never as a diff.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  getRequestForInviter,
  INVITATION_OPEN_MAX,
  listContactsPage,
  openInvitationsCount,
} from "../src/core/contacts.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  contactIdOf,
  endContactOnWeb,
  fetchPage,
  sectionRows,
} from "./helpers/phase5.ts";
import {
  acceptInvitation,
  allTables,
  type InvitedByTool,
  invitationRow,
  inviteByTool,
  proveMailbox,
  scanAllTables,
  seedInvitation,
} from "./helpers/phase6.ts";
import {
  decode,
  freshEmail,
  h1Of,
  page,
  post,
  signIn,
} from "./helpers/signin.ts";

const NAME_CANARY = "KANARINOM";
const BRIEF_CANARY = "KANARIBRIEF";
const NEUTRAL_H1 = "Cette invitation a pris fin";
const TITLE = `Un message vous attend — ${env.PRODUCT_NAME}`;

// The text a person reads: tags dropped, entities and no-break spaces decoded, runs of white space
// collapsed.
function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function innerTexts(html: string, pattern: RegExp): string[] {
  return [...html.matchAll(pattern)].map((match) => visible(match[1] ?? ""));
}

function randomHex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// One phase-3 link of `inviterId`, open, written straight to D1 (the real endpoint is capped).
async function insertOpenLink(inviterId: string): Promise<void> {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO contact_invitation (id, inviter_id, token_hash, state, created_at, expires_at)
     VALUES (?1, ?2, ?3, 'open', ?4, ?5)`,
  )
    .bind(
      `inv_${randomHex(11)}`,
      inviterId,
      randomHex(32),
      now,
      now + 7 * 24 * 3600 * 1000,
    )
    .run();
}

async function requestOf(invitationId: string): Promise<string> {
  const row = await invitationRow(invitationId);
  if (!row?.request_id) {
    throw new Error("the invitation was not claimed");
  }
  return row.request_id;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the decision page after proof (P35)", { timeout: 60_000 }, () => {
  let alice: ClaudeAccount;
  let address: string;
  let invited: InvitedByTool;
  let bobCookie: string;
  let html: string;

  beforeAll(async () => {
    alice = await accountWithClaude("claim-a", NAME_CANARY);
    address = freshEmail("claim-invitee");
    invited = await inviteByTool(alice, address, BRIEF_CANARY);
    bobCookie = await proveMailbox(invited.token, address, "Bob Invité");
    const shown = await page(`/i/${invited.token}`, bobCookie);
    expect(shown.response.status).toBe(200);
    html = shown.html;
  });

  it("shows the sender's verified address at heading size, the date, the size and the four consequences", () => {
    const text = visible(html);
    expect(h1Of(html)).toBe("Vous avez reçu un message et une invitation");
    expect(html).toContain(`<title>${TITLE}</title>`);
    expect(html).toContain(`<p class="account-name">${alice.email}</p>`);
    expect(text).toContain(`Adresse vérifiée par ${env.PRODUCT_NAME}`);
    expect(text).toContain("Message envoyé par");
    expect(text).toContain("Nom choisi par l'expéditeur, non vérifié");
    for (const label of ["Envoyé le", "Taille", "Lien valable jusqu'au"]) {
      expect(text).toContain(label);
    }
    expect(text).toContain(
      "Le texte du message ne s'affiche pas avant votre décision.",
    );
    expect(text).toContain("Ce qui se passe si vous acceptez");
    expect(
      innerTexts(html, /<li>([\s\S]*?)<\/li>/g).filter(
        (item) =>
          item.includes("confirme") ||
          item.includes("aucun contact") ||
          item.includes("s'affiche en entier") ||
          item.includes("verra que vous avez accepté"),
      ),
    ).toEqual([
      `${alice.email} confirme ensuite de son côté. Cette personne verra votre adresse e-mail et le nom que vous avez choisi.`,
      "Tant qu'elle n'a pas confirmé, aucun contact n'est créé et le message reste fermé. Un e-mail vous prévient quand c'est fait.",
      "Une fois le contact confirmé, le message s'affiche en entier : vous pouvez le lire, le copier et le télécharger ici sans rien installer, ou le lire dans votre Claude.",
      "L'expéditeur verra que vous avez accepté, puis si le message a été transmis à votre Claude.",
    ]);
    expect(text).toContain(
      "Acceptez seulement si vous connaissez cette adresse et attendiez un message de sa part.",
    );
    expect(text).toContain(
      "Si vous refusez, le message reste fermé et ne pourra pas être lu.",
    );
  });

  it("puts the refusal before the acceptance, both the same size, and links the way out and the report", () => {
    const refuse = html.indexOf(`href="/i/${invited.token}/refuser"`);
    const accept = html.indexOf(`action="/i/${invited.token}/accepter"`);
    expect(refuse).toBeGreaterThan(-1);
    expect(accept).toBeGreaterThan(refuse);
    // The refusal is a secondary link-button, the acceptance the one primary button.
    expect(
      new RegExp(
        `<a class="btn btn--secondary" href="/i/${invited.token}/refuser">`,
      ).test(html),
    ).toBe(true);
    expect(html.match(/btn--primary/g)?.length).toBe(1);
    expect(html).not.toContain("btn--danger");
    expect(html).toContain(`href="/i/${invited.token}/signaler"`);
    expect(visible(html)).toContain("Signaler cette invitation");
    // The account line names the session address and offers to change account.
    expect(visible(html)).toContain(`Vous êtes connecté(e) avec ${address}.`);
    expect(visible(html)).toContain("Ce n'est pas vous ? Changer de compte");
    expect(html).toContain('action="/deconnexion"');
  });

  it("shows the sender's chosen name only inside the untrusted box and never the brief", () => {
    const withoutBox = html.replace(
      /<span class="untrusted untrusted--inline"[\s\S]*?<\/span>/g,
      "",
    );
    expect(html.includes(NAME_CANARY)).toBe(true);
    expect(withoutBox.includes(NAME_CANARY)).toBe(false);
    expect(html.includes(BRIEF_CANARY)).toBe(false);
    expect(html.includes(invited.code)).toBe(false);
    expect(html.includes(invited.messageId)).toBe(false);
    expect(
      innerTexts(html, /<h[12][^>]*>([\s\S]*?)<\/h[12]>/g).some((heading) =>
        heading.includes(NAME_CANARY),
      ),
    ).toBe(false);
    expect(
      innerTexts(html, /<button[^>]*>([\s\S]*?)<\/button>/g).some((label) =>
        label.includes(NAME_CANARY),
      ),
    ).toBe(false);
    expect(/aria-label="[^"]*KANARINOM/.test(html)).toBe(false);
  });

  it("answers a 303 to the guide when the claimer opens the link again", async () => {
    const accepted = await acceptInvitation(bobCookie, invited.token);
    expect(accepted.status).toBe(303);
    expect(accepted.headers.get("Location")).toBe(
      `/premiers-pas/${invited.invitationId}`,
    );
    const again = await page(`/i/${invited.token}`, bobCookie);
    expect(again.response.status).toBe(303);
    expect(again.response.headers.get("Location")).toBe(
      `/premiers-pas/${invited.invitationId}`,
    );
    // The brief and the address are still in no column of any table.
    expect(
      await scanAllTables([BRIEF_CANARY, invited.token, invited.code]),
    ).toEqual([]);
  });
});

describe("a claim bound to the invited mailbox", { timeout: 60_000 }, () => {
  let alice: Person;
  let carol: Person;
  let tables: string[];

  beforeAll(async () => {
    alice = await person("bind-a", "Alice Binding");
    carol = await person("bind-c", "Carol Autre");
    tables = await allTables();
  });

  it("writes nothing and renders the neutral page for another verified address", async () => {
    const bob = await person("bind-b", "Bob Binding");
    const seeded = await seedInvitation({
      senderId: alice.id,
      address: bob.email,
    });
    const before = await tableSnapshot(tables);
    const refused = await acceptInvitation(carol.cookie, seeded.token);
    expect(refused.status).toBe(404);
    expect(h1Of(await refused.text())).toBe(NEUTRAL_H1);
    expect((await tableSnapshot(tables)) === before).toBe(true);
    // Opening the link with that session shows the landing, never the decision page.
    const opened = await page(`/i/${seeded.token}`, carol.cookie);
    expect(opened.response.status).toBe(200);
    expect(h1Of(opened.html)).toBe("Un message vous attend");
    expect(opened.html.includes(alice.email)).toBe(false);
  });

  it("writes nothing for a session whose address is not verified, even when it is the invited one", async () => {
    const dave = await signIn(freshEmail("bind-unverified"));
    await env.DB.prepare(
      'UPDATE "user" SET "emailVerified" = 0 WHERE "email" = ?1',
    )
      .bind(dave.email)
      .run();
    const seeded = await seedInvitation({
      senderId: alice.id,
      address: dave.email,
    });
    const before = await tableSnapshot(tables);
    const refused = await acceptInvitation(dave.cookie, seeded.token);
    expect(refused.status).toBe(404);
    expect(h1Of(await refused.text())).toBe(NEUTRAL_H1);
    expect((await tableSnapshot(tables)) === before).toBe(true);
    const opened = await page(`/i/${seeded.token}`, dave.cookie);
    expect(opened.html.includes(alice.email)).toBe(false);
  });

  it("refuses a POST without a same-origin header and writes nothing", async () => {
    const bob = await person("bind-b", "Bob Binding");
    const seeded = await seedInvitation({
      senderId: alice.id,
      address: bob.email,
    });
    const before = await tableSnapshot(tables);
    const refused = await post(
      `/i/${seeded.token}/accepter`,
      {},
      { cookie: bob.cookie, withOrigin: false },
    );
    expect(refused.status).toBe(403);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("gives one winner to two claims at once and answers both with the same redirect", async () => {
    const bob = await person("bind-b", "Bob Binding");
    const seeded = await seedInvitation({
      senderId: alice.id,
      address: bob.email,
    });
    const [first, second] = await Promise.all([
      acceptInvitation(bob.cookie, seeded.token),
      acceptInvitation(bob.cookie, seeded.token),
    ]);
    for (const response of [first, second]) {
      expect(response?.status).toBe(303);
      expect(response?.headers.get("Location")).toBe(
        `/premiers-pas/${seeded.id}`,
      );
    }
    const requestId = await requestOf(seeded.id);
    expect(await countRows("contact_invitation", "id = ?1", [requestId])).toBe(
      1,
    );
    expect(
      await countRows(
        "contact_invitation",
        "inviter_id = ?1 AND invitee_id = ?2",
        [alice.id, bob.id],
      ),
    ).toBe(1);
    expect(
      await countRows(
        "notification",
        "kind = 'contact_request' AND ref_id = ?1",
        [requestId],
      ),
    ).toBe(1);
    // A third claim, later, is the replay of the winner: the same redirect, nothing written.
    const before = await tableSnapshot(tables);
    const replay = await acceptInvitation(bob.cookie, seeded.token);
    expect(replay.status).toBe(303);
    expect(replay.headers.get("Location")).toBe(`/premiers-pas/${seeded.id}`);
    expect((await tableSnapshot(tables)) === before).toBe(true);
    // Another person arriving after the win meets the neutral page.
    const late = await acceptInvitation(carol.cookie, seeded.token);
    expect(late.status).toBe(404);
  });

  it("renders the neutral page and writes nothing for the page and the POST once the invitation has expired", async () => {
    const bob = await person("bind-b", "Bob Binding");
    const seeded = await seedInvitation({
      senderId: alice.id,
      address: bob.email,
      expiresAt: Date.now() + 120_000,
    });
    const before = await tableSnapshot(tables);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 240_000);
    const shown = await SELF.fetch(`${BASE}/i/${seeded.token}`, {
      redirect: "manual",
      headers: { Cookie: bob.cookie },
    });
    const accepted = await acceptInvitation(bob.cookie, seeded.token);
    vi.useRealTimers();
    expect(shown.status).toBe(404);
    expect(h1Of(await shown.text())).toBe(NEUTRAL_H1);
    expect(accepted.status).toBe(404);
    expect(h1Of(await accepted.text())).toBe(NEUTRAL_H1);
    expect(await invitationRow(seeded.id)).toMatchObject({ state: "pending" });
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });
});

describe("blocked relationships (D76)", { timeout: 90_000 }, () => {
  let tables: string[];

  beforeAll(async () => {
    tables = await allTables();
  });

  it("shows P35-X to an invitee who blocked the sender, and a forged acceptance writes nothing", async () => {
    const alice = await person("blk-a", "Alice Bloquée");
    const bob = await person("blk-b", "Bob Bloqueur");
    const { bToA } = await insertContactPair(alice.id, bob.id);
    expect((await endContactOnWeb(bob, bToA, "bloquer")).status).toBe(303);
    expect(await contactIdOf(bob.id, alice.id)).toBe(bToA);

    const seeded = await seedInvitation({
      senderId: alice.id,
      address: bob.email,
    });
    const shown = await page(`/i/${seeded.token}`, bob.cookie);
    expect(shown.response.status).toBe(200);
    expect(shown.html).toContain(`<title>${TITLE}</title>`);
    expect(
      visible(/<h1[^>]*>[\s\S]*?<\/h1>/.exec(shown.html)?.[0] ?? ""),
    ).toContain("Vous avez bloqué cette personne");
    expect(/<h1[^>]*>\s*<svg/.test(shown.html)).toBe(true);
    const text = visible(shown.html);
    expect(text).toContain(
      `${alice.email} fait partie de vos contacts bloqués, donc vous ne pouvez pas accepter son invitation.`,
    );
    expect(text).toContain("puis rouvrez ce lien avant le");
    expect(text).toContain("Voir mes contacts");
    expect(shown.html).toContain('href="/contacts"');
    expect(shown.html).not.toContain(`/i/${seeded.token}/accepter`);
    expect(shown.html).not.toContain("btn--primary");

    const before = await tableSnapshot(tables);
    const forged = await acceptInvitation(bob.cookie, seeded.token);
    expect(forged.status).toBe(200);
    expect(
      /Vous avez bloqué cette personne/.test(visible(await forged.text())),
    ).toBe(true);
    expect((await tableSnapshot(tables)) === before).toBe(true);
    expect(await invitationRow(seeded.id)).toMatchObject({
      state: "pending",
      claimed_by: null,
      request_id: null,
    });
  });

  it("records a claim silenced for an invitee the sender blocked, and tells the sender nothing", async () => {
    const dana = await person("sil-a", "Dana Bloqueuse");
    const bob = await person("sil-b", "Bob Bloqué");
    const { aToB } = await insertContactPair(dana.id, bob.id);
    expect((await endContactOnWeb(dana, aToB, "bloquer")).status).toBe(303);
    for (let index = 0; index < INVITATION_OPEN_MAX; index += 1) {
      await insertOpenLink(dana.id);
    }
    const countBefore = await openInvitationsCount(env.DB, dana.id, Date.now());
    expect(countBefore).toBe(INVITATION_OPEN_MAX);

    const seeded = await seedInvitation({
      senderId: dana.id,
      address: bob.email,
    });
    // Before the claim the invitee sees the normal decision page.
    const shown = await page(`/i/${seeded.token}`, bob.cookie);
    expect(shown.response.status).toBe(200);
    expect(h1Of(shown.html)).toBe(
      "Vous avez reçu un message et une invitation",
    );
    expect(shown.html).toContain(`action="/i/${seeded.token}/accepter"`);

    const accepted = await acceptInvitation(bob.cookie, seeded.token);
    expect(accepted.status).toBe(303);
    expect(accepted.headers.get("Location")).toBe(`/premiers-pas/${seeded.id}`);
    const requestId = await requestOf(seeded.id);
    const request = await env.DB.prepare(
      "SELECT state, silenced_at, claimed_at FROM contact_invitation WHERE id = ?1",
    )
      .bind(requestId)
      .first<{
        state: string;
        silenced_at: number | null;
        claimed_at: number;
      }>();
    expect(request?.state).toBe("claimed");
    expect(request?.silenced_at).toBe(request?.claimed_at);
    expect(
      await countRows(
        "notification",
        "kind = 'contact_request' AND ref_id = ?1",
        [requestId],
      ),
    ).toBe(0);

    // The sender sees no request and no open link for it, and the cap count did not move.
    expect(
      await getRequestForInviter(env.DB, requestId, dana.id, Date.now()),
    ).toBe(null);
    const contacts = await fetchPage("/contacts", dana);
    expect(sectionRows(contacts.html, "Demandes à confirmer")).toEqual([]);
    const listed = await listContactsPage(env.DB, dana.id, Date.now());
    expect(listed.requests.rows).toEqual([]);
    expect(listed.pendingLinks.rows.length).toBe(INVITATION_OPEN_MAX);
    expect(listed.pendingLinks.rows.some((row) => row.id === requestId)).toBe(
      false,
    );
    expect(await openInvitationsCount(env.DB, dana.id, Date.now())).toBe(
      countBefore,
    );
    const detail = await page(`/contacts/demandes/${requestId}`, dana.cookie);
    expect(detail.response.status).toBe(404);
    // The invitee, for their part, follows the normal flow and the replay is stable.
    const again = await page(`/i/${seeded.token}`, bob.cookie);
    expect(again.response.status).toBe(303);
  });

  it("treats a removed ex-contact like anyone else: the normal page and a request with its notice", async () => {
    const erin = await person("rem-a", "Erin Retirée");
    const bob = await person("rem-b", "Bob Retiré");
    const { aToB } = await insertContactPair(erin.id, bob.id);
    expect((await endContactOnWeb(erin, aToB, "supprimer")).status).toBe(303);
    const seeded = await seedInvitation({
      senderId: erin.id,
      address: bob.email,
    });
    const shown = await page(`/i/${seeded.token}`, bob.cookie);
    expect(shown.response.status).toBe(200);
    expect(h1Of(shown.html)).toBe(
      "Vous avez reçu un message et une invitation",
    );
    const accepted = await acceptInvitation(bob.cookie, seeded.token);
    expect(accepted.status).toBe(303);
    const requestId = await requestOf(seeded.id);
    expect(
      await countRows(
        "contact_invitation",
        "id = ?1 AND silenced_at IS NULL AND state = 'claimed'",
        [requestId],
      ),
    ).toBe(1);
    expect(
      await countRows(
        "notification",
        "kind = 'contact_request' AND ref_id = ?1 AND user_id = ?2",
        [requestId, erin.id],
      ),
    ).toBe(1);
    const request = await getRequestForInviter(
      env.DB,
      requestId,
      erin.id,
      Date.now(),
    );
    expect(request?.inviteeEmail).toBe(bob.email);
  });
});

describe("invitation-born requests and the phase-3 open links", {
  timeout: 60_000,
}, () => {
  it("never lists an invitation-born request among the open links nor counts it toward the cap", async () => {
    const fay = await person("cap-a", "Fay Plafond");
    const bob = await person("cap-b", "Bob Plafond");
    const gus = await person("cap-c", "Gus Plafond");
    for (let index = 0; index < INVITATION_OPEN_MAX; index += 1) {
      await insertOpenLink(fay.id);
    }
    // An invitation-born request that is not silenced is not a link either: it is a request.
    const plain = await seedInvitation({
      senderId: fay.id,
      address: bob.email,
    });
    expect((await acceptInvitation(bob.cookie, plain.token)).status).toBe(303);
    const plainRequest = await requestOf(plain.id);
    // A silenced one (the sender blocked the invitee) must not become an open link either.
    const { aToB } = await insertContactPair(fay.id, gus.id);
    expect((await endContactOnWeb(fay, aToB, "bloquer")).status).toBe(303);
    const silenced = await seedInvitation({
      senderId: fay.id,
      address: gus.email,
    });
    expect((await acceptInvitation(gus.cookie, silenced.token)).status).toBe(
      303,
    );
    const silencedRequest = await requestOf(silenced.id);

    const listed = await listContactsPage(env.DB, fay.id, Date.now());
    const ids = listed.pendingLinks.rows.map((row) => row.id);
    expect(ids.length).toBe(INVITATION_OPEN_MAX);
    expect(ids.includes(plainRequest)).toBe(false);
    expect(ids.includes(silencedRequest)).toBe(false);
    expect(await openInvitationsCount(env.DB, fay.id, Date.now())).toBe(
      INVITATION_OPEN_MAX,
    );
    // The plain request is shown to the sender among the requests to confirm.
    expect(listed.requests.rows.map((row) => row.id)).toEqual([plainRequest]);
  });
});
