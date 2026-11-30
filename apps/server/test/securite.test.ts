import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import { describe, expect, it } from "vitest";
import {
  BASE,
  connectAndGetToken,
  getJson,
  mcpRpc,
} from "./helpers/oauth-flow.ts";

// The forbidden wording lives here and nowhere else: neither the shared constant nor the page
// may carry it (PLAT-03). Phase 3 delivers encryption at rest with a server-held key, not
// end-to-end encryption.
const FORBIDDEN_WORDING = /bout\s+en\s+bout|end[-\s]?to[-\s]?end|\bE2E\b/i;

// hono/jsx escapes text nodes; decode the five entities so the assertions read like the page.
function decodeEntities(html: string): string {
  return html
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

async function getPage(path: string): Promise<{
  response: Response;
  html: string;
  text: string;
}> {
  const response = await SELF.fetch(`${BASE}${path}`, { redirect: "manual" });
  const html = await response.text();
  return { response, html, text: decodeEntities(html) };
}

describe("CONFIDENTIALITY_STATEMENT_FR", () => {
  it("states in the present tense what phase 3 delivers, and keeps only the purge in the future", () => {
    expect(CONFIDENTIALITY_STATEMENT_FR).toContain(
      "est chiffré en transit et au repos",
    );
    expect(CONFIDENTIALITY_STATEMENT_FR).toContain(
      "ne peut plus être accepté ni lu",
    );
    expect(CONFIDENTIALITY_STATEMENT_FR).toContain("arrivera");
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toContain("sera chiffré");
  });

  it("never claims that a message is deleted", () => {
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toMatch(/supprim|effac/i);
  });

  it("carries no end-to-end wording", () => {
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toMatch(FORBIDDEN_WORDING);
  });
});

describe.each(["/securite", "/security"])("GET %s", (path) => {
  it("serves the confidentiality page as HTML, same URL, no redirect", async () => {
    const { response } = await getPage(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
  });

  it("quotes the single statement verbatim and says what exists today", async () => {
    const { response, text } = await getPage(path);
    expect(response.status).toBe(200);
    expect(text).toContain(CONFIDENTIALITY_STATEMENT_FR);
    expect(text).toContain(
      "depuis votre Claude, vous pouvez envoyer un brief à un contact confirmé, qui l'accepte ou le refuse, puis le lit sur le web.",
    );
    expect(text).toContain("n'est pas affilié à Anthropic");
    expect(text).toContain("Union européenne");
    expect(text).toContain("aucune adresse e-mail");
    expect(text).toContain("(Workers Logs) est désactivée");
    expect(text).toContain(env.PRODUCT_NAME);
  });

  it("states the honest limit: the server can decrypt a message and does so only to show it", async () => {
    const { text } = await getPage(path);
    expect(text).toContain(
      "Le serveur détient la clé qui protège ces clés : il peut donc déchiffrer un message, et ne le fait que pour l'afficher à son destinataire.",
    );
    expect(text).toContain(
      "le serveur le déchiffre en mémoire pour l'afficher",
    );
    expect(text).toContain("Messages : stockés chiffrés dans la base");
    expect(text).toContain("empreinte SHA-256");
  });

  it("makes no claim about Claude reading messages or about deletion", async () => {
    const { text } = await getPage(path);
    for (const phrase of [
      "ne stocke encore aucun message",
      "lit vos messages",
      "lit le message",
      "lire dans Claude",
      "supprimé",
      "effacé",
    ]) {
      expect(text).not.toContain(phrase);
    }
  });

  it("never uses end-to-end wording anywhere on the page", async () => {
    const { response, html, text } = await getPage(path);
    expect(response.status).toBe(200);
    expect(html).not.toMatch(FORBIDDEN_WORDING);
    expect(text).not.toMatch(FORBIDDEN_WORDING);
  });

  it("carries the locked-down security headers", async () => {
    const { response } = await getPage(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});

describe("GET /", () => {
  it("redirects to the install guide, which links to the security page", async () => {
    const response = await SELF.fetch(`${BASE}/`, { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/installer");
    const guide = await getPage("/installer");
    expect(guide.html).toContain(
      '<a href="/securite">Sécurité et confidentialité</a>',
    );
  });
});

describe("brand safety", () => {
  const BRAND = /claude|anthropic/i;

  it("keeps the product name, the MCP server title and resource_name free of third-party marks", async () => {
    expect(env.PRODUCT_NAME).not.toMatch(BRAND);

    const metadata = await getJson("/.well-known/oauth-protected-resource/mcp");
    expect(metadata.status).toBe(200);
    expect(String(metadata.json.resource_name)).not.toMatch(BRAND);

    const session = await connectAndGetToken();
    const init = await mcpRpc(session.accessToken, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "claude-ai", version: "0.1.0" },
      },
    });
    expect(init.status).toBe(200);
    const serverInfo = init.body?.result?.serverInfo;
    expect(String(serverInfo?.title)).not.toMatch(BRAND);
    expect(String(serverInfo?.name)).not.toMatch(BRAND);
  });
});
