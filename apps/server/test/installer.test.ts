// Install guide (UI-SPEC P5): official prefill link built from PUBLIC_BASE_URL, step count
// computed from the data list, signed-in and signed-out states, screenshot presence rule, the
// Claude Code and organisation sections, and the honesty rules of the copy.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  claudeCodeCommand,
  INSTALL_STEPS,
  InstallerPage,
  installLink,
  presentScreenshots,
} from "../src/pages/installer.tsx";
import type { StaticFetcher } from "../src/static-assets.ts";
import { CSP_PAGE } from "../src/ui/page.tsx";
import { getJson, signInTestUser, TEST_EMAIL } from "./helpers/oauth-flow.ts";
import { decode, page } from "./helpers/signin.ts";

const HONESTY = /un clic|en un instant|minute|seconde/i;

async function renderGuide(
  options: Partial<Parameters<typeof InstallerPage>[0]> = {},
): Promise<string> {
  const node = InstallerPage({ env, account: null, ...options });
  return decode(await Promise.resolve(node.toString()));
}

function primaryButtons(html: string): number {
  return (html.match(/class="btn btn--primary"/g) ?? []).length;
}

function stepTitles(html: string): string[] {
  return [...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((match) => match[1] ?? "");
}

describe("GET /", () => {
  it("redirects to the install guide with a fixed relative target", async () => {
    const { response } = await page("/");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/installer");
  });
});

describe("installLink", () => {
  it("has the documented format and a connectorUrl equal to the protected resource", async () => {
    const link = installLink(env);
    const url = new URL(link);
    expect(`${url.origin}${url.pathname}`).toBe(
      "https://claude.ai/customize/connectors",
    );
    expect(url.searchParams.get("modal")).toBe("add-custom-connector");
    expect(url.searchParams.get("connectorName")).toBe(env.PRODUCT_NAME);
    expect(link).toContain(
      `connectorUrl=${encodeURIComponent(`${env.PUBLIC_BASE_URL}/mcp`)}`,
    );
    const metadata = await getJson("/.well-known/oauth-protected-resource/mcp");
    expect(url.searchParams.get("connectorUrl")).toBe(
      String(metadata.json.resource),
    );
  });

  it("never carries a doubled slash when the base has trailing slashes", () => {
    const link = installLink({
      PRODUCT_NAME: "Relay",
      PUBLIC_BASE_URL: "https://relay.example//",
    });
    expect(new URL(link).searchParams.get("connectorUrl")).toBe(
      "https://relay.example/mcp",
    );
  });

  it("builds the Claude Code command from the lowercased letters and digits of the name", () => {
    expect(claudeCodeCommand(env)).toBe(
      `claude mcp add --transport http hopbrief ${env.PUBLIC_BASE_URL}/mcp`,
    );
    expect(
      claudeCodeCommand({
        PRODUCT_NAME: "Mon Relais 2!",
        PUBLIC_BASE_URL: "https://x.example/",
      }),
    ).toBe("claude mcp add --transport http monrelais2 https://x.example/mcp");
  });
});

describe("GET /installer signed out", () => {
  it("answers in the app shell with the exact page headers and the nav item current", async () => {
    const { response, html } = await page("/installer");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(html).toContain(
      '<a href="/installer" aria-current="page">Installer</a>',
    );
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it("states the title, the computed step count, the phase of service and the Free-plan notice", async () => {
    const { text } = await page("/installer");
    expect(text).toContain(
      `<h1>Relier votre Claude à ${env.PRODUCT_NAME}</h1>`,
    );
    expect(text).toContain(
      `Voici les ${INSTALL_STEPS.length} étapes, dans l'ordre. La première se fait ici, les autres dans Claude.`,
    );
    expect(INSTALL_STEPS).toHaveLength(6);
    // Phase 4 (plan 04-10): reading in Claude exists, and so does the held send after a read.
    expect(text).toContain(
      "Le service est en phase de test : depuis votre Claude relié, vous pouvez envoyer un brief à l'un de vos contacts, et lire ceux que vous avez acceptés sur le web. Après une lecture, vos envois attendent votre confirmation sur une page web.",
    );
    expect(text).not.toContain("La lecture directement dans Claude ouvrira");
    expect(text).not.toContain("qui le lit sur le web après l'avoir accepté");
    expect(text).not.toContain(
      "permet pour l'instant de vérifier la connexion",
    );
    expect(text).toContain(
      "Sur le plan gratuit de Claude, un seul connecteur personnalisé est possible.",
    );
    expect(text).toMatch(/class="alert alert--info"/);
  });

  it("lists the six steps in order, none of them done", async () => {
    const { html, text } = await page("/installer");
    expect(text).toContain('<ol class="steps">');
    expect((html.match(/<li class="step"/g) ?? []).length).toBe(6);
    expect(html).not.toContain("step--done");
    expect(text).not.toContain("Étape terminée");
    expect(stepTitles(text)).toEqual([
      "Créez votre compte",
      "Ouvrez Claude avec le connecteur prérempli",
      "Ajoutez le connecteur dans Claude",
      "Lisez l'avertissement de Claude",
      `Connectez-vous à ${env.PRODUCT_NAME}`,
      "Vérifiez la connexion",
    ]);
    const markers = [
      ...text.matchAll(/<span class="step-marker">(\d+)<\/span>/g),
    ];
    expect(markers.map((match) => match[1])).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
    ]);
  });

  it("offers a Se connecter link-button to the sign-in page in step 1", async () => {
    const { text } = await page("/installer");
    expect(text).toContain(
      '<a class="btn btn--secondary" href="/connexion?next=%2Finstaller">Se connecter</a>',
    );
  });

  it("puts the official prefill link on the one primary button, opening in a new tab", async () => {
    const { html, text } = await page("/installer");
    expect(primaryButtons(html)).toBe(1);
    const anchor =
      /<a class="btn btn--primary" href="([^"]*)" target="_blank" rel="noopener noreferrer">(.*?)<\/a>/.exec(
        text,
      );
    expect(anchor).not.toBeNull();
    expect(anchor?.[1]).toBe(installLink(env));
    expect(anchor?.[2]).toContain("Ouvrir Claude et préparer le connecteur");
    expect(anchor?.[2]).toContain("(s'ouvre dans un nouvel onglet)");
    // The link is the one in the protected-resource metadata, decoded.
    const metadata = await getJson("/.well-known/oauth-protected-resource/mcp");
    expect(new URL(anchor?.[1] ?? "").searchParams.get("connectorUrl")).toBe(
      String(metadata.json.resource),
    );
  });

  it("shows the connector name and address as selectable command blocks under the button", async () => {
    const { text } = await page("/installer");
    expect(text).toContain(
      "Si la fenêtre ne s'ouvre pas, ajoutez le connecteur à la main avec ce nom et cette adresse.",
    );
    expect(text).toContain(
      `<p class="cmd-label">Nom du connecteur</p><code class="cmd" tabindex="0">${env.PRODUCT_NAME}</code>`,
    );
    expect(text).toContain(
      `<p class="cmd-label">Adresse du connecteur</p><code class="cmd" tabindex="0">${env.PUBLIC_BASE_URL}/mcp</code>`,
    );
    expect(text).toContain(
      "Touchez ou cliquez le texte pour le sélectionner, puis copiez-le.",
    );
  });

  it("shows the question to ask Claude in step 6", async () => {
    const { text } = await page("/installer");
    expect(text).toContain(
      `<code class="cmd" tabindex="0">À quel compte ${env.PRODUCT_NAME} suis-je relié ?</code>`,
    );
  });

  it("never promises speed: no « un clic », « en un instant » or duration", async () => {
    const { text } = await page("/installer");
    const visible = text.replace(/<[^>]*>/g, " ");
    expect(visible).not.toMatch(HONESTY);
  });

  it("keeps the shared page contract: no inline style, no script, no cross-origin reference but the Claude link", async () => {
    const { html } = await page("/installer");
    expect(html).not.toContain("<style");
    expect(html).not.toContain(" style=");
    expect(html).not.toContain("<script");
    const hosts = [...html.matchAll(/(?:href|src)="(https?:\/\/[^"]*)"/g)].map(
      (match) => new URL(decode(match[1] ?? "")).origin,
    );
    expect(new Set(hosts)).toEqual(new Set(["https://claude.ai"]));
  });

  it("shows no screenshot when no file exists under /installer/", async () => {
    const { html } = await page("/installer");
    expect(html).not.toContain("<figure");
    expect(html).not.toContain("/installer/etape-");
  });
});

describe("GET /installer signed in", () => {
  it("marks step 1 done with the account e-mail and nothing else", async () => {
    const cookie = await signInTestUser();
    const { text, html } = await page("/installer", cookie);
    expect(stepTitles(text)[0]).toBe("Votre compte est créé");
    expect(text).toContain(`Connecté en tant que ${TEST_EMAIL}.`);
    expect(text).toContain('<span class="sr-only">Étape terminée</span>');
    expect((html.match(/step--done/g) ?? []).length).toBe(1);
    expect(text).not.toContain("Créez votre compte");
    expect(text).not.toContain("Se connecter</a>");
    expect(primaryButtons(html)).toBe(1);
    // The nav now offers the sign-out form, not the sign-in link.
    expect(text).toContain("Se déconnecter");
  });
});

describe("InstallerPage built from a list", () => {
  it("announces the length of the list it is given", async () => {
    const five = INSTALL_STEPS.slice(0, 5);
    const html = await renderGuide({ steps: five });
    expect(html).toContain("Voici les 5 étapes, dans l'ordre.");
    expect(html).not.toContain("Voici les 6 étapes");
    expect((html.match(/<li class="step"/g) ?? []).length).toBe(5);
  });

  it("escapes the e-mail of the account and never reads it as a placeholder", async () => {
    const node = InstallerPage({
      env,
      account: {
        id: "u1",
        name: "N",
        email: "a<b>{PRODUCT_NAME}@relay.invalid",
        emailVerified: true,
      },
    });
    const raw = await Promise.resolve(node.toString());
    expect(raw).toContain("a&lt;b&gt;{PRODUCT_NAME}@relay.invalid");
    expect(raw).not.toContain("<b>");
  });

  it("renders the figure of a step only when its file is reported present and it has an alt sentence", async () => {
    const withTwo = await renderGuide({ screenshots: new Set([2]) });
    expect((withTwo.match(/<figure/g) ?? []).length).toBe(1);
    expect(withTwo).toContain('src="/installer/etape-2.png"');
    expect(withTwo).toContain('width="1280"');
    expect(withTwo).toContain('height="800"');
    expect(withTwo).toContain('loading="lazy"');
    expect(withTwo).toContain('decoding="async"');
    expect(withTwo).toContain(
      'alt="Capture de claude.ai : fenêtre « Ajouter un connecteur personnalisé » avec le nom et l\'adresse déjà remplis."',
    );

    // Step 3 has no alt sentence yet: a present file alone renders nothing.
    const withThree = await renderGuide({ screenshots: new Set([3]) });
    expect(withThree).not.toContain("<figure");
  });

  it("never renders a figure without alt text", async () => {
    const steps = INSTALL_STEPS.map((step) => ({ ...step, alt: "   " }));
    const html = await renderGuide({ steps, screenshots: new Set([1, 2, 3]) });
    expect(html).not.toContain("<figure");
  });
});

describe("presentScreenshots", () => {
  function assetsWith(
    handler: (request: Request) => Response | Promise<Response>,
  ): StaticFetcher {
    return { fetch: async (input) => handler(new Request(input)) };
  }

  it("asks the static assets for the step number only and keeps the steps whose file is an image", async () => {
    const asked: string[] = [];
    const fakeEnv = assetsWith((request) => {
      asked.push(`${request.method} ${new URL(request.url).pathname}`);
      return new URL(request.url).pathname === "/installer/etape-2.png"
        ? new Response(null, {
            status: 200,
            headers: { "Content-Type": "image/png" },
          })
        : new Response("Not found", { status: 404 });
    });
    const present = await presentScreenshots(
      fakeEnv,
      "http://localhost:8787/installer?x=../../secret",
      INSTALL_STEPS,
    );
    expect([...present]).toEqual([2]);
    // Only the step that has an alt sentence is looked up, and only by its number.
    expect(asked).toEqual(["HEAD /installer/etape-2.png"]);
  });

  it("ignores a 200 that is not an image and survives a failing lookup", async () => {
    const html = await presentScreenshots(
      assetsWith(() => new Response("<html></html>", { status: 200 })),
      "http://localhost:8787/installer",
      INSTALL_STEPS,
    );
    expect(html.size).toBe(0);
    const broken = await presentScreenshots(
      assetsWith(() => {
        throw new Error("assets down");
      }),
      "http://localhost:8787/installer",
      INSTALL_STEPS,
    );
    expect(broken.size).toBe(0);
  });
});

describe("Claude Code and organisation sections", () => {
  it("collapses the Claude Code command with its instructions", async () => {
    const { text } = await page("/installer");
    expect(text).toContain("Vous utilisez Claude Code ?");
    expect(text).toContain("Dans un terminal, lancez cette commande.");
    expect(text).toContain(
      `<code class="cmd" tabindex="0">claude mcp add --transport http hopbrief ${env.PUBLIC_BASE_URL}/mcp</code>`,
    );
    expect(text).toContain(
      `Puis, dans Claude Code, tapez /mcp et choisissez ${env.PRODUCT_NAME} pour vous connecter.`,
    );
    // Native disclosure, closed by default.
    expect(text).toMatch(/<details class="details"><summary>/);
    expect(text).not.toContain("<details open");
  });

  it("tells organisation members that only the Owner can add a connector", async () => {
    const { text } = await page("/installer");
    expect(text).toContain("Votre Claude fait partie d'une organisation ?");
    expect(text).toContain(
      "Seul le propriétaire de l'organisation peut ajouter un connecteur personnalisé. Envoyez-lui cette page.",
    );
  });
});

describe("navigation", () => {
  it("lists Installer before Sécurité for everyone", async () => {
    const { text } = await page("/securite");
    const nav = /<nav[^>]*>(.*?)<\/nav>/s.exec(text)?.[1] ?? "";
    expect(nav.indexOf("Installer")).toBeGreaterThan(-1);
    expect(nav.indexOf("Installer")).toBeLessThan(nav.indexOf("Sécurité"));
  });
});
