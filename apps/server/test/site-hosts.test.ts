// The apex answers only its own paths (plan 07-02, task 2; UI-SPEC D101, D102, P56, P58, P59, P61):
// the landing, the theme form, the stylesheet, fonts and favicon, and robots.txt. Every other path
// of the apex is a 404 and every path of www a 301, before any application, OAuth or connector code
// runs. The theme form refuses what does not come from our own pages and never sets a cookie from
// an unknown value.
import { createExecutionContext, SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.ts";
import { BASE } from "./helpers/oauth-flow.ts";

const APEX = "https://hopbrief.com";
const WWW = "https://www.hopbrief.com";
const HTML = { Accept: "text/html" };
const FORM = "application/x-www-form-urlencoded";

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function postApparence(
  body: string,
  headers: Record<string, string> = {},
  contentType: string = FORM,
): Promise<Response> {
  return SELF.fetch(`${APEX}/apparence`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: APEX, "Content-Type": contentType, ...headers },
    body,
  });
}

const CLOSED_PATHS: ReadonlyArray<readonly [string, string]> = [
  ["GET", "/mcp"],
  ["POST", "/mcp"],
  ["GET", "/authorize"],
  ["POST", "/token"],
  ["POST", "/register"],
  ["GET", "/.well-known/oauth-protected-resource/mcp"],
  ["GET", "/.well-known/oauth-authorization-server"],
  ["GET", "/connexion"],
  ["GET", "/installer"],
  ["GET", "/securite"],
  ["GET", "/messages"],
  ["GET", "/api/auth/callback/google"],
  ["GET", "/contacts/invitations/lien/x"],
  ["GET", "/p/0123.png"],
];

describe("every other path of the apex (D101, P58)", () => {
  for (const [method, path] of CLOSED_PATHS) {
    it(`${method} ${path} answers the 404 page, never a connector answer`, async () => {
      const response = await SELF.fetch(`${APEX}${path}`, {
        method,
        redirect: "manual",
        headers: HTML,
      });
      expect(response.status).toBe(404);
      expect(response.headers.get("www-authenticate")).toBeNull();
      const html = await response.text();
      expect(
        html.includes("Cette page n'existe pas".replace("'", "&#39;")),
      ).toBe(true);
      expect(html.includes('<meta name="robots" content="noindex"/>')).toBe(
        true,
      );
      expect(html.includes('href="/">Retour à l&#39;accueil</a>')).toBe(true);
      if (method !== "GET") {
        expect(html.includes("theme-switch")).toBe(false);
      }
    });

    it(`${method} ${path} answers plain text without Accept text/html`, async () => {
      const response = await SELF.fetch(`${APEX}${path}`, {
        method,
        redirect: "manual",
      });
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toBe(
        "text/plain; charset=utf-8",
      );
      expect(response.headers.get("www-authenticate")).toBeNull();
      expect(await response.text()).toBe("Not found");
    });

    it(`${method} ${path} on www redirects to the apex`, async () => {
      const response = await SELF.fetch(`${WWW}${path}`, {
        method,
        redirect: "manual",
      });
      expect(response.status).toBe(301);
      expect(response.headers.get("location")).toBe(`${APEX}${path}`);
      expect(response.headers.get("www-authenticate")).toBeNull();
    });
  }

  it("never echoes the path or the query of a 404", async () => {
    const response = await SELF.fetch(`${APEX}/CANARY7F3A91?q=CANARY7F3A91`, {
      redirect: "manual",
      headers: HTML,
    });
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(html.includes("CANARY7F3A91")).toBe(false);
    expect(html.toLowerCase().includes("canary7f3a91")).toBe(false);
  });

  it("answers a method the landing does not take with a 404", async () => {
    const response = await SELF.fetch(`${APEX}/`, {
      method: "PUT",
      redirect: "manual",
    });
    expect(response.status).toBe(404);
  });

  it("answers HEAD of the landing like GET, with no body", async () => {
    const get = await SELF.fetch(`${APEX}/`, { headers: HTML });
    const head = await SELF.fetch(`${APEX}/`, {
      method: "HEAD",
      headers: HTML,
    });
    expect(head.status).toBe(200);
    for (const name of [
      "content-type",
      "content-security-policy",
      "cache-control",
      "vary",
    ]) {
      expect(head.headers.get(name), name).toBe(get.headers.get(name));
    }
    expect(await head.text()).toBe("");
  });
});

describe("assets and robots on the apex (D102, P61)", () => {
  for (const path of [
    "/assets/relay.css",
    "/assets/favicon.svg",
    "/assets/fonts/geist-sans-1.9.2.woff2",
    "/assets/fonts/geist-mono-regular-1.9.2.woff2",
  ]) {
    it(`serves ${path} exactly as the application host does`, async () => {
      const site = await SELF.fetch(`${APEX}${path}`);
      const app = await SELF.fetch(`${BASE}${path}`);
      expect(site.status).toBe(200);
      expect(site.headers.get("content-type")).toBe(
        app.headers.get("content-type"),
      );
      expect(site.headers.get("cache-control")).toBe(
        app.headers.get("cache-control"),
      );
      expect(await sha256(await site.arrayBuffer())).toBe(
        await sha256(await app.arrayBuffer()),
      );
    });
  }

  it("answers 404 for the copy script on the apex (plan 08-06: no copy field there)", async () => {
    const site = await SELF.fetch(`${APEX}/assets/copier.js`, {
      redirect: "manual",
    });
    expect(site.status).toBe(404);
    const app = await SELF.fetch(`${BASE}/assets/copier.js`);
    expect(app.status).toBe(200);
  });

  it("answers 404 for an unknown asset, on the apex too", async () => {
    const response = await SELF.fetch(`${APEX}/assets/nope.css`, {
      redirect: "manual",
    });
    expect(response.status).toBe(404);
  });

  it("serves robots.txt on the apex only", async () => {
    const site = await SELF.fetch(`${APEX}/robots.txt`);
    expect(site.status).toBe(200);
    expect(site.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await site.text()).toBe("User-agent: *\nAllow: /\n");
    const app = await SELF.fetch(`${BASE}/robots.txt`, { redirect: "manual" });
    expect(app.status).toBe(404);
  });
});

describe("POST /apparence on the apex (D95, P59)", () => {
  it("refuses a foreign origin with the 403 page and no cookie", async () => {
    const response = await postApparence("apparence=clair&retour=/", {
      Origin: "https://evil.example",
      Accept: "text/html",
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
    const html = await response.text();
    expect(html.includes("Cette action a été bloquée")).toBe(true);
    expect(html.includes("theme-switch")).toBe(false);
  });

  it("refuses a request with neither Origin nor Sec-Fetch-Site", async () => {
    const response = await SELF.fetch(`${APEX}/apparence`, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": FORM },
      body: "apparence=clair&retour=/",
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("refuses Sec-Fetch-Site cross-site even with the right Origin", async () => {
    const response = await postApparence("apparence=clair&retour=/", {
      "Sec-Fetch-Site": "cross-site",
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("accepts Sec-Fetch-Site same-origin without an Origin header", async () => {
    const response = await SELF.fetch(`${APEX}/apparence`, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": FORM, "Sec-Fetch-Site": "same-origin" },
      body: "apparence=systeme&retour=/",
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("set-cookie")).toContain("apparence=systeme");
  });

  it("answers 303 without a cookie for an unknown theme", async () => {
    const response = await postApparence("apparence=noir&retour=/securite");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/securite");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("sends an unsafe retour to the landing", async () => {
    const unsafe = [
      "//evil.example",
      "https://evil.example/x",
      "/a b",
      "/x?y=1",
      "/%2F%2Fevil",
      `/${"a".repeat(201)}`,
    ];
    for (const retour of unsafe) {
      const body = new URLSearchParams({ apparence: "clair", retour });
      const response = await postApparence(body.toString());
      expect(response.status, retour).toBe(303);
      expect(response.headers.get("location"), retour).toBe("/");
    }
  });

  it("keeps a safe retour of 200 characters", async () => {
    const retour = `/${"a".repeat(200)}`;
    const body = new URLSearchParams({ apparence: "clair", retour });
    const response = await postApparence(body.toString());
    expect(response.headers.get("location")).toBe(retour);
  });

  it("ignores a multipart body", async () => {
    const response = await postApparence(
      "apparence=clair&retour=/securite",
      {},
      "multipart/form-data; boundary=x",
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("ignores a body above 2048 bytes", async () => {
    const response = await postApparence(
      `apparence=clair&retour=/securite&pad=${"a".repeat(3000)}`,
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("the theme cookie is parsed strictly (T-07-06)", () => {
  it("falls back to the dark theme for an injected value", async () => {
    const response = await SELF.fetch(`${APEX}/`, {
      headers: { ...HTML, Cookie: "apparence=<script>" },
    });
    const html = await response.text();
    expect(html.includes('data-theme="sombre"')).toBe(true);
    expect(html.includes("<script")).toBe(false);
  });

  it("only reads the first cookie of that name", async () => {
    const response = await SELF.fetch(`${APEX}/`, {
      headers: { ...HTML, Cookie: "apparence=noir; apparence=clair" },
    });
    expect((await response.text()).includes('data-theme="sombre"')).toBe(true);
  });
});

describe("the apex reads nothing private (T-07-07)", () => {
  function throwing(): unknown {
    return new Proxy(
      {},
      {
        get() {
          throw new Error("injected: private binding read on the apex");
        },
      },
    );
  }

  function privateFree(): Env {
    return {
      ...env,
      DB: throwing(),
      OAUTH_KV: throwing(),
    } as unknown as Env;
  }

  it("answers the landing, the theme form and /mcp with no database or key-value access", async () => {
    const envCopy = privateFree();
    const landing = await worker.fetch(
      new Request(`${APEX}/`, { headers: HTML }),
      envCopy,
      createExecutionContext(),
    );
    expect(landing.status).toBe(200);
    const theme = await worker.fetch(
      new Request(`${APEX}/apparence`, {
        method: "POST",
        headers: { Origin: APEX, "Content-Type": FORM },
        body: "apparence=clair&retour=/",
      }),
      envCopy,
      createExecutionContext(),
    );
    expect(theme.status).toBe(303);
    const mcp = await worker.fetch(
      new Request(`${APEX}/mcp`, { method: "POST" }),
      envCopy,
      createExecutionContext(),
    );
    expect(mcp.status).toBe(404);
    const www = await worker.fetch(
      new Request(`${WWW}/mcp`),
      envCopy,
      createExecutionContext(),
    );
    expect(www.status).toBe(301);
  });
});
