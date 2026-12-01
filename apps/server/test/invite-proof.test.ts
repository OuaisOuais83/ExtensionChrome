// The proof of the mailbox before anything is shown (plan 06-04, UI-SPEC P33b and P34, decision
// P18). A request for a code answers the same page whether the typed address is the invited one,
// another one or no address at all; only the per-IP limit, taken before the invitation is read,
// answers differently. The code page keeps its invitation wording in every error state. Large
// HTML strings are compared as booleans, never as a diff.
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { INVITE_LIMITS } from "../src/core/invite/config.ts";
import { invitationRow, mailsTo, seedInvitation } from "./helpers/phase6.ts";
import {
  codeSentTo,
  decode,
  freshEmail,
  freshIp,
  h1Of,
  page,
  post,
  signIn,
} from "./helpers/signin.ts";

const MARKER = "@@TYPED@@";
const RATE_LIMITED =
  "Trop de demandes pour le moment. Patientez une minute, puis recommencez.";

function wrongCodeFor(email: string): string {
  return codeSentTo(email) === "000000" ? "111111" : "000000";
}

// A page with the typed address (escaped as it is in the HTML) replaced by a marker.
function withoutTyped(html: string, typed: string): string {
  return html.split(typed).join(MARKER);
}

describe("the proof request", { timeout: 60_000 }, () => {
  let senderId: string;

  beforeAll(async () => {
    const sender = await signIn(freshEmail("proof-sender"));
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(sender.email)
      .first<{ id: string }>();
    senderId = row?.id ?? "";
    expect(senderId).not.toBe("");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers the same page for the invited address, another address and a malformed one, and mails only the first", async () => {
    const invited = await seedInvitation({ senderId });
    const other = freshEmail("proof-other");
    const malformed = "pas-une-adresse";
    const answers: { typed: string; status: number; html: string }[] = [];
    for (const typed of [invited.address, other, malformed]) {
      const response = await post(`/i/${invited.token}/code`, { email: typed });
      answers.push({
        typed,
        status: response.status,
        html: await response.text(),
      });
    }
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    const [first, second, third] = answers;
    const normalised = answers.map((answer) =>
      withoutTyped(answer.html, answer.typed),
    );
    expect(normalised[0] === normalised[1]).toBe(true);
    expect(normalised[0] === normalised[2]).toBe(true);
    expect(h1Of(first?.html ?? "")).toBe("Entrez votre code");
    expect(
      first?.html.includes(
        `<title>Entrez votre code — ${env.PRODUCT_NAME}</title>`,
      ),
    ).toBe(true);

    expect(mailsTo(invited.address)).toBe(1);
    expect(mailsTo(other)).toBe(0);
    expect(second?.typed).toBe(other);
    expect(third?.typed).toBe(malformed);
    expect((await invitationRow(invited.id))?.otp_sends).toBe(1);
  });

  it("shows the code page of the invitation with its notice, hidden fields and links", async () => {
    const invited = await seedInvitation({ senderId });
    const { token, address } = invited;
    const response = await post(`/i/${token}/code`, { email: address });
    const html = await response.text();
    const text = decode(html);
    expect(h1Of(html)).toBe("Entrez votre code");
    expect(text).toContain(
      `Si ${address} est bien l'adresse de cette invitation, nous venons d'y envoyer un code à 6 chiffres. Il est valable 10 minutes.`,
    );
    expect(text).toContain("Rien reçu ?");
    expect(text).toContain(
      `Après ${INVITE_LIMITS.maxOtpSends} demandes, ce lien n'envoie plus de code`,
    );
    // The verification goes to the phase-2 route, with the address and the link to come back to.
    expect(html).toContain('<form method="post" action="/connexion/code">');
    expect(html).toContain(`name="next" value="/i/${token}"`);
    expect(html).toContain(`name="email" value="${address}"`);
    expect(text).toContain("Vérifier le code");
    expect(text).toContain("Code à 6 chiffres");
    expect(text).toContain(
      `Il se trouve dans l'e-mail de connexion ${env.PRODUCT_NAME} le plus récent.`,
    );
    // A new code goes to the link's own route; changing the address never carries the address.
    expect(html).toContain(`<form method="post" action="/i/${token}/code">`);
    expect(text).toContain("Renvoyer un code");
    expect(html).toContain(`href="/i/${token}"`);
    expect(text).toContain("Changer d'adresse e-mail");
    for (const attribute of html.match(/(?:href|action)="[^"]*"/g) ?? []) {
      expect(attribute.includes("@")).toBe(false);
      expect(attribute.includes("email=")).toBe(false);
    }
    expect(html.match(/btn--primary/g)?.length).toBe(1);

    const resent = decode(
      await (
        await post(`/i/${token}/code`, { email: address, resend: "1" })
      ).text(),
    );
    expect(resent).toContain(
      `Si ${address} est bien l'adresse de cette invitation, un nouveau code vient d'y être envoyé.`,
    );
  });

  it("renders a 254-character typed address inside an element that wraps it", async () => {
    const invited = await seedInvitation({ senderId });
    const long = `${"x".repeat(240)}@relay.invalid`;
    expect(long.length).toBe(254);
    const response = await post(`/i/${invited.token}/code`, { email: long });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain(`<p class="account-email">`);
    expect(html.includes(long)).toBe(true);
    const lead = /<p class="account-email">([^<]*)<\/p>/.exec(html)?.[1] ?? "";
    expect(decode(lead).includes(long)).toBe(true);
  });

  it("sends five codes per invitation at most, and the sixth page looks like the fifth", async () => {
    const invited = await seedInvitation({ senderId });
    const pages: string[] = [];
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const response = await post(`/i/${invited.token}/code`, {
        email: invited.address,
      });
      expect(response.status).toBe(200);
      pages.push(await response.text());
    }
    expect(mailsTo(invited.address)).toBe(INVITE_LIMITS.maxOtpSends);
    expect((await invitationRow(invited.id))?.otp_sends).toBe(
      INVITE_LIMITS.maxOtpSends,
    );
    expect(pages[5] === pages[4]).toBe(true);
  });

  it("refuses the eleventh request of one address within a minute before looking at the invitation", async () => {
    const real = await seedInvitation({ senderId });
    const unknown = "d".repeat(40);
    const minute = Math.floor(Date.now() / 60_000) * 60_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(minute + 1000);

    const refusals: Record<
      string,
      { status: number; html: string; wait: string | null }
    > = {};
    const ips = { real: "203.0.113.81", unknown: "203.0.113.82" };
    for (const [name, token, ip] of [
      ["real", real.token, ips.real],
      ["unknown", unknown, ips.unknown],
    ] as const) {
      for (
        let attempt = 1;
        attempt <= INVITE_LIMITS.ipPerMinute;
        attempt += 1
      ) {
        const response = await post(
          `/i/${token}/code`,
          { email: freshEmail("proof-ip") },
          { ip },
        );
        // A real link answers the code page; an unknown one the neutral page: both before the limit.
        expect(response.status).toBe(name === "real" ? 200 : 404);
        await response.text();
      }
      const eleventh = await post(
        `/i/${token}/code`,
        { email: freshEmail("proof-ip") },
        { ip },
      );
      refusals[name] = {
        status: eleventh.status,
        html: await eleventh.text(),
        wait: eleventh.headers.get("Retry-After"),
      };
    }
    for (const refusal of Object.values(refusals)) {
      expect(refusal.status).toBe(429);
      expect(Number(refusal.wait)).toBeGreaterThanOrEqual(1);
      expect(Number(refusal.wait)).toBeLessThanOrEqual(60);
      expect(h1Of(refusal.html)).toBe("Un message vous attend");
      expect(decode(refusal.html)).toContain(RATE_LIMITED);
    }
    // The refusal is the same for a link that exists and one that does not.
    const same =
      withoutTyped(refusals.real?.html ?? "", real.token) ===
      withoutTyped(refusals.unknown?.html ?? "", unknown);
    expect(same).toBe(true);

    // A new minute opens a new window.
    vi.setSystemTime(minute + 61_000);
    const later = await post(
      `/i/${real.token}/code`,
      { email: freshEmail("proof-ip") },
      { ip: ips.real },
    );
    expect(later.status).toBe(200);

    // The bucket holds a digest, never the address.
    const keys = await env.DB.prepare(
      "SELECT key FROM rate_bucket WHERE key LIKE 'inv_ip:%'",
    ).all<{ key: string }>();
    expect(keys.results.length).toBeGreaterThanOrEqual(2);
    for (const { key } of keys.results) {
      expect(/^inv_ip:[0-9a-f]{32}$/.test(key)).toBe(true);
      expect(key.includes("203.0.113")).toBe(false);
    }
  });

  it("refuses a post from another origin before anything else", async () => {
    const invited = await seedInvitation({ senderId });
    const response = await post(
      `/i/${invited.token}/code`,
      { email: invited.address },
      { withOrigin: false },
    );
    expect(response.status).toBe(403);
    expect(mailsTo(invited.address)).toBe(0);
  });
});

describe("the code page keeps its invitation wording", {
  timeout: 60_000,
}, () => {
  let senderId: string;

  beforeAll(async () => {
    const sender = await signIn(freshEmail("proof-var-sender"));
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(sender.email)
      .first<{ id: string }>();
    senderId = row?.id ?? "";
  });

  function expectInvitationVariant(html: string, token: string): void {
    expect(h1Of(html)).toBe("Entrez votre code");
    expect(decode(html)).toContain("Rien reçu ?");
    expect(html).toContain('<p class="alert-lead">Rien reçu');
    expect(html).toContain(`href="/i/${token}"`);
    expect(html).not.toContain("Étape 2 sur 2");
    expect(html).not.toContain("/connexion?email=");
    expect(html).not.toContain('action="/connexion/email"');
  }

  async function requested(): Promise<{
    token: string;
    address: string;
    id: string;
  }> {
    const invited = await seedInvitation({ senderId });
    const response = await post(`/i/${invited.token}/code`, {
      email: invited.address,
    });
    expect(response.status).toBe(200);
    expect(codeSentTo(invited.address)).toMatch(/^[0-9]{6}$/);
    return invited;
  }

  it("keeps the variant on a wrong code and the phase-2 page on any other destination", async () => {
    const { token, address } = await requested();
    const next = `/i/${token}`;
    const wrong = await post("/connexion/code", {
      email: address,
      code: wrongCodeFor(address),
      next,
    });
    const html = await wrong.text();
    expect(wrong.status).toBe(400);
    expectInvitationVariant(html, token);
    const text = decode(html);
    expect(text).toContain("Code incorrect.");
    expect(text).toContain("Ce code n'est pas le bon.");
    expect(text).toContain("Vérifier le code");
    expect(html).toContain(`name="next" value="/i/${token}"`);
    expect(html).toContain(`<form method="post" action="/i/${token}/code">`);

    // The same mistake with another destination is the unchanged phase-2 page.
    const plain = await post("/connexion/code", {
      email: address,
      code: wrongCodeFor(address),
      next: "/contacts",
    });
    const plainHtml = await plain.text();
    expect(plain.status).toBe(400);
    expect(plainHtml).toContain("Étape 2 sur 2");
    expect(plainHtml).toContain('action="/connexion/email"');
    expect(decode(plainHtml)).toContain("Se connecter");
    expect(decode(plainHtml)).not.toContain("Vérifier le code");
    expect(plainHtml).not.toContain('<p class="alert-lead">Rien reçu');
  });

  it("keeps the variant when the code is locked, with a new code posted to the link", async () => {
    const { token, address } = await requested();
    let last: Response | undefined;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      last = await post("/connexion/code", {
        email: address,
        code: wrongCodeFor(address),
        next: `/i/${token}`,
      });
    }
    const html = (await last?.text()) ?? "";
    const text = decode(html);
    expect(last?.status).toBe(403);
    expectInvitationVariant(html, token);
    expect(text).toContain("Trop d'essais : ce code n'est plus valable.");
    expect(html).not.toMatch(/<input[^>]*name="code"/);
    expect(text).toContain("Recevoir un nouveau code");
    expect(html).toContain(`<form method="post" action="/i/${token}/code">`);
    expect(html).toMatch(/<input[^>]*name="email"/);
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    expect(text).not.toContain("Renvoyer un code");
  });

  it("keeps the variant when the code has expired", async () => {
    const { token, address } = await requested();
    const moved = await env.DB.prepare(
      'update verification set "expiresAt" = ? where identifier like ?',
    )
      .bind(new Date(Date.now() - 60_000).toISOString(), `%${address}%`)
      .run();
    expect(moved.meta.changes).toBe(1);
    const response = await post("/connexion/code", {
      email: address,
      code: codeSentTo(address),
      next: `/i/${token}`,
    });
    const html = await response.text();
    expect(response.status).toBe(400);
    expectInvitationVariant(html, token);
    expect(decode(html)).toContain("Ce code a expiré.");
    expect(decode(html)).toContain("Recevoir un nouveau code");
    expect(html).toContain(`<form method="post" action="/i/${token}/code">`);
  });

  it("keeps the variant, with the code field, when too many tries are made from one address", async () => {
    const { token, address } = await requested();
    const ip = freshIp();
    let last: Response | undefined;
    for (let attempt = 0; attempt < 8 && last?.status !== 429; attempt += 1) {
      last = await post(
        "/connexion/code",
        { email: address, code: "123456", next: `/i/${token}` },
        { ip },
      );
    }
    const html = (await last?.text()) ?? "";
    expect(last?.status).toBe(429);
    expect(Number(last?.headers.get("retry-after"))).toBeGreaterThan(0);
    expectInvitationVariant(html, token);
    expect(decode(html)).toContain(
      "Trop de tentatives. Patientez une minute avant de réessayer.",
    );
    expect(html).toMatch(/<input[^>]*name="code"/);
  });

  it("creates the account at the code and nothing else: no contact request and the invitation still pending", async () => {
    const { token, address, id } = await requested();
    const count = async () =>
      (
        await env.DB.prepare(
          'SELECT count(*) AS n FROM "user" WHERE "email" = ?1',
        )
          .bind(address)
          .first<{ n: number }>()
      )?.n ?? -1;
    expect(await count()).toBe(0);
    const verified = await post(
      "/connexion/code",
      { email: address, code: codeSentTo(address), next: `/i/${token}` },
      { ip: freshIp() },
    );
    expect(verified.status).toBe(302);
    expect(verified.headers.get("Location")).toContain("/bienvenue");
    expect(await count()).toBe(1);
    const row = await invitationRow(id);
    expect(row?.state).toBe("pending");
    expect(row?.claimed_by).toBeNull();
    expect(row?.request_id).toBeNull();
    const requests = await env.DB.prepare(
      "SELECT count(*) AS n FROM contact_invitation WHERE inviter_id = ?1",
    )
      .bind(senderId)
      .first<{ n: number }>();
    expect(requests?.n).toBe(0);
  });
});

describe("the sign-in deltas", { timeout: 60_000 }, () => {
  const token = "c".repeat(40);

  it("explains an invitation on the sign-in page, and only for a link under /i/", async () => {
    const invitation = decode((await page(`/connexion?next=/i/${token}`)).html);
    expect(invitation).toContain(
      "Vous avez reçu une invitation avec un message. Connectez-vous avec l'adresse e-mail à laquelle elle vous a été envoyée.",
    );
    const contact = decode(
      (await page(`/connexion?next=/invitations/${"a".repeat(43)}`)).html,
    );
    expect(contact).toContain(
      "Vous avez reçu une invitation à devenir contact.",
    );
    expect(contact).not.toContain("avec un message");
    const other = decode((await page("/connexion?next=/contacts")).html);
    expect(other).not.toContain("avec un message");
  });

  it("adds one sentence to the name step for a person who comes from a link, and none otherwise", async () => {
    const fresh = await signIn(freshEmail("proof-welcome"));
    const sentence =
      "Ce nom sera visible par la personne qui vous a invité(e) et par vos futurs contacts.";
    const invited = await page(`/bienvenue?next=/i/${token}`, fresh.cookie);
    expect(invited.response.status).toBe(200);
    expect(invited.text).toContain(sentence);
    expect(invited.text).toContain(
      "Ce nom s'affiche pour confirmer à quel compte votre Claude est relié.",
    );
    const plain = await page("/bienvenue?next=/contacts", fresh.cookie);
    expect(plain.response.status).toBe(200);
    expect(plain.text).not.toContain(sentence);
  });
});
