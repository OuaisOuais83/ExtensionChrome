// The two e-mails of the two-sided ending of an invitation (plan 06-10, INV-03, UI-SPEC « E-mails »,
// D66, ROADMAP SC1): the sender is asked to confirm the verified address that accepted, the invitee
// is told the brief is waiting once the sender confirmed. Same kinds and subjects as phase 3, one
// link each, no brief text, no chosen name. The platform never writes to an address that has not
// proven itself: the only mail an invited address gets before it has an account is the sign-in code
// it asked for. Expected copy is built from env.PRODUCT_NAME and env.PUBLIC_BASE_URL.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  dispatchNotification,
  notificationStatement,
} from "../src/core/notify.ts";
import {
  buildContactConfirmedMail,
  buildContactRequestMail,
} from "../src/email/notifications.ts";
import { type MailMessage, testOutbox } from "../src/email/sender.ts";
import { fr } from "../src/ui/page.tsx";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import {
  acceptInvitation,
  ageAccount,
  claimByTool,
  inviteByTool,
  mailsTo,
  proveMailbox,
  seedInvitation,
} from "./helpers/phase6.ts";
import { decode, freshEmail, page, post } from "./helpers/signin.ts";

const PRODUCT = env.PRODUCT_NAME;
const SITE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const BRIEF_CANARY = "CANARI-MAIL-BRIEF";
const NAME_CANARY = "Bruno Courrier Canari";
const REQUEST_SUBJECT = `Une personne a accepté votre invitation sur ${PRODUCT}`;
const CONFIRMED_SUBJECT = `Votre contact est confirmé sur ${PRODUCT}`;
const FOOTER = fr(
  `${PRODUCT} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
);

function randomId22(): string {
  return btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomHex64(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function mailsOf(to: string, subject: string): MailMessage[] {
  return testOutbox().filter(
    (message) => message.to === to && message.subject === subject,
  );
}

function urlsOf(text: string): string[] {
  return text.match(/https?:\/\/\S+/g) ?? [];
}

function hrefsOf(html: string): string[] {
  return [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "");
}

// A mail that is not a sign-in code is held to the content rules of D66.
function expectNoContent(mail: MailMessage): void {
  for (const part of [mail.text, mail.html, mail.subject]) {
    expect(part.includes(BRIEF_CANARY)).toBe(false);
    expect(part.includes(NAME_CANARY)).toBe(false);
  }
}

describe("the invitation variants of the contact e-mails", {
  timeout: 60_000,
}, () => {
  let alice: ClaudeAccount;
  let address: string;
  let requestId: string;
  let invitationId: string;
  let inviteeId: string;
  let inviteeCookie: string;
  let requestMail: MailMessage;
  let confirmedMail: MailMessage;

  beforeAll(async () => {
    alice = await accountWithClaude("mail-a", "Alice Courrier");
    await ageAccount(alice.id);
    address = freshEmail("mail-invitee");
    const invited = await inviteByTool(alice, address, BRIEF_CANARY);
    invitationId = invited.invitationId;
    // The landing, the wrong address and the right address: nothing is written to the address
    // before the person asks for a code, and then only that code.
    expect((await page(`/i/${invited.token}`)).response.status).toBe(200);
    expect(mailsTo(address)).toBe(0);
    inviteeCookie = await proveMailbox(invited.token, address, NAME_CANARY);
    expect(mailsTo(address)).toBe(1);
    expect((await acceptInvitation(inviteeCookie, invited.token)).status).toBe(
      303,
    );
    const claimed = await env.DB.prepare(
      "SELECT request_id, claimed_by FROM brief_invitation WHERE id = ?1",
    )
      .bind(invitationId)
      .first<{ request_id: string; claimed_by: string }>();
    requestId = String(claimed?.request_id);
    inviteeId = String(claimed?.claimed_by);
    await vi.waitFor(() =>
      expect(
        mailsOf(alice.email, REQUEST_SUBJECT).filter((mail) =>
          mail.text.includes(requestId),
        ),
      ).toHaveLength(1),
    );
    requestMail = mailsOf(alice.email, REQUEST_SUBJECT).filter((mail) =>
      mail.text.includes(requestId),
    )[0] as MailMessage;
  });

  it("tells the sender which verified address accepted, with one link to the request page and no content", () => {
    const lines = requestMail.text.split("\n");
    expect(lines).toEqual([
      "Bonjour,",
      "",
      fr(
        `${address} a accepté votre invitation. Cette adresse a été vérifiée par ${PRODUCT}.`,
      ),
      "",
      fr(
        "Le brief que vous lui avez envoyé ne lui est remis qu'après votre confirmation. Pour confirmer ou refuser, ouvrez cette page :",
      ),
      "",
      `${SITE}/contacts/demandes/${requestId}`,
      "",
      fr(
        "Vous ne reconnaissez pas cette adresse ? Refusez la demande : le brief sera effacé sans être remis.",
      ),
      "",
      FOOTER,
      "",
    ]);
    expect(urlsOf(requestMail.text)).toEqual([
      `${SITE}/contacts/demandes/${requestId}`,
    ]);
    expect(hrefsOf(requestMail.html)).toEqual([
      `${SITE}/contacts/demandes/${requestId}`,
    ]);
    expect(
      decode(requestMail.html).includes("Cette adresse a été vérifiée par"),
    ).toBe(true);
    expect(
      requestMail.html.includes("Vous ne reconnaissez pas cette adresse"),
    ).toBe(true);
    expectNoContent(requestMail);
    expect(Object.keys(requestMail).sort()).toEqual(
      ["html", "idempotencyKey", "subject", "text", "to"].sort(),
    );
  });

  it("tells the invitee, once the sender confirmed, that the message waits, with one link to the guide and no content", async () => {
    const confirmed = await post(
      `/contacts/demandes/${requestId}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    expect(confirmed.status).toBe(303);
    await vi.waitFor(() =>
      expect(mailsOf(address, CONFIRMED_SUBJECT)).toHaveLength(1),
    );
    confirmedMail = mailsOf(address, CONFIRMED_SUBJECT)[0] as MailMessage;
    expect(confirmedMail.text.split("\n")).toEqual([
      "Bonjour,",
      "",
      fr(
        `${alice.email} a confirmé : vous êtes maintenant en contact, et son message vous attend.`,
      ),
      "",
      fr("Pour le lire ici ou dans votre Claude, ouvrez cette page :"),
      "",
      `${SITE}/premiers-pas/${invitationId}`,
      "",
      "Le texte du message n'est pas inclus dans cet e-mail.",
      "",
      FOOTER,
      "",
    ]);
    expect(urlsOf(confirmedMail.text)).toEqual([
      `${SITE}/premiers-pas/${invitationId}`,
    ]);
    expect(hrefsOf(confirmedMail.html)).toEqual([
      `${SITE}/premiers-pas/${invitationId}`,
    ]);
    expectNoContent(confirmedMail);
    // No arrival notice for the brief itself: the confirmation notice is the only one.
    expect(await countRows("notification", "user_id = ?1", [inviteeId])).toBe(
      1,
    );
  });

  it("writes to the invited address the sign-in code it asked for and the confirmation, nothing else", () => {
    const toInvitee = testOutbox().filter((mail) => mail.to === address);
    expect(toInvitee.map((mail) => /^\d{6} /.test(mail.subject))).toEqual([
      true,
      false,
    ]);
    expect(toInvitee[1]?.subject).toBe(CONFIRMED_SUBJECT);
    // Nothing the platform wrote, to anyone, carries the brief or the chosen name.
    for (const mail of testOutbox().filter(
      (candidate) => candidate.to === address || candidate.to === alice.email,
    )) {
      if (/^\d{6} /.test(mail.subject)) {
        continue;
      }
      expectNoContent(mail);
    }
  });
});

describe("the contact e-mails outside an invitation", {
  timeout: 60_000,
}, () => {
  let alice: Person;
  let bruno: Person;

  beforeAll(async () => {
    alice = await person("mail-plain-a", "Alice Simple");
    bruno = await person("mail-plain-b", "Bruno Simple");
  });

  async function plainRequest(): Promise<string> {
    const id = `inv_${randomId22()}`;
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO contact_invitation
         (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at, claimed_at)
       VALUES (?1, ?2, ?3, 'claimed', ?4, ?5, ?6, ?5)`,
    )
      .bind(id, alice.id, randomHex64(), bruno.id, now, now + 86_400_000)
      .run();
    return id;
  }

  function announce(
    kind: "contact_request" | "contact_confirmed",
    refId: string,
    userId: string,
    actorId: string,
  ): D1PreparedStatement {
    return notificationStatement(env.DB, {
      id: `ntf_${randomId22()}`,
      kind,
      refId,
      userId,
      actorId,
      now: Date.now(),
    });
  }

  it("keeps the phase-3 request mail byte for byte for a plain request", async () => {
    const id = await plainRequest();
    const notice = announce("contact_request", id, alice.id, bruno.id);
    await env.DB.batch([notice]);
    const row = await env.DB.prepare(
      "SELECT id FROM notification WHERE kind = 'contact_request' AND ref_id = ?1",
    )
      .bind(id)
      .first<{ id: string }>();
    await dispatchNotification(env, String(row?.id));
    const sent = mailsOf(alice.email, REQUEST_SUBJECT).filter((mail) =>
      mail.text.includes(id),
    );
    expect(sent).toHaveLength(1);
    const expected = buildContactRequestMail({
      productName: PRODUCT,
      baseUrl: env.PUBLIC_BASE_URL,
      to: alice.email,
      inviteeEmail: bruno.email,
      invitationId: id,
    });
    expect(sent[0]?.text === expected.text).toBe(true);
    expect(sent[0]?.html === expected.html).toBe(true);
    expect(sent[0]?.text.includes("Cette adresse a été vérifiée")).toBe(false);
  });

  it("keeps the phase-3 confirmation mail byte for byte for a plain request", async () => {
    const id = await plainRequest();
    await env.DB.prepare(
      "UPDATE contact_invitation SET state = 'confirmed', resolved_at = ?2 WHERE id = ?1",
    )
      .bind(id, Date.now())
      .run();
    await env.DB.batch([announce("contact_confirmed", id, bruno.id, alice.id)]);
    const row = await env.DB.prepare(
      "SELECT id FROM notification WHERE kind = 'contact_confirmed' AND ref_id = ?1",
    )
      .bind(id)
      .first<{ id: string }>();
    await dispatchNotification(env, String(row?.id));
    const sent = mailsOf(bruno.email, CONFIRMED_SUBJECT);
    expect(sent.length).toBeGreaterThan(0);
    const expected = buildContactConfirmedMail({
      productName: PRODUCT,
      baseUrl: env.PUBLIC_BASE_URL,
      to: bruno.email,
      inviterEmail: alice.email,
    });
    const last = sent.at(-1);
    expect(last?.text === expected.text).toBe(true);
    expect(last?.html === expected.html).toBe(true);
    expect(last?.text.includes("/premiers-pas/")).toBe(false);
  });

  it("writes no request mail for a claim the sender had silenced", async () => {
    const dana = await person("mail-sil-a", "Dana Bloqueuse");
    const bob = await person("mail-sil-b", "Bob Bloqué");
    await insertContactPair(dana.id, bob.id);
    await env.DB.prepare(
      "UPDATE contact SET status = 'blocked', status_at = ?3 WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(dana.id, bob.id, Date.now())
      .run();
    const seeded = await seedInvitation({
      senderId: dana.id,
      address: bob.email,
    });
    const mails = testOutbox().length;
    const accepted = await acceptInvitation(bob.cookie, seeded.token);
    expect(accepted.status).toBe(303);
    const request = await env.DB.prepare(
      "SELECT request_id FROM brief_invitation WHERE id = ?1",
    )
      .bind(seeded.id)
      .first<{ request_id: string }>();
    expect(
      await countRows("notification", "ref_id = ?1", [
        String(request?.request_id),
      ]),
    ).toBe(0);
    expect(
      mailsOf(dana.email, REQUEST_SUBJECT).filter((mail) =>
        mail.text.includes(String(request?.request_id)),
      ),
    ).toHaveLength(0);
    expect(testOutbox().length).toBe(mails);
  });
});

// A second journey proves the outbox scan over a whole path without the helpers hiding a step.
describe("the invited address before it has an account", {
  timeout: 60_000,
}, () => {
  it("receives nothing from the platform until the person asks for a code", async () => {
    const alice = await accountWithClaude("mail-scan-a", "Alice Balayage");
    await ageAccount(alice.id);
    const claim = await claimByTool(alice, { canary: BRIEF_CANARY });
    const toInvitee = testOutbox().filter((mail) => mail.to === claim.address);
    // Exactly one mail, and it is the sign-in code the person requested.
    expect(toInvitee).toHaveLength(1);
    expect(/^\d{6} /.test(toInvitee[0]?.subject ?? "")).toBe(true);
  });
});
