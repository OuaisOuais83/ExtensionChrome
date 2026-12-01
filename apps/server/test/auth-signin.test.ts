// E-mail code sign-in end to end through the Worker (SELF.fetch, redirects manual): pages,
// the internal bridge to Better Auth's handler, the rate limiter, the same-origin rule, the
// transports and the console hygiene (plan 02-03).
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.ts";
import { createAuth, NO_MAIL } from "../src/auth/create-auth.ts";
import {
  buildSignInMail,
  selectSender,
  testOutbox,
} from "../src/email/sender.ts";
import { CSP_PAGE } from "../src/ui/page.tsx";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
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

describe("GET /connexion", () => {
  it("renders the e-mail step in the focus shell with the exact header set", async () => {
    const { response, html, text } = await page("/connexion");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(html).not.toContain("<nav");
    expect(text).toContain("Étape 1 sur 2");
    expect(h1Of(html)).toBe("Se connecter à HopBrief");
    expect(text).toContain("Recevoir le code");
    expect(html).toMatch(/<input[^>]*name="next"[^>]*value="\/installer"/);
    const input = /<input[^>]*name="email"[^>]*>/.exec(html)?.[0] ?? "";
    expect(input).toContain('type="email"');
    expect(input).toContain('autocomplete="email"');
    expect(input).toContain('inputmode="email"');
    expect(input).toContain('autocapitalize="none"');
    expect(input).toContain('spellcheck="false"');
    expect(input).toContain("required");
    expect(input).toContain('maxlength="254"');
    expect(input).toContain('placeholder="prenom@societe.fr"');
    expect(html.match(/btn--primary/g)?.length).toBe(1);
  });

  it("keeps an allow-listed next and explains the consent context", async () => {
    const next = "/authorize?client_id=x&state=y";
    const { html, text } = await page(
      `/connexion?next=${encodeURIComponent(next)}`,
    );
    expect(text).toContain(
      "Vous êtes en train de relier un Claude à votre compte. Connectez-vous d'abord pour continuer.",
    );
    const hidden = /<input[^>]*name="next"[^>]*value="([^"]*)"/.exec(html)?.[1];
    expect(decode(hidden ?? "")).toBe(next);
  });

  it("falls back to /installer for an external next", async () => {
    const { html } = await page(
      `/connexion?next=${encodeURIComponent("https://evil.example")}`,
    );
    expect(html).toMatch(/<input[^>]*name="next"[^>]*value="\/installer"/);
    expect(html).not.toContain("evil.example");
  });
});

describe("GET /connexion context sentences of phase 3", () => {
  const id22 = "Ab_-Cd0123456789XYZabc";
  const token43 = `${id22}EfGhIjKlMnOpQrStUvWxY`;
  const sentences = {
    invitation:
      "Vous avez reçu une invitation à devenir contact. Connectez-vous pour la consulter. Si vous n'avez pas encore de compte, il sera créé à votre première connexion.",
    message:
      "Vous avez reçu un message. Connectez-vous avec l'adresse e-mail qui l'a reçu pour le consulter.",
    demande:
      "Quelqu'un a répondu à votre invitation. Connectez-vous pour la consulter.",
    continuer: "Connectez-vous pour continuer.",
    // Phase 4
    confirmation:
      "Votre Claude a demandé un envoi qui attend votre confirmation. Connectez-vous avec le compte relié à votre Claude pour l'examiner.",
    enAttente: "Connectez-vous pour consulter vos envois en attente.",
    // Phase 04.1
    notifications: "Connectez-vous pour régler vos notifications.",
    // Phase 5
    envoyes: "Connectez-vous pour consulter vos messages envoyés.",
  };

  async function contextOf(next: string) {
    const { html, text } = await page(
      `/connexion?next=${encodeURIComponent(next)}`,
    );
    const hidden = decode(
      /<input[^>]*name="next"[^>]*value="([^"]*)"/.exec(html)?.[1] ?? "",
    );
    return {
      text,
      hidden,
      alerts: html.match(/class="alert alert--info"/g) ?? [],
    };
  }

  it.each([
    [`/invitations/${token43}`, "invitation"],
    [`/messages/msg_${id22}`, "message"],
    [`/contacts/demandes/inv_${id22}`, "demande"],
    ["/contacts", "continuer"],
    ["/messages", "continuer"],
    [`/confirmer/${"0123456789abcdef".repeat(2)}`, "confirmation"],
    ["/envois-en-attente", "enAttente"],
    ["/notifications", "notifications"],
    ["/envois", "envoyes"],
    [`/envois/msg_${id22}`, "envoyes"],
    [`/envois/msg_${id22}/rappeler`, "envoyes"],
    [`/contacts/ct_${id22}`, "continuer"],
    [`/contacts/ct_${id22}/supprimer`, "continuer"],
    [`/contacts/ct_${id22}/bloquer`, "continuer"],
  ] as const)(
    "%s shows the %s sentence in one info alert and keeps next",
    async (next, key) => {
      const { text, hidden, alerts } = await contextOf(next);
      expect(text).toContain(sentences[key]);
      for (const [other, sentence] of Object.entries(sentences)) {
        if (other !== key) {
          expect(text).not.toContain(sentence);
        }
      }
      expect(alerts).toHaveLength(1);
      expect(hidden).toBe(next);
    },
  );

  it.each([
    "/installer",
    "/appareils",
    "https://evil.example/messages",
    "/messages/msg_short",
    `/messages/msg_${id22}/accepter`,
    `/confirmer/${"0123456789abcdef".repeat(2)}/envoyer`,
    `/confirmer/${"0123456789ABCDEF".repeat(2)}`,
    "/confirmer/0123",
    "/envois-en-attente/x",
    "/notifications/rappels",
    "/notifications?msg=rappels-actives",
    "/envois/",
    "/envois?x=1",
    `/envois/msg_${id22}/rappel`,
    `/envois/msg_${id22}/rappeler/x`,
    `/contacts/ct_${id22}/debloquer`,
  ])("%s shows none of them", async (next) => {
    const { text } = await contextOf(next);
    for (const sentence of Object.values(sentences)) {
      expect(text).not.toContain(sentence);
    }
  });
});

describe("sign-in returns to a phase-3 destination", () => {
  const id22 = "Zz_-Cd0123456789XYZabc";
  const next = `/messages/msg_${id22}`;

  async function signInWith(email: string, destination: string) {
    const ip = freshIp();
    await post("/connexion/email", { email, next: destination }, { ip });
    return post(
      "/connexion/code",
      { email, code: codeSentTo(email), next: destination },
      { ip },
    );
  }

  it("goes straight there for a named account", async () => {
    const { email, cookie } = await signIn();
    await post("/bienvenue", { name: "Camille Exemple" }, { cookie });
    const response = await signInWith(email, next);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(next);
  });

  it("goes through /bienvenue for an unnamed new account, then there", async () => {
    const email = freshEmail();
    const response = await signInWith(email, next);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `/bienvenue?next=${encodeURIComponent(next)}`,
    );
    const cookie = response.headers
      .getSetCookie()
      .map((line) => line.split(";")[0])
      .join("; ");
    const named = await post(
      "/bienvenue",
      { name: "Camille Exemple", next },
      { cookie },
    );
    expect(named.status).toBe(302);
    expect(named.headers.get("location")).toBe(next);
  });
});

describe("sign-in returns to a phase-5 destination", () => {
  const id22 = "Qq_-Cd0123456789XYZabc";

  async function signInWith(email: string, destination: string) {
    const ip = freshIp();
    await post("/connexion/email", { email, next: destination }, { ip });
    return post(
      "/connexion/code",
      { email, code: codeSentTo(email), next: destination },
      { ip },
    );
  }

  it.each([
    "/envois",
    `/envois/msg_${id22}`,
    `/envois/msg_${id22}/rappeler`,
    `/contacts/ct_${id22}`,
    `/contacts/ct_${id22}/supprimer`,
    `/contacts/ct_${id22}/bloquer`,
  ])("a named account goes straight to %s", async (destination) => {
    const { email, cookie } = await signIn();
    await post("/bienvenue", { name: "Camille Exemple" }, { cookie });
    const response = await signInWith(email, destination);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(destination);
  });

  it("falls back to the install guide for a destination that only looks like one", async () => {
    const { email, cookie } = await signIn();
    await post("/bienvenue", { name: "Camille Exemple" }, { cookie });
    const response = await signInWith(email, `/envois/msg_${id22}/rappel`);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/installer");
  });
});

describe("sign-in returns to a phase-4 destination", () => {
  const hex32 = "fedcba9876543210fedcba9876543210";

  async function signInWith(email: string, destination: string) {
    const ip = freshIp();
    await post("/connexion/email", { email, next: destination }, { ip });
    return post(
      "/connexion/code",
      { email, code: codeSentTo(email), next: destination },
      { ip },
    );
  }

  it.each([`/confirmer/${hex32}`, "/envois-en-attente", "/notifications"])(
    "a named account goes straight to %s",
    async (destination) => {
      const { email, cookie } = await signIn();
      await post("/bienvenue", { name: "Camille Exemple" }, { cookie });
      const response = await signInWith(email, destination);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(destination);
    },
  );

  it("an unnamed new account goes through /bienvenue, then to the confirmation", async () => {
    const destination = `/confirmer/${hex32}`;
    const response = await signInWith(freshEmail(), destination);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `/bienvenue?next=${encodeURIComponent(destination)}`,
    );
  });

  it("a path that only looks like the confirmation falls back to /installer", async () => {
    const { email, cookie } = await signIn();
    await post("/bienvenue", { name: "Camille Exemple" }, { cookie });
    const response = await signInWith(email, `/confirmer/${hex32}/envoyer`);
    expect(response.headers.get("location")).toBe("/installer");
  });
});

describe("POST /connexion/email", () => {
  it("shows the code page and mails a six-digit code with the fixed template", async () => {
    const email = freshEmail();
    const response = await post("/connexion/email", {
      email,
      next: "/installer",
    });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Entrez votre code");
    const text = decode(html);
    expect(text).toContain("Étape 2 sur 2");
    expect(text).toContain(email);
    expect(text).toContain("Il est valable 10 minutes.");
    expect(html).toMatch(/<input[^>]*name="email"[^>]*value="/);
    expect(html).toMatch(/<input[^>]*name="next"[^>]*value="\/installer"/);

    const mail = testOutbox().filter((message) => message.to === email);
    expect(mail).toHaveLength(1);
    const message = mail[0];
    expect(message?.subject).toMatch(
      /^[0-9]{6} est votre code de connexion HopBrief$/,
    );
    const code = codeSentTo(email);
    expect(message?.text).toContain(code);
    expect(message?.html).toContain(code);
    expect(message?.text).not.toContain("http");
    expect(message?.html).not.toContain("http");
  });

  it("rejects an invalid address with a 400 that keeps the typed value", async () => {
    const response = await post("/connexion/email", {
      email: "pas une adresse",
    });
    const html = await response.text();
    expect(response.status).toBe(400);
    expect(decode(html)).toContain(
      "Cette adresse e-mail n'est pas valide. Vérifiez-la, par exemple prenom@societe.fr.",
    );
    expect(html).toContain('value="pas une adresse"');
    expect(html).toContain('aria-invalid="true"');
  });

  it("refuses a post that is neither same-origin nor from our origin", async () => {
    const email = freshEmail();
    const noHeaders = await post(
      "/connexion/email",
      { email },
      { withOrigin: false },
    );
    expect(noHeaders.status).toBe(403);
    expect(decode(await noHeaders.text())).toContain(
      "Cette action a été bloquée",
    );
    const foreign = await post(
      "/connexion/email",
      { email },
      { headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    const crossSite = await post(
      "/connexion/email",
      { email },
      { headers: { Origin: BASE, "Sec-Fetch-Site": "cross-site" } },
    );
    expect(crossSite.status).toBe(403);
    const nullOrigin = await post(
      "/connexion/email",
      { email },
      { headers: { Origin: "null" } },
    );
    expect(nullOrigin.status).toBe(403);
    expect(testOutbox().filter((message) => message.to === email)).toHaveLength(
      0,
    );
  });

  it("accepts the Origin: null that browsers send under no-referrer when Sec-Fetch-Site is same-origin", async () => {
    const email = freshEmail();
    const response = await post(
      "/connexion/email",
      { email },
      { headers: { Origin: "null", "Sec-Fetch-Site": "same-origin" } },
    );
    expect(response.status).toBe(200);
    expect(testOutbox().filter((message) => message.to === email)).toHaveLength(
      1,
    );
  });

  it("answers a known and an unknown address identically", async () => {
    const known = (await signIn()).email;
    const first = await post("/connexion/email", { email: known });
    const second = await post("/connexion/email", { email: freshEmail() });
    expect(first.status).toBe(second.status);
    expect(h1Of(await first.text())).toBe(h1Of(await second.text()));
  });

  it("answers 429 with Retry-After on the fourth request from one address within a minute", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    let last: Response | undefined;
    const email = freshEmail();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      last = await post("/connexion/email", { email }, { ip });
      statuses.push(last.status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
    const retryAfter = Number(last?.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    const html = (await last?.text()) ?? "";
    expect(decode(html)).toContain(
      "Trop de demandes pour le moment. Patientez une minute, puis demandez un nouveau code.",
    );
    expect(html).toContain(`value="${email}"`);
  });

  it("serves a resend request on the code page with a confirmation", async () => {
    const email = freshEmail();
    const ip = freshIp();
    await post("/connexion/email", { email }, { ip });
    const response = await post(
      "/connexion/email",
      { email, resend: "1" },
      { ip },
    );
    const text = decode(await response.text());
    expect(response.status).toBe(200);
    expect(text).toContain(`Un nouveau code vient d'être envoyé à ${email}.`);
  });
});

describe("GET /connexion/code", () => {
  it("has no state to restore and goes back to the first step", async () => {
    const response = await SELF.fetch(`${BASE}/connexion/code`, {
      redirect: "manual",
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/connexion");
  });
});

describe("POST /connexion/code", () => {
  it("signs a new visitor in, forwarding every Set-Cookie of Better Auth", async () => {
    const email = freshEmail();
    const ip = freshIp();
    await post("/connexion/email", { email, next: "/installer" }, { ip });
    const response = await post(
      "/connexion/code",
      { email, code: codeSentTo(email), next: "/installer" },
      { ip },
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/bienvenue?next=%2Finstaller",
    );
    const cookies = response.headers.getSetCookie();
    expect(cookies.some((line) => line.includes("session_token="))).toBe(true);
    expect(cookies.every((line) => /HttpOnly/i.test(line))).toBe(true);
  });

  it("answers a wrong code with a focused summary and a field error, and no cookie", async () => {
    const email = freshEmail();
    const ip = freshIp();
    await post("/connexion/email", { email }, { ip });
    const real = codeSentTo(email);
    const wrong = real === "000000" ? "111111" : "000000";
    const response = await post(
      "/connexion/code",
      { email, code: wrong },
      { ip },
    );
    const html = await response.text();
    const text = decode(html);
    expect(response.status).toBe(400);
    expect(response.headers.getSetCookie()).toHaveLength(0);
    expect(text).toContain("Code incorrect.");
    expect(text).toContain("Ce code n'est pas le bon.");
    expect(html).toMatch(
      /<div[^>]*role="alert"[^>]*tabindex="-1"[^>]*autofocus/,
    );
    expect(html).toMatch(/<input[^>]*name="code"[^>]*aria-invalid="true"/);
    // The summary takes the focus: the code field does not autofocus at the same time.
    expect(html.match(/autofocus/g)).toHaveLength(1);
  });

  it("refuses a code that is not six digits before calling the library", async () => {
    const response = await post("/connexion/code", {
      email: freshEmail(),
      code: "12ab",
    });
    expect(response.status).toBe(400);
    expect(decode(await response.text())).toContain(
      "Le code comporte 6 chiffres.",
    );
  });

  it("refuses a cross-origin post", async () => {
    const response = await post(
      "/connexion/code",
      { email: freshEmail(), code: "123456" },
      { headers: { Origin: "https://evil.example" } },
    );
    expect(response.status).toBe(403);
  });

  it("accepts a pasted code with a space in the middle", async () => {
    const email = freshEmail();
    const ip = freshIp();
    await post("/connexion/email", { email }, { ip });
    const code = codeSentTo(email);
    const response = await post(
      "/connexion/code",
      { email, code: `${code.slice(0, 3)} ${code.slice(3)}` },
      { ip },
    );
    expect(response.status).toBe(302);
  });

  it("never sends the user outside the allow-list after sign-in", async () => {
    const email = freshEmail();
    const ip = freshIp();
    await post("/connexion/email", { email }, { ip });
    const response = await post(
      "/connexion/code",
      { email, code: codeSentTo(email), next: "https://evil.example" },
      { ip },
    );
    expect(response.headers.get("location")).toBe(
      "/bienvenue?next=%2Finstaller",
    );
  });
});

describe("send failure", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers 502 with the French sentence and no provider text when the transport fails", async () => {
    const providerText = "PROVIDER-SECRET-ERROR-TEXT";
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url === "https://api.resend.com/emails") {
        return new Response(providerText, { status: 500 });
      }
      return realFetch(input, init);
    });
    const email = freshEmail();
    const response = await app.request(
      "/connexion/email",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: BASE,
          "CF-Connecting-IP": freshIp(),
        },
        body: new URLSearchParams({ email }).toString(),
      },
      { ...env, EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "re_test_key" },
    );
    const text = decode(await response.text());
    expect(response.status).toBe(502);
    expect(text).toContain(
      "Nous n'avons pas pu envoyer l'e-mail. Réessayez dans un instant.",
    );
    expect(text).not.toContain(providerText);
    expect(text).toContain(email);
  });

  it("answers 502 when the transport is misconfigured, not a crash", async () => {
    const response = await app.request(
      "/connexion/email",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: BASE,
          "CF-Connecting-IP": freshIp(),
        },
        body: new URLSearchParams({ email: freshEmail() }).toString(),
      },
      { ...env, EMAIL_TRANSPORT: "carrier-pigeon" },
    );
    expect(response.status).toBe(502);
  });
});

describe("console hygiene", () => {
  it("never logs an address, a code or a secret during a whole sign-in", async () => {
    const email = freshEmail("canary-signin");
    const capture = captureConsole();
    try {
      const ip = freshIp();
      await post("/connexion/email", { email }, { ip });
      const code = codeSentTo(email);
      await post("/connexion/code", { email, code: "000000" }, { ip });
      await post("/connexion/code", { email, code }, { ip });
      await post("/connexion/email", { email: "pas-une-adresse" }, { ip });
      await post(
        "/connexion/email",
        { email },
        { ip, headers: { Origin: "https://evil.example" } },
      );
      const logged = capture.text();
      expect(logged).not.toContain(email);
      expect(logged).not.toContain("canary-signin");
      expect(logged).not.toContain(code);
      expect(logged).not.toContain(env.BETTER_AUTH_SECRET);
      expect(logged).not.toContain("CANARY7F3A91");
      expect(logged).toContain('"signinStep":"code_sent"');
      expect(logged).toContain('"event":"email_send"');
    } finally {
      capture.restore();
    }
  });
});

describe("selectSender", () => {
  const remote = { ...env, PUBLIC_BASE_URL: "https://relay.example" };

  it("refuses the test and dev-mailbox transports on a deployed host", () => {
    expect(() =>
      selectSender({ ...remote, EMAIL_TRANSPORT: "test" }),
    ).toThrow();
    expect(() =>
      selectSender({ ...remote, EMAIL_TRANSPORT: "dev-mailbox" }),
    ).toThrow();
  });

  it("accepts them on localhost and 127.0.0.1 over http", () => {
    for (const base of ["http://localhost:8787", "http://127.0.0.1:8787"]) {
      expect(
        selectSender({ ...env, PUBLIC_BASE_URL: base, EMAIL_TRANSPORT: "test" })
          .transport,
      ).toBe("test");
    }
    expect(() =>
      selectSender({
        ...env,
        PUBLIC_BASE_URL: "https://localhost:8787",
        EMAIL_TRANSPORT: "test",
      }),
    ).toThrow();
  });

  it("throws on an unknown transport and on an unconfigured resend", () => {
    expect(() => selectSender({ ...env, EMAIL_TRANSPORT: "smtp" })).toThrow(
      "email_transport_invalid",
    );
    expect(() =>
      selectSender({ ...env, EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "" }),
    ).toThrow();
    expect(() =>
      selectSender({
        ...env,
        EMAIL_TRANSPORT: "resend",
        RESEND_API_KEY: "re_key",
        EMAIL_FROM: "",
      }),
    ).toThrow();
  });

  describe("resend", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const configured = {
      ...remote,
      EMAIL_TRANSPORT: "resend",
      RESEND_API_KEY: "re_key_CANARY",
    };

    it("posts the message to the Resend endpoint with a bearer key", async () => {
      const calls: { url: string; init: RequestInit | undefined }[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        calls.push({ url: String(input), init });
        return new Response('{"id":"x"}', { status: 200 });
      });
      const message = buildSignInMail("Relay", "a@relay.invalid", "123456");
      await selectSender(configured).send(message);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe("https://api.resend.com/emails");
      const headers = new Headers(calls[0]?.init?.headers);
      expect(headers.get("authorization")).toBe("Bearer re_key_CANARY");
      expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
        from: env.EMAIL_FROM,
        to: ["a@relay.invalid"],
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    });

    it("throws a bare error on a non-2xx answer, without provider text", async () => {
      vi.spyOn(globalThis, "fetch").mockImplementation(
        async () => new Response("provider says: bad key", { status: 403 }),
      );
      const message = buildSignInMail("Relay", "a@relay.invalid", "123456");
      await expect(selectSender(configured).send(message)).rejects.toThrow(
        new Error("email_send_failed"),
      );
    });
  });

  it("creates the dev_mailbox table on first use and stores the message", async () => {
    await env.DB.prepare("DROP TABLE IF EXISTS dev_mailbox").run();
    const message = buildSignInMail("Relay", "dev@relay.invalid", "654321");
    await selectSender({ ...env, EMAIL_TRANSPORT: "dev-mailbox" }).send(
      message,
    );
    const rows = await env.DB.prepare(
      "SELECT to_address, subject FROM dev_mailbox",
    ).all<{ to_address: string; subject: string }>();
    expect(rows.results).toEqual([
      { to_address: "dev@relay.invalid", subject: message.subject },
    ]);
    await env.DB.prepare("DROP TABLE dev_mailbox").run();
  });
});

describe("buildSignInMail", () => {
  it("carries the fixed subject, the code on its own line and no link or image", () => {
    const message = buildSignInMail("Relay", "a@relay.invalid", "987654");
    expect(message.subject).toBe("987654 est votre code de connexion Relay");
    expect(message.text.split("\n")).toContain("987654");
    expect(message.html).not.toMatch(/<a |<img|http/i);
    expect(message.html).toContain("#101818");
  });
});

async function databaseNameOf(email: string): Promise<string | undefined> {
  const row = await env.DB.prepare('SELECT name FROM "user" WHERE email = ?1')
    .bind(email)
    .first<{ name: string }>();
  return row?.name;
}

describe("GET /bienvenue", () => {
  it("sends a visitor without a session to /connexion with an allow-listed next", async () => {
    const { response } = await page("/bienvenue");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/connexion?next=%2Fbienvenue",
    );
  });

  it("asks a signed-in user without a name for one, in the focus shell", async () => {
    const { cookie } = await signIn();
    const { response, html, text } = await page("/bienvenue", cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(html).not.toContain("<nav");
    expect(h1Of(html)).toBe("Votre nom");
    expect(text).toContain("Prénom et nom");
    expect(text).toContain("Au moins 2 caractères.");
    expect(text).toContain("Enregistrer et continuer");
    const input = /<input[^>]*name="name"[^>]*>/.exec(html)?.[0] ?? "";
    expect(input).toContain('autocomplete="name"');
    expect(input).toContain("required");
    expect(input).toContain('minlength="2"');
    expect(input).toContain('maxlength="80"');
    expect(html.match(/btn--primary/g)?.length).toBe(1);
  });

  it("sends a user who already has a name on to the allow-listed next", async () => {
    const { cookie } = await signIn();
    await post("/bienvenue", { name: "Camille Exemple" }, { cookie });
    const named = await page(
      `/bienvenue?next=${encodeURIComponent("/appareils")}`,
      cookie,
    );
    expect(named.response.status).toBe(302);
    expect(named.response.headers.get("location")).toBe("/appareils");
    const external = await page(
      `/bienvenue?next=${encodeURIComponent("https://evil.example")}`,
      cookie,
    );
    expect(external.response.headers.get("location")).toBe("/installer");
  });
});

describe("POST /bienvenue", () => {
  it("saves the name and goes to the allow-listed next", async () => {
    const { email, cookie } = await signIn();
    const next = "/authorize?client_id=x&state=y";
    const response = await post(
      "/bienvenue",
      { name: "  Camille Exemple ", next },
      { cookie },
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(next);
    expect(await databaseNameOf(email)).toBe("Camille Exemple");
  });

  it("never redirects outside the allow-list", async () => {
    const { cookie } = await signIn();
    const response = await post(
      "/bienvenue",
      { name: "Camille Exemple", next: "https://evil.example" },
      { cookie },
    );
    expect(response.headers.get("location")).toBe("/installer");
  });

  it.each([
    ["one character", "A"],
    ["81 characters", "a".repeat(81)],
    ["blank", "   "],
    ["a control character", "Camille\u0007Exemple"],
  ])("refuses a name of %s", async (_label, name) => {
    const { email, cookie } = await signIn();
    const response = await post("/bienvenue", { name }, { cookie });
    const html = await response.text();
    expect(response.status).toBe(400);
    expect(decode(html)).toContain(
      "Indiquez votre nom (2 caractères minimum, 80 maximum).",
    );
    expect(html).toMatch(/<input[^>]*name="name"[^>]*aria-invalid="true"/);
    expect(await databaseNameOf(email)).toBe("");
  });

  it("refuses a cross-origin post and a post without a session", async () => {
    const { cookie } = await signIn();
    const foreign = await post(
      "/bienvenue",
      { name: "Camille Exemple" },
      { cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    const anonymous = await post("/bienvenue", { name: "Camille Exemple" });
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get("location")).toBe(
      "/connexion?next=%2Fbienvenue",
    );
  });
});

describe("POST /deconnexion", () => {
  it("signs out, clears the cookie and invalidates the old session", async () => {
    const { cookie } = await signIn();
    expect((await page("/bienvenue", cookie)).response.status).toBe(200);
    const response = await post("/deconnexion", {}, { cookie });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/connexion?msg=deconnecte");
    const cleared = response.headers
      .getSetCookie()
      .filter((line) => line.includes("session_token="));
    expect(cleared.length).toBeGreaterThan(0);
    expect(cleared.every((line) => /Max-Age=0/i.test(line))).toBe(true);
    const after = await page("/bienvenue", cookie);
    expect(after.response.status).toBe(302);
    expect(after.response.headers.get("location")).toBe(
      "/connexion?next=%2Fbienvenue",
    );
  });

  it("keeps only an allow-listed next on the way back to the sign-in page", async () => {
    const { cookie } = await signIn();
    const next = "/authorize?client_id=x";
    const kept = await post("/deconnexion", { next }, { cookie });
    expect(kept.headers.get("location")).toBe(
      `/connexion?msg=deconnecte&next=${encodeURIComponent(next)}`,
    );
    const dropped = await post(
      "/deconnexion",
      { next: "https://evil.example" },
      { cookie },
    );
    expect(dropped.headers.get("location")).toBe("/connexion?msg=deconnecte");
  });

  it("refuses a cross-origin post", async () => {
    const { cookie } = await signIn();
    const response = await post(
      "/deconnexion",
      {},
      { cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(response.status).toBe(403);
    expect((await page("/bienvenue", cookie)).response.status).toBe(200);
  });

  it("shows the signed-out confirmation as a status message", async () => {
    const { html, text } = await page("/connexion?msg=deconnecte");
    expect(text).toContain("Vous êtes déconnecté.");
    expect(html).toMatch(/role="status"[^>]*>[\s\S]*Vous êtes déconnecté\./);
  });
});

describe("navigation follows the session", () => {
  it("offers « Se connecter » to a visitor and no sign-out control", async () => {
    const { html } = await page("/securite");
    expect(html).toMatch(/<a href="\/connexion"[^>]*>Se connecter<\/a>/);
    expect(html).not.toContain("/deconnexion");
  });

  it("offers a POST sign-out form to a signed-in user and no « Se connecter » link", async () => {
    const { cookie } = await signIn();
    const { html } = await page("/securite", cookie);
    expect(html).toMatch(
      /<form[^>]*method="post"[^>]*action="\/deconnexion"[^>]*>[\s\S]*Se déconnecter/,
    );
    expect(html).not.toContain(">Se connecter<");
    expect(html).not.toMatch(/href="\/connexion"/);
  });

  it("also computes the navigation on the HTML 404 page", async () => {
    const { cookie } = await signIn();
    const response = await SELF.fetch(`${BASE}/n-existe-pas`, {
      redirect: "manual",
      headers: { Accept: "text/html", Cookie: cookie },
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Se déconnecter");
  });
});

describe("Better Auth's own origin check", () => {
  it("refuses a foreign Origin on a request that carries a cookie", async () => {
    const response = await createAuth(env, NO_MAIL).handler(
      new Request(`${BASE}/api/auth/sign-in/email-otp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example",
          cookie: "better-auth.session_token=forged",
          "cf-connecting-ip": freshIp(),
        },
        body: JSON.stringify({ email: freshEmail(), otp: "123456" }),
      }),
    );
    expect(response.status).toBe(403);
  });
});

// Every state of the code page (UI-SPEC P2): one rendering and one French sentence each, and
// never the library's own text.
describe("code page states", () => {
  const LOCKED_LEAD = "Trop d'essais : ce code n'est plus valable.";
  const LOCKED_BODY = "Demandez un nouveau code pour continuer.";
  const EXPIRED_LEAD = "Ce code a expiré.";
  const EXPIRED_BODY =
    "Les codes sont valables 10 minutes. Demandez-en un nouveau.";

  function wrongCodeFor(email: string): string {
    return codeSentTo(email) === "000000" ? "111111" : "000000";
  }

  // The layout shared by the locked and the expired states: no code field, the primary button
  // is « Recevoir un nouveau code », « Changer d'adresse e-mail » is the only other control.
  function expectRetryLayout(html: string, email: string) {
    const text = decode(html);
    expect(html).not.toMatch(/<input[^>]*name="code"/);
    expect(text).not.toContain("Code à 6 chiffres");
    expect(text).not.toContain("Renvoyer un code");
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="email"/);
    expect(text).toContain("Recevoir un nouveau code");
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    expect(html).toMatch(/<form[^>]*action="\/connexion\/email"/);
    expect(html).toMatch(/<input[^>]*name="resend"[^>]*value="1"/);
    expect(html).toContain(`value="${email}"`);
    expect(text).toContain("Changer d'adresse e-mail");
    expect(html).toMatch(
      /<div[^>]*role="alert"[^>]*tabindex="-1"[^>]*autofocus/,
    );
    expect(html.match(/autofocus/g)).toHaveLength(1);
  }

  it("keeps the wrong-code layout for the first two wrong codes and shows no attempts counter", async () => {
    const email = freshEmail("states");
    await post("/connexion/email", { email });
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const response = await post("/connexion/code", {
        email,
        code: wrongCodeFor(email),
      });
      const text = decode(await response.text());
      expect(response.status).toBe(400);
      expect(text).toContain("Code incorrect.");
      expect(text).toContain("Ce code n'est pas le bon.");
      expect(text).toContain(
        "Après 3 essais, il faudra demander un nouveau code.",
      );
      expect(text).not.toContain("Il vous reste");
      expect(text).not.toContain(LOCKED_LEAD);
    }
  });

  it("locks the code on the third wrong answer: no field, a new code or another address", async () => {
    const email = freshEmail("locked");
    await post("/connexion/email", { email });
    let last: Response | undefined;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      last = await post("/connexion/code", {
        email,
        code: wrongCodeFor(email),
      });
    }
    const html = (await last?.text()) ?? "";
    const text = decode(html);
    expect(last?.status).toBe(403);
    expect(last?.headers.getSetCookie()).toHaveLength(0);
    expect(text).toContain(LOCKED_LEAD);
    expect(text).toContain(LOCKED_BODY);
    expect(text).not.toContain("Code incorrect.");
    expectRetryLayout(html, email);
  });

  it("answers the same locked layout when the library itself refuses a fourth try, even with the right code", async () => {
    const email = freshEmail("locked4");
    await post("/connexion/email", { email });
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await post("/connexion/code", { email, code: wrongCodeFor(email) });
    }
    const response = await post("/connexion/code", {
      email,
      code: codeSentTo(email),
    });
    const html = await response.text();
    expect(response.status).toBe(403);
    expect(response.headers.getSetCookie()).toHaveLength(0);
    expect(decode(html)).toContain(LOCKED_LEAD);
    expectRetryLayout(html, email);
  });

  it("offers a working new code from the locked layout", async () => {
    const email = freshEmail("relock");
    const ip = freshIp();
    await post("/connexion/email", { email }, { ip });
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await post("/connexion/code", { email, code: wrongCodeFor(email) });
    }
    const before = codeSentTo(email);
    const resent = await post(
      "/connexion/email",
      { email, resend: "1", next: "/installer" },
      { ip },
    );
    expect(resent.status).toBe(200);
    expect(decode(await resent.text())).toContain(
      `Un nouveau code vient d'être envoyé à ${email}.`,
    );
    const fresh = codeSentTo(email);
    const signedIn = await post("/connexion/code", { email, code: fresh });
    expect(signedIn.status).toBe(302);
    expect(before).toMatch(/^[0-9]{6}$/);
  });

  it("renders the expired layout with status 400 once the verification row is past its expiry", async () => {
    const email = freshEmail("expired");
    await post("/connexion/email", { email });
    const moved = await env.DB.prepare(
      'update verification set "expiresAt" = ? where identifier like ?',
    )
      .bind(new Date(Date.now() - 60_000).toISOString(), `%${email}%`)
      .run();
    expect(moved.meta.changes).toBe(1);
    const response = await post("/connexion/code", {
      email,
      code: codeSentTo(email),
    });
    const html = await response.text();
    const text = decode(html);
    expect(response.status).toBe(400);
    expect(text).toContain(EXPIRED_LEAD);
    expect(text).toContain(EXPIRED_BODY);
    expect(text).not.toContain(LOCKED_LEAD);
    expectRetryLayout(html, email);
  });

  it("renders the expired layout when no verification exists for the address", async () => {
    const email = freshEmail("noverif");
    const response = await post("/connexion/code", { email, code: "123456" });
    const html = await response.text();
    expect(response.status).toBe(400);
    expect(decode(html)).toContain(EXPIRED_LEAD);
    expectRetryLayout(html, email);
  });

  it("answers 429 with Retry-After and the verify sentence, keeping the code field", async () => {
    const ip = freshIp();
    const email = freshEmail("limit");
    let last: Response | undefined;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6 && last?.status !== 429; attempt += 1) {
      last = await post("/connexion/code", { email, code: "123456" }, { ip });
      statuses.push(last.status);
    }
    expect(last?.status).toBe(429);
    expect(Number(last?.headers.get("retry-after"))).toBeGreaterThan(0);
    const html = (await last?.text()) ?? "";
    expect(decode(html)).toContain(
      "Trop de tentatives. Patientez une minute avant de réessayer.",
    );
    expect(html).toMatch(/<input[^>]*name="code"/);
    expect(statuses.slice(0, -1).every((status) => status !== 429)).toBe(true);
  });

  it("confirms a resend with a polite status message and a code that verifies", async () => {
    const email = freshEmail("resent");
    const ip = freshIp();
    await post("/connexion/email", { email }, { ip });
    const response = await post(
      "/connexion/email",
      { email, resend: "1" },
      { ip },
    );
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toMatch(
      /<div[^>]*role="status"[^>]*>(?:(?!<\/div>).)*Un nouveau code/s,
    );
    expect(decode(html)).toContain(
      `Un nouveau code vient d'être envoyé à ${email}.`,
    );
    expect(testOutbox().filter((message) => message.to === email)).toHaveLength(
      2,
    );
    const signedIn = await post("/connexion/code", {
      email,
      code: codeSentTo(email),
    });
    expect(signedIn.status).toBe(302);
  });

  it("links « Changer d'adresse e-mail » to a sign-in page that prefills the field", async () => {
    const email = freshEmail("change");
    const response = await post("/connexion/email", { email });
    const html = decode(await response.text());
    const href = /<a[^>]*href="([^"]*)"[^>]*>\s*Changer d'adresse e-mail/.exec(
      html,
    )?.[1];
    expect(href).toBe(
      `/connexion?email=${encodeURIComponent(email)}&next=%2Finstaller`,
    );
    const { html: next } = await page(href ?? "");
    expect(next).toMatch(
      new RegExp(`<input[^>]*name="email"[^>]*value="${email}"`),
    );
  });

  it("drops a prefill that is not a valid address", async () => {
    const { html } = await page(
      `/connexion?email=${encodeURIComponent('"><script>x</script>')}`,
    );
    const input = /<input[^>]*name="email"[^>]*>/.exec(html)?.[0] ?? "";
    expect(input).not.toContain("script");
    expect(input).not.toMatch(/value="[^"]+"/);
  });
});

describe("send failure on the resend path", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers 502 on the code page with the French sentence and no provider or exception text", async () => {
    const canary = "provider-detail-CANARY";
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === "https://api.resend.com/emails") {
        return new Response(canary, { status: 500 });
      }
      return realFetch(input, init);
    });
    const email = freshEmail("resendfail");
    const forms: Record<string, string>[] = [{ email }, { email, resend: "1" }];
    for (const fields of forms) {
      const response = await app.fetch(
        new Request(`${BASE}/connexion/email`, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Origin: BASE,
            "CF-Connecting-IP": freshIp(),
          },
          body: new URLSearchParams(fields).toString(),
        }),
        {
          ...env,
          EMAIL_TRANSPORT: "resend",
          RESEND_API_KEY: "re_test_key",
          EMAIL_FROM: "Relay <connexion@relay.invalid>",
        },
      );
      const text = decode(await response.text());
      expect(response.status).toBe(502);
      expect(text).toContain(
        "Nous n'avons pas pu envoyer l'e-mail. Réessayez dans un instant.",
      );
      expect(text).not.toContain(canary);
      expect(text).not.toContain("mailer_unavailable");
      expect(text).not.toMatch(/Error:|at \S+\.ts/);
    }
  });
});
