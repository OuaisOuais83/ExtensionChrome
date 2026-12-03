// The invited person's page before any proof (plan 06-04, UI-SPEC P33, the neutral ended page, the
// own-invitation page and P41). A stranger holding the link is shown exactly five allow-listed
// facts and no address; every dead link answers one body; nothing under /i/ exists while the
// invitations are closed. Large HTML strings are compared as booleans, never as a diff.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.ts";
import { INVITE_LIMITS } from "../src/core/invite/config.ts";
import { fmtDuration } from "../src/core/policy/egress.ts";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import { accountWithClaude, type ClaudeAccount } from "./helpers/phase3.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  acceptInvitation,
  allTables,
  invitationRow,
  inviteByTool,
  proveMailbox,
  seedInvitation,
} from "./helpers/phase6.ts";
import {
  decode,
  freshEmail,
  freshIp,
  h1Of,
  page,
  signIn,
} from "./helpers/signin.ts";

const NEUTRAL_H1 = "Cette invitation a pris fin";
const TITLE = `Un message vous attend — ${env.PRODUCT_NAME}`;
const ADDRESS = /[^\s@<>"]+@[^\s@<>"]+/g;

function textOf(fragment: string): string {
  return decode(fragment.replace(/<[^>]+>/g, "")).trim();
}

// The rows of the first facts list of a page, in order.
function factsOf(
  html: string,
): { term: string; detail: string; raw: string }[] {
  const list = /<dl class="facts">([\s\S]*?)<\/dl>/.exec(html)?.[1] ?? "";
  return [...list.matchAll(/<dt>([\s\S]*?)<\/dt><dd>([\s\S]*?)<\/dd>/g)].map(
    (match) => ({
      term: textOf(match[1] ?? ""),
      detail: textOf(match[2] ?? ""),
      raw: match[2] ?? "",
    }),
  );
}

// Every e-mail-shaped string of a page: the example in the placeholder of the address field is
// the product's own sample text, not an address, so that one attribute is left out.
function addressesIn(html: string): string[] {
  return html.replace(/placeholder="[^"]*"/g, "").match(ADDRESS) ?? [];
}

function ownAccountOf(html: string): { inside: string; rest: string } {
  const match =
    /<span class="account-email" data-own-account="">([\s\S]*?)<\/span>/.exec(
      html,
    );
  return {
    inside: decode(match?.[1] ?? ""),
    rest: html.replace(
      /<span class="account-email" data-own-account="">[\s\S]*?<\/span>/,
      "",
    ),
  };
}

function ruleOf(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

describe("the landing before proof", { timeout: 60_000 }, () => {
  let alice: ClaudeAccount;
  let token: string;
  let invitationId: string;
  const CANARY = "CANARY-06-LAND";

  beforeAll(async () => {
    alice = await accountWithClaude("land-a", "Alice Landing");
    const invited = await inviteByTool(
      alice,
      freshEmail("land-invitee"),
      CANARY,
    );
    token = invited.token;
    invitationId = invited.invitationId;
  });

  it("shows the five allow-listed facts in order, the sender's name only in the untrusted box and no address", async () => {
    const { response, html, text } = await page(`/i/${token}`);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Un message vous attend");
    expect(html).toContain(`<title>${TITLE}</title>`);
    expect(text).toContain("Ce que nous pouvons vous montrer pour l'instant");

    const facts = factsOf(html);
    expect(facts.map((fact) => fact.term)).toEqual([
      "Nom choisi par l'expéditeur, non vérifié",
      "Contenu",
      "Taille",
      "Envoyé le",
      "Lien valable jusqu'au",
    ]);
    expect(facts[0]?.detail).toBe("Alice Landing");
    expect(facts[0]?.raw).toContain("untrusted--inline");
    expect(facts[1]?.detail).toBe("Un brief, en texte");
    const size = (await invitationRow(invitationId))?.size_chars ?? 0;
    expect(/^[\d ]+ caractères?$/.test(facts[2]?.detail ?? "")).toBe(true);
    expect(facts[2]?.detail.replace(/\D/g, "")).toBe(String(size));

    // The name appears nowhere else; the brief, the sender's address and the title never do.
    const withoutBox = html.replace(
      /<span class="untrusted untrusted--inline"[\s\S]*?<\/span>/,
      "",
    );
    expect(withoutBox.includes("Alice Landing")).toBe(false);
    expect(html.includes(CANARY)).toBe(false);
    expect(html.includes(alice.email)).toBe(false);
    expect(addressesIn(html)).toEqual([]);
    expect(html).not.toContain("mailto:");
    expect(html.match(/btn--primary/g)?.length).toBe(1);
  });

  it("asks for the address with the full set of field attributes and says what happens next", async () => {
    const { html, text } = await page(`/i/${token}`);
    const input = /<input[^>]*id="email"[^>]*>/.exec(html)?.[0] ?? "";
    for (const attribute of [
      'type="email"',
      'name="email"',
      'autocomplete="email"',
      'inputmode="email"',
      'autocapitalize="none"',
      'spellcheck="false"',
      "required",
      'maxlength="254"',
      'placeholder="prenom@exemple.fr"',
    ]) {
      expect(input).toContain(attribute);
    }
    expect(html).toContain(`<form method="post" action="/i/${token}/code">`);
    expect(text).toContain("Recevoir le code");
    expect(text).toContain("Ouvrir le message");

    // The notice states the retention built from the limits, and the way to know more.
    const kept = fmtDuration(
      INVITE_LIMITS.linkTtlMs + INVITE_LIMITS.purgeGraceMs,
    );
    expect(text).toContain(`effacée au plus tard ${kept} après l'envoi`);
    expect(text).not.toContain("À VALIDER");
    expect(html).toContain('href="/securite#invitations"');
    expect(text).toContain("En savoir plus sur vos données");

    // The way out: two equal secondary links, refuse first.
    expect(text).toContain("Vous ne voulez pas de ce message ?");
    const refuse = html.indexOf(`href="/i/${token}/refuser"`);
    const report = html.indexOf(`href="/i/${token}/signaler"`);
    expect(refuse).toBeGreaterThan(0);
    expect(report).toBeGreaterThan(refuse);
    expect(text).toContain("Refuser l'invitation");
    expect(text).toContain("Signaler l'invitation");
  });

  it("points to the other assistants after the explanation and before the way out (D177)", async () => {
    const { html, text } = await page(`/i/${token}`);
    expect(text).toContain(
      `Votre assistant n'est pas Claude ? ${env.PRODUCT_NAME} marche aussi avec ChatGPT et Le Chat.`,
    );
    expect(text).toContain("Voir les autres assistants");
    expect(html.split('href="/assistants"').length - 1).toBe(1);
    const other = html.indexOf('href="/assistants"');
    expect(other).toBeGreaterThan(html.indexOf('href="/securite#invitations"'));
    expect(other).toBeLessThan(html.indexOf(`href="/i/${token}/refuser"`));
    // No new button: the page keeps its single primary.
    expect(html.match(/btn--primary/g)?.length).toBe(1);
  });

  it("omits the name row when the sender has no display name and keeps the four other facts", async () => {
    await env.DB.prepare('UPDATE "user" SET "name" = \'\' WHERE "id" = ?1')
      .bind(alice.id)
      .run();
    try {
      const { response, html } = await page(`/i/${token}`);
      expect(response.status).toBe(200);
      expect(factsOf(html).map((fact) => fact.term)).toEqual([
        "Contenu",
        "Taille",
        "Envoyé le",
        "Lien valable jusqu'au",
      ]);
      expect(html).not.toContain("untrusted--inline");
    } finally {
      await env.DB.prepare('UPDATE "user" SET "name" = ?2 WHERE "id" = ?1')
        .bind(alice.id, "Alice Landing")
        .run();
    }
  });

  it("shows a visitor signed in with another address a notice with that address only, and a way to sign out", async () => {
    const carol = await signIn(freshEmail("land-carol"));
    const { response, html } = await page(`/i/${token}`, carol.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Un message vous attend");
    const { inside, rest } = ownAccountOf(html);
    expect(inside).toBe(carol.email);
    expect(addressesIn(rest)).toEqual([]);
    expect(addressesIn(html)).toEqual([carol.email]);
    expect(decode(html)).toContain(
      "Si ce message a été envoyé à une autre de vos adresses",
    );
    expect(html).toContain('<form method="post" action="/deconnexion">');
    expect(html).toContain(`name="next" value="/i/${token}"`);
    expect(decode(html)).toContain("Se déconnecter");
    // Never the decision page, whatever the session.
    expect(html).not.toContain("/accepter");
    expect(factsOf(html).length).toBe(5);
  });

  it("offers Google only when it is configured", async () => {
    const withGoogle = await page(`/i/${token}`);
    expect(withGoogle.html).toContain(
      `href="/connexion/google?next=%2Fi%2F${token}"`,
    );
    expect(withGoogle.text).toContain("Continuer avec Google");
    expect(withGoogle.html).toContain('class="divider"');
    expect(withGoogle.html.indexOf("</form>")).toBeLessThan(
      withGoogle.html.indexOf("Continuer avec Google"),
    );

    const without = await app.request(
      `${BASE}/i/${token}`,
      { headers: { Accept: "text/html" } },
      { ...env, GOOGLE_CLIENT_ID: "" },
    );
    const html = await without.text();
    expect(without.status).toBe(200);
    expect(html).toContain("Recevoir le code");
    expect(html).not.toContain("Continuer avec Google");
    expect(html).not.toContain('class="divider"');
    expect(html).not.toContain("/connexion/google");
  });

  it("wraps an 80-character name and long values: the rules are in the stylesheet", async () => {
    const long = "Nom-très-long-".repeat(5).slice(0, 80);
    await env.DB.prepare('UPDATE "user" SET "name" = ?2 WHERE "id" = ?1')
      .bind(alice.id, long)
      .run();
    try {
      const { html } = await page(`/i/${token}`);
      const name = factsOf(html)[0];
      expect(name?.detail).toBe(long);
      expect(name?.raw).toContain('class="untrusted untrusted--inline"');
    } finally {
      await env.DB.prepare('UPDATE "user" SET "name" = ?2 WHERE "id" = ?1')
        .bind(alice.id, "Alice Landing")
        .run();
    }
    const css = await (await SELF.fetch(`${BASE}/assets/relay.css`)).text();
    for (const selector of [
      ".facts > div",
      ".facts dd",
      ".untrusted--inline",
      ".account-email",
    ]) {
      const rule = ruleOf(css, selector);
      expect(rule.includes("min-width: 0")).toBe(true);
    }
    for (const selector of [
      ".facts dd",
      ".untrusted--inline",
      ".account-email",
    ]) {
      expect(ruleOf(css, selector).includes("overflow-wrap: anywhere")).toBe(
        true,
      );
    }
  });
});

describe("every dead link looks the same", { timeout: 60_000 }, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers one neutral 404 page for every cause", async () => {
    const sender = await accountWithClaude("land-dead", "Sophie Morte");
    const cases: { name: string; path: string }[] = [
      { name: "unknown", path: `/i/${"a".repeat(40)}` },
      { name: "malformed", path: "/i/pas-un-jeton" },
    ];
    for (const state of [
      "revoked",
      "declined",
      "reported",
      "sender_declined",
      "expired",
    ]) {
      const seeded = await seedInvitation({ senderId: sender.id, state });
      cases.push({ name: state, path: `/i/${seeded.token}` });
    }
    const inert = await seedInvitation({ senderId: sender.id, inert: 1 });
    cases.push({ name: "inert", path: `/i/${inert.token}` });

    // A stored pending invitation whose time has passed (read-time expiry, D77).
    const late = await seedInvitation({ senderId: sender.id });
    const row = await invitationRow(late.id);
    expect(row?.state).toBe("pending");
    cases.push({ name: "past expires_at", path: `/i/${late.token}` });

    // Claimed by someone else, through the real routes; a third person opens the link.
    const claimedAddress = freshEmail("land-claimer");
    const claimed = await seedInvitation({
      senderId: sender.id,
      address: claimedAddress,
    });
    const cookie = await proveMailbox(claimed.token, claimedAddress, "Claire");
    expect((await acceptInvitation(cookie, claimed.token)).status).toBe(303);
    cases.push({ name: "claimed by another", path: `/i/${claimed.token}` });

    const stranger = await signIn(freshEmail("land-stranger"));
    const bodies: { name: string; status: number; body: string }[] = [];
    const clock = Date.now();
    for (const { name, path } of cases) {
      if (name === "past expires_at") {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(clock + (INVITE_LIMITS.linkTtlMs + 60_000));
      }
      const response = await SELF.fetch(`${BASE}${path}`, {
        redirect: "manual",
        headers: { Cookie: stranger.cookie },
      });
      vi.useRealTimers();
      bodies.push({
        name,
        status: response.status,
        body: await response.text(),
      });
    }
    // The expired row: stored state expired is aligned by the hourly run; the one that is still
    // pending is the read-time case. Both end here.
    const first = bodies[0];
    expect(first?.status).toBe(404);
    expect(h1Of(first?.body ?? "")).toBe(NEUTRAL_H1);
    expect((first?.body ?? "").includes(`<title>${TITLE}</title>`)).toBe(true);
    const different = bodies
      .filter((entry) => entry.status !== 404 || entry.body !== first?.body)
      .map((entry) => entry.name);
    expect(different).toEqual([]);
    // Nothing of the dead invitation's sender or contents leaks into the one page.
    expect((first?.body ?? "").includes("Sophie Morte")).toBe(false);
  });

  it("gives the sender their own page on a pending link, and nothing after it is dead", async () => {
    const sender = await accountWithClaude("land-own", "Olivia Propre");
    const invited = await inviteByTool(sender, freshEmail("land-own-invitee"));
    const { response, html, text } = await page(
      `/i/${invited.token}`,
      sender.cookie,
    );
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("C'est votre propre invitation");
    expect(text).toContain(
      "Ce lien est destiné à la personne que vous avez invitée.",
    );
    expect(html).toContain(`href="/partager/${invited.invitationId}"`);
    expect(text).toContain("Voir l'invitation");
    expect(html).not.toContain("btn--primary");
    expect(html.includes("Olivia Propre")).toBe(false);

    // A signed-out visitor sees the landing of the same link, not this page.
    expect(h1Of((await page(`/i/${invited.token}`)).html)).toBe(
      "Un message vous attend",
    );
  });
});

describe("while invitations are closed", { timeout: 60_000 }, () => {
  it("answers the closed page, 503, with no Retry-After and no read of the database", async () => {
    const sender = await accountWithClaude("land-closed", "Clara Fermée");
    const invited = await inviteByTool(sender, freshEmail("land-closed-inv"));
    const tables = await allTables();
    const before = await tableSnapshot(tables);

    let reads = 0;
    const counting = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === "prepare" || prop === "batch" || prop === "exec") {
          reads += 1;
        }
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const closed = { ...env, INVITATIONS_ENABLED: "false", DB: counting };
    const log = captureConsole();
    const requests: { method: string; path: string }[] = [
      { method: "GET", path: `/i/${invited.token}` },
      { method: "GET", path: `/i/${"f".repeat(40)}` },
      { method: "GET", path: "/i/pas-un-jeton" },
      { method: "POST", path: `/i/${invited.token}/code` },
      { method: "POST", path: `/i/${invited.token}/accepter` },
      { method: "GET", path: "/invitation" },
      { method: "GET", path: "/invitation-fermee" },
    ];
    const bodies: string[] = [];
    try {
      for (const { method, path } of requests) {
        const init: RequestInit =
          method === "POST"
            ? {
                method,
                headers: {
                  "Content-Type": "application/x-www-form-urlencoded",
                  Origin: BASE,
                  "CF-Connecting-IP": freshIp(),
                },
                body: new URLSearchParams({
                  email: "x@relay.invalid",
                }).toString(),
              }
            : { method, headers: { Accept: "text/html" } };
        const response = await app.request(`${BASE}${path}`, init, closed);
        const html = await response.text();
        expect(response.status).toBe(503);
        expect(response.headers.get("Retry-After")).toBeNull();
        expect(h1Of(html)).toBe("Les invitations ne sont pas encore ouvertes");
        expect(html).toContain(`<title>${TITLE}</title>`);
        expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        bodies.push(html);
      }
    } finally {
      log.restore();
    }
    expect(reads).toBe(0);
    expect(bodies.every((body) => body === bodies[0])).toBe(true);
    expect(decode(bodies[0] ?? "")).toContain(
      `${env.PRODUCT_NAME} est en phase de test`,
    );
    expect((bodies[0] ?? "").includes(invited.token)).toBe(false);
    expect((await tableSnapshot(tables)) === before).toBe(true);
    // One configuration line per request, naming the class of the problem and nothing else.
    const configLines = log.lines.filter((line) =>
      line.includes('"invitation_config"'),
    );
    expect(configLines.length).toBe(requests.length);
    expect(
      configLines.every((line) => line.includes('"configProblem":"flag_off"')),
    ).toBe(true);
    expect(log.text().includes(invited.token)).toBe(false);
  });

  it("answers HEAD like GET without a body, and opens again when the flag is on", async () => {
    const closed = { ...env, INVITATIONS_ENABLED: "false" };
    const get = await app.request(
      `${BASE}/i/${"e".repeat(40)}`,
      { method: "GET", headers: { Accept: "text/html" } },
      closed,
    );
    const head = await app.request(
      `${BASE}/i/${"e".repeat(40)}`,
      { method: "HEAD", headers: { Accept: "text/html" } },
      closed,
    );
    expect(head.status).toBe(503);
    expect(head.status).toBe(get.status);
    expect(await head.text()).toBe("");
    const open = await page(`/i/${"e".repeat(40)}`);
    expect(open.response.status).toBe(404);
  });
});
