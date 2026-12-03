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
import {
  alreadySignalledSentence,
  REMINDERS_OFF_LINE,
} from "../src/read/model-text.ts";
import type { StaticFetcher } from "../src/static-assets.ts";
import { CSP_COPY } from "../src/ui/page.tsx";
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

// The titles of the numbered steps only: the section of phase 04.1 has its own h3 headings.
function stepTitles(html: string): string[] {
  const steps = /<ol class="steps">[\s\S]*?<\/ol>/.exec(html)?.[0] ?? "";
  return [...steps.matchAll(/<h3>(.*?)<\/h3>/g)].map((match) => match[1] ?? "");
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
    expect(response.headers.get("content-security-policy")).toBe(CSP_COPY);
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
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
      `<p class="cmd-label">Nom du connecteur</p><code class="cmd" tabindex="0" id="nom-connecteur">${env.PRODUCT_NAME}</code>`,
    );
    expect(text).toContain(
      `<p class="cmd-label">Adresse du connecteur</p><code class="cmd" tabindex="0" id="adresse-connecteur">${env.PUBLIC_BASE_URL}/mcp</code>`,
    );
    expect(text).toContain(
      "Touchez le texte ou cliquez dessus pour le sélectionner, puis copiez-le.",
    );
  });

  it("shows the question to ask Claude in step 6", async () => {
    const { text } = await page("/installer");
    expect(text).toContain(
      `<code class="cmd" tabindex="0" id="question-claude">À quel compte ${env.PRODUCT_NAME} suis-je relié ?</code>`,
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
    expect((html.match(/<script[\s\S]*?<\/script>/g) ?? []).join("")).toBe(
      '<script src="/assets/copier.js" defer=""></script>',
    );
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
      `<code class="cmd" tabindex="0" id="commande-claude-code">claude mcp add --transport http hopbrief ${env.PUBLIC_BASE_URL}/mcp</code>`,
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

// Phase 04.1 (plan 04.1-03, UI-SPEC P50, D82, D83, D89): the last section of the guide holds the
// sentence the user pastes into their Claude preferences. The sentence lists senders only and
// never asks Claude to open anything; the page stays script-free under the common policy.
const PHRASE = `Au début de chaque conversation, vérifie s'il y a de nouveaux messages ${env.PRODUCT_NAME}. S'il y en a qui ne sont pas marqués comme déjà signalés, dis-moi seulement qui me les a envoyés ; sinon, ou si ${env.PRODUCT_NAME} indique que les rappels sont désactivés, ne dis rien. N'ouvre jamais un message sans que je te le demande.`;

// The section runs to the end of the page content: the footer (sentence, link, theme form of 07-03)
// is outside it.
function sectionOf(html: string): string {
  const start = html.indexOf('<h2 id="etre-prevenu">');
  if (start === -1) {
    return "";
  }
  const end = html.indexOf("</main>", start);
  return end === -1 ? html.slice(start) : html.slice(start, end);
}

// Phase 11 (plan 11-05, D176, correction B2): a section after the install steps and the two
// disclosures, before « Être prévenu d'un nouveau message », pointing to the guides of the other
// assistants. Nothing else of the page changes.
describe("the « Vous utilisez ChatGPT ou Le Chat ? » section (D176)", () => {
  const HEADING = "<h2>Vous utilisez ChatGPT ou Le Chat ?</h2>";
  const BODY = `${env.PRODUCT_NAME} marche aussi avec ChatGPT (Business, Enterprise, Edu) et avec Le Chat de Mistral.`;

  it("sits between the organisation disclosure and the notification section, with one link to /assistants", async () => {
    const cookie = await signInTestUser();
    for (const view of [
      await page("/installer"),
      await page("/installer", cookie),
    ]) {
      const { html, text } = view;
      expect(text).toContain(HEADING);
      expect(text).toContain(BODY);
      expect(text).toContain("Voir les guides des autres assistants");
      expect(html.split('href="/assistants"').length - 1).toBe(1);
      const at = text.indexOf(HEADING);
      expect(at).toBeGreaterThan(
        text.indexOf("Votre Claude fait partie d'une organisation ?"),
      );
      expect(at).toBeGreaterThan(text.indexOf("Vous utilisez Claude Code ?"));
      expect(at).toBeLessThan(text.indexOf('<h2 id="etre-prevenu">'));
      // The link follows the sentence, inside the section.
      expect(text.indexOf(BODY)).toBeGreaterThan(at);
      expect(html.indexOf('href="/assistants"')).toBeGreaterThan(
        html.indexOf("marche aussi avec ChatGPT"),
      );
      expect(html.indexOf('href="/assistants"')).toBeLessThan(
        html.indexOf('id="etre-prevenu"'),
      );
    }
  });

  it("adds neither a step, nor a primary button, nor a nav item", async () => {
    const { html } = await page("/installer");
    expect(stepTitles(html)).toHaveLength(INSTALL_STEPS.length);
    expect(primaryButtons(html)).toBe(1);
    expect(html).not.toContain(
      '<nav class="nav"><ul><li><a href="/assistants"',
    );
  });

  it("renders the section from the page component too (no session needed)", async () => {
    const text = await renderGuide();
    expect(text).toContain(HEADING);
    expect(text.indexOf(HEADING)).toBeLessThan(
      text.indexOf('<h2 id="etre-prevenu">'),
    );
  });
});

describe("the « Être prévenu d'un nouveau message » section", () => {
  it("ends the page after the two existing disclosures, signed out and signed in", async () => {
    const cookie = await signInTestUser();
    for (const view of [
      await page("/installer"),
      await page("/installer", cookie),
    ]) {
      const { text } = view;
      expect(text).toContain(
        `<h2 id="etre-prevenu">Être prévenu d'un nouveau message</h2>`,
      );
      expect((text.match(/id="etre-prevenu"/g) ?? []).length).toBe(1);
      const at = text.indexOf('<h2 id="etre-prevenu">');
      expect(at).toBeGreaterThan(
        text.indexOf("Votre Claude fait partie d'une organisation ?"),
      );
      expect(at).toBeGreaterThan(text.indexOf("Vous utilisez Claude Code ?"));
      expect(text.slice(at)).not.toMatch(/<h2[^>]*>(?!Être prévenu)/);
    }
  });

  it("states the three channels, then « Dans Claude » with the paragraph", async () => {
    const { text } = await page("/installer");
    const section = sectionOf(text);
    expect(section).toContain(
      "Trois moyens fonctionnent ensemble : l'e-mail d'arrivée, que vous recevez toujours ; un rappel dans Claude ; une notification de votre navigateur sur ordinateur.",
    );
    expect(section).toContain("<h3>Dans Claude</h3>");
    expect(section).toContain(
      "Copiez cette phrase dans vos préférences Claude. Au début de chaque conversation, Claude vérifiera vos nouveaux messages et vous dira seulement qui vous les a envoyés, sans les ouvrir.",
    );
    expect(section.indexOf("Trois moyens")).toBeLessThan(
      section.indexOf("<h3>Dans Claude</h3>"),
    );
  });

  it("renders the phrase exactly in a selectable block with its label and hint", async () => {
    const { html, text } = await page("/installer");
    expect(text).toContain(
      `<p class="cmd-label">Phrase à copier dans vos préférences Claude</p><code class="cmd" tabindex="0" id="phrase-preference">${PHRASE}</code><p class="cmd-hint">Touchez la phrase ou cliquez dessus pour la sélectionner, puis copiez-la.</p>`,
    );
    // Text to paste: plain spaces and ASCII apostrophes, never fr(), never U+00A0 or U+2019.
    const raw =
      /<code class="cmd" tabindex="0"(?: id="[a-z-]+")?>(Au début[^<]*)<\/code>/.exec(
        html,
      )?.[1];
    expect(raw).toBeDefined();
    expect(raw).not.toContain("\u00a0");
    expect(raw).not.toContain("\u202f");
    expect(raw).not.toContain("\u2019");
    expect(decode(raw ?? "")).toBe(PHRASE);
  });

  it("lists the senders only: it names the markers of list_inbox and never asks to read or open", () => {
    expect(PHRASE).toContain("marqués comme déjà signalés");
    expect(PHRASE).toContain(
      "indique que les rappels sont désactivés, ne dis rien",
    );
    expect(PHRASE).toContain(
      "N'ouvre jamais un message sans que je te le demande.",
    );
    expect(PHRASE).not.toMatch(/\blis\b|ouvre-les|\blire\b|\blit\b/i);
    // The words of the phrase are the words list_inbox emits (04.1-02): if the server wording
    // changes, the pasted phrase must change with it.
    expect(alreadySignalledSentence(0)).toMatch(/^Déjà signalé à Claude le /);
    expect(REMINDERS_OFF_LINE).toBe("Rappels dans Claude : désactivés.");
  });

  it("tells where to paste, how to stop, and links the count line to the Notifications page", async () => {
    const { text } = await page("/installer");
    const section = sectionOf(text);
    expect(section).toContain(
      "Dans Claude, ouvrez Paramètres, puis la rubrique des préférences ou des instructions personnelles, et collez la phrase. Elle s'applique à toutes vos conversations.",
    );
    expect(section).toContain(
      "Pour arrêter cette vérification, supprimez cette phrase de vos préférences Claude.",
    );
    expect(section).toContain(
      `Les réponses de ${env.PRODUCT_NAME} dans Claude indiquent aussi, une fois par message, combien de messages attendent votre décision. Vous pouvez couper ce rappel en le demandant à votre Claude ou sur la <a href="/notifications">page Notifications</a>.`,
    );
  });

  it("holds the approval disclosure with the two tool titles and the access setting", async () => {
    const { text } = await page("/installer");
    const section = sectionOf(text);
    expect(section).toContain(
      "<span>Pour que Claude ne vous demande pas l'autorisation à chaque conversation</span>",
    );
    // Owner decision 2026-12-01 (07-01, Rule 2): « Toujours autoriser » for the two reading tools
    // only, never for the sending tool.
    expect(section).toContain(
      `Dans les réglages du connecteur ${env.PRODUCT_NAME}, choisissez « Toujours autoriser » pour les deux outils de lecture, et pour eux seuls : « Lister les messages reçus » et « Ouvrir un message reçu ». Le premier montre l'expéditeur, la date et la taille de vos messages ; le second ne lit qu'un message que vous avez déjà accepté sur le site.`,
    );
    expect(section).toContain(
      "Ne choisissez jamais « Toujours autoriser » pour l'outil « Envoyer un brief » : gardez la demande d'autorisation pour valider chaque envoi vous-même.",
    );
    expect(section).toContain(
      `Si Claude ne vérifie pas vos messages au début d'une conversation, réglez aussi l'accès aux outils de ${env.PRODUCT_NAME} sur « Toujours disponible ».`,
    );
  });

  it("refuses « Toujours autoriser » for the reply tool as for the send tool, in the connector settings and in Claude Code", async () => {
    const { text } = await page("/installer");
    const section = sectionOf(text);
    expect(section).toContain(
      "Même consigne pour l'outil « Répondre à un message reçu » : ne choisissez jamais « Toujours autoriser », pour que chaque réponse envoyée en votre nom reste validée par vous.",
    );
    expect(section).toContain(
      "N'ajoutez pas non plus l'outil de réponse « mcp__hopbrief__reply_to_message » : Claude Code doit aussi vous demander avant chaque réponse envoyée.",
    );
    // Never offered as a rule to copy: neither egress tool is in a copyable block.
    expect(section).not.toContain('"mcp__hopbrief__reply_to_message"</code>');
    expect(section).not.toContain('"mcp__hopbrief__send_message"</code>');
  });

  // Plan 09-04 (S24, UI-SPEC D133): the skill-sharing tool also sends in the person's name, so it gets
  // the same refusal in the connector settings and in the Claude Code rule list.
  it("refuses « Toujours autoriser » for the skill tool, in the connector settings and in Claude Code", async () => {
    const { text } = await page("/installer");
    const section = sectionOf(text);
    expect(section).toContain(
      "Même consigne pour l'outil « Partager une skill avec un contact » : ne choisissez jamais « Toujours autoriser », pour qu'aucune skill ne parte en votre nom sans votre confirmation.",
    );
    expect(section).toContain(
      "N'ajoutez pas non plus l'outil de partage de skill « mcp__hopbrief__share_skill » : Claude Code doit aussi vous demander avant chaque partage.",
    );
    expect(section).not.toContain('"mcp__hopbrief__share_skill"</code>');
  });

  // Plan 10-12 (G33, T-10-59): the version tool and the list tool also send in the person's name, so
  // they get the same refusal in the connector settings and in the Claude Code rule list; the
  // read-only template tool is in neither refusal, and no egress tool is ever offered as a rule to copy.
  it("refuses « Toujours autoriser » for the version tool and the list tool, in the connector settings and in Claude Code, and leaves the template tool out", async () => {
    const { text } = await page("/installer");
    const section = sectionOf(text);
    expect(section).toContain(
      "Même consigne pour l'outil « Envoyer une nouvelle version d'un brief » : ne choisissez jamais « Toujours autoriser », pour que chaque nouvelle version envoyée en votre nom reste validée par vous.",
    );
    expect(section).toContain(
      "Même consigne pour l'outil « Envoyer un brief à une liste » : ne choisissez jamais « Toujours autoriser », pour qu'aucun brief ne parte à plusieurs personnes en votre nom sans votre confirmation.",
    );
    expect(section).toContain(
      "N'ajoutez pas non plus l'outil de nouvelle version « mcp__hopbrief__send_brief_version » : Claude Code doit aussi vous demander avant chaque nouvelle version.",
    );
    expect(section).toContain(
      "N'ajoutez pas non plus l'outil d'envoi à une liste « mcp__hopbrief__send_to_list » : Claude Code doit aussi vous demander avant chaque envoi à une liste.",
    );
    for (const tool of ["send_brief_version", "send_to_list"]) {
      expect(section).not.toContain(`"mcp__hopbrief__${tool}"</code>`);
    }
    // The read-only template tool is neither refused nor a rule to copy.
    expect(section).not.toContain("Lire la structure d'un modèle de brief");
    expect(section).not.toContain("get_brief_template");
  });

  it("holds the Claude Code disclosure with the memory file, the allow rule and the stop sentence", async () => {
    const { text } = await page("/installer");
    const section = sectionOf(text);
    expect(section).toContain("<span>Dans Claude Code</span>");
    expect(section).toContain(
      "Ajoutez la même phrase à votre fichier de mémoire personnel ~/.claude/CLAUDE.md.",
    );
    expect(section).toContain(
      "Pour que Claude Code liste et lise vos messages sans vous demander l'autorisation, ajoutez ces deux règles :",
    );
    expect(section).toContain(
      `<p class="cmd-label">Règles à ajouter dans ~/.claude/settings.json, rubrique permissions, liste allow</p><code class="cmd" tabindex="0" id="regle-claude-code">"mcp__hopbrief__list_inbox",\n"mcp__hopbrief__open_message"</code>`,
    );
    expect(section).toContain(
      "N'ajoutez jamais l'outil d'envoi « mcp__hopbrief__send_message » à cette liste : Claude Code doit continuer à vous demander avant chaque envoi.",
    );
    expect(section).not.toContain('"mcp__hopbrief__send_message"</code>');
    expect(section).toContain(
      "Pour arrêter, retirez la phrase de ~/.claude/CLAUDE.md.",
    );
    expect(text.match(/<details class="details"/g)).toHaveLength(4);
    expect(text).not.toContain("<details open");
  });

  it("ends with « Sur votre ordinateur » and a text link to the Notifications page", async () => {
    const { text } = await page("/installer");
    const section = sectionOf(text);
    expect(section).toContain("<h3>Sur votre ordinateur</h3>");
    expect(section).toContain(
      `Votre navigateur peut aussi afficher une notification à l'arrivée d'un message, avec l'adresse vérifiée de l'expéditeur seulement. <a href="/notifications">Régler les notifications</a>`,
    );
    expect(section.indexOf("Sur votre ordinateur")).toBeGreaterThan(
      section.indexOf("Dans Claude Code"),
    );
    expect(text.trimEnd().endsWith("</html>")).toBe(true);
    const tail = section.slice(section.indexOf("Sur votre ordinateur"));
    expect(tail).not.toContain("<details");
  });

  it("keeps the page contract: common policy, no script, no new primary button, no speed promise", async () => {
    const { response, html, text } = await page("/installer");
    expect(response.headers.get("content-security-policy")).toBe(CSP_COPY);
    expect((html.match(/<script[\s\S]*?<\/script>/g) ?? []).join("")).toBe(
      '<script src="/assets/copier.js" defer=""></script>',
    );
    expect(html).not.toContain("<style");
    expect(html).not.toContain(" style=");
    expect(primaryButtons(html)).toBe(1);
    expect(sectionOf(html)).not.toContain("btn--primary");
    // Only the hidden copy buttons of its blocks (plan 08-07): no other button, no form.
    expect(
      sectionOf(html).replace(
        /<div class="copy-control">[\s\S]*?<\/p><\/div>/g,
        "",
      ),
    ).not.toContain("<button");
    expect(sectionOf(text).replace(/<[^>]*>/g, " ")).not.toMatch(HONESTY);
    expect(sectionOf(text)).not.toMatch(/instantané|en temps réel/i);
    // Heading order stays sequential: h1, the screen-reader h2, step h3s, then this h2 and its h3s.
    const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) =>
      Number(m[1]),
    );
    expect(
      levels.every((level, i) => i === 0 || level <= (levels[i - 1] ?? 0) + 1),
    ).toBe(true);
  });
});
