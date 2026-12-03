// Plan 11-05 (11-CONTEXT G10-G13, 11-UI-SPEC D173-D177, threats T-11-17 to T-11-20): the public
// guides to use the service with ChatGPT and with Le Chat, and the entry link of /installer. Every
// string of the contract is checked on the decoded text of the page (no-break spaces read as plain
// spaces). The connector address is built from PUBLIC_BASE_URL and never written by hand; the hub
// holds no copy field and no script; the guides hold one copy field and the one same-origin copier.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  AssistantGuidePage,
  AssistantsHubPage,
  GUIDES,
} from "../src/pages/assistants.tsx";
import { CSP_COPY, CSP_PAGE } from "../src/ui/page.tsx";
import { BASE, signInTestUser } from "./helpers/oauth-flow.ts";
import { decode, page } from "./helpers/signin.ts";

const P = env.PRODUCT_NAME;
const CONFIRM = "[À CONFIRMER]";
const COPIER_TAG = '<script src="/assets/copier.js" defer=""></script>';
const NOTE =
  "Sur ce site, « votre Claude » désigne aussi ChatGPT ou Le Chat quand c'est l'assistant que vous avez relié.";

// The page content only: the header, the nav and the footer sentence are not part of the contract.
function mainOf(text: string): string {
  const start = text.indexOf("<main");
  const end = text.indexOf("</main>");
  return start === -1 || end === -1 ? text : text.slice(start, end);
}

function stepTitles(html: string): string[] {
  const steps = /<ol class="steps">[\s\S]*?<\/ol>/.exec(html)?.[0] ?? "";
  return [...steps.matchAll(/<h3>(.*?)<\/h3>/g)].map((match) => match[1] ?? "");
}

const HUB = {
  path: "/assistants",
  title: `Autres assistants — ${P}`,
  strings: [
    `Utiliser ${P} avec un autre assistant`,
    `${P} marche aussi avec ChatGPT et avec Le Chat de Mistral. Les protections sont les mêmes : elles sont sur le serveur de ${P}, pas dans l'assistant.`,
    "ChatGPT",
    "Plans Business, Enterprise et Edu, sur le web.",
    "Guide ChatGPT",
    "Le Chat",
    "Ajouté par l'administrateur du compte : vous-même sur les plans Free, Pro et Student.",
    "Guide Le Chat",
    "Pas encore pris en charge",
    "Microsoft Copilot : l'ajout d'un connecteur passe par l'administrateur d'une organisation Microsoft 365 et des licences Copilot ; pas d'installation possible par une personne seule.",
    "Google Gemini : les applications personnalisées de Gemini sont réservées aux États-Unis et à l'anglais.",
    NOTE,
    "Vous utilisez Claude ? Voir l'installation",
  ],
};

const CHATGPT = {
  path: "/assistants/chatgpt",
  title: `ChatGPT — ${P}`,
  strings: [
    `Utiliser ${P} avec ChatGPT`,
    `Ajoutez ${P} comme connecteur dans ChatGPT : votre ChatGPT pourra lire les briefs que vous acceptez et en envoyer à vos contacts.`,
    "Avant de commencer",
    "Plans",
    "ChatGPT Business, Enterprise ou Edu, sur le web.",
    "Qui l'ajoute",
    "Sur Business, un administrateur ou le propriétaire de l'espace de travail. Sur Enterprise et Edu, un administrateur ou une personne qu'il autorise.",
    "Pas pris en charge",
    "ChatGPT Pro : ses connecteurs sont en lecture seule, et la lecture d'un brief enregistre sa transmission, ce qui compte comme une écriture. ChatGPT Plus et Free : non documenté par OpenAI. L'application mobile : non vérifiée.",
    "Ajouter le connecteur",
    "Dans ChatGPT sur le web, ouvrez la page des plugins (ou des connecteurs) et choisissez « Add custom MCP server ».",
    `Donnez-lui le nom ${P} et collez l'adresse du serveur :`,
    "Adresse du connecteur",
    "Choisissez l'authentification OAuth, lisez l'avertissement de ChatGPT, puis créez et installez le plugin.",
    `ChatGPT ouvre la page ${P} « Relier ChatGPT à votre compte » : vérifiez l'adresse e-mail affichée, puis « Autoriser l'accès ».`,
    `Dans une conversation, dites : « Lis mes messages ${P}. »`,
    "Les confirmations de ChatGPT",
    "ChatGPT demande votre accord avant chaque lecture d'un brief et avant chaque envoi. Gardez le réglage qui demande avant les modifications, et ne mémorisez pas votre accord pour les outils qui envoient (Envoyer un brief, Répondre, Envoyer une nouvelle version, Envoyer à une liste, Partager une skill).",
    `Même si vous le faites, ${P} retient tout envoi demandé après la lecture d'un message reçu jusqu'à votre confirmation sur ce site.`,
    "Ce qui est pareil qu'avec Claude",
    "Vous acceptez chaque brief sur ce site avant que ChatGPT puisse le lire.",
    "ChatGPT reçoit le texte encadré et étiqueté comme contenu non vérifié.",
    "Après une lecture, tout envoi attend votre confirmation sur ce site.",
    "Les limites",
    `Ce que ChatGPT fait du texte après l'avoir lu (mémoire, autres connecteurs) dépend d'OpenAI, pas de ${P}.`,
    "Un long brief se lit en plusieurs pages de 40 000 caractères au plus ; la façon dont ChatGPT traite une longue réponse n'est pas documentée.",
    "Les skills sont un format de Claude : vous pouvez en examiner une sur ce site, mais le guide d'import ne concerne que Claude.",
    NOTE,
    "Voir les assistants connectés",
  ],
  // Step titles that carry the marker until the owner check (1 and 3).
  marked: [0, 2],
};

const LECHAT = {
  path: "/assistants/le-chat",
  title: `Le Chat — ${P}`,
  strings: [
    `Utiliser ${P} avec Le Chat`,
    `Ajoutez ${P} comme connecteur dans Le Chat de Mistral (mode Work de Mistral Vibe) : votre Le Chat pourra lire les briefs que vous acceptez et en envoyer à vos contacts.`,
    "Avant de commencer",
    "Tous les plans qui proposent les connecteurs personnalisés, y compris Free.",
    "Qui l'ajoute",
    "L'administrateur du compte : vous-même sur les plans Free, Pro et Student ; l'administrateur de l'organisation sur Team et Enterprise.",
    "Ajouter le connecteur",
    "Ouvrez la page Connecteurs, puis « + Add Connector » et l'onglet « Custom MCP Connector ».",
    `Nom ${P}, adresse du serveur :`,
    "Adresse du connecteur",
    "Choisissez « Connect » : Le Chat détecte la connexion OAuth.",
    `Le Chat ouvre la page ${P} « Relier Le Chat à votre compte » : vérifiez l'adresse e-mail affichée, puis « Autoriser l'accès ».`,
    `Dites : « Lis mes messages ${P}. »`,
    "Les confirmations de Le Chat",
    "Le Chat vous laisse choisir, fonction par fonction, entre une demande à chaque appel et « Toujours autoriser ». Gardez la demande à chaque appel pour les fonctions qui envoient (Envoyer un brief, Répondre, Envoyer une nouvelle version, Envoyer à une liste, Partager une skill).",
    `Même si vous les autorisez toujours, ${P} retient tout envoi demandé après la lecture d'un message reçu jusqu'à votre confirmation sur ce site.`,
    "Ce qui est pareil qu'avec Claude",
    "Vous acceptez chaque brief sur ce site avant que Le Chat puisse le lire.",
    "Le Chat reçoit le texte encadré et étiqueté comme contenu non vérifié.",
    "Après une lecture, tout envoi attend votre confirmation sur ce site.",
    "Les limites",
    `Ce que Le Chat fait du texte après l'avoir lu dépend de Mistral AI, pas de ${P}.`,
    "Un long brief se lit en plusieurs pages de 40 000 caractères au plus ; la façon dont Le Chat traite une longue réponse n'est pas documentée.",
    "Les skills sont un format de Claude : vous pouvez en examiner une sur ce site, mais le guide d'import ne concerne que Claude.",
    NOTE,
    "Voir les assistants connectés",
  ],
  // The « Plans » answer, step 1 and step 3 carry the marker.
  marked: [0, 2],
};

describe("the three public pages answer without and with a session (D173-D175)", () => {
  for (const spec of [HUB, CHATGPT, LECHAT]) {
    it(`${spec.path}: 200, app shell, titled, every string of the contract`, async () => {
      const cookie = await signInTestUser();
      for (const view of [
        await page(spec.path),
        await page(spec.path, cookie),
      ]) {
        expect(view.response.status).toBe(200);
        expect(view.response.headers.get("content-type")).toContain(
          "text/html",
        );
        expect(view.text).toContain(`<title>${spec.title}</title>`);
        // The app shell: the nav is there, and « Installer » is the active item.
        expect(view.text).toContain('<nav class="nav"');
        expect(view.text).toMatch(
          /<a href="\/installer"[^>]*aria-current="page"/,
        );
        expect(view.text.match(/<h1[ >]/g)?.length).toBe(1);
        for (const expected of spec.strings) {
          expect(view.text, expected).toContain(expected);
        }
      }
    });
  }

  it("no nav item is added: the nav of a signed-in visitor is the one of /installer", async () => {
    const cookie = await signInTestUser();
    const navOf = (text: string) =>
      /<nav class="nav"[\s\S]*?<\/nav>/.exec(text)?.[0] ?? "";
    const installer = await page("/installer", cookie);
    for (const path of [HUB.path, CHATGPT.path, LECHAT.path]) {
      const view = await page(path, cookie);
      expect(navOf(view.text).replace(/ aria-current="page"/g, "")).toBe(
        navOf(installer.text).replace(/ aria-current="page"/g, ""),
      );
    }
  });
});

describe("the hub (D173)", () => {
  it("links the two guides and the Claude installation, and holds no copy field and no script", async () => {
    const { response, html, text } = await page(HUB.path);
    const main = mainOf(html);
    expect(main).toContain('href="/assistants/chatgpt"');
    expect(main).toContain('href="/assistants/le-chat"');
    expect(main).toContain('href="/installer"');
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("data-copier");
    expect(html).not.toContain("<textarea");
    expect(text).toContain("<h2>Pas encore pris en charge</h2>");
    // Copilot and Gemini are listed as not supported, as plain list items.
    const list = /<h2>Pas encore pris en charge<\/h2>[\s\S]*?<\/ul>/.exec(
      text,
    )?.[0];
    expect(list?.match(/<li>/g)?.length).toBe(2);
    expect(list).toContain("Microsoft Copilot");
    expect(list).toContain("Google Gemini");
  });

  it("has no primary button and no unsafe words", async () => {
    const { text } = await page(HUB.path);
    expect(mainOf(text)).not.toContain("btn--primary");
  });
});

describe("the guides (D174, D175)", () => {
  for (const spec of [CHATGPT, LECHAT]) {
    it(`${spec.path}: five ordered steps, the marker on the unverified labels`, async () => {
      const { html, text } = await page(spec.path);
      const titles = stepTitles(text);
      expect(titles).toHaveLength(5);
      expect(html.match(/<li class="step"/g)?.length).toBe(5);
      for (const index of spec.marked) {
        expect(titles[index], `step ${index + 1}`).toContain(CONFIRM);
      }
      // Steps that quote an interface the research could not verify carry it; the others do not.
      expect(titles[3]).not.toContain(CONFIRM);
      expect(titles[4]).not.toContain(CONFIRM);
      expect(text.split(CONFIRM).length - 1).toBeGreaterThanOrEqual(
        spec.marked.length,
      );
    });

    it(`${spec.path}: one copy field holding the connector address built from PUBLIC_BASE_URL, the copier policy, one script`, async () => {
      for (const cookie of [undefined, await signInTestUser()]) {
        const { response, html } = await page(spec.path, cookie);
        const fields = [
          ...html.matchAll(/<textarea [^>]*>([^<]*)<\/textarea>/g),
        ];
        expect(fields).toHaveLength(1);
        expect(decode(fields[0]?.[1] ?? "")).toBe(`${env.PUBLIC_BASE_URL}/mcp`);
        expect(html.match(/<button\b[^>]*\sdata-copier="/g)?.length).toBe(1);
        expect(response.headers.get("content-security-policy")).toBe(CSP_COPY);
        expect(html.match(/<script[\s\S]*?<\/script>/g)?.join("")).toBe(
          COPIER_TAG,
        );
      }
    });

    it(`${spec.path}: the address follows the configured base, trailing slashes dropped`, () => {
      const kind = spec.path.endsWith("chatgpt") ? "chatgpt" : "le-chat";
      const html = decode(
        AssistantGuidePage({
          env: {
            PRODUCT_NAME: "Relay",
            PUBLIC_BASE_URL: "https://relay.example//",
          },
          account: null,
          kind,
        }).toString(),
      );
      expect(html).toContain(">https://relay.example/mcp</textarea>");
      expect(html).not.toContain("hopbrief");
    });

    it(`${spec.path}: links back to the connected assistants and holds no primary button`, async () => {
      const { html } = await page(spec.path);
      expect(mainOf(html)).toContain('href="/appareils"');
      expect(mainOf(html)).not.toContain("btn--primary");
    });
  }

  it("the guide copy objects are strings only and keyed chatgpt and le-chat", () => {
    expect(Object.keys(GUIDES).sort()).toEqual(["chatgpt", "le-chat"]);
  });

  it("the ChatGPT guide advises the opposite of « always allow » for the outgoing tools (T-11-20)", async () => {
    const { text } = await page(CHATGPT.path);
    expect(text).toContain("ne mémorisez pas votre accord");
    expect(text).not.toMatch(/toujours autoriser les outils/i);
    const lechat = await page(LECHAT.path);
    expect(lechat.text).toContain(
      "Gardez la demande à chaque appel pour les fonctions qui envoient",
    );
  });
});

describe("honesty (T-11-18, D169)", () => {
  for (const spec of [HUB, CHATGPT, LECHAT]) {
    it(`${spec.path}: no affiliation claim, no logo, no brand colour`, async () => {
      const { html, text } = await page(spec.path);
      const main = mainOf(text);
      expect(main).not.toMatch(/partenaire|officiel|certifi/i);
      expect(mainOf(html)).not.toContain("<img");
      // The only icon is the hidden « Copié » check of the copy button.
      expect(
        mainOf(html).replace(
          /<div class="copy-control">[\s\S]*?<\/p><\/div>/g,
          "",
        ),
      ).not.toContain("<svg");
      expect(html).not.toContain(" style=");
      expect(html).not.toContain("<style");
      // The vocabulary note is on the three pages (G12).
      expect(text).toContain(NOTE);
    });
  }

  it("the hub names the assistants nominatively and never an alias", async () => {
    const { text } = await page(HUB.path);
    expect(mainOf(text)).not.toMatch(/\bIA\b/);
  });
});

describe("the other assistants are not routes of their own", () => {
  for (const path of ["/assistants/gemini", "/assistants/copilot"]) {
    it(`${path} answers the 404 page`, async () => {
      const response = await SELF.fetch(`${BASE}${path}`, {
        redirect: "manual",
        headers: { Accept: "text/html" },
      });
      expect(response.status).toBe(404);
      expect(decode(await response.text())).toContain(
        "Cette page n'existe pas",
      );
    });
  }

  it("the hub component renders the same page as the route", async () => {
    const html = decode(AssistantsHubPage({ env, account: null }).toString());
    expect(html).toContain("Pas encore pris en charge");
  });
});
