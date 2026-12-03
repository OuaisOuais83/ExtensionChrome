// The invited person's first steps (plan 06-10, INV-03, UI-SPEC P36, D58, D64, D71, D77, T-06-49):
// the guide at every stage (waiting, released, ended), the install path and the no-install path side
// by side, and the proof that the released brief is readable on the web with the SHA-256 of the
// canonical text and, once a Claude is connected, in Claude inside the untrusted envelope. Large HTML
// strings are compared as booleans, never as a diff. Expected copy is built from env.PRODUCT_NAME.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getGuideView } from "../src/core/invite/sender.ts";
import { INSTALL_STEPS } from "../src/pages/installer.tsx";
import { fmtDay } from "../src/ui/page.tsx";
import { BASE, connectAndGetToken } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sha256Hex,
} from "./helpers/phase3.ts";
import { person } from "./helpers/phase3-journey.ts";
import { markersOf, openMessage, tableSnapshot } from "./helpers/phase4.ts";
import {
  ageAccount,
  allTables,
  type ClaimedByTool,
  claimByTool,
  invitationRow,
  seedClaimedInvitation,
} from "./helpers/phase6.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const CANARY = "CANARI-GUIDE-BRIEF";
const STEPS = INSTALL_STEPS.length;
const PROMPT = `Lis mes messages ${PRODUCT}.`;

function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function location(response: Response): string {
  return response.headers.get("Location") ?? "";
}

function guidePath(claim: { invitationId: string }): string {
  return `/premiers-pas/${claim.invitationId}`;
}

// Phase 11 (plan 11-05, D177): one paragraph and one link to the other assistants, after the
// install guidance of the waiting and released pages (never on the ended page).
const OTHER_ASSISTANTS = `Votre assistant n'est pas Claude ? ${PRODUCT} marche aussi avec ChatGPT et Le Chat.`;

function expectOtherAssistants(html: string, after: string): void {
  const text = visible(html);
  expect(text).toContain(OTHER_ASSISTANTS);
  expect(text).toContain("Voir les autres assistants");
  expect(html.split('href="/assistants"').length - 1).toBe(1);
  expect(text.indexOf(OTHER_ASSISTANTS)).toBeGreaterThan(text.indexOf(after));
  expect(html.includes("[À CONFIRMER]")).toBe(false);
}

function primaries(html: string): number {
  return html.match(/btn--primary/g)?.length ?? 0;
}

async function confirm(
  alice: ClaudeAccount,
  claim: ClaimedByTool,
): Promise<void> {
  const response = await post(
    `/contacts/demandes/${claim.requestId}/confirmer`,
    {},
    { cookie: alice.cookie },
  );
  expect(response.status).toBe(303);
}

describe("P36 waiting, then released, for an invitee without a Claude", () => {
  let alice: ClaudeAccount;
  let claim: ClaimedByTool;
  let tables: string[];

  beforeAll(async () => {
    alice = await accountWithClaude("guide-a", "Alice Guide");
    await ageAccount(alice.id);
    claim = await claimByTool(alice, { canary: CANARY, name: "Bruno Guide" });
    tables = await allTables();
  });

  it("W1b: the install path says how to set « Toujours autoriser » for the two reading tools only (owner decision 2026-12-01)", async () => {
    const { html } = await page(guidePath(claim), claim.cookie);
    const text = visible(html);
    expect(text).toContain(
      "Pour que Claude ne vous demande pas l'autorisation à chaque conversation",
    );
    expect(text).toContain(
      `Dans les réglages du connecteur ${PRODUCT}, choisissez « Toujours autoriser » pour les deux outils de lecture, et pour eux seuls : « Lister les messages reçus » et « Ouvrir un message reçu ».`,
    );
    expect(text).toContain(
      "Ne choisissez jamais « Toujours autoriser » pour l'outil « Envoyer un brief » : gardez la demande d'autorisation pour valider chaque envoi vous-même.",
    );
    expect(text).toContain(
      "Même consigne pour l'outil « Répondre à un message reçu » : ne choisissez jamais « Toujours autoriser »",
    );
    // A disclosure, closed, never a step: the announced step count stays the data list's.
    expect(html.includes("<details open")).toBe(false);
    expect((html.match(/<li class="step/g) ?? []).length).toBe(STEPS);
  });

  it("W1: says the invitation waits for the sender and offers the install steps, with one primary in step 2", async () => {
    const { response, html } = await page(guidePath(claim), claim.cookie);
    const text = visible(html);
    const row = await invitationRow(claim.invitationId);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Encore une étape, côté expéditeur");
    expect(text).toContain(
      `Invitation acceptée. Elle attend maintenant la confirmation de ${alice.email}. Votre compte ${PRODUCT} est créé.`,
    );
    expect(/<div class="alert alert--info" role="status"/.test(html)).toBe(
      true,
    );
    expect(text).toContain(
      `Quand ${alice.email} aura confirmé, vous deviendrez contacts, un e-mail vous préviendra et le message s'ouvrira. Si rien ne se passe avant le ${fmtDay(Number(row?.expires_at))}, l'invitation prendra fin. En attendant, vous pouvez relier votre Claude à ${PRODUCT} : voici les ${STEPS} étapes.`,
    );
    expect(text).toContain("En attendant, reliez votre Claude");
    // Step 1 is done with the account address; the only primary sits in step 2.
    expect(html.includes('class="step step--done"')).toBe(true);
    expect(text).toContain(`Connecté en tant que ${claim.address}.`);
    expect((html.match(/<li class="step/g) ?? []).length).toBe(STEPS);
    expect(primaries(html)).toBe(1);
    const stepTwo = html.split('<li class="step')[2] ?? "";
    expect(stepTwo.includes("btn--primary")).toBe(true);
    expect(stepTwo.includes("Ouvrir Claude et préparer le connecteur")).toBe(
      true,
    );
    expect(text).toContain(
      "Quand le message sera là, demandez à votre Claude :",
    );
    expect(
      html.includes(
        `<code class="cmd" tabindex="0" id="texte-pour-claude">${PROMPT}</code>`,
      ),
    ).toBe(true);
    expect(text).toContain(
      "Vous avez ouvert ce lien depuis WhatsApp ou une autre application ?",
    );
    // Nothing of the brief and no way to read it yet.
    expect(text.includes(CANARY)).toBe(false);
    expect(text.includes("Lire le message ici")).toBe(false);
    expect(html.includes(`/messages/${claim.messageId}`)).toBe(false);
    expect(html.includes("[À CONFIRMER]")).toBe(false);
  });

  it("D177: the waiting page points to the other assistants after the install guidance", async () => {
    const { html } = await page(guidePath(claim), claim.cookie);
    expectOtherAssistants(
      html,
      "Vous avez ouvert ce lien depuis WhatsApp ou une autre application ?",
    );
    expect((html.match(/<li class="step/g) ?? []).length).toBe(STEPS);
  });

  it("answers ten GETs without writing anything", async () => {
    const before = await tableSnapshot(tables);
    for (let index = 0; index < 10; index += 1) {
      const { response } = await page(guidePath(claim), claim.cookie);
      expect(response.status).toBe(200);
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("R1: after the sender confirms, offers the web reader first and the Claude path second", async () => {
    await confirm(alice, claim);
    const { response, html } = await page(guidePath(claim), claim.cookie);
    const text = visible(html);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Votre message est prêt");
    expect(text).toContain(
      `Contact confirmé. ${alice.email} fait maintenant partie de vos contacts, et vous des siens.`,
    );
    expect(/<div class="alert alert--success" role="status"/.test(html)).toBe(
      true,
    );
    expect(text).toContain(
      `Vous pouvez le lire ici tout de suite, sans rien installer. Pour le retrouver dans votre Claude, reliez-le à ${PRODUCT} : voici les ${STEPS} étapes.`,
    );
    const read = html.indexOf(
      `<a class="btn btn--secondary" href="/messages/${claim.messageId}">Lire le message ici</a>`,
    );
    expect(read).toBeGreaterThan(-1);
    expect(read).toBeLessThan(html.indexOf('<ol class="steps">'));
    expect(read).toBeLessThan(html.indexOf("btn--primary"));
    expect(text).toContain("Le lire ici, sans rien installer");
    expect(text).toContain("Le lire dans votre Claude");
    expect(text).toContain("Ensuite, demandez à votre Claude :");
    expect(primaries(html)).toBe(1);
    // The way out for someone who cannot install: how to read without installing, and the link.
    expect(text).toContain("Vous ne pouvez pas installer le connecteur ?");
    expect(text).toContain(
      "Vous n'avez rien à installer pour lire ce message : lisez-le, copiez-le ou téléchargez-le ici, puis collez-le dans Claude si vous le souhaitez.",
    );
    expect(html.split(`/messages/${claim.messageId}"`).length - 1).toBe(2);
    expect(html.includes("[À CONFIRMER]")).toBe(false);
    expect(text.includes(CANARY)).toBe(false);
  });

  it("D177: the released page points to the other assistants after the install guidance", async () => {
    const { html } = await page(guidePath(claim), claim.cookie);
    expectOtherAssistants(
      html,
      "Vous avez ouvert ce lien depuis WhatsApp ou une autre application ?",
    );
  });

  it("reads the brief on the web inside the untrusted box, with the SHA-256 of the creation", async () => {
    const read = await page(`/messages/${claim.messageId}`, claim.cookie);
    expect(read.response.status).toBe(200);
    const untrusted = /<section class="untrusted"[\s\S]*?<\/section>/.exec(
      read.html,
    );
    expect(untrusted?.[0]).toContain(CANARY);
    const original = await SELF.fetch(
      `${BASE}/messages/${claim.messageId}/original.md`,
      { headers: { Cookie: claim.cookie } },
    );
    expect(original.status).toBe(200);
    const stored = await env.DB.prepare(
      "SELECT content_sha256 FROM message WHERE id = ?1",
    )
      .bind(claim.messageId)
      .first<{ content_sha256: string }>();
    expect(await sha256Hex(await original.text())).toBe(stored?.content_sha256);
  });

  it("R2: once a Claude is connected, shows the prompt and no primary, the web reader still first", async () => {
    const connected = await connectAndGetToken({ email: claim.address });
    const { html } = await page(guidePath(claim), claim.cookie);
    const text = visible(html);
    expect(h1Of(html)).toBe("Votre message est prêt");
    expect(text).toContain(
      "Vous pouvez le lire ici, ou directement dans votre Claude.",
    );
    expect(primaries(html)).toBe(0);
    expect(html.includes('<ol class="steps">')).toBe(false);
    expect(text).toContain(
      "Un Claude est déjà relié à votre compte. Demandez-lui :",
    );
    expect(
      html.includes(
        `<code class="cmd" tabindex="0" id="texte-pour-claude">${PROMPT}</code>`,
      ),
    ).toBe(true);
    expect(html.includes('href="/installer"')).toBe(true);
    expect(text).toContain("Relier un autre Claude");
    expect(html.indexOf("Lire le message ici")).toBeLessThan(
      html.indexOf(PROMPT),
    );
    expectOtherAssistants(html, "Relier un autre Claude");

    // In Claude: listed, then opened inside the untrusted envelope.
    const listed = await callTool(connected.accessToken, "list_inbox", {});
    expect(listed.isError).toBe(false);
    expect(listed.text).toContain(`Identifiant : ${claim.messageId}`);
    expect(listed.text).toContain(alice.email);
    const opened = await openMessage(connected.accessToken, claim.messageId);
    expect(opened.isError).toBe(false);
    const markers = markersOf(opened.text);
    expect(markers.inside).toContain(CANARY);
    expect(markers.before.includes(CANARY)).toBe(false);
    expect(markers.after.includes(CANARY)).toBe(false);
  });
});

describe("P36 waiting with a Claude, and the « déjà » flash", () => {
  it("W2 and the already-contacts variant of the released page", async () => {
    const alice = await accountWithClaude("guide-w2-a", "Alice Déjà");
    await ageAccount(alice.id);
    const claim = await claimByTool(alice, { name: "Bruno Déjà" });
    await connectAndGetToken({ email: claim.address });
    const waiting = await page(guidePath(claim), claim.cookie);
    expect(h1Of(waiting.html)).toBe("Encore une étape, côté expéditeur");
    expect(primaries(waiting.html)).toBe(0);
    expect(waiting.html.includes('<ol class="steps">')).toBe(false);
    const text = visible(waiting.html);
    expect(text).toContain("Le lire dans votre Claude");
    expect(text).toContain(
      "Un Claude est déjà relié à votre compte. Quand le message sera là, demandez-lui :",
    );
    expect(text.includes("voici les")).toBe(false);
    expectOtherAssistants(waiting.html, PROMPT);
    expect(
      waiting.html.includes(
        `<code class="cmd" tabindex="0" id="texte-pour-claude">${PROMPT}</code>`,
      ),
    ).toBe(true);

    // The two were already contacts before the invitation was confirmed.
    await insertContactPair(alice.id, claim.inviteeId);
    await env.DB.prepare(
      "UPDATE contact SET created_at = created_at - 60000 WHERE owner_id IN (?1, ?2) AND contact_user_id IN (?1, ?2)",
    )
      .bind(alice.id, claim.inviteeId)
      .run();
    await confirm(alice, claim);
    const released = await page(guidePath(claim), claim.cookie);
    expect(visible(released.html)).toContain(
      `Contact confirmé. Vous étiez déjà en contact avec ${alice.email}.`,
    );
    const view = await getGuideView(
      env.DB,
      claim.invitationId,
      claim.inviteeId,
      Date.now(),
      async () => true,
    );
    expect(view?.variant).toBe("released");
    expect(view?.alreadyContacts).toBe(true);
    expect(view?.connected).toBe(true);
  });
});

describe("P36 ended", { timeout: 60_000 }, () => {
  let alice: ClaudeAccount;
  let tables: string[];

  beforeAll(async () => {
    alice = await accountWithClaude("guide-end-a", "Alice Fin");
    await ageAccount(alice.id);
    tables = await allTables();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders one neutral text for a refusal, a lapse and a silenced lapse alike", async () => {
    const declined = await claimByTool(alice, { name: "Bruno Refusé" });
    const refused = await post(
      `/contacts/demandes/${declined.requestId}/refuser`,
      {},
      { cookie: alice.cookie },
    );
    expect(refused.status).toBe(303);
    const declinedPage = await page(guidePath(declined), declined.cookie);

    const lapsed = await claimByTool(alice, { name: "Bruno Expiré" });
    const soon = Date.now() + 120_000;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE brief_invitation SET expires_at = ?2 WHERE id = ?1",
      ).bind(lapsed.invitationId, soon),
      env.DB.prepare(
        "UPDATE contact_invitation SET expires_at = ?2 WHERE id = ?1",
      ).bind(lapsed.requestId, soon),
    ]);
    const quiet = await person("guide-end-q", "Quentin Silencé");
    const silenced = await seedClaimedInvitation({
      senderId: alice.id,
      inviteeId: quiet.id,
      silenced: true,
      expiresAt: soon,
    });
    // Before the lapse the silenced claim reads exactly like any waiting claim.
    const waiting = await page(`/premiers-pas/${silenced.id}`, quiet.cookie);
    expect(h1Of(waiting.html)).toBe("Encore une étape, côté expéditeur");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 240_000);
    const before = await tableSnapshot(tables);
    const lapsedPage = await page(guidePath(lapsed), lapsed.cookie);
    const silencedPage = await page(
      `/premiers-pas/${silenced.id}`,
      quiet.cookie,
    );
    expect((await tableSnapshot(tables)) === before).toBe(true);
    vi.useRealTimers();

    for (const { response, html } of [declinedPage, lapsedPage, silencedPage]) {
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Cette invitation a pris fin");
      const text = visible(html);
      expect(text).toContain(
        "Le message ne s'ouvrira pas et aucun contact n'a été créé. Si vous l'attendiez encore, demandez à la personne qui vous l'a envoyé de vous le renvoyer.",
      );
      expect(html.includes('href="/messages"')).toBe(true);
      expect(text).toContain("Aller aux messages");
      expect(primaries(html)).toBe(0);
      expect(/refus|signal|bloqu|expir/i.test(text)).toBe(false);
      expect(html.includes('href="/assistants"')).toBe(false);
    }
    // The three are the same page.
    // The theme form of the footer carries the page's own path as its way back (07-03, D114), the
    // only part of the three pages that holds the invitation id: compare them without it.
    const sameWay = (html: string) =>
      html.replace(/name="retour" value="[^"]*"/, 'name="retour" value=""');
    expect(sameWay(declinedPage.html) === sameWay(lapsedPage.html)).toBe(true);
    expect(sameWay(declinedPage.html) === sameWay(silencedPage.html)).toBe(
      true,
    );
    // The stored rows are untouched: the page does not write.
    expect((await invitationRow(lapsed.invitationId))?.state).toBe("claimed");
  });
});

describe("P36 access", { timeout: 60_000 }, () => {
  it("redirects a visitor without a session, and answers one 404 to the sender, another account and an unknown id", async () => {
    const alice = await accountWithClaude("guide-acc-a", "Alice Accès");
    await ageAccount(alice.id);
    const claim = await claimByTool(alice, { name: "Bruno Accès" });
    const carole = await person("guide-acc-c", "Carole Autre");

    const anonymous = await page(guidePath(claim));
    expect(anonymous.response.status).toBe(302);
    expect(location(anonymous.response)).toBe(
      `/connexion?next=${encodeURIComponent(guidePath(claim))}`,
    );

    const tables = await allTables();
    const before = await tableSnapshot(tables);
    const bodies = new Set<string>();
    for (const [path, who] of [
      [guidePath(claim), alice],
      [guidePath(claim), carole],
      [`/premiers-pas/${"a".repeat(32)}`, carole],
      ["/premiers-pas/pas-un-id", carole],
      [`/premiers-pas/${"A".repeat(32)}`, alice],
    ] as const) {
      const { response, html } = await page(path, who.cookie);
      expect(response.status).toBe(404);
      expect(h1Of(html)).toBe("Cette page est introuvable");
      expect(visible(html)).toContain(
        `Elle n'existe pas, ou elle ne concerne pas le compte ${who.email}.`,
      );
      bodies.add(html.replaceAll(who.email, "{EMAIL}"));
    }
    expect(bodies.size).toBe(1);
    expect((await tableSnapshot(tables)) === before).toBe(true);
    // A malformed id without a session is a 404, never a redirect that carries it in a next.
    const loose = await page("/premiers-pas/pas-un-id");
    expect(loose.response.status).toBe(404);
  });
});
