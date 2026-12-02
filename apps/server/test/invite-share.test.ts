// The sender's share page (P42) and the retire confirmation (P43) of an invitation (plan 06-08,
// INV-01, UI-SPEC D59, D62, D67, D74, D76, D77, B4): the link, the two share links and the share text
// of a pending invitation, the honest word of every stored state, read-time expiry, the uniform 404,
// and the retire that erases the held brief. Large HTML strings are compared as booleans, never as a
// diff; the dates, the hint, the link and the code are replaced by markers before two renders are
// compared.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.ts";
import {
  effectiveInvitationState,
  senderFacingState,
} from "../src/core/invite/state.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import { accountWithClaude, type ClaudeAccount } from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  ageAccount,
  allTables,
  hintOf,
  invitationRow,
  inviteByTool,
  seedClaimedInvitation,
  seedInvitation,
} from "./helpers/phase6.ts";
import { decode, freshEmail, h1Of, page, post } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const SITE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const NAME = "Alice Créatrice";
const BYTES_CANARY = "KANARIOCTETSPARTAGE";
const FORBIDDEN_WORDS = /signal|suspen|opposition|bloqu/i;

function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function location(response: Response): string {
  return response.headers.get("Location") ?? "";
}

// Everything that legitimately differs between two invitations of one sender, replaced by a marker:
// the dates, the hint, every id, the link token, the backup code, and the three share outputs that
// carry them (the WhatsApp and mail links, the text area).
function shape(html: string, address: string): string {
  return html
    .replace(/<time datetime="[^"]*">[^<]*<\/time>/g, "<time/>")
    .replaceAll(hintOf(address), "{HINT}")
    .replace(/<textarea[\s\S]*?<\/textarea>/g, "<textarea/>")
    .replace(/href="https:\/\/wa\.me\/[^"]*"/g, 'href="{WA}"')
    .replace(/href="mailto:[^"]*"/g, 'href="{MAIL}"')
    .replace(/\/i\/[0-9a-f]{40}/g, "/i/{TOKEN}")
    .replace(
      /[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}/g,
      "{CODE}",
    )
    .replace(/[0-9a-f]{32}/g, "{ID}")
    .replace(/msg_[A-Za-z0-9_-]{22}/g, "{MSG}");
}

// A pending invitation with sealed bytes in it, written straight to D1.
async function sealed(
  sender: Person,
  address = freshEmail("share-seal"),
  extra: { expiresAt?: number; state?: string } = {},
) {
  const seeded = await seedInvitation({
    senderId: sender.id,
    address,
    ...extra,
  });
  await env.DB.prepare(
    `UPDATE brief_invitation
        SET ciphertext = ?2, wrap = ?3, wrap_ref = 'kms:test'
      WHERE id = ?1`,
  )
    .bind(
      seeded.id,
      new TextEncoder().encode(`${BYTES_CANARY}${seeded.id}`),
      new Uint8Array([1, 2, 3]),
    )
    .run();
  return seeded;
}

function ruleOf(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the sender-facing state (read-time expiry and mapping)", () => {
  const now = 1_000_000;
  it("treats a pending or claimed row past its time as expired, whatever is stored", () => {
    for (const state of ["pending", "claimed"]) {
      expect(
        effectiveInvitationState({ state, expires_at: now + 1 }, now),
      ).toBe(state);
      expect(effectiveInvitationState({ state, expires_at: now }, now)).toBe(
        "expired",
      );
      expect(
        effectiveInvitationState({ state, expires_at: now - 5 }, now),
      ).toBe("expired");
    }
    expect(
      effectiveInvitationState(
        { state: "confirmed", expires_at: now - 5 },
        now,
      ),
    ).toBe("confirmed");
  });

  it("shows an inert row and a silenced claim as pending and a report as a refusal", () => {
    const later = now + 100;
    expect(
      senderFacingState({ state: "pending", expires_at: later, inert: 1 }, now),
    ).toBe("pending");
    expect(
      senderFacingState(
        { state: "claimed", expires_at: later, silenced: true },
        now,
      ),
    ).toBe("pending");
    expect(
      senderFacingState({ state: "claimed", expires_at: later }, now),
    ).toBe("claimed");
    expect(
      senderFacingState({ state: "reported", expires_at: later }, now),
    ).toBe("declined");
    expect(
      senderFacingState(
        { state: "claimed", expires_at: now, silenced: true },
        now,
      ),
    ).toBe("expired");
  });
});

describe("P42 pending: link, share links, share text", {
  timeout: 90_000,
}, () => {
  let alice: ClaudeAccount;
  let tables: string[];

  beforeAll(async () => {
    alice = await accountWithClaude("share-a", NAME);
    await ageAccount(alice.id);
    tables = await allTables();
  });

  it("shows the link the tool returned, the two share links with the exact text, the code and the way to retire", async () => {
    const address = freshEmail("share-tool");
    const created = await inviteByTool(alice, address);
    const before = await tableSnapshot(tables);
    const { response, html } = await page(
      `/partager/${created.invitationId}`,
      alice.cookie,
    );
    const text = visible(html);
    const link = `${SITE}/i/${created.token}`;
    const hint = hintOf(address);
    const expected = `${NAME} vous a envoyé un message avec ${PRODUCT}. Pour le lire, ouvrez ce lien et indiquez votre adresse ${hint} : ${link}`;
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Transmettre votre invitation");
    expect(html).toContain(
      `<title>Transmettre une invitation — ${PRODUCT}</title>`,
    );
    expect(text).toContain(`${PRODUCT} n'écrit pas à la personne invitée`);
    expect(text).toContain("Adresse invitée");
    expect(text).toContain(hint);
    expect(text).toContain(
      "Seuls la première lettre et le domaine sont conservés.",
    );
    expect(text).toMatch(/Brief de \d+ caractères, envoyé le /);
    expect(text).toContain("Lien valable jusqu'au");
    expect(text).toContain("En attente");
    // The same link as the tool's, in a selectable block.
    expect(html).toContain(
      `<code class="cmd" tabindex="0" id="lien-invitation">${link}</code>`,
    );
    // The backup code, formatted, with the page that takes it.
    expect(html).toContain(`>${created.code}</code>`);
    expect(text).toContain(
      `La personne peut saisir ce code sur ${SITE}/invitation.`,
    );
    // WhatsApp: a new tab, no opener, and the decoded text is the template.
    const wa =
      /<a class="btn btn--secondary" href="(https:\/\/wa\.me\/\?text=[^"]*)" target="_blank" rel="noopener noreferrer">/.exec(
        html,
      );
    expect(wa).not.toBeNull();
    const waUrl = new URL(decode(wa?.[1] ?? ""));
    expect(waUrl.searchParams.get("text")).toBe(expected);
    expect(text).toContain("Envoyer par WhatsApp");
    // E-mail: no recipient, the subject and the body are the template.
    const mail = /href="(mailto:[^"]*)"/.exec(html);
    expect(mail?.[1]?.startsWith("mailto:?subject=")).toBe(true);
    const mailUrl = new URL(
      decode(mail?.[1] ?? "").replace("mailto:", "mailto://x/"),
    );
    expect(mailUrl.searchParams.get("subject")).toBe(
      `Un message vous attend sur ${PRODUCT}`,
    );
    expect(mailUrl.searchParams.get("body")).toBe(expected);
    expect(text).toContain("Envoyer par e-mail");
    // The copy field: five rows, vertical resize, the exact text.
    const area = /<textarea[^>]*rows="5"[^>]*>([\s\S]*?)<\/textarea>/.exec(
      html,
    );
    expect(area).not.toBeNull();
    expect(decode(area?.[1] ?? "")).toBe(expected);
    expect(text).toContain("Texte à coller dans une autre application");
    // What happens next names the sender's own confirmation.
    expect(text).toContain("Ce qui se passe ensuite");
    expect(text).toContain("vous confirmez le contact depuis « Contacts »");
    expect(text).toContain(
      "Le brief ne lui est remis qu'après votre confirmation.",
    );
    expect(text).toContain("Sans réponse avant le");
    // Retire is a secondary entry action; the page has no accent fill and no red fill.
    expect(
      html.includes(
        `<a class="btn btn--secondary" href="/partager/${created.invitationId}/retirer">`,
      ),
    ).toBe(true);
    expect(html.includes("btn--primary")).toBe(false);
    expect(html.includes("btn--danger")).toBe(false);
    expect(text).toContain(`Retirer l'invitation envoyée à ${hint}`);
    expect(text).toContain("Revenir aux contacts");
    // The full invited address is never on the page (D59).
    expect(html.includes(address)).toBe(false);
    expect(html.includes(created.messageId)).toBe(false);
    expect(FORBIDDEN_WORDS.test(text)).toBe(false);
    // Showing it again changes nothing and shows the same link.
    for (let index = 0; index < 5; index += 1) {
      const again = await page(
        `/partager/${created.invitationId}`,
        alice.cookie,
      );
      expect(again.html.includes(link)).toBe(true);
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("shows the flash of a creation and of an invitation that already existed, and none for another value", async () => {
    const created = await inviteByTool(alice, freshEmail("share-flash"));
    const path = `/partager/${created.invitationId}`;
    const ok = await page(`${path}?msg=cree`, alice.cookie);
    expect(visible(ok.html)).toContain(
      "Invitation créée. Transmettez le lien ci-dessous à la personne invitée.",
    );
    expect(ok.html.includes("alert--success")).toBe(true);
    const existing = await page(`${path}?msg=deja-en-attente`, alice.cookie);
    expect(visible(existing.html)).toContain(
      "Une invitation était déjà en attente pour cette adresse : aucune nouvelle invitation n'a été créée et le nouveau brief n'est pas parti. Voici l'invitation existante.",
    );
    expect(existing.html.includes("alert--info")).toBe(true);
    const other = await page(`${path}?msg=<script>`, alice.cookie);
    expect(other.html.includes("alert--")).toBe(false);
    expect(other.html.includes("<script>")).toBe(false);
  });

  it("says the invitations are not yet open while the flag is off, and still shows the invitation", async () => {
    const seeded = await seedInvitation({ senderId: alice.id });
    const closed = { ...env, INVITATIONS_ENABLED: "false" };
    const response = await app.request(
      `${BASE}/partager/${seeded.id}`,
      { headers: { Cookie: alice.cookie, Accept: "text/html" } },
      closed,
    );
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(visible(html)).toContain(
      "Les invitations ne sont pas encore ouvertes.",
    );
    expect(visible(html)).toContain(
      "Le lien ne s'ouvre pas pour le moment. Il pourra fonctionner avant sa date d'expiration si elles ouvrent.",
    );
    expect(html.includes("alert--warn")).toBe(true);
    const open = await page(`/partager/${seeded.id}`, alice.cookie);
    expect(open.html.includes("alert--warn")).toBe(false);
  });

  it("uses the nameless variant of the share text when the sender's name is not a plain human name", async () => {
    const digits = await person("share-nameless", "12345");
    const seeded = await seedInvitation({ senderId: digits.id });
    const { response, html } = await page(
      `/partager/${seeded.id}`,
      digits.cookie,
    );
    expect(response.status).toBe(200);
    const area = /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html);
    const text = decode(area?.[1] ?? "");
    expect(
      text.startsWith(
        `Vous avez reçu un message avec ${PRODUCT}. Pour le lire, ouvrez ce lien et indiquez votre adresse`,
      ),
    ).toBe(true);
    expect(text.includes("12345")).toBe(false);
    const wa = /href="(https:\/\/wa\.me\/\?text=[^"]*)"/.exec(html);
    expect(
      new URL(decode(wa?.[1] ?? "")).searchParams
        .get("text")
        ?.startsWith("Vous avez reçu un message avec"),
    ).toBe(true);
  });

  it("never writes the brief's title or text into the share text", async () => {
    const created = await inviteByTool(
      alice,
      freshEmail("share-canary"),
      "KANARIBRIEFPARTAGE",
    );
    const { html } = await page(
      `/partager/${created.invitationId}`,
      alice.cookie,
    );
    expect(html.includes("KANARIBRIEFPARTAGE")).toBe(false);
  });

  it("keeps the layout rules that stop a long link from scrolling a 320 px page", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    const css = await response.text();
    const cmd = ruleOf(css, ".cmd");
    expect(cmd).toContain("overflow-wrap: anywhere");
    expect(cmd).toContain("white-space: pre-wrap");
    expect(ruleOf(css, ".copyfield")).toContain("resize: vertical");
  });
});

describe("P42 in every stored state", { timeout: 90_000 }, () => {
  let alice: Person;
  let invitee: Person;

  beforeAll(async () => {
    alice = await person("share-s", NAME);
    invitee = await person("share-i", "Personne Invitée");
  });

  async function render(id: string, cookie = alice.cookie) {
    const result = await page(`/partager/${id}`, cookie);
    return { ...result, flat: visible(result.html) };
  }

  it("gives each stored state its word, and the retire and link only to a pending one", async () => {
    const decided = {
      confirmed: "Invitation acceptée",
      declined: "Invitation refusée",
      reported: "Invitation refusée",
      sender_declined: "Demande non confirmée",
      revoked: "Invitation retirée",
      expired: "Invitation expirée",
    } as const;
    const words = {
      confirmed: "Acceptée",
      declined: "Refusée",
      reported: "Refusée",
      sender_declined: "Non confirmée",
      revoked: "Retirée",
      expired: "Expirée",
    } as const;
    const renders = new Map<
      string,
      { html: string; flat: string; address: string }
    >();
    for (const state of Object.keys(decided) as (keyof typeof decided)[]) {
      const address = freshEmail(`share-${state}`);
      const seeded = await seedInvitation({
        senderId: alice.id,
        address,
        state,
        claimedBy: state === "confirmed" ? invitee.id : null,
      });
      if (state === "confirmed") {
        await env.DB.prepare(
          `UPDATE brief_invitation
              SET invitee_hint = NULL, invitee_hmac = NULL, claimed_at = created_at,
                  resolved_at = created_at WHERE id = ?1`,
        )
          .bind(seeded.id)
          .run();
      }
      const view = await render(seeded.id);
      expect(view.response.status).toBe(200);
      expect(h1Of(view.html)).toBe(decided[state]);
      expect(view.flat).toContain(words[state]);
      // Nothing of the live invitation survives a decision.
      expect(/\/i\/[0-9a-f]{40}/.test(view.html)).toBe(false);
      expect(
        /[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}/.test(
          view.html,
        ),
      ).toBe(false);
      expect(view.html.includes("wa.me")).toBe(false);
      expect(view.html.includes("mailto:")).toBe(false);
      expect(view.html.includes("/retirer")).toBe(false);
      expect(view.html.includes("btn--primary")).toBe(false);
      expect(view.html.includes("btn--danger")).toBe(false);
      expect(view.html.includes("<textarea")).toBe(false);
      expect(view.flat).toContain("Revenir aux contacts");
      expect(FORBIDDEN_WORDS.test(view.flat)).toBe(false);
      renders.set(state, { html: view.html, flat: view.flat, address });
      if (state === "confirmed") {
        expect(view.flat).toContain(
          "Vous avez confirmé ce contact : le brief lui a été remis.",
        );
        expect(view.flat).toContain(invitee.email);
        expect(
          view.html.includes(
            `href="/envois/${(await invitationRow(seeded.id))?.message_id}"`,
          ),
        ).toBe(true);
        expect(view.flat).toContain("Voir l'envoi");
      }
    }
    // « Vous avez retiré » only when the sender retired, « Vous n'avez pas confirmé » only when the
    // sender refused the request.
    for (const [state, view] of renders) {
      expect(view.flat.includes("Vous avez retiré"), state).toBe(
        state === "revoked",
      );
      expect(view.flat.includes("Vous n'avez pas confirmé"), state).toBe(
        state === "sender_declined",
      );
    }
    const declined = renders.get("declined");
    const reported = renders.get("reported");
    expect(
      shape(declined?.html ?? "", declined?.address ?? "") ===
        shape(reported?.html ?? "", reported?.address ?? ""),
    ).toBe(true);
  });

  it("renders an inert invitation and a silenced claim exactly like a pending one", async () => {
    const pendingAddress = freshEmail("share-pend");
    const pending = await seedInvitation({
      senderId: alice.id,
      address: pendingAddress,
    });
    const inertAddress = freshEmail("share-inert");
    const inert = await seedInvitation({
      senderId: alice.id,
      address: inertAddress,
      inert: 1,
    });
    const silencedAddress = freshEmail("share-sil");
    const silenced = await seedClaimedInvitation({
      senderId: alice.id,
      address: silencedAddress,
      inviteeId: invitee.id,
      silenced: true,
    });
    const base = shape((await render(pending.id)).html, pendingAddress);
    expect(h1Of((await render(pending.id)).html)).toBe(
      "Transmettre votre invitation",
    );
    for (const [seeded, address] of [
      [inert, inertAddress],
      [silenced, silencedAddress],
    ] as const) {
      const view = await render(seeded.id);
      expect(h1Of(view.html)).toBe("Transmettre votre invitation");
      expect(shape(view.html, address) === base).toBe(true);
      // Nothing of the claim shows: not the claimer's address, not their name.
      expect(view.html.includes(invitee.email)).toBe(false);
      expect(view.flat.includes("Personne Invitée")).toBe(false);
      expect(view.html.includes("/contacts/demandes/")).toBe(false);
    }
  });

  it("shows a claimed invitation with the invitee's verified address and the way to examine the request", async () => {
    const address = freshEmail("share-claimed");
    const claimed = await seedClaimedInvitation({
      senderId: alice.id,
      address,
      inviteeId: invitee.id,
    });
    const view = await render(claimed.id);
    expect(h1Of(view.html)).toBe("Cette personne a accepté votre invitation");
    expect(view.flat).toContain(
      "Le brief lui sera remis quand vous aurez confirmé le contact. Sans confirmation avant le",
    );
    expect(view.flat).toContain(invitee.email);
    expect(view.flat).toContain("A accepté le");
    expect(view.flat).toContain("Valable jusqu'au");
    expect(
      view.html.includes(
        `<a class="btn btn--secondary" href="/contacts/demandes/${claimed.requestId}">`,
      ),
    ).toBe(true);
    expect(view.flat).toContain("Examiner la demande");
    expect(/\/i\/[0-9a-f]{40}/.test(view.html)).toBe(false);
    expect(view.html.includes("wa.me")).toBe(false);
    expect(view.html.includes("btn--primary")).toBe(false);
    expect(view.html.includes(address)).toBe(false);
    expect(FORBIDDEN_WORDS.test(view.flat)).toBe(false);
  });

  it("renders the expired variant at the second the invitation runs out, before any maintenance run", async () => {
    const pending = await sealed(alice, freshEmail("share-clock"), {
      expiresAt: Date.now() + 120_000,
    });
    const claimed = await seedClaimedInvitation({
      senderId: alice.id,
      inviteeId: invitee.id,
      expiresAt: Date.now() + 120_000,
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 240_000);
    for (const seeded of [pending, claimed]) {
      const view = await render(seeded.id);
      expect(h1Of(view.html)).toBe("Invitation expirée");
      expect(view.flat).toContain("Aucun contact n'a été confirmé avant le");
      expect(view.flat).toContain("Expirée");
      expect(/\/i\/[0-9a-f]{40}/.test(view.html)).toBe(false);
      expect(view.html.includes("wa.me")).toBe(false);
      expect(view.html.includes("/retirer")).toBe(false);
      expect(view.html.includes("/contacts/demandes/")).toBe(false);
    }
    vi.useRealTimers();
    // The stored rows are untouched: the page does not write.
    expect((await invitationRow(pending.id))?.state).toBe("pending");
    expect((await invitationRow(claimed.id))?.state).toBe("claimed");
  });
});

describe("P42 and P43 access", { timeout: 60_000 }, () => {
  let alice: Person;
  let carole: Person;
  let tables: string[];

  beforeAll(async () => {
    alice = await person("share-acc-a", NAME);
    carole = await person("share-acc-c", "Carole Autre");
    tables = await allTables();
  });

  it("answers one 404 for another account's id, an unknown id and a malformed id", async () => {
    const seeded = await seedInvitation({ senderId: alice.id });
    const before = await tableSnapshot(tables);
    const bodies: string[] = [];
    for (const id of [
      seeded.id,
      "a".repeat(32),
      "pas-un-id",
      "A".repeat(32),
      `${seeded.id}0`,
    ]) {
      for (const suffix of ["", "/retirer"]) {
        const { response, html } = await page(
          `/partager/${id}${suffix}`,
          carole.cookie,
        );
        expect(response.status).toBe(404);
        expect(h1Of(html)).toBe("Cette invitation est introuvable");
        expect(visible(html)).toContain(
          `Elle n'existe pas, ou elle n'a pas été créée depuis le compte ${carole.email}.`,
        );
        expect(visible(html)).toContain("Revenir aux contacts");
        expect(html.includes(seeded.id)).toBe(false);
        bodies.push(html.replaceAll(carole.email, "{EMAIL}"));
      }
    }
    expect(bodies.every((body) => body === bodies[0])).toBe(true);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("answers 404 to another account's retire POST and changes nothing", async () => {
    const seeded = await sealed(alice);
    const response = await post(
      `/partager/${seeded.id}/retirer`,
      {},
      { cookie: carole.cookie },
    );
    expect(response.status).toBe(404);
    expect((await invitationRow(seeded.id))?.state).toBe("pending");
    expect((await invitationRow(seeded.id))?.ciphertext).not.toBeNull();
  });

  it("sends a visitor without a session to the sign-in page with the allow-listed path", async () => {
    const seeded = await seedInvitation({ senderId: alice.id });
    const target = `/connexion?next=${encodeURIComponent(`/partager/${seeded.id}`)}`;
    for (const path of [
      `/partager/${seeded.id}`,
      `/partager/${seeded.id}/retirer`,
    ]) {
      const { response } = await page(path);
      expect(response.status).toBe(302);
      expect(location(response)).toBe(target);
    }
    const posted = await post(`/partager/${seeded.id}/retirer`, {});
    expect(posted.status).toBe(302);
    expect(location(posted)).toBe(target);
  });
});

describe("P43 retire", { timeout: 90_000 }, () => {
  let alice: Person;
  let invitee: Person;
  let tables: string[];

  beforeAll(async () => {
    alice = await person("share-ret-a", NAME);
    invitee = await person("share-ret-i", "Personne Invitée");
    tables = await allTables();
  });

  it("asks first with the safe choice before the red one, and ten GETs change nothing", async () => {
    const seeded = await sealed(alice);
    const before = await tableSnapshot(tables);
    let last = await page(`/partager/${seeded.id}/retirer`, alice.cookie);
    for (let index = 0; index < 9; index += 1) {
      last = await page(`/partager/${seeded.id}/retirer`, alice.cookie);
    }
    const { response, html } = last;
    const text = visible(html);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Retirer cette invitation ?");
    expect(html).toContain(
      `<title>Retirer une invitation — ${PRODUCT}</title>`,
    );
    expect(text).toContain(
      `Le lien ne fonctionnera plus, même si vous l'avez déjà transmis. Le texte du brief qu'elle contient est effacé de ${PRODUCT} et ne pourra pas être lu. Pour inviter cette personne de nouveau, demandez un nouvel envoi à votre Claude.`,
    );
    expect(text).toContain("Adresse invitée");
    expect(text).toContain("Envoyée le");
    expect(text).toContain("Lien valable jusqu'au");
    const keep = html.indexOf(`href="/partager/${seeded.id}"`);
    const form = html.indexOf(
      `<form method="post" action="/partager/${seeded.id}/retirer">`,
    );
    expect(keep).toBeGreaterThan(-1);
    expect(form).toBeGreaterThan(keep);
    expect(text).toContain("Garder l'invitation");
    expect(
      decode(html).includes(
        '<button class="btn btn--danger" type="submit">Retirer l\'invitation</button>',
      ),
    ).toBe(true);
    expect(html.includes("btn--primary")).toBe(false);
    expect(html.includes("btn--danger-outline")).toBe(false);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("refuses a POST without the same origin and changes nothing", async () => {
    const seeded = await sealed(alice);
    const response = await post(
      `/partager/${seeded.id}/retirer`,
      {},
      { cookie: alice.cookie, withOrigin: false },
    );
    expect(response.status).toBe(403);
    const foreign = await post(
      `/partager/${seeded.id}/retirer`,
      {},
      { cookie: alice.cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    expect((await invitationRow(seeded.id))?.state).toBe("pending");
  });

  it("retires a pending invitation, erases the brief in the same batch and kills the link", async () => {
    const seeded = await sealed(alice);
    const landing = await page(`/i/${seeded.token}`);
    expect(landing.response.status).toBe(200);
    const before = Date.now();
    const response = await post(
      `/partager/${seeded.id}/retirer`,
      {},
      { cookie: alice.cookie },
    );
    expect(response.status).toBe(303);
    expect(location(response)).toBe("/contacts?msg=invitation-retiree");
    const row = await invitationRow(seeded.id);
    expect(row?.state).toBe("revoked");
    expect(row?.resolved_at).toBeGreaterThanOrEqual(before);
    expect(row?.erased_at).toBe(row?.resolved_at);
    expect(row?.ciphertext).toBeNull();
    expect(row?.wrap).toBeNull();
    expect(row?.wrap_ref).toBeNull();
    // The link now shows the neutral page.
    const dead = await page(`/i/${seeded.token}`);
    expect(dead.response.status).toBe(404);
    expect(h1Of(dead.html)).toBe("Cette invitation a pris fin");
    // The share page says so, with the one sentence that only this variant carries.
    const share = await page(`/partager/${seeded.id}`, alice.cookie);
    expect(h1Of(share.html)).toBe("Invitation retirée");
    expect(visible(share.html)).toContain(
      "Vous avez retiré cette invitation le",
    );
    // A second POST changes nothing more and lands on the share page.
    const again = await post(
      `/partager/${seeded.id}/retirer`,
      {},
      { cookie: alice.cookie },
    );
    expect(again.status).toBe(303);
    expect(location(again)).toBe(`/partager/${seeded.id}`);
    expect((await invitationRow(seeded.id))?.resolved_at).toBe(
      row?.resolved_at,
    );
    // And the confirmation page of a retired invitation goes back to it.
    const gone = await page(`/partager/${seeded.id}/retirer`, alice.cookie);
    expect(gone.response.status).toBe(303);
    expect(location(gone.response)).toBe(`/partager/${seeded.id}`);
  });

  it("does not retire a claim the sender can see; it is ended from the request page", async () => {
    const claimed = await seedClaimedInvitation({
      senderId: alice.id,
      inviteeId: invitee.id,
    });
    const get = await page(`/partager/${claimed.id}/retirer`, alice.cookie);
    expect(get.response.status).toBe(303);
    expect(location(get.response)).toBe(`/partager/${claimed.id}`);
    const response = await post(
      `/partager/${claimed.id}/retirer`,
      {},
      { cookie: alice.cookie },
    );
    expect(response.status).toBe(303);
    expect(location(response)).toBe(`/partager/${claimed.id}`);
    expect((await invitationRow(claimed.id))?.state).toBe("claimed");
  });

  it("lets the sender retire a silenced claim exactly like a pending one, so the button never reveals the claim", async () => {
    const silenced = await seedClaimedInvitation({
      senderId: alice.id,
      inviteeId: invitee.id,
      silenced: true,
    });
    const get = await page(`/partager/${silenced.id}/retirer`, alice.cookie);
    expect(get.response.status).toBe(200);
    const response = await post(
      `/partager/${silenced.id}/retirer`,
      {},
      { cookie: alice.cookie },
    );
    expect(response.status).toBe(303);
    expect(location(response)).toBe("/contacts?msg=invitation-retiree");
    const row = await invitationRow(silenced.id);
    expect(row?.state).toBe("revoked");
    expect(row?.ciphertext).toBeNull();
    const request = await env.DB.prepare(
      "SELECT state FROM contact_invitation WHERE id = ?1",
    )
      .bind(silenced.requestId)
      .first<{ state: string }>();
    expect(request?.state).toBe("revoked");
  });

  it("goes back to the share page for a decided or expired invitation and writes nothing", async () => {
    const declined = await seedInvitation({
      senderId: alice.id,
      state: "declined",
    });
    const late = await sealed(alice, freshEmail("share-late"), {
      expiresAt: Date.now() + 120_000,
    });
    const before = await tableSnapshot(tables);
    const get = await page(`/partager/${declined.id}/retirer`, alice.cookie);
    expect(get.response.status).toBe(303);
    expect(location(get.response)).toBe(`/partager/${declined.id}`);
    const post1 = await post(
      `/partager/${declined.id}/retirer`,
      {},
      { cookie: alice.cookie },
    );
    expect(post1.status).toBe(303);
    expect(location(post1)).toBe(`/partager/${declined.id}`);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 240_000);
    const getLate = await page(`/partager/${late.id}/retirer`, alice.cookie);
    expect(getLate.response.status).toBe(303);
    expect(location(getLate.response)).toBe(`/partager/${late.id}`);
    const postLate = await post(
      `/partager/${late.id}/retirer`,
      {},
      { cookie: alice.cookie },
    );
    expect(postLate.status).toBe(303);
    expect(location(postLate)).toBe(`/partager/${late.id}`);
    vi.useRealTimers();
    expect((await tableSnapshot(tables)) === before).toBe(true);
    expect((await invitationRow(late.id))?.ciphertext).not.toBeNull();
  });
});
