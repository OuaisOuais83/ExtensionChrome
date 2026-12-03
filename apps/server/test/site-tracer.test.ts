// Tracer of plan 07-02: the apex (hopbrief.com) answers with the HopBrief hero in the dark theme,
// the theme choice round-trips through a form and a cookie with no JavaScript, www redirects, and
// the apex never reaches the connector, OAuth or application code. The application host is
// unchanged (UI-SPEC D95, D98, D101, D106; decisions B2 to B6).
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CSP_PAGE } from "../src/ui/page.tsx";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";

const APEX = "https://hopbrief.com";
const WWW = "https://www.hopbrief.com";
const HTML = { Accept: "text/html" };

async function get(
  url: string,
  headers: Record<string, string> = HTML,
): Promise<{ response: Response; html: string }> {
  const response = await SELF.fetch(url, { redirect: "manual", headers });
  return { response, html: await response.text() };
}

function pressedOf(html: string): string[] {
  return [...html.matchAll(/<button[^>]*>/g)]
    .map((match) => match[0])
    .filter((tag) => tag.includes("theme-option"))
    .filter((tag) => tag.includes('aria-pressed="true"'))
    .map((tag) => /value="([^"]*)"/.exec(tag)?.[1] ?? "");
}

describe("the apex landing (D95, D98, D106)", () => {
  it("answers 200 with the page headers of the landing", async () => {
    const { response } = await get(`${APEX}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(response.headers.get("cache-control")).toBe(
      "no-cache, no-transform",
    );
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
  });

  it("renders the dark hero with the brand mark, the CTA and the theme form", async () => {
    const { html } = await get(`${APEX}/`);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html.includes('<html lang="fr" data-theme="sombre">')).toBe(true);
    expect(html.includes('<meta name="color-scheme" content="dark"/>')).toBe(
      true,
    );
    expect(html.match(/<meta name="theme-color"/g)).toHaveLength(1);
    expect(html.includes('<meta name="theme-color" content="#070A0A"/>')).toBe(
      true,
    );
    expect(html.includes('<meta name="robots" content="index, follow"/>')).toBe(
      true,
    );
    // The four shapes of the brand mark, exact.
    expect(html.includes('class="brand-mark"')).toBe(true);
    expect(html.includes('viewBox="0 0 32 32"')).toBe(true);
    expect(html.includes('class="brand-tile"')).toBe(true);
    // Two ink stems in the header mark (07-07 adds a second mark to the demo chip, 16 px).
    const header = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? "";
    expect(header.match(/class="brand-ink"/g)).toHaveLength(2);
    expect(html.includes("M10.5 16.5C13 9 19 8 23.25 12")).toBe(true);
    expect(html.includes("<span>HopBrief</span>")).toBe(true);
    expect(
      html.includes("Envoyez un brief de votre Claude à celui de Paul."),
    ).toBe(true);
    // One primary call to action, pointing at the application host.
    expect(html.match(/btn--primary/g)).toHaveLength(1);
    const cta = `href="${env.PUBLIC_BASE_URL}/connexion?next=/installer"`;
    expect(html.includes(cta)).toBe(true);
    expect(
      /<a class="btn btn--primary"[^>]*>Créer un compte<\/a>/.test(html),
    ).toBe(true);
    expect(
      html.includes("<p>Fonctionne avec Claude. Non affilié à Anthropic.</p>"),
    ).toBe(true);
    // The theme form: no JavaScript, one pressed button.
    expect(html.includes('<form method="post" action="/apparence"')).toBe(true);
    expect(html.includes('name="retour" value="/"')).toBe(true);
    expect(pressedOf(html)).toEqual(["sombre"]);
    expect(html.includes("<script")).toBe(false);
    expect(html.includes(" style=")).toBe(false);
  });

  it("logs exactly one http_request line with the route template", async () => {
    const capture = captureConsole();
    try {
      await get(`${APEX}/`);
    } finally {
      capture.restore();
    }
    expect(capture.lines).toHaveLength(1);
    const entry = JSON.parse(capture.lines[0] as string);
    expect(entry.event).toBe("http_request");
    expect(entry.route).toBe("/");
    expect(entry.status).toBe(200);
  });
});

describe("the theme choice without JavaScript (D95)", () => {
  it("sets the cookie and sends the visitor back to the page", async () => {
    const response = await SELF.fetch(`${APEX}/apparence`, {
      method: "POST",
      redirect: "manual",
      headers: {
        Origin: APEX,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "apparence=clair&retour=/",
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const cookie = response.headers.get("set-cookie") ?? "";
    for (const part of [
      "apparence=clair",
      "Path=/",
      "Max-Age=31536000",
      "SameSite=Lax",
      "Secure",
      "HttpOnly",
    ]) {
      expect(cookie, part).toContain(part);
    }
  });

  it("renders the light theme from the cookie", async () => {
    const { html } = await get(`${APEX}/`, {
      ...HTML,
      Cookie: "apparence=clair",
    });
    expect(html.includes('data-theme="clair"')).toBe(true);
    expect(html.includes('<meta name="color-scheme" content="light"/>')).toBe(
      true,
    );
    expect(html.includes('<meta name="theme-color" content="#F3F8F8"/>')).toBe(
      true,
    );
    expect(pressedOf(html)).toEqual(["clair"]);
  });

  it("renders both theme colours for « Comme l'appareil »", async () => {
    const { html } = await get(`${APEX}/`, {
      ...HTML,
      Cookie: "apparence=systeme",
    });
    expect(html.includes('data-theme="systeme"')).toBe(true);
    expect(
      html.includes('<meta name="color-scheme" content="light dark"/>'),
    ).toBe(true);
    expect(html.match(/<meta name="theme-color"/g)).toHaveLength(2);
    expect(
      html.includes(
        '<meta name="theme-color" content="#F3F8F8" media="(prefers-color-scheme: light)"/>',
      ),
    ).toBe(true);
    expect(
      html.includes(
        '<meta name="theme-color" content="#070A0A" media="(prefers-color-scheme: dark)"/>',
      ),
    ).toBe(true);
    expect(pressedOf(html)).toEqual(["systeme"]);
  });
});

describe("the hosts (D101)", () => {
  it("redirects www to the apex without the query", async () => {
    const response = await SELF.fetch(`${WWW}/x?y=1`, { redirect: "manual" });
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://hopbrief.com/x");
    expect(await response.text()).toBe("");
  });

  it("answers 404 on /mcp of the apex, with no WWW-Authenticate", async () => {
    const response = await SELF.fetch(`${APEX}/mcp`, { redirect: "manual" });
    expect(response.status).toBe(404);
    expect(response.headers.get("www-authenticate")).toBeNull();
  });

  it("leaves the application host unchanged", async () => {
    const root = await SELF.fetch(`${BASE}/`, { redirect: "manual" });
    expect(root.status).toBe(302);
    expect(root.headers.get("location")).toBe("/installer");
    const mcp = await SELF.fetch(`${BASE}/mcp`, { redirect: "manual" });
    expect(mcp.status).toBe(401);
    expect(mcp.headers.get("www-authenticate")).not.toBeNull();
  });
});
