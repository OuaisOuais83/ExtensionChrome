import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import { describe, expect, it } from "vitest";
import { fmtDuration, TAINT_TTL_MS } from "../src/core/policy/egress.ts";
import securiteSource from "../src/pages/securite.tsx?raw";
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

// The new sections go through fr(): their sentences carry no-break spaces before « : ; ? » and
// inside the guillemets. `flat` reads them with ordinary spaces; `text` stays byte-exact.
function flatten(text: string): string {
  return text.replaceAll("\u00a0", " ").replaceAll("\u202f", " ");
}

async function getPage(path: string): Promise<{
  response: Response;
  html: string;
  text: string;
  flat: string;
}> {
  const response = await SELF.fetch(`${BASE}${path}`, { redirect: "manual" });
  const html = await response.text();
  const text = decodeEntities(html);
  return { response, html, text, flat: flatten(text) };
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

  it("makes no claim of deletion, and no phase-3 claim that nothing is stored or that Claude reads freely", async () => {
    const { text } = await getPage(path);
    for (const phrase of [
      "ne stocke encore aucun message",
      "lit vos messages",
      "lit le message",
      "supprimé",
      "effacé",
    ]) {
      expect(text).not.toContain(phrase);
    }
  });

  it("states in the present tense what phase 4 delivers, between « Ce que nous ne faisons pas » and « Où sont vos données »", async () => {
    const { html, text, flat } = await getPage(path);
    const window = fmtDuration(TAINT_TTL_MS);
    const order = [
      "<h2>Ce que nous ne faisons pas</h2>",
      "<h2>Quand votre Claude lit un message reçu</h2>",
      '<h2 id="limites">Ce que ces règles ne garantissent pas</h2>',
      "<h2>Où sont vos données</h2>",
    ].map((heading) => html.indexOf(heading));
    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const sentence of [
      "Votre Claude ne peut lire un message reçu qu'après que vous l'avez accepté vous-même, sur une page web de ce service. Aucun outil du service ne permet d'accepter un message. Avant l'acceptation, votre Claude ne voit que des informations produites par le service (l'adresse e-mail vérifiée de l'expéditeur, la date et la taille), et le nom que l'expéditeur a lui-même choisi, présenté comme non vérifié, filtré et limité en longueur.",
      "Quand votre Claude lit un message accepté, le texte lui arrive présenté comme écrit par quelqu'un d'autre, entre des repères choisis au hasard à chaque lecture. Nous retirons d'abord les caractères invisibles et nous neutralisons les images et les liens écrits en Markdown.",
      `Après chaque lecture d'un message, tout envoi demandé par votre Claude reste en attente pendant ${window} : il ne part que si vous le confirmez sur une page web de ce service, où vous voyez le destinataire et le texte exact. Aucun outil du service ne peut donner cette confirmation.`,
      "Les envois sont aussi plafonnés par compte, par heure, par jour et par destinataire. Au-delà, l'envoi est refusé et rien ne part.",
      "Ces règles réduisent le risque qu'un message cherche à diriger votre Claude ; elles ne le suppriment pas. Nous ne pouvons pas promettre qu'un texte reçu n'influencera jamais votre Claude.",
      `La confirmation s'applique pendant ${window} après la dernière lecture. Si une même conversation se poursuit plus longtemps, les envois suivants ne demandent plus de confirmation.`,
      "Si un agent pilote votre navigateur à votre place, il peut ouvrir la page de confirmation et la valider. Cette page est la meilleure protection que nous offrons aujourd'hui ; ce n'est pas une garantie absolue.",
      "Ces règles ne concernent que ce service. Elles ne contrôlent pas ce que votre Claude fait avec vos autres connecteurs, par exemple une messagerie, des documents ou un navigateur.",
    ]) {
      expect(flat).toContain(sentence);
    }
    // fr() ran on the new paragraphs: a no-break space before the colon and inside guillemets.
    expect(text).toContain(`pendant ${window}\u00a0:`);
  });

  it("computes the window from the constant and never writes a literal duration", async () => {
    const { flat } = await getPage(path);
    expect(flat).toContain(`pendant ${fmtDuration(TAINT_TTL_MS)} :`);
    // The source holds no literal « 2 heures »: if the constant changes, the page follows.
    expect(securiteSource).not.toContain("2 heures");
    expect(securiteSource).toContain("fmtDuration(TAINT_TTL_MS)");
  });

  it("keeps every phase-3 sentence of the page unchanged", async () => {
    const { text } = await getPage(path);
    for (const sentence of [
      "Nous ne journalisons que des métadonnées techniques, jamais de contenu.",
      "Aucune publicité n'apparaît dans les résultats de nos outils. Aucun outil du service ne lit l'historique de vos conversations.",
      "Aucune action ne sera jamais déclenchée automatiquement à l'arrivée d'un message.",
      "Base de données et stockage de fichiers : créés dans la juridiction Union européenne de l'hébergeur.",
      "Contact : le porteur du projet, dont l'adresse est communiquée aux testeurs invités.",
    ]) {
      expect(text).toContain(sentence);
    }
  });

  it("makes no promise of injection-proofing in the new sections", async () => {
    const { html } = await getPage(path);
    const start = html.indexOf(
      "<h2>Quand votre Claude lit un message reçu</h2>",
    );
    const end = html.indexOf("<h2>Où sont vos données</h2>");
    const added = flatten(decodeEntities(html.slice(start, end)));
    expect(added.length).toBeGreaterThan(500);
    expect(added).not.toMatch(FORBIDDEN_WORDING);
    expect(added).not.toMatch(
      /inviolable|sans risque|protégé contre|infaillible|à l'abri|\b(?:est|sont|soit|soient)\s+garanti|\ba compris\b|\ba bien lu\b|empêche/i,
    );
  });

  it("states in the present tense what the browser notifications store and who sees them, after « Où sont vos données » and before « Qui sommes-nous »", async () => {
    const { html, text, flat } = await getPage(path);
    const order = [
      "<h2>Où sont vos données</h2>",
      '<h2 id="notifications">Notifications du navigateur</h2>',
      "<h2>Qui sommes-nous</h2>",
    ].map((heading) => html.indexOf(heading));
    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.split('id="notifications"')).toHaveLength(2);
    for (const sentence of [
      "Si vous activez les notifications de votre navigateur sur la page Notifications, nous enregistrons l'adresse d'abonnement que votre navigateur nous fournit et ses clés, dans la même base de données, dans l'Union européenne. Nous les effaçons quand vous désactivez les notifications, quand votre navigateur les refuse, après des échecs répétés, ou avec votre compte.",
      "Chaque notification passe par le service de notification de l'éditeur de votre navigateur : Google pour Chrome et la plupart des navigateurs basés sur Chromium, Mozilla pour Firefox, Apple pour Safari, Microsoft pour Edge sous Windows. Ce service peut se trouver hors de l'Union européenne. Il voit qu'une notification vous est envoyée et à quel moment ; son contenu est chiffré pour votre navigateur, et ce service ne peut pas le lire.",
      "Une notification contient seulement l'adresse e-mail vérifiée de l'expéditeur. Elle ne contient jamais le titre ni le texte du message, ni le nom choisi par l'expéditeur. Les notifications sont facultatives : l'e-mail d'arrivée reste envoyé.",
    ]) {
      expect(flat).toContain(sentence);
    }
    // fr() ran on the new paragraphs: a no-break space before the colon.
    expect(text).toContain("votre navigateur : Google");
    // The legal-review marker is a code comment, never rendered.
    expect(text).not.toContain("À VALIDER PAR UN JURISTE");
  });

  it("keeps the new section free of end-to-end wording and of any promise", async () => {
    const { html } = await getPage(path);
    const start = html.indexOf('<h2 id="notifications">');
    const end = html.indexOf("<h2>Qui sommes-nous</h2>");
    const added = flatten(decodeEntities(html.slice(start, end)));
    expect(added.length).toBeGreaterThan(500);
    expect(added).not.toMatch(FORBIDDEN_WORDING);
    expect(added).not.toMatch(/garanti|inviolable|sans risque|infaillible/i);
    // The section states no delay figure.
    expect(added).not.toMatch(/minute|seconde|instantan|temps réel|immédiat/i);
  });

  it("never says push, abonnement (outside « adresse d'abonnement ») or service worker in the new section", async () => {
    const { html } = await getPage(path);
    const start = html.indexOf('<h2 id="notifications">');
    const end = html.indexOf("<h2>Qui sommes-nous</h2>");
    const added = flatten(decodeEntities(html.slice(start, end)));
    expect(added).not.toMatch(/\bpush\b|service worker/i);
    expect(added.replaceAll("adresse d'abonnement", "")).not.toMatch(
      /abonnement/i,
    );
  });

  it("keeps the tense rule header comment up to date", () => {
    expect(securiteSource).toContain("Phase 04.1 delivers");
    expect(securiteSource).toContain("À VALIDER PAR UN JURISTE");
  });

  it("links the confirmation page to the limits section: the anchor exists once", async () => {
    const { html } = await getPage(path);
    expect(html.split('id="limites"')).toHaveLength(2);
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
