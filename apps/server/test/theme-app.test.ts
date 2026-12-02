// The theme on the application host (plan 07-03, UI-SPEC D95, D114, P59): every page renders the
// root element, the colour-scheme and theme-color metas from the « apparence » cookie (dark without
// one), the theme form sits in the footer of the app shell only where a 303 back to the page is
// harmless, and POST /apparence on the application host answers only to its own pages.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { BASE, captureConsole, signInTestUser } from "./helpers/oauth-flow.ts";
import { decode, freshEmail, post } from "./helpers/signin.ts";

const HTML = { Accept: "text/html,application/xhtml+xml" };

interface Fetched {
  response: Response;
  html: string;
}

async function get(path: string, cookie?: string): Promise<Fetched> {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { ...HTML, ...(cookie ? { Cookie: cookie } : {}) },
  });
  return { response, html: await response.text() };
}

function themeColorMetas(html: string): string[] {
  return [...html.matchAll(/<meta name="theme-color"[^>]*>/g)].map(
    (match) => match[0],
  );
}

function colorSchemeOf(html: string): string | undefined {
  return /<meta name="color-scheme" content="([^"]*)"\/>/.exec(html)?.[1];
}

function formOf(html: string): string | null {
  const match = /<form method="post" action="\/apparence"[\s\S]*?<\/form>/.exec(
    html,
  );
  return match ? match[0] : null;
}

function pressedOf(form: string): string[] {
  return [...form.matchAll(/<button[^>]*>/g)]
    .map((match) => match[0])
    .filter((tag) => tag.includes('aria-pressed="true"'))
    .map((tag) => /value="([^"]*)"/.exec(tag)?.[1] ?? "");
}

let cookie = "";

beforeAll(async () => {
  cookie = await signInTestUser(freshEmail("theme"), "Personne Theme");
});

describe("the head of every app page follows the cookie (D95)", () => {
  it("renders the dark theme without a cookie", async () => {
    const { response, html } = await get("/securite");
    expect(response.status).toBe(200);
    expect(html.includes('<html lang="fr" data-theme="sombre">')).toBe(true);
    expect(colorSchemeOf(html)).toBe("dark");
    expect(themeColorMetas(html)).toEqual([
      '<meta name="theme-color" content="#070A0A"/>',
    ]);
  });

  it("renders the light theme for apparence=clair", async () => {
    const { html } = await get("/securite", "apparence=clair");
    expect(html.includes('<html lang="fr" data-theme="clair">')).toBe(true);
    expect(colorSchemeOf(html)).toBe("light");
    expect(themeColorMetas(html)).toEqual([
      '<meta name="theme-color" content="#F3F8F8"/>',
    ]);
  });

  it("follows the device for apparence=systeme with two theme-color metas", async () => {
    const { html } = await get("/securite", "apparence=systeme");
    expect(html.includes('<html lang="fr" data-theme="systeme">')).toBe(true);
    expect(colorSchemeOf(html)).toBe("light dark");
    const metas = themeColorMetas(html);
    expect(metas).toHaveLength(2);
    expect(
      metas.some(
        (tag) =>
          tag.includes("#F3F8F8") &&
          tag.includes('media="(prefers-color-scheme: light)"'),
      ),
    ).toBe(true);
    expect(
      metas.some(
        (tag) =>
          tag.includes("#070A0A") &&
          tag.includes('media="(prefers-color-scheme: dark)"'),
      ),
    ).toBe(true);
  });

  it("falls back to the dark theme for an unknown value", async () => {
    const { html } = await get("/securite", "apparence=bleu");
    expect(html.includes('<html lang="fr" data-theme="sombre">')).toBe(true);
    expect(colorSchemeOf(html)).toBe("dark");
    expect(themeColorMetas(html)).toHaveLength(1);
  });

  it("renders the chosen theme on a focus page too", async () => {
    for (const path of ["/connexion", "/invitation"]) {
      const { html } = await get(path, "apparence=clair");
      expect(html.includes('<html lang="fr" data-theme="clair">'), path).toBe(
        true,
      );
      expect(colorSchemeOf(html), path).toBe("light");
    }
  });

  it("renders the theme on the signed-in pages", async () => {
    for (const path of ["/messages", "/contacts", "/installer"]) {
      const { response, html } = await get(path, `${cookie}; apparence=clair`);
      expect(response.status, path).toBe(200);
      expect(html.includes('<html lang="fr" data-theme="clair">'), path).toBe(
        true,
      );
    }
  });
});

describe("the theme form of the app footer (D114)", () => {
  it("sits in the footer, after the page content, with the current theme pressed", async () => {
    const { html } = await get("/securite");
    const form = formOf(html);
    expect(form).not.toBeNull();
    expect(html.indexOf("</main>")).toBeGreaterThan(-1);
    expect(html.indexOf('action="/apparence"')).toBeGreaterThan(
      html.indexOf("</main>"),
    );
    expect(html.indexOf('action="/apparence"')).toBeGreaterThan(
      html.indexOf('<footer class="site-footer">'),
    );
    expect(html.match(/action="\/apparence"/g)).toHaveLength(1);
    expect(form?.includes('name="retour" value="/securite"')).toBe(true);
    expect(pressedOf(form ?? "")).toEqual(["sombre"]);
    expect(decode(form ?? "")).toContain("Apparence");
    expect(decode(form ?? "")).toContain("Comme l'appareil");
    // The footer sentence and link are unchanged and come first.
    expect(html.indexOf("Sécurité et confidentialité")).toBeLessThan(
      html.indexOf('action="/apparence"'),
    );
    // No submit button of the form is a primary button.
    expect(form?.includes("btn--primary")).toBe(false);
  });

  it("presses the chosen option", async () => {
    for (const [value, label] of [
      ["clair", "Clair"],
      ["systeme", "Comme l'appareil"],
    ] as const) {
      const { html } = await get("/securite", `apparence=${value}`);
      const form = formOf(html) ?? "";
      expect(pressedOf(form), value).toEqual([value]);
      expect(decode(form), value).toContain(label);
    }
  });

  it("is on the signed-in app pages with the page as the way back", async () => {
    for (const path of ["/messages", "/contacts", "/installer"]) {
      const { html } = await get(path, cookie);
      const form = formOf(html);
      expect(form, path).not.toBeNull();
      expect(form?.includes(`name="retour" value="${path}"`), path).toBe(true);
    }
  });

  it("is absent from the focus shell", async () => {
    for (const path of ["/connexion", "/invitation"]) {
      const { response, html } = await get(path);
      expect(response.status, path).not.toBe(404);
      expect(html.includes('<nav class="nav"'), path).toBe(false);
      expect(html.includes("/apparence"), path).toBe(false);
      expect(html.includes("theme-option"), path).toBe(false);
    }
  });

  it("is absent from the one-time link page, shown or already shown (P12a)", async () => {
    const created = await post("/contacts/invitations", {}, { cookie });
    const location = created.headers.get("Location") ?? "";
    expect(location.startsWith("/contacts/invitations/lien/")).toBe(true);
    const first = await get(location, cookie);
    expect(first.response.status).toBe(200);
    expect(first.html.includes("/apparence")).toBe(false);
    const second = await get(location, cookie);
    expect(second.html.includes("/apparence")).toBe(false);
    expect(second.html.includes("theme-option")).toBe(false);
  });

  it("is absent from a page that answers a POST", async () => {
    const refused = await post(
      "/confirmer/x/envoyer",
      {},
      { cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(refused.status).toBe(403);
    const refusedHtml = await refused.text();
    expect(decode(refusedHtml)).toContain("Cette action a été bloquée");
    expect(refusedHtml.includes("/apparence")).toBe(false);

    const invalid = await post("/connexion/email", {
      email: "pas-une-adresse",
      next: "/installer",
    });
    const invalidHtml = await invalid.text();
    expect(invalidHtml.includes("<form")).toBe(true);
    expect(invalidHtml.includes("/apparence")).toBe(false);
    expect(invalidHtml.includes("theme-option")).toBe(false);
  });

  it("never echoes the requested path of an unknown page", async () => {
    const { response, html } = await get("/nope-CANARY7F3A91?q=CANARY7F3A91");
    expect(response.status).toBe(404);
    expect(html.includes("CANARY7F3A91")).toBe(false);
    expect(html.includes("nope")).toBe(false);
    expect(formOf(html)?.includes('name="retour" value="/"')).toBe(true);
  });
});

describe("POST /apparence on the application host (P59)", () => {
  it("sets the cookie and answers 303 to the way back without a session", async () => {
    const response = await post(
      "/apparence",
      { apparence: "clair", retour: "/messages" },
      { headers: { Origin: BASE } },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/messages");
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie.startsWith("apparence=clair;")).toBe(true);
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("goes back to the root for an unsafe way back and sets no cookie for an unknown value", async () => {
    const response = await post(
      "/apparence",
      { apparence: "bleu", retour: "//evil.example/x" },
      { headers: { Origin: BASE } },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("refuses a foreign origin with the phase-2 403 page and no cookie", async () => {
    const response = await post(
      "/apparence",
      { apparence: "clair", retour: "/messages" },
      { headers: { Origin: "https://evil.example" } },
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
    const html = await response.text();
    expect(decode(html)).toContain("Cette action a été bloquée");
    expect(html.includes("/apparence")).toBe(false);
  });

  it("refuses a request without an origin", async () => {
    const response = await post(
      "/apparence",
      { apparence: "clair" },
      { withOrigin: false },
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("logs the route template and nothing else about the choice", async () => {
    const capture = captureConsole();
    try {
      await post(
        "/apparence",
        { apparence: "clair", retour: "/messages" },
        { headers: { Origin: BASE } },
      );
    } finally {
      capture.restore();
    }
    expect(capture.lines).toHaveLength(1);
    const entry = JSON.parse(capture.lines[0] as string);
    expect(entry.event).toBe("http_request");
    expect(entry.route).toBe("/apparence");
    expect(entry.status).toBe(303);
    expect(capture.text().includes("clair")).toBe(false);
  });

  it("round-trips: the cookie it sets selects the theme of the page", async () => {
    const response = await post(
      "/apparence",
      { apparence: "systeme", retour: "/securite" },
      { headers: { Origin: BASE } },
    );
    const value = (response.headers.get("set-cookie") ?? "").split(";")[0];
    const { html } = await get("/securite", value);
    expect(html.includes('<html lang="fr" data-theme="systeme">')).toBe(true);
    expect(pressedOf(formOf(html) ?? "")).toEqual(["systeme"]);
  });

  it("is not served by GET", async () => {
    const { response } = await get("/apparence");
    expect(response.status).toBe(404);
    expect(env.PUBLIC_BASE_URL).toBe(BASE);
  });
});
