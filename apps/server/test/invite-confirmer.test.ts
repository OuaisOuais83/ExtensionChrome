// The web confirmation of a held invitation (plan 06-09, UI-SPEC /confirmer and /envois-en-attente
// deltas, D75): the human sees the exact typed address, confirming creates the invitation with the
// untainted rules and the link appears for the first time on /partager/:id. The held send is closed
// in the same batch that creates the invitation. Large HTML strings are compared as booleans.
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.ts";
import { INVITE_LIMITS } from "../src/core/invite/config.ts";
import { fmtDay, fmtInt, fmtTime } from "../src/ui/page.tsx";
import { BASE } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { pendingRows, tableSnapshot } from "./helpers/phase4.ts";
import {
  ageAccount,
  hintOf,
  invitationRow,
  seedInvitation,
  taintAccount,
} from "./helpers/phase6.ts";
import { decode, freshEmail, h1Of, page, post } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const DAY = 24 * 3600 * 1000;
const MINUTE = 60 * 1000;
const LEAD = "L'envoi n'a pas pu partir.";
const NBSP = String.fromCharCode(0xa0);

function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function plain(text: string): string {
  return text.replaceAll(NBSP, " ");
}

function location(response: Response): string {
  return response.headers.get("Location") ?? "";
}

function moment(ms: number): string {
  return plain(`${fmtDay(ms)} à ${fmtTime(ms)}`);
}

async function sender(prefix: string, aged = true): Promise<ClaudeAccount> {
  const account = await accountWithClaude(prefix, "Alice Confirmante");
  if (aged) {
    await ageAccount(account.id);
  }
  return account;
}

// A held invitation send, asked through the real tool by a tainted session.
async function held(
  account: ClaudeAccount,
  address: string,
  canary: string,
): Promise<{ id: string; sizeChars: number }> {
  await taintAccount(account.id);
  const call = await callTool(account.token, "send_message", {
    to: "Destinataire",
    to_email: address,
    ...sampleBrief(canary),
  });
  const url = String(call.structured?.confirmationUrl ?? "");
  const id = /\/confirmer\/([0-9a-f]{32})$/.exec(url)?.[1];
  if (call.isError || call.structured?.status !== "pending" || !id) {
    throw new Error(`the send was not held: ${call.text}`);
  }
  return { id, sizeChars: Number(call.structured?.sizeChars) };
}

function pendingOf(id: string) {
  return env.DB.prepare(
    "SELECT status, ciphertext, wrap, wrap_ref, decided_at, invitee_hmac FROM pending_send WHERE id = ?1",
  )
    .bind(id)
    .first<{
      status: string;
      ciphertext: unknown;
      wrap: unknown;
      wrap_ref: string | null;
      decided_at: number | null;
      invitee_hmac: string | null;
    }>();
}

function confirm(id: string, cookie: string) {
  return post(`/confirmer/${id}/envoyer`, {}, { cookie });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("/confirmer/:id for a held invitation", { timeout: 60_000 }, () => {
  let alice: ClaudeAccount;

  // A fresh sender per test: five held requests per hour and three open at once are the caps of
  // phase 4, which these tests are not about.
  beforeEach(async () => {
    alice = await sender("cnf-a");
  });

  it("shows the exact address, its warning, the invitation consequence and the phase-4 buttons", async () => {
    const target = freshEmail("exact");
    const { id, sizeChars } = await held(alice, target, "CANARY-06-CNF-1");
    const { response, html } = await page(`/confirmer/${id}`, alice.cookie);
    expect(response.status).toBe(200);
    const text = plain(visible(html));
    expect(text).toContain("Cet envoi est destiné à");
    expect(text).toContain(target);
    const at = target.lastIndexOf("@");
    expect(
      html.includes(
        `<p class="account-name"><span class="addr-part">${target.slice(0, at)}</span><wbr/><span class="addr-part">${target.slice(at)}</span></p>`,
      ),
      "the address at heading size, breakable before « @ » only",
    ).toBe(true);
    expect(text).toContain("Adresse indiquée par votre Claude, non vérifiée");
    expect(text).not.toContain("Nom choisi par ce contact");
    expect(text).not.toContain("Dans vos contacts depuis le");
    expect(text).not.toContain("Adresse vérifiée par");
    expect(text).toContain("Cette adresse n'est pas dans vos contacts.");
    expect(text).toContain(
      "Votre Claude propose de lui envoyer ce texte sous forme d'invitation. Vérifiez que vous connaissez cette adresse : la personne qui la contrôle pourra lire le texte une fois que vous aurez aussi confirmé le contact.",
    );
    expect(text).toContain(
      `Si vous confirmez : une invitation contenant ce texte est créée pour cette adresse, et le lien à transmettre s'affiche. ${PRODUCT} n'écrit pas à cette adresse : c'est vous qui transmettez le lien. La personne devra prouver qu'elle contrôle l'adresse, puis vous confirmerez le contact avant qu'elle puisse lire le texte.`,
    );
    expect(text).toContain(
      `Vous confirmez l'invitation de ${target} avec ce texte (${sizeChars} caractères).`,
    );
    // The Claude-written text is in the self-claude box, and nowhere outside it.
    expect(html.includes("CANARY-06-CNF-1")).toBe(true);
    expect(html.includes("untrusted")).toBe(true);
    // The phase-4 buttons in their order.
    const cancel = html.indexOf(`action="/confirmer/${id}/annuler"`);
    const send = html.indexOf(`action="/confirmer/${id}/envoyer"`);
    expect(cancel).toBeGreaterThan(-1);
    expect(send).toBeGreaterThan(cancel);
    expect(text).toContain("Annuler l'envoi");
    expect(text).toContain("Confirmer l'envoi");
    expect(h1Of(html)).toBe("Confirmer cet envoi ?");
  });

  it("creates the invitation on confirmation, closes the held send with it and shows the link on the share page", async () => {
    const target = freshEmail("created");
    const { id } = await held(alice, target, "CANARY-06-CNF-2");
    const before = await countRows("brief_invitation", "sender_id = ?1", [
      alice.id,
    ]);
    const response = await confirm(id, alice.cookie);
    expect(response.status).toBe(303);
    const match = /^\/partager\/([0-9a-f]{32})\?msg=cree$/.exec(
      location(response),
    );
    expect(match, location(response)).not.toBeNull();
    const invitationId = String(match?.[1]);
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [alice.id]),
    ).toBe(before + 1);
    const row = await invitationRow(invitationId);
    expect(row?.state).toBe("pending");
    expect(row?.ciphertext).not.toBeNull();
    expect(row?.wrap_ref).not.toBeNull();
    expect(row?.invitee_hint).toBe(hintOf(target));
    const pending = await pendingOf(id);
    expect(pending?.status).toBe("confirmed");
    expect(pending?.ciphertext).toBeNull();
    expect(pending?.wrap).toBeNull();
    expect(pending?.wrap_ref).toBeNull();
    // One send unit and one ledger line, as for an untainted invitation.
    expect(
      await countRows("credit_ledger", "ref_id = ?1", [row?.message_id]),
    ).toBe(1);

    const shared = await page(
      `/partager/${invitationId}?msg=cree`,
      alice.cookie,
    );
    expect(shared.response.status).toBe(200);
    expect(/\/i\/[0-9a-f]{40}/.test(shared.html)).toBe(true);
    expect(shared.html.includes("alert--success")).toBe(true);

    // The held send is decided: its page says so and shows neither the text nor the address.
    const decided = await page(`/confirmer/${id}`, alice.cookie);
    expect(decided.response.status).toBe(200);
    expect(visible(decided.html)).toContain("Cet envoi a déjà été confirmé");
    expect(decided.html.includes(target)).toBe(false);
    expect(decided.html.includes("CANARY-06-CNF-2")).toBe(false);
  });

  it("creates nothing new when an invitation for the address was created in the meantime", async () => {
    const target = freshEmail("meanwhile");
    const { id } = await held(alice, target, "CANARY-06-CNF-3");
    const existing = await seedInvitation({
      senderId: alice.id,
      address: target,
    });
    const before = await countRows("brief_invitation", "sender_id = ?1", [
      alice.id,
    ]);
    const response = await confirm(id, alice.cookie);
    expect(response.status).toBe(303);
    expect(location(response)).toBe(
      `/partager/${existing.id}?msg=deja-en-attente`,
    );
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [alice.id]),
    ).toBe(before);
    expect((await pendingOf(id))?.status).toBe("confirmed");
  });

  it("resolves two confirmations in parallel to one invitation and the same share page", async () => {
    const target = freshEmail("race");
    const { id } = await held(alice, target, "CANARY-06-CNF-4");
    const before = await countRows("brief_invitation", "sender_id = ?1", [
      alice.id,
    ]);
    const [first, second] = await Promise.all([
      confirm(id, alice.cookie),
      confirm(id, alice.cookie),
    ]);
    expect(first.status).toBe(303);
    expect(second.status).toBe(303);
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [alice.id]),
    ).toBe(before + 1);
    const created = await env.DB.prepare(
      "SELECT id FROM brief_invitation WHERE sender_id = ?1 ORDER BY created_at DESC LIMIT 1",
    )
      .bind(alice.id)
      .first<{ id: string }>();
    const paths = [location(first), location(second)].map(
      (value) => value.split("?")[0],
    );
    // The loser of the race is sent to the same share page, or told that the request is decided.
    expect(paths[0] === `/partager/${created?.id}`).toBe(true);
    expect(
      paths[1] === `/partager/${created?.id}` ||
        location(second) === "/envois-en-attente?msg=deja-traite",
    ).toBe(true);
    expect((await pendingOf(id))?.status).toBe("confirmed");
  });

  it("cancels like a phase-4 held send: nothing is created", async () => {
    const target = freshEmail("cancel");
    const { id } = await held(alice, target, "CANARY-06-CNF-5");
    const before = await countRows("brief_invitation", "sender_id = ?1", [
      alice.id,
    ]);
    const response = await post(
      `/confirmer/${id}/annuler`,
      {},
      { cookie: alice.cookie },
    );
    expect(response.status).toBe(303);
    expect(location(response)).toBe("/envois-en-attente?msg=annule");
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [alice.id]),
    ).toBe(before);
    const pending = await pendingOf(id);
    expect(pending?.status).toBe("refused");
    expect(pending?.ciphertext).toBeNull();
    expect(
      (await post(`/confirmer/${id}/envoyer`, {}, { cookie: alice.cookie }))
        .status,
    ).toBe(303);
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [alice.id]),
    ).toBe(before);
  });

  it("refuses a confirmation from another origin and another account, like phase 4", async () => {
    const target = freshEmail("origin");
    const { id } = await held(alice, target, "CANARY-06-CNF-6");
    const foreign = await post(
      `/confirmer/${id}/envoyer`,
      {},
      { cookie: alice.cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    const other = await sender("cnf-other");
    const stranger = await post(
      `/confirmer/${id}/envoyer`,
      {},
      { cookie: other.cookie },
    );
    expect(stranger.status).toBe(404);
    expect((await pendingOf(id))?.status).toBe("pending");
  });
});

describe("a limit at confirmation", { timeout: 60_000 }, () => {
  async function expectLimit(
    response: Response,
    id: string,
    sentences: string[],
  ): Promise<string> {
    expect(response.status).toBe(409);
    const html = await response.text();
    const text = plain(visible(html));
    expect(text).toContain(LEAD);
    for (const sentence of sentences) {
      expect(text).toContain(plain(sentence));
    }
    const alertAt = html.indexOf('role="alert"');
    expect(alertAt).toBeGreaterThan(html.indexOf("<main"));
    expect(alertAt).toBeLessThan(html.indexOf("<h1"));
    // The request stays open and can be confirmed again.
    expect(html.includes(`action="/confirmer/${id}/envoyer"`)).toBe(true);
    const pending = await pendingOf(id);
    expect(pending?.status).toBe("pending");
    expect(pending?.ciphertext).not.toBeNull();
    return text;
  }

  it("refuses at the daily cap with the date and the time of the next slot, and writes nothing", async () => {
    const account = await sender("cnf-day");
    const target = freshEmail("capday");
    const { id } = await held(account, target, "CANARY-06-CAP-1");
    // Ten invitations created 23 h 50 ago: the next slot opens in ten minutes, inside the 30
    // minutes the held send stays valid.
    const createdAt = Date.now() - DAY + 10 * MINUTE;
    for (let index = 0; index < INVITE_LIMITS.perSenderPer24h; index += 1) {
      await seedInvitation({ senderId: account.id, createdAt });
    }
    const before = await countRows("brief_invitation", "sender_id = ?1", [
      account.id,
    ]);
    const ledger = await countRows("credit_ledger", "user_id = ?1", [
      account.id,
    ]);
    const response = await confirm(id, account.cookie);
    const nextAt = createdAt + DAY;
    await expectLimit(response, id, [
      `Votre compte a atteint sa limite de ${fmtInt(INVITE_LIMITS.perSenderPer24h)} invitations sur 24 heures.`,
      `Rien n'est parti. Vous pourrez confirmer à nouveau à partir du ${moment(nextAt)}, tant que cette demande reste valable.`,
    ]);
    expect(
      await countRows("brief_invitation", "sender_id = ?1", [account.id]),
    ).toBe(before);
    expect(await countRows("credit_ledger", "user_id = ?1", [account.id])).toBe(
      ledger,
    );
    // The send unit taken for the attempt was given back.
    const units = await env.DB.prepare(
      "SELECT coalesce(sum(count), 0) AS n FROM rate_bucket WHERE key LIKE ?1",
    )
      .bind(`u:${account.id}:send:%`)
      .first<{ n: number }>();
    expect(Number(units?.n)).toBe(0);
  });

  it("says the request will have expired when the next slot is after its validity", async () => {
    const account = await sender("cnf-day2");
    const { id } = await held(
      account,
      freshEmail("capday2"),
      "CANARY-06-CAP-2",
    );
    for (let index = 0; index < INVITE_LIMITS.perSenderPer24h; index += 1) {
      await seedInvitation({ senderId: account.id });
    }
    const text = await expectLimit(await confirm(id, account.cookie), id, [
      `Votre compte a atteint sa limite de ${fmtInt(INVITE_LIMITS.perSenderPer24h)} invitations sur 24 heures.`,
      "Rien n'est parti. Cette demande aura expiré : demandez à votre Claude de préparer l'envoi à nouveau.",
    ]);
    expect(text.includes("tant que cette demande reste valable")).toBe(false);
  });

  it("refuses a young account at its smaller cap", async () => {
    const account = await sender("cnf-young", false);
    const { id } = await held(
      account,
      freshEmail("capyoung"),
      "CANARY-06-CAP-3",
    );
    const createdAt = Date.now() - 10 * MINUTE;
    for (
      let index = 0;
      index < INVITE_LIMITS.perYoungSenderPer24h;
      index += 1
    ) {
      await seedInvitation({ senderId: account.id, createdAt });
    }
    await expectLimit(await confirm(id, account.cookie), id, [
      `Votre compte, créé il y a moins de 24 heures, a atteint sa limite de ${fmtInt(INVITE_LIMITS.perYoungSenderPer24h)} invitations.`,
    ]);
  });

  it("refuses at the cap of invitations waiting for an answer", async () => {
    const account = await sender("cnf-open");
    const { id } = await held(
      account,
      freshEmail("capopen"),
      "CANARY-06-CAP-4",
    );
    for (let index = 0; index < INVITE_LIMITS.maxOpenPerSender; index += 1) {
      await seedInvitation({
        senderId: account.id,
        createdAt: Date.now() - 3 * DAY,
      });
    }
    await expectLimit(await confirm(id, account.cookie), id, [
      `${fmtInt(INVITE_LIMITS.maxOpenPerSender)} de vos invitations attendent déjà une réponse.`,
      "Rien n'est parti. Retirez une invitation en attente depuis « Contacts », ou attendez qu'elle soit acceptée ou qu'elle expire.",
    ]);
  });

  it("refuses with the service limit after three reports against the sender, in the words of the breaker", async () => {
    const account = await sender("cnf-svc");
    const { id } = await held(account, freshEmail("capsvc"), "CANARY-06-CAP-5");
    for (let index = 0; index < INVITE_LIMITS.reportsToSuspend; index += 1) {
      const seeded = await seedInvitation({
        senderId: account.id,
        createdAt: Date.now() - 3 * DAY,
      });
      await env.DB.prepare(
        "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'spam', ?3)",
      )
        .bind(seeded.id, account.id, Date.now())
        .run();
    }
    const text = await expectLimit(await confirm(id, account.cookie), id, [
      "Les invitations ne sont pas disponibles pour votre compte pour le moment.",
      "Rien n'est parti.",
    ]);
    expect(/signal|suspen|opposition|bloqu/i.test(text)).toBe(false);
  });

  it("refuses while invitations are closed, and keeps the request", async () => {
    const account = await sender("cnf-closed");
    const { id } = await held(
      account,
      freshEmail("capclosed"),
      "CANARY-06-CAP-6",
    );
    const closed = await app.request(
      `${BASE}/confirmer/${id}/envoyer`,
      {
        method: "POST",
        headers: {
          Cookie: account.cookie,
          Origin: BASE,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "text/html",
        },
        body: "",
      },
      { ...env, INVITATIONS_ENABLED: "false" },
    );
    await expectLimit(closed, id, [
      "Les invitations ne sont pas encore ouvertes.",
      "Rien n'est parti.",
    ]);
  });
});

describe("/envois-en-attente with held invitations", {
  timeout: 60_000,
}, () => {
  it("lists a held invitation by its address, and leaves the contact rows as they are", async () => {
    const account = await sender("cnf-list");
    const friend = await accountWithClaude("cnf-friend", "Félix Contact");
    await insertContactPair(account.id, friend.id);
    const target = freshEmail("listed");
    const { id } = await held(account, target, "CANARY-06-LST-1");
    // A phase-4 held send to the contact, through the same tool.
    const contactCall = await callTool(account.token, "send_message", {
      to: "Félix",
      ...sampleBrief("CANARY-06-LST-2"),
    });
    expect(contactCall.structured?.status).toBe("pending");

    const { response, html } = await page("/envois-en-attente", account.cookie);
    expect(response.status).toBe(200);
    const text = plain(visible(html));
    expect(html.includes(`<h2>${target}</h2>`) || text.includes(target)).toBe(
      true,
    );
    expect(text).toContain(
      "Invitation : cette adresse n'est pas dans vos contacts.",
    );
    expect(html.includes(`href="/confirmer/${id}"`)).toBe(true);
    // The contact row has its e-mail and no invitation line.
    expect(text).toContain(friend.email);
    expect(
      text.split("Invitation : cette adresse n'est pas dans vos contacts.")
        .length,
    ).toBe(2);
    expect(html.includes("CANARY-06-LST")).toBe(false);
    expect((await pendingRows(account.id)).length).toBe(2);
  });

  it("writes nothing when /confirmer/:id and /envois-en-attente are read ten times", async () => {
    const account = await sender("cnf-readonly");
    const { id } = await held(
      account,
      freshEmail("readonly"),
      "CANARY-06-RO-1",
    );
    const tables = [
      "pending_send",
      "brief_invitation",
      "credit_ledger",
      "rate_bucket",
      "notification",
      "read_taint",
    ];
    const before = await tableSnapshot(tables);
    for (let index = 0; index < 10; index += 1) {
      expect(
        (await page(`/confirmer/${id}`, account.cookie)).response.status,
      ).toBe(200);
      expect(
        (await page("/envois-en-attente", account.cookie)).response.status,
      ).toBe(200);
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });
});
