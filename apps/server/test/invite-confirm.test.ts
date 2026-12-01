// The sender's confirmation of an invitation-born request (plan 06-10, INV-03, UI-SPEC P44, D56,
// D74, D76, D77): the page shows the claimer's verified address with the verification sentence,
// confirming releases the held brief in one batch, refusing ends the invitation and erases the brief
// in the same batch, an expired claim can no longer be decided, and a plain phase-3 request keeps
// its own page. Large HTML strings are compared as booleans, never as a diff.
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  getInvitationRequestView,
  rejectInvitationRequest,
} from "../src/core/invite/sender.ts";
import {
  parseSubscription,
  upsertSubscription,
} from "../src/core/push-subscriptions.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  ageAccount,
  allTables,
  type ClaimedByTool,
  claimByTool,
  invitationRow,
  mailsTo,
  seedClaimedInvitation,
} from "./helpers/phase6.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";
import { newBrowserKeys } from "./helpers/webpush-decrypt.ts";

const PRODUCT = env.PRODUCT_NAME;
const BRIEF_CANARY = "CANARI-CONFIRM-BRIEF";
const NAME_CANARY = "Bruno Confirm";

function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function location(response: Response): string {
  return response.headers.get("Location") ?? "";
}

function requestPath(requestId: string): string {
  return `/contacts/demandes/${requestId}`;
}

async function contactsBetween(a: string, b: string): Promise<number> {
  return countRows(
    "contact",
    "(owner_id = ?1 AND contact_user_id = ?2) OR (owner_id = ?2 AND contact_user_id = ?1)",
    [a, b],
  );
}

// The sender confirms, then the confirmation notice that runs after the answer has been sent.
async function confirmAndSettle(
  sender: ClaudeAccount,
  claim: ClaimedByTool,
): Promise<void> {
  const response = await post(
    `${requestPath(claim.requestId)}/confirmer`,
    {},
    { cookie: sender.cookie },
  );
  expect(response.status).toBe(303);
  await vi.waitFor(() => expect(mailsTo(claim.address)).toBe(2));
}

describe("P44 invitation variant: the page", { timeout: 60_000 }, () => {
  let alice: ClaudeAccount;
  let claim: ClaimedByTool;
  let tables: string[];

  beforeAll(async () => {
    alice = await accountWithClaude("confirm-page-a", "Alice Confirme");
    await ageAccount(alice.id);
    claim = await claimByTool(alice, {
      canary: BRIEF_CANARY,
      name: NAME_CANARY,
    });
    tables = await allTables();
  });

  it("shows who accepted, the verified address in full and the facts, never the brief", async () => {
    const before = await tableSnapshot(tables);
    const { response, html } = await page(
      requestPath(claim.requestId),
      alice.cookie,
    );
    const text = visible(html);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Confirmer ce contact ?");
    expect(text).toContain("Cette personne a accepté votre invitation");
    expect(html.includes(`<p class="account-name">${claim.address}</p>`)).toBe(
      true,
    );
    expect(text).toContain(`Adresse vérifiée par ${PRODUCT}`);
    for (const label of [
      "Nom choisi par cette personne, non vérifié",
      "A accepté le",
      "Invitation envoyée le",
      "Brief retenu",
      "À confirmer avant le",
    ]) {
      expect(text).toContain(label);
    }
    expect(/Brief retenu \d[\d ]* caractères/.test(text)).toBe(true);
    expect(text.includes(BRIEF_CANARY)).toBe(false);
    // The chosen name appears once, inside the inline untrusted box, never elsewhere.
    const outside = html.replace(
      /<span class="untrusted untrusted--inline"[^>]*>[\s\S]*?<\/span>/g,
      "",
    );
    expect(decode(html).includes(NAME_CANARY)).toBe(true);
    expect(decode(outside).includes(NAME_CANARY)).toBe(false);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("says what happens on each side and asks to check the address before the actions", async () => {
    const { html } = await page(requestPath(claim.requestId), alice.cookie);
    const text = visible(html);
    expect(text).toContain("Ce qui se passe si vous confirmez");
    expect(text).toContain("Ce qui se passe si vous refusez");
    expect(text).toContain(
      "Le brief retenu lui est remis : elle peut le lire sur le web ou dans son Claude. Cela ne peut pas être annulé.",
    );
    expect(text).toContain(
      "L'invitation prend fin, le texte du brief est effacé et cette personne ne devient pas votre contact. Elle n'est pas prévenue de votre refus.",
    );
    const verify =
      "Vérifiez que cette adresse est bien celle de la personne que vous vouliez inviter : c'est elle qui lira le brief. En cas d'erreur d'adresse, refusez la demande, puis envoyez le brief à la bonne adresse.";
    expect(text).toContain(verify);
    expect(html.indexOf("Vérifiez que cette adresse")).toBeLessThan(
      html.indexOf("Refuser cette demande"),
    );
  });

  it("puts the refusal before the confirmation, same size, the refusal never red", async () => {
    const { html } = await page(requestPath(claim.requestId), alice.cookie);
    const refuse = html.indexOf(
      `action="${requestPath(claim.requestId)}/refuser"`,
    );
    const confirm = html.indexOf(
      `action="${requestPath(claim.requestId)}/confirmer"`,
    );
    expect(refuse).toBeGreaterThan(-1);
    expect(confirm).toBeGreaterThan(refuse);
    expect(html.includes("btn--danger")).toBe(false);
    expect(
      /<button class="btn btn--secondary"[^>]*>Refuser cette demande<\/button>/.test(
        html,
      ),
    ).toBe(true);
    expect(
      /<button class="btn btn--primary"[^>]*>Confirmer ce contact<\/button>/.test(
        html,
      ),
    ).toBe(true);
    expect(html.match(/btn--primary/g)).toHaveLength(1);
  });

  it("answers the phase-3 404 to another account, an unknown id and a malformed id, and the login redirect to nobody", async () => {
    const stranger = await person("confirm-page-c", "Carole Autre");
    const bodies: string[] = [];
    for (const id of [claim.requestId, `inv_${"a".repeat(22)}`, "pas-un-id"]) {
      const { response, html } = await page(requestPath(id), stranger.cookie);
      expect(response.status).toBe(404);
      expect(h1Of(html)).toBe("Cette demande n'existe plus");
      bodies.push(html);
    }
    expect(new Set(bodies).size).toBe(1);
    const anonymous = await page(requestPath(claim.requestId));
    expect(anonymous.response.status).toBe(302);
    expect(location(anonymous.response)).toBe(
      `/connexion?next=${encodeURIComponent(requestPath(claim.requestId))}`,
    );
  });
});

describe("P44 invitation variant: deciding", { timeout: 60_000 }, () => {
  let alice: ClaudeAccount;
  let tables: string[];

  beforeAll(async () => {
    alice = await accountWithClaude("confirm-act-a", "Alice Décide");
    await ageAccount(alice.id);
    tables = await allTables();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("confirms: one batch releases the brief, the flash is the invitation one and the invitee is told once", async () => {
    const claim = await claimByTool(alice, { canary: BRIEF_CANARY });
    const mails = mailsTo(claim.address);
    const response = await post(
      `${requestPath(claim.requestId)}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    expect(response.status).toBe(303);
    expect(location(response)).toBe("/contacts?msg=invitation-confirmee");
    expect(await contactsBetween(alice.id, claim.inviteeId)).toBe(2);
    const message = await env.DB.prepare(
      "SELECT state, recipient_id, accepted_via FROM message WHERE id = ?1",
    )
      .bind(claim.messageId)
      .first<Record<string, unknown>>();
    expect(message).toMatchObject({
      state: "accepted",
      recipient_id: claim.inviteeId,
      accepted_via: "web",
    });
    expect(
      await countRows("message_key", "message_id = ?1", [claim.messageId]),
    ).toBe(1);
    const row = await invitationRow(claim.invitationId);
    expect(row?.state).toBe("confirmed");
    expect(row?.ciphertext).toBeNull();
    expect(
      await countRows(
        "notification",
        "kind = 'contact_confirmed' AND ref_id = ?1 AND user_id = ?2",
        [claim.requestId, claim.inviteeId],
      ),
    ).toBe(1);
    expect(
      await countRows(
        "notification",
        "kind = 'message_received' AND ref_id = ?1",
        [claim.messageId],
      ),
    ).toBe(0);
    // The one mail written to the invitee is the confirmation notice, sent after the answer.
    await vi.waitFor(() => expect(mailsTo(claim.address)).toBe(mails + 1));
  });

  it("never pushes the released brief to a browser: no arrival notice, no Web Push (D66)", async () => {
    const claim = await claimByTool(alice, { canary: BRIEF_CANARY });
    const keys = await newBrowserKeys();
    const parsed = await parseSubscription({
      endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID().replaceAll("-", "")}`,
      expirationTime: null,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
    });
    if (!parsed.ok) {
      throw new Error(`subscription refused: ${parsed.reason}`);
    }
    await upsertSubscription(env.DB, claim.inviteeId, parsed, Date.now());
    const realFetch = globalThis.fetch;
    const pushed: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : (input as Request).url;
      if (url.startsWith("https://")) {
        pushed.push(url);
        return new Response(null, { status: 201 });
      }
      return realFetch(input, init);
    });
    try {
      await confirmAndSettle(alice, claim);
      expect(pushed).toEqual([]);
      expect(
        await countRows(
          "notification",
          "user_id = ?1 AND kind = 'message_received'",
          [claim.inviteeId],
        ),
      ).toBe(0);
      // Positive control: a message sent to the same person afterwards, now a contact, is pushed.
      const sent = await callTool(alice.token, "send_message", {
        to: claim.address,
        ...sampleBrief(),
      });
      expect(sent.isError, sent.text).toBe(false);
      await vi.waitFor(() => expect(pushed).toHaveLength(1));
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("refuses: the invitation ends, the brief is erased in the batch, no contact and nothing is written to anyone", async () => {
    const claim = await claimByTool(alice, { canary: BRIEF_CANARY });
    const notices = await countRows("notification");
    const mails = mailsTo(claim.address);
    const before = Date.now();
    const response = await post(
      `${requestPath(claim.requestId)}/refuser`,
      {},
      { cookie: alice.cookie },
    );
    expect(response.status).toBe(303);
    expect(location(response)).toBe("/contacts?msg=invitation-non-confirmee");

    const request = await env.DB.prepare(
      "SELECT state, resolved_at FROM contact_invitation WHERE id = ?1",
    )
      .bind(claim.requestId)
      .first<{ state: string; resolved_at: number }>();
    expect(request?.state).toBe("rejected");
    const row = await invitationRow(claim.invitationId);
    expect(row?.state).toBe("sender_declined");
    expect(row?.ciphertext).toBeNull();
    expect(row?.wrap).toBeNull();
    expect(row?.wrap_ref).toBeNull();
    expect(row?.resolved_at).toBe(request?.resolved_at);
    expect(row?.erased_at).toBe(request?.resolved_at);
    expect(Number(row?.resolved_at)).toBeGreaterThanOrEqual(before);
    expect(await contactsBetween(alice.id, claim.inviteeId)).toBe(0);
    expect(await countRows("message", "id = ?1", [claim.messageId])).toBe(0);
    expect(await countRows("notification")).toBe(notices);
    expect(mailsTo(claim.address)).toBe(mails);
  });

  it("answers a second confirmation or refusal with a plain redirect and changes nothing", async () => {
    const confirmed = await claimByTool(alice);
    await post(
      `${requestPath(confirmed.requestId)}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    const refused = await claimByTool(alice);
    await post(
      `${requestPath(refused.requestId)}/refuser`,
      {},
      { cookie: alice.cookie },
    );
    const before = await tableSnapshot(tables);
    for (const [claim, action] of [
      [confirmed, "confirmer"],
      [confirmed, "refuser"],
      [refused, "refuser"],
      [refused, "confirmer"],
    ] as const) {
      const again = await post(
        `${requestPath(claim.requestId)}/${action}`,
        {},
        { cookie: alice.cookie },
      );
      expect(again.status).toBe(303);
      expect(location(again)).toBe("/contacts");
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("refuses a decision from another account or without the origin, and writes nothing", async () => {
    const claim = await claimByTool(alice);
    const stranger = await person("confirm-act-c", "Carole Autre");
    const before = await tableSnapshot(tables);
    for (const action of ["confirmer", "refuser"]) {
      const foreign = await post(
        `${requestPath(claim.requestId)}/${action}`,
        {},
        { cookie: stranger.cookie },
      );
      expect(foreign.status).toBe(303);
      expect(location(foreign)).toBe("/contacts");
      const noOrigin = await post(
        `${requestPath(claim.requestId)}/${action}`,
        {},
        { cookie: alice.cookie, withOrigin: false },
      );
      expect(noOrigin.status).toBe(403);
      const anonymous = await post(
        `${requestPath(claim.requestId)}/${action}`,
        {},
      );
      expect(anonymous.status).toBe(302);
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
    expect((await invitationRow(claim.invitationId))?.state).toBe("claimed");
  });

  it("sends the sender to the expired share page, on GET and on both POSTs, the second the claim runs out", async () => {
    const claim = await claimByTool(alice, { canary: BRIEF_CANARY });
    const soon = Date.now() + 120_000;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE brief_invitation SET expires_at = ?2 WHERE id = ?1",
      ).bind(claim.invitationId, soon),
      env.DB.prepare(
        "UPDATE contact_invitation SET expires_at = ?2 WHERE id = ?1",
      ).bind(claim.requestId, soon),
    ]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 240_000);
    const before = await tableSnapshot(tables);
    const share = `/partager/${claim.invitationId}`;
    const read = await page(requestPath(claim.requestId), alice.cookie);
    expect(read.response.status).toBe(303);
    expect(location(read.response)).toBe(share);
    for (const action of ["confirmer", "refuser"]) {
      const decided = await post(
        `${requestPath(claim.requestId)}/${action}`,
        {},
        { cookie: alice.cookie },
      );
      expect(decided.status).toBe(303);
      expect(location(decided)).toBe(share);
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
    const expired = await page(share, alice.cookie);
    expect(h1Of(expired.html)).toBe("Invitation expirée");
    vi.useRealTimers();
    expect((await invitationRow(claim.invitationId))?.state).toBe("claimed");
    expect(await contactsBetween(alice.id, claim.inviteeId)).toBe(0);
  });

  it("refuses to refuse a claim whose time ran out, at the function level", async () => {
    const claim = await claimByTool(alice);
    const past = Date.now() - 1000;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE brief_invitation SET expires_at = ?2 WHERE id = ?1",
      ).bind(claim.invitationId, past),
      env.DB.prepare(
        "UPDATE contact_invitation SET expires_at = ?2 WHERE id = ?1",
      ).bind(claim.requestId, past),
    ]);
    const view = await getInvitationRequestView(
      env.DB,
      claim.requestId,
      alice.id,
      Date.now(),
    );
    expect(view?.expired).toBe(true);
    expect(view?.invitationId).toBe(claim.invitationId);
    const result = await rejectInvitationRequest(
      env.DB,
      claim.requestId,
      alice.id,
      Date.now(),
    );
    expect(result.changed).toBe(false);
    const row = await invitationRow(claim.invitationId);
    expect(row?.state).toBe("claimed");
    expect(row?.ciphertext).not.toBeNull();
  });
});

describe("P44: silenced claims and plain requests", { timeout: 60_000 }, () => {
  let alice: Person;
  let bruno: Person;

  beforeAll(async () => {
    alice = await person("confirm-sil-a", "Alice Bloque");
    bruno = await person("confirm-sil-b", "Bruno Bloqué");
  });

  it("answers the phase-3 404 for a silenced claim and lets no decision change anything", async () => {
    const silenced = await seedClaimedInvitation({
      senderId: alice.id,
      inviteeId: bruno.id,
      silenced: true,
    });
    const tables = await allTables();
    const before = await tableSnapshot(tables);
    const { response, html } = await page(
      requestPath(silenced.requestId),
      alice.cookie,
    );
    expect(response.status).toBe(404);
    expect(h1Of(html)).toBe("Cette demande n'existe plus");
    for (const action of ["confirmer", "refuser"]) {
      const decided = await post(
        `${requestPath(silenced.requestId)}/${action}`,
        {},
        { cookie: alice.cookie },
      );
      expect(decided.status).toBe(303);
      expect(location(decided)).toBe("/contacts");
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("keeps the phase-3 page and outcomes for a request that did not come from an invitation", async () => {
    const requestId = `inv_${"b".repeat(22)}`;
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO contact_invitation
         (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at, claimed_at)
       VALUES (?1, ?2, ?3, 'claimed', ?4, ?5, ?6, ?5)`,
    )
      .bind(
        requestId,
        alice.id,
        "c".repeat(64),
        bruno.id,
        now,
        now + 7 * 24 * 3600 * 1000,
      )
      .run();
    const { response, html } = await page(requestPath(requestId), alice.cookie);
    const text = visible(html);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Confirmer ce contact ?");
    expect(text).toContain(
      "Vous pourrez vous envoyer des briefs l'un à l'autre.",
    );
    expect(text).not.toContain("Brief retenu");
    expect(text).not.toContain("À confirmer avant le");
    const confirm = html.indexOf(`/confirmer"`);
    const refuse = html.indexOf(`/refuser"`);
    expect(confirm).toBeGreaterThan(-1);
    expect(confirm).toBeLessThan(refuse);
    const decided = await post(
      `${requestPath(requestId)}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    expect(decided.status).toBe(303);
    expect(location(decided)).toBe("/contacts?msg=contact-confirme");
  });
});
