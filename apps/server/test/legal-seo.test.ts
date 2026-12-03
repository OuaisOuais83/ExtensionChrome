// Contract of the legal notice and of the indexing head (plan 07-09; UI-SPEC D102, D107, D117, P57;
// decision B8): hopbrief.com/mentions-legales names the publisher, the publication director, the host,
// a contact and the trademarks, with a visible placeholder wherever the owner has not filled a value;
// the landing and the legal page are indexable with a canonical URL and Open Graph tags (no image);
// the apex 404 and every application page stay noindex. Large HTML is compared as booleans.
import { createExecutionContext, SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.ts";
import { PLACEHOLDER_FR } from "../src/site/config.ts";
import { CSP_PAGE } from "../src/ui/page.tsx";
import { BASE } from "./helpers/oauth-flow.ts";

const APEX = "https://hopbrief.com";
const HTML = { Accept: "text/html" };
const NBSP = " ";

// The text of a string once the JSX renderer has escaped it.
function escaped(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const FILLED = {
  LEGAL_PUBLISHER: "Éditeur de test, entrepreneur individuel",
  LEGAL_ADDRESS: "1 rue de test, 75000 Paris",
  LEGAL_DIRECTOR: "Personne de test",
  LEGAL_CONTACT_EMAIL: "contact@example.test",
} as const;

// The Worker called in-process with an environment copy (the test bindings keep the four publisher
// values empty, which is the production state until the owner fills them).
async function getWith(
  path: string,
  overrides: Record<string, string>,
): Promise<Response> {
  const copy = { ...env, ...overrides } as unknown as Env;
  return worker.fetch(
    new Request(`${APEX}${path}`, { headers: HTML }),
    copy,
    createExecutionContext(),
  );
}

async function legal(): Promise<{ response: Response; html: string }> {
  const response = await SELF.fetch(`${APEX}/mentions-legales`, {
    redirect: "manual",
    headers: HTML,
  });
  return { response, html: await response.text() };
}

function mainOf(html: string): string {
  return /<main[\s\S]*?<\/main>/.exec(html)?.[0] ?? "";
}

function headOf(html: string): string {
  return /<head>[\s\S]*?<\/head>/.exec(html)?.[0] ?? "";
}

function h2sOf(html: string): string[] {
  return [...mainOf(html).matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map(
    (match) => match[1] ?? "",
  );
}

describe("the legal notice of the apex (P57, D107)", () => {
  it("answers 200 with the site headers and the indexing head", async () => {
    const { response, html } = await legal();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(response.headers.get("cache-control")).toBe(
      "no-cache, no-transform",
    );
    expect(response.headers.get("vary")?.includes("Cookie")).toBe(true);
    const head = headOf(html);
    expect(head.includes('<meta name="robots" content="index, follow"/>')).toBe(
      true,
    );
    expect(
      head.includes(
        '<link rel="canonical" href="https://hopbrief.com/mentions-legales"/>',
      ),
    ).toBe(true);
    expect(
      head.includes(`<title>Mentions légales${NBSP}: HopBrief</title>`),
    ).toBe(true);
  });

  it("has one h1 then the six sections in order, and a theme form in the footer", async () => {
    const { html } = await legal();
    const main = mainOf(html);
    expect(main.match(/<h1[ >]/g)).toHaveLength(1);
    expect(/<h1[^>]*>Mentions légales<\/h1>/.test(main)).toBe(true);
    expect(h2sOf(html)).toEqual([
      "Éditeur",
      "Directeur de la publication",
      "Hébergement",
      "Contact",
      "Données personnelles",
      "Marques",
    ]);
    expect(html.includes("btn--primary")).toBe(false);
    expect(
      /<footer[\s\S]*action="\/apparence"[\s\S]*<\/footer>/.test(html),
    ).toBe(true);
  });

  it("carries the fixed copy of the host, the personal-data link and the trademarks", async () => {
    const { html } = await legal();
    const main = mainOf(html);
    expect(
      main.includes(
        "Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis.",
      ),
    ).toBe(true);
    expect(
      main.includes(
        `Ce que HopBrief conserve, où et combien de temps${NBSP}: voir la <a href="${env.PUBLIC_BASE_URL}/securite">page Sécurité et confidentialité</a>.`,
      ),
    ).toBe(true);
    expect(
      main.includes(
        escaped(
          "Claude est une marque d'Anthropic. HopBrief fonctionne avec Claude, mais n'est pas affilié à Anthropic.",
        ),
      ),
    ).toBe(true);
  });

  it("shows the placeholder wherever a publisher value is empty, with no mailto link and no deploy note", async () => {
    const { html } = await legal();
    const main = mainOf(html);
    expect(PLACEHOLDER_FR).toBe("[À COMPLÉTER PAR LE PORTEUR]");
    expect(
      main.includes(
        `<p>Ce site est édité par ${PLACEHOLDER_FR}, ${PLACEHOLDER_FR}.</p>`,
      ),
    ).toBe(true);
    // Director and contact paragraphs read the placeholder.
    expect(main.split(`<p>${PLACEHOLDER_FR}</p>`)).toHaveLength(3);
    expect(main.includes("mailto:")).toBe(false);
    // The « to check at publication » note is a deploy item, never page text (decision B8).
    expect(html.includes("[À VÉRIFIER")).toBe(false);
    expect(html.includes("À VÉRIFIER")).toBe(false);
  });

  it("renders filled values escaped, with a mailto link for the contact and no placeholder", async () => {
    const response = await getWith("/mentions-legales", {
      ...FILLED,
      LEGAL_DIRECTOR: "<b>x</b>",
    });
    expect(response.status).toBe(200);
    const main = mainOf(await response.text());
    expect(
      main.includes(
        `<p>Ce site est édité par ${escaped(FILLED.LEGAL_PUBLISHER)}, ${escaped(FILLED.LEGAL_ADDRESS)}.</p>`,
      ),
    ).toBe(true);
    expect(main.includes("&lt;b&gt;x&lt;/b&gt;")).toBe(true);
    expect(main.includes("<b>x</b>")).toBe(false);
    expect(
      main.includes(
        '<a href="mailto:contact@example.test">contact@example.test</a>',
      ),
    ).toBe(true);
    expect(main.includes("[À COMPLÉTER")).toBe(false);
  });

  it("treats a value that is still a {placeholder} as unresolved and links only a resolved contact", async () => {
    const response = await getWith("/mentions-legales", {
      ...FILLED,
      LEGAL_PUBLISHER: "{PUBLISHER}",
      LEGAL_CONTACT_EMAIL: "[À COMPLÉTER]",
    });
    const main = mainOf(await response.text());
    expect(main.includes("{PUBLISHER}")).toBe(false);
    expect(main.includes(`<p>Ce site est édité par ${PLACEHOLDER_FR}, `)).toBe(
      true,
    );
    expect(main.includes("mailto:")).toBe(false);
  });

  it("takes the product name from the environment", async () => {
    const response = await getWith("/mentions-legales", {
      PRODUCT_NAME: "Zed",
    });
    const html = await response.text();
    expect(html.includes(`<title>Mentions légales${NBSP}: Zed</title>`)).toBe(
      true,
    );
  });
});

describe("the indexing head (D102, D117)", () => {
  it("gives the landing a description, a canonical URL and five Open Graph tags, with no image", async () => {
    const response = await SELF.fetch(`${APEX}/`, { headers: HTML });
    expect(response.status).toBe(200);
    const head = headOf(await response.text());
    const title = `HopBrief${NBSP}: envoyez un brief d'un Claude à l'autre`;
    const description =
      "Dites à votre Claude d'envoyer un brief à un contact. Il arrive dans le Claude de cette personne, tel quel, après son accord. Fonctionne avec Claude, non affilié à Anthropic.";
    expect(head.includes(`<title>${escaped(title)}</title>`)).toBe(true);
    expect(head.includes('<meta name="robots" content="index, follow"/>')).toBe(
      true,
    );
    expect(
      head.includes(
        `<meta name="description" content="${escaped(description)}"/>`,
      ),
    ).toBe(true);
    expect(
      head.includes('<link rel="canonical" href="https://hopbrief.com/"/>'),
    ).toBe(true);
    expect(
      head.includes(`<meta property="og:title" content="${escaped(title)}"/>`),
    ).toBe(true);
    expect(
      head.includes(
        `<meta property="og:description" content="${escaped(description)}"/>`,
      ),
    ).toBe(true);
    expect(
      head.includes(
        '<meta property="og:url" content="https://hopbrief.com/"/>',
      ),
    ).toBe(true);
    expect(head.includes('<meta property="og:type" content="website"/>')).toBe(
      true,
    );
    expect(head.includes('<meta property="og:locale" content="fr_FR"/>')).toBe(
      true,
    );
    expect(head.includes("og:image")).toBe(false);
    expect(title.includes("—")).toBe(false);
    expect(title.includes("–")).toBe(false);
  });

  it("builds the canonical URL from the configured site base, whatever its trailing slash", async () => {
    const response = await getWith("/", { SITE_BASE_URL: `${APEX}/` });
    const head = headOf(await response.text());
    expect(
      head.includes('<link rel="canonical" href="https://hopbrief.com/"/>'),
    ).toBe(true);
    const legalResponse = await getWith("/mentions-legales", {
      SITE_BASE_URL: `${APEX}/`,
    });
    const legalHead = headOf(await legalResponse.text());
    expect(
      legalHead.includes(
        '<link rel="canonical" href="https://hopbrief.com/mentions-legales"/>',
      ),
    ).toBe(true);
    expect(
      legalHead.includes(
        '<meta property="og:url" content="https://hopbrief.com/mentions-legales"/>',
      ),
    ).toBe(true);
  });

  it("gives the legal page the same Open Graph set, with no image", async () => {
    const { html } = await legal();
    const head = headOf(html);
    expect(head.match(/property="og:/g)).toHaveLength(5);
    expect(head.includes("og:image")).toBe(false);
    expect(head.includes('<meta name="description" content="')).toBe(true);
    expect(head.includes('<meta property="og:type" content="website"/>')).toBe(
      true,
    );
  });

  it("keeps the apex 404 noindex, with no canonical and no Open Graph", async () => {
    const response = await SELF.fetch(`${APEX}/nope`, { headers: HTML });
    expect(response.status).toBe(404);
    const head = headOf(await response.text());
    expect(head.includes('<meta name="robots" content="noindex"/>')).toBe(true);
    expect(head.includes('rel="canonical"')).toBe(false);
    expect(head.includes("og:")).toBe(false);
    expect(head.includes('name="description"')).toBe(false);
  });

  it("keeps an application page noindex with no canonical", async () => {
    const response = await SELF.fetch(`${BASE}/securite`, { headers: HTML });
    expect(response.status).toBe(200);
    const head = headOf(await response.text());
    expect(head.includes('<meta name="robots" content="noindex"/>')).toBe(true);
    expect(head.includes('rel="canonical"')).toBe(false);
    expect(head.includes("og:")).toBe(false);
  });
});

describe("the kind of the apex main element", () => {
  it("is landing on the landing, legal on the legal page and neither on a status page", async () => {
    const landing = await (
      await SELF.fetch(`${APEX}/`, { headers: HTML })
    ).text();
    expect(landing.includes('<main id="contenu" class="landing"')).toBe(true);
    const { html } = await legal();
    expect(html.includes('<main id="contenu" class="legal"')).toBe(true);
    expect(html.includes('class="landing"')).toBe(false);
    const status = await (
      await SELF.fetch(`${APEX}/nope`, { headers: HTML })
    ).text();
    const open = /<main[^>]*>/.exec(status)?.[0] ?? "";
    expect(open.includes("landing")).toBe(false);
    expect(open.includes("legal")).toBe(false);
  });
});

// The declarations of the first rule written exactly with this selector.
function ruleBody(css: string, selector: string): string {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const pattern = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\})\\s*${pattern}\\s*\\{([^}]*)\\}`).exec(
    stripped,
  );
  return match?.[1] ?? "";
}

describe("the legal page rules of the stylesheet", () => {
  it("uses the prose rhythm, the reading measure and two heading sizes", async () => {
    const css = await (await SELF.fetch(`${APEX}/assets/relay.css`)).text();
    expect(ruleBody(css, ".legal .wrap").includes("gap: var(--space-8)")).toBe(
      true,
    );
    expect(
      ruleBody(css, ".legal section").includes("max-width: var(--measure)"),
    ).toBe(true);
    expect(
      ruleBody(css, ".legal h1").includes("font-size: var(--text-xl)"),
    ).toBe(true);
    expect(
      ruleBody(css, ".legal h2").includes("font-size: var(--text-lg)"),
    ).toBe(true);
    // Tokens only: no literal length or colour in these rules.
    for (const selector of [
      ".legal .wrap",
      ".legal section",
      ".legal h1",
      ".legal h2",
    ]) {
      const body = ruleBody(css, selector);
      expect(/#[0-9a-fA-F]{3,8}\b|\d+px/.test(body), selector).toBe(false);
    }
  });
});
