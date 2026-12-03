// Refuse (P37), report (P38) and outcome (P40) of an invitation, and the ChoiceField component
// (plan 06-06, UI-SPEC D22, D61, D62, D74): anyone holding the link can close one invitation
// without an account, the brief is erased in the same batch, the global opt-out exists only after
// the mailbox is proven, and every repeated POST answers the same redirect and writes nothing.
// Large HTML strings are compared as booleans, never as a diff.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { addressHmac, inviteKeys } from "../src/core/invite/crypto.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import { countRows } from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  allTables,
  invitationRow,
  scanAllTables,
  seedInvitation,
} from "./helpers/phase6.ts";
import { decode, freshEmail, h1Of, page, post } from "./helpers/signin.ts";

const NEUTRAL_H1 = "Cette invitation a pris fin";
const NAME_CANARY = "KANARINOMDECLINE";
const BYTES_CANARY = "KANARIOCTETS";
const GENERIC_TITLE = `Un message vous attend — ${env.PRODUCT_NAME}`;

function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

// An invitation of `sender` with sealed bytes in it, written straight to D1 (the caps of the real
// tool are out of the way); the bytes prove the erasure.
async function sealed(
  sender: Person,
  address: string,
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

async function suppressionCount(address: string): Promise<number> {
  const keys = await inviteKeys(env.INVITATION_SECRET);
  return countRows("invitation_suppression", "invitee_hmac = ?1", [
    await addressHmac(keys.piiKey, address),
  ]);
}

function ruleOf(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

function location(response: Response): string {
  return response.headers.get("Location") ?? "";
}

afterEach(() => {
  vi.useRealTimers();
});

describe("refuse before proof (P37)", { timeout: 60_000 }, () => {
  let alice: Person;
  let tables: string[];

  beforeAll(async () => {
    alice = await person("dec-a", NAME_CANARY);
    tables = await allTables();
  });

  it("shows the facts, the consequences, the opt-out paragraph with no checkbox, and the way back before the refusal", async () => {
    const seeded = await sealed(alice, freshEmail("dec-pre"));
    const { response, html } = await page(`/i/${seeded.token}/refuser`);
    const text = visible(html);
    expect(response.status).toBe(200);
    expect(html).toContain(`<title>${GENERIC_TITLE}</title>`);
    expect(h1Of(html)).toBe("Refuser cette invitation ?");
    expect(text).toContain("Nom choisi par l'expéditeur, non vérifié");
    expect(text).toContain("Un brief, en texte");
    expect(text).toContain("Lien valable jusqu'au");
    expect(text).toContain("Ce qui se passe si vous refusez");
    expect(text).toContain(
      "Le lien ne fonctionne plus et le message ne sera jamais affiché.",
    );
    expect(text).toContain(
      "La personne qui vous l'a envoyé voit que l'invitation a été refusée.",
    );
    expect(text).toContain("Aucun compte n'est créé.");
    expect(text).not.toContain("ne ferme pas votre compte");
    expect(text).toContain(
      `Ce refus ferme seulement cette invitation. Pour ne plus recevoir aucune invitation de ${env.PRODUCT_NAME}, prouvez d'abord que l'adresse est la vôtre en recevant un code (cela crée un compte ${env.PRODUCT_NAME}), ou écrivez à ${env.LEGAL_CONTACT_RGPD}.`,
    );
    expect(html.includes('type="checkbox"')).toBe(false);
    expect(html.includes("ne_plus_recevoir")).toBe(false);
    // The sender's address never shows before proof; the chosen name sits in the untrusted box.
    expect(html.includes(alice.email)).toBe(false);
    const withoutBox = html.replace(
      /<span class="untrusted untrusted--inline"[\s\S]*?<\/span>/g,
      "",
    );
    expect(html.includes(NAME_CANARY)).toBe(true);
    expect(withoutBox.includes(NAME_CANARY)).toBe(false);
    // Safe first, then the primary; never red.
    const back = html.indexOf(`href="/i/${seeded.token}"`);
    const submit = html.indexOf(">Refuser l&#39;invitation</button>");
    expect(back).toBeGreaterThan(-1);
    expect(submit).toBeGreaterThan(back);
    expect(html).toContain(`action="/i/${seeded.token}/refuser"`);
    expect(html.match(/btn--primary/g)?.length).toBe(1);
    expect(html).not.toContain("btn--danger");
    expect(text).toContain("Revenir à l'invitation");
    // The /i/ headers.
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-transform",
    );
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
  });

  it("refuses without an account, erases the held brief at once and writes no suppression for a forged field", async () => {
    const address = freshEmail("dec-forge");
    const seeded = await sealed(alice, address);
    const refused = await post(`/i/${seeded.token}/refuser`, {
      ne_plus_recevoir: "1",
    });
    expect(refused.status).toBe(303);
    expect(location(refused)).toBe("/invitation-fermee?motif=refusee");
    const row = await invitationRow(seeded.id);
    expect(row?.state).toBe("declined");
    expect(row?.resolved_at).not.toBeNull();
    expect(row?.erased_at).not.toBeNull();
    expect(row?.ciphertext).toBeNull();
    expect(row?.wrap).toBeNull();
    expect(row?.wrap_ref).toBeNull();
    expect(await suppressionCount(address)).toBe(0);
    expect(await scanAllTables([`${BYTES_CANARY}${seeded.id}`])).toEqual([]);
    // No account was created for the invited address.
    expect(await countRows('"user"', '"email" = ?1', [address])).toBe(0);
    // The link is dead for everyone.
    const again = await page(`/i/${seeded.token}/refuser`);
    expect(again.response.status).toBe(404);
    expect(h1Of(again.html)).toBe(NEUTRAL_H1);
  });

  it("answers the same redirect for a repeated POST and writes nothing more", async () => {
    const seeded = await sealed(alice, freshEmail("dec-twice"));
    const first = await post(`/i/${seeded.token}/refuser`, {});
    const before = await tableSnapshot(tables);
    const second = await post(`/i/${seeded.token}/refuser`, {});
    expect(first.status).toBe(303);
    expect(second.status).toBe(303);
    expect(location(second)).toBe(location(first));
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("refuses a POST without a same-origin header and writes nothing", async () => {
    const seeded = await sealed(alice, freshEmail("dec-origin"));
    const before = await tableSnapshot(tables);
    const refused = await post(
      `/i/${seeded.token}/refuser`,
      {},
      { withOrigin: false },
    );
    expect(refused.status).toBe(403);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });
});

describe("refuse after proof (P37, D61)", { timeout: 60_000 }, () => {
  let alice: Person;
  let tables: string[];

  beforeAll(async () => {
    alice = await person("dec-pa", "Alice Preuve");
    tables = await allTables();
  });

  it("offers the global opt-out as an unchecked choice row naming the visitor's address, and says the account stays open", async () => {
    const bob = await person("dec-pb", "Bob Preuve");
    const seeded = await sealed(alice, bob.email);
    const { response, html } = await page(
      `/i/${seeded.token}/refuser`,
      bob.cookie,
    );
    const text = visible(html);
    expect(response.status).toBe(200);
    expect(html).toContain('<label class="choice"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('name="ne_plus_recevoir"');
    expect(html).toContain('value="1"');
    expect(/<input[^>]*type="checkbox"[^>]*checked/.test(html)).toBe(false);
    expect(text).toContain(
      `Ne plus recevoir d'invitation de ${env.PRODUCT_NAME} à ${bob.email}`,
    );
    expect(text).toContain(
      `Cela vaut pour toutes les personnes qui utilisent ${env.PRODUCT_NAME}.`,
    );
    expect(text).toContain(
      `Refuser ne ferme pas votre compte ${env.PRODUCT_NAME}.`,
    );
    expect(text).not.toContain("Aucun compte n'est créé.");
    expect(text).not.toContain("Ce refus ferme seulement cette invitation.");
    // The proven visitor sees the sender's verified address among the facts.
    expect(html.includes(alice.email)).toBe(true);
  });

  it("writes exactly one suppression row when the box is ticked, and nothing more on a repeat", async () => {
    const bob = await person("dec-pb", "Bob Preuve");
    const seeded = await sealed(alice, bob.email);
    const refused = await post(
      `/i/${seeded.token}/refuser`,
      { ne_plus_recevoir: "1" },
      { cookie: bob.cookie },
    );
    expect(refused.status).toBe(303);
    expect(location(refused)).toBe(
      "/invitation-fermee?motif=refusee-sans-suite",
    );
    expect(await suppressionCount(bob.email)).toBe(1);
    const row = await invitationRow(seeded.id);
    expect(row?.state).toBe("declined");
    expect(row?.ciphertext).toBeNull();
    const before = await tableSnapshot(tables);
    const again = await post(
      `/i/${seeded.token}/refuser`,
      { ne_plus_recevoir: "1" },
      { cookie: bob.cookie },
    );
    expect(again.status).toBe(303);
    expect(location(again)).toBe(location(refused));
    expect(await suppressionCount(bob.email)).toBe(1);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("writes no suppression when the box is not ticked", async () => {
    const bob = await person("dec-pb", "Bob Preuve");
    const seeded = await sealed(alice, bob.email);
    const refused = await post(
      `/i/${seeded.token}/refuser`,
      {},
      { cookie: bob.cookie },
    );
    expect(location(refused)).toBe("/invitation-fermee?motif=refusee");
    expect(await suppressionCount(bob.email)).toBe(0);
  });

  it("ignores a ticked box sent with the session of another person", async () => {
    const bob = await person("dec-pb", "Bob Preuve");
    const carol = await person("dec-pc", "Carol Autre");
    const address = bob.email;
    const seeded = await sealed(alice, address);
    const refused = await post(
      `/i/${seeded.token}/refuser`,
      { ne_plus_recevoir: "1" },
      { cookie: carol.cookie },
    );
    expect(location(refused)).toBe("/invitation-fermee?motif=refusee");
    expect(await suppressionCount(address)).toBe(0);
    // The page shown to Carol holds no checkbox and no address of the invitation.
    const other = await sealed(alice, bob.email);
    const shown = await page(`/i/${other.token}/refuser`, carol.cookie);
    expect(shown.html.includes('type="checkbox"')).toBe(false);
    expect(shown.html.includes(alice.email)).toBe(false);
    expect(visible(shown.html)).toContain(
      `Refuser ne ferme pas votre compte ${env.PRODUCT_NAME}.`,
    );
  });
});

describe("report (P38)", { timeout: 60_000 }, () => {
  let alice: Person;
  let tables: string[];

  beforeAll(async () => {
    alice = await person("rep-a", "Alice Signalée");
    tables = await allTables();
  });

  it("asks for one of four reasons with none chosen, notes what the sender sees, and puts the way back first", async () => {
    const seeded = await sealed(alice, freshEmail("rep-get"));
    const { response, html } = await page(`/i/${seeded.token}/signaler`);
    const text = visible(html);
    expect(response.status).toBe(200);
    expect(html).toContain(`<title>${GENERIC_TITLE}</title>`);
    expect(h1Of(html)).toBe("Signaler cette invitation");
    expect(text).toContain(
      "Votre signalement ferme l'invitation. Il nous aide à repérer les comptes qui abusent des invitations.",
    );
    expect(html).toContain('<fieldset class="choices"');
    expect(text).toContain("Pourquoi la signalez-vous ?");
    const values = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map(
      (match) => ({
        tag: match[0],
        value: /value="([^"]*)"/.exec(match[0])?.[1],
        name: /name="([^"]*)"/.exec(match[0])?.[1],
      }),
    );
    expect(values.map((input) => input.value)).toEqual([
      "inconnu",
      "spam",
      "phishing",
      "autre",
    ]);
    expect(values.every((input) => input.name === "reason")).toBe(true);
    expect(values.some((input) => input.tag.includes("checked"))).toBe(false);
    for (const label of [
      "Je ne connais pas cette personne",
      "Je n'ai pas demandé ce message",
      "Cela ressemble à une tentative d'hameçonnage",
      "Autre raison",
    ]) {
      expect(text).toContain(label);
    }
    expect(text).toContain(
      "La personne qui vous a envoyé l'invitation voit seulement qu'elle a été refusée.",
    );
    expect(text).toContain(
      `Ce refus ferme seulement cette invitation. Pour ne plus recevoir aucune invitation de ${env.PRODUCT_NAME}`,
    );
    expect(html.includes('name="ne_plus_recevoir"')).toBe(false);
    const back = html.indexOf(`href="/i/${seeded.token}"`);
    const submit = html.indexOf(">Envoyer le signalement</button>");
    expect(back).toBeGreaterThan(-1);
    expect(submit).toBeGreaterThan(back);
    expect(html.match(/btn--primary/g)?.length).toBe(1);
    expect(html).not.toContain("btn--danger");
  });

  it("re-renders with a 400, the focused summary, the group error and the kept checkbox when no reason is chosen", async () => {
    const bob = await person("rep-b", "Bob Signale");
    const seeded = await sealed(alice, bob.email);
    const before = await tableSnapshot(tables);
    const refused = await post(
      `/i/${seeded.token}/signaler`,
      { ne_plus_recevoir: "1" },
      { cookie: bob.cookie },
    );
    const html = await refused.text();
    const text = visible(html);
    expect(refused.status).toBe(400);
    expect(text).toContain("Choisissez une raison.");
    expect(
      /id="resume-erreurs"[^>]*autofocus|autofocus[^>]*id="resume-erreurs"/.test(
        html,
      ),
    ).toBe(true);
    expect(html).toContain('id="reason-err"');
    expect(text).toContain("Choisissez la raison qui correspond le mieux.");
    const radios = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map(
      (match) => match[0],
    );
    expect(radios).toHaveLength(4);
    expect(
      radios.every(
        (tag) =>
          tag.includes('aria-invalid="true"') &&
          tag.includes('aria-describedby="reason-err"'),
      ),
    ).toBe(true);
    // The proven checkbox keeps its ticked state.
    expect(
      /<input[^>]*name="ne_plus_recevoir"[^>]*checked|<input[^>]*checked[^>]*name="ne_plus_recevoir"/.test(
        html,
      ),
    ).toBe(true);
    expect((await tableSnapshot(tables)) === before).toBe(true);
    // An out-of-enum reason is the same refusal.
    const forged = await post(
      `/i/${seeded.token}/signaler`,
      { reason: "insulte" },
      { cookie: bob.cookie },
    );
    expect(forged.status).toBe(400);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("records one report, moves the invitation to reported, erases the brief and answers the same redirect twice", async () => {
    const address = freshEmail("rep-post");
    const seeded = await sealed(alice, address);
    const first = await post(`/i/${seeded.token}/signaler`, {
      reason: "phishing",
      ne_plus_recevoir: "1",
    });
    expect(first.status).toBe(303);
    expect(location(first)).toBe("/invitation-fermee?motif=signalee");
    const row = await invitationRow(seeded.id);
    expect(row?.state).toBe("reported");
    expect(row?.state).not.toBe("revoked");
    expect(row?.ciphertext).toBeNull();
    expect(row?.wrap).toBeNull();
    expect(row?.wrap_ref).toBeNull();
    expect(row?.erased_at).not.toBeNull();
    const report = await env.DB.prepare(
      "SELECT sender_id, reason FROM invitation_report WHERE invitation_id = ?1",
    )
      .bind(seeded.id)
      .first<{ sender_id: string; reason: string }>();
    expect(report).toEqual({ sender_id: alice.id, reason: "phishing" });
    expect(await suppressionCount(address)).toBe(0);
    expect(await scanAllTables([`${BYTES_CANARY}${seeded.id}`])).toEqual([]);
    const before = await tableSnapshot(tables);
    const second = await post(`/i/${seeded.token}/signaler`, {
      reason: "spam",
    });
    expect(second.status).toBe(303);
    expect(location(second)).toBe(location(first));
    expect(
      await countRows("invitation_report", "invitation_id = ?1", [seeded.id]),
    ).toBe(1);
    expect((await tableSnapshot(tables)) === before).toBe(true);
    // The sender's pages show a report as a refusal: the stored state is the only trace.
    expect((await invitationRow(seeded.id))?.state).toBe("reported");
  });

  it("adds the suppression only for a proven visitor who ticked the box", async () => {
    const bob = await person("rep-b", "Bob Signale");
    const seeded = await sealed(alice, bob.email);
    const done = await post(
      `/i/${seeded.token}/signaler`,
      { reason: "autre", ne_plus_recevoir: "1" },
      { cookie: bob.cookie },
    );
    expect(location(done)).toBe("/invitation-fermee?motif=signalee-sans-suite");
    expect(await suppressionCount(bob.email)).toBe(1);
    const again = await post(
      `/i/${seeded.token}/signaler`,
      { reason: "autre", ne_plus_recevoir: "1" },
      { cookie: bob.cookie },
    );
    expect(location(again)).toBe(location(done));
    expect(await suppressionCount(bob.email)).toBe(1);
  });

  it("refuses a POST without a same-origin header and writes nothing", async () => {
    const seeded = await sealed(alice, freshEmail("rep-origin"));
    const before = await tableSnapshot(tables);
    const refused = await post(
      `/i/${seeded.token}/signaler`,
      { reason: "spam" },
      { withOrigin: false },
    );
    expect(refused.status).toBe(403);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });
});

describe("invitations that cannot be closed from here", {
  timeout: 60_000,
}, () => {
  let alice: Person;
  let tables: string[];

  beforeAll(async () => {
    alice = await person("end-a", "Alice Fin");
    tables = await allTables();
  });

  async function expectNeutral(token: string, cookie?: string) {
    const before = await tableSnapshot(tables);
    for (const action of ["refuser", "signaler"]) {
      const shown = await page(`/i/${token}/${action}`, cookie);
      expect(shown.response.status, action).toBe(404);
      expect(h1Of(shown.html), action).toBe(NEUTRAL_H1);
      expect(shown.html).toContain(`<title>${GENERIC_TITLE}</title>`);
      const posted = await post(
        `/i/${token}/${action}`,
        { reason: "spam" },
        { cookie },
      );
      expect(posted.status, action).toBe(404);
      expect(h1Of(await posted.text()), action).toBe(NEUTRAL_H1);
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
  }

  it("renders the neutral page for a claimed, revoked, sender-declined and inert invitation", async () => {
    for (const state of [
      "claimed",
      "revoked",
      "sender_declined",
      "confirmed",
    ]) {
      const seeded = await sealed(alice, freshEmail("end-state"), { state });
      await expectNeutral(seeded.token);
    }
    const inert = await seedInvitation({
      senderId: alice.id,
      address: freshEmail("end-inert"),
      inert: 1,
    });
    await expectNeutral(inert.token);
  });

  it("renders the neutral page for an unknown or malformed token", async () => {
    await expectNeutral("0".repeat(40));
    await expectNeutral("not-a-token");
  });

  it("renders the neutral page once the invitation has expired, by the clock alone", async () => {
    const seeded = await sealed(alice, freshEmail("end-clock"), {
      expiresAt: Date.now() + 120_000,
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 240_000);
    await expectNeutral(seeded.token);
    vi.useRealTimers();
    expect((await invitationRow(seeded.id))?.state).toBe("pending");
  });

  it("does not let the sender refuse or report their own invitation", async () => {
    const seeded = await sealed(alice, freshEmail("end-own"));
    await expectNeutral(seeded.token, alice.cookie);
    expect((await invitationRow(seeded.id))?.state).toBe("pending");
  });
});

describe("outcome page (P40)", { timeout: 60_000 }, () => {
  let tables: string[];

  beforeAll(async () => {
    tables = await allTables();
  });

  const OUTCOMES: [string, string, string, string[]][] = [
    [
      "refusee",
      "Invitation refusée",
      `Invitation refusée — ${env.PRODUCT_NAME}`,
      ["Le lien ne fonctionne plus et le message ne sera pas affiché."],
    ],
    [
      "refusee-sans-suite",
      "Invitation refusée",
      `Invitation refusée — ${env.PRODUCT_NAME}`,
      [
        "Le lien ne fonctionne plus et le message ne sera pas affiché.",
        `Vous ne recevrez plus d'invitation de ${env.PRODUCT_NAME} à cette adresse, de la part de personne. Si vous changez d'avis, écrivez à ${env.LEGAL_CONTACT_RGPD}.`,
      ],
    ],
    [
      "signalee",
      "Signalement enregistré",
      `Signalement enregistré — ${env.PRODUCT_NAME}`,
      [
        "Merci. L'invitation est fermée : le lien ne fonctionne plus et le message ne sera pas affiché.",
      ],
    ],
    [
      "signalee-sans-suite",
      "Signalement enregistré",
      `Signalement enregistré — ${env.PRODUCT_NAME}`,
      [
        "Merci. L'invitation est fermée : le lien ne fonctionne plus et le message ne sera pas affiché.",
        `Vous ne recevrez plus d'invitation de ${env.PRODUCT_NAME} à cette adresse, de la part de personne. Si vous changez d'avis, écrivez à ${env.LEGAL_CONTACT_RGPD}.`,
      ],
    ],
  ];

  it.each(OUTCOMES)(
    "renders %s from the motif alone and reads no state",
    async (motif, heading, title, sentences) => {
      const before = await tableSnapshot(tables);
      const shown = await page(`/invitation-fermee?motif=${motif}`);
      const text = visible(shown.html);
      expect(shown.response.status).toBe(200);
      expect(h1Of(shown.html)).toBe(heading);
      expect(shown.html).toContain(`<title>${title}</title>`);
      for (const sentence of sentences) {
        expect(text).toContain(sentence);
      }
      expect(text.includes("à cette adresse, de la part de personne")).toBe(
        motif.endsWith("sans-suite"),
      );
      expect(text).not.toContain("ne ferme pas votre compte");
      expect(shown.html).toContain('href="/"');
      expect(text).toContain("Aller à l'accueil");
      expect(shown.html).not.toContain("btn--primary");
      expect(shown.response.headers.get("Cache-Control")).toBe(
        "no-store, no-transform",
      );
      expect((await tableSnapshot(tables)) === before).toBe(true);
    },
  );

  it("falls back to the refusal for any other motif, or none", async () => {
    for (const path of [
      "/invitation-fermee",
      "/invitation-fermee?motif=autre-chose",
      "/invitation-fermee?motif=signalee%0d%0a",
      "/invitation-fermee?motif=REFUSEE-SANS-SUITE",
    ]) {
      const shown = await page(path);
      expect(shown.response.status, path).toBe(200);
      expect(h1Of(shown.html), path).toBe("Invitation refusée");
      expect(visible(shown.html).includes("de la part de personne"), path).toBe(
        false,
      );
    }
  });

  it("adds the account sentence only when there is a session", async () => {
    const bob = await person("out-b", "Bob Sortie");
    const withSession = await page(
      "/invitation-fermee?motif=refusee",
      bob.cookie,
    );
    expect(visible(withSession.html)).toContain(
      `Refuser ne ferme pas votre compte ${env.PRODUCT_NAME}.`,
    );
    const without = await page("/invitation-fermee?motif=refusee");
    expect(visible(without.html)).not.toContain("ne ferme pas votre compte");
  });

  it("leaves every table identical across ten GETs of the outcome, the refuse page and the report page", async () => {
    const alice = await person("out-a", "Alice Lecture");
    const seeded = await sealed(alice, freshEmail("out-reads"));
    const before = await tableSnapshot(tables);
    for (let index = 0; index < 10; index += 1) {
      for (const path of [
        `/i/${seeded.token}/refuser`,
        `/i/${seeded.token}/signaler`,
        "/invitation-fermee?motif=signalee",
      ]) {
        const response = await SELF.fetch(`${BASE}${path}`);
        expect(response.status).toBe(200);
        await response.text();
      }
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
    expect((await invitationRow(seeded.id))?.state).toBe("pending");
  });
});

describe("the ChoiceField rules in the stylesheet", () => {
  it("aligns a row on its first baseline with the space-2 gap, a margin-free native control, tokens only", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    const css = await response.text();
    const row = ruleOf(css, ".choice");
    expect(row).toContain("display: flex");
    expect(row).toContain("align-items: first baseline");
    expect(row).toContain("gap: var(--space-2)");
    expect(row).toContain("min-height: var(--control-h)");
    expect(row).toContain("padding: var(--space-3) var(--space-4)");
    const group = ruleOf(css, ".choices");
    expect(group).toContain("border: 0");
    expect(group).toContain("padding: 0");
    expect(ruleOf(css, ".choice input")).toContain(
      "accent-color: var(--color-ink)",
    );
    expect(ruleOf(css, ".choice input")).toContain("flex: none");
    expect(ruleOf(css, ".choice-text")).toContain("overflow-wrap: anywhere");
    expect(css).toContain(".choice:has(input:focus-visible)");
    for (const selector of [
      ".choices",
      ".choice",
      ".choice input",
      ".choice-text",
    ]) {
      const rule = ruleOf(css, selector);
      // The 1 px border is the phase-2 exception; no other pixel literal.
      expect(/\d\s*px\b/.test(rule.replaceAll("1px solid", "")), selector).toBe(
        false,
      );
      expect(rule.includes("calc("), selector).toBe(false);
    }
    // No margin of any kind on the native control.
    expect(/margin/.test(ruleOf(css, ".choice input"))).toBe(false);
  });
});
