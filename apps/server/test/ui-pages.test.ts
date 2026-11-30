// Page-contract sweep (UI-SPEC "Tests that make these constraints enforceable", plan 02-08):
// every HTML page of the phase is fetched through the Worker and held to the same contract —
// exact CSP and header set, one h1, French, skip link, footer sentence, noindex, at most one
// primary button, and no inline style, no script and no cross-origin asset. The pages are
// listed as one data table; a new page of the product joins the sweep by adding a row.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CSP_AUTHORIZE, CSP_PAGE } from "../src/ui/page.tsx";
import {
  authorizeAndApprove,
  BASE,
  CLAUDE_CALLBACK,
  exchangeCode,
  mcpRpc,
  pkcePair,
  registerClient,
  signInTestUser,
  startAuthorize,
} from "./helpers/oauth-flow.ts";
import { decode, freshEmail, freshIp, page, post } from "./helpers/signin.ts";

const BROWSER = { Accept: "text/html,application/xhtml+xml" };

interface Fixtures {
  named: string;
  unnamed: string;
  probeId: string;
  grantId: string;
}

interface PageCase {
  name: string;
  status: number;
  csp?: "authorize";
  load: (f: Fixtures) => Promise<{ response: Response; html: string }>;
}

async function fetched(path: string, cookie?: string) {
  const { response, html } = await page(path, cookie);
  return { response, html };
}

// The sweep, one row per page of the phase.
const CASES: PageCase[] = [
  { name: "/connexion", status: 200, load: () => fetched("/connexion") },
  {
    name: "the code page (after asking for a code)",
    status: 200,
    load: async () => {
      const response = await post(
        "/connexion/email",
        { email: freshEmail("ui"), next: "/installer" },
        { ip: freshIp() },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "/bienvenue",
    status: 200,
    load: (f) => fetched("/bienvenue?next=%2Finstaller", f.unnamed),
  },
  {
    name: "/authorize",
    status: 200,
    csp: "authorize",
    load: async (f) => {
      const { client } = await registerClient(
        [CLAUDE_CALLBACK],
        "Claude (test)",
      );
      const { challenge } = await pkcePair();
      const start = await startAuthorize(
        {
          clientId: client.client_id,
          redirectUri: CLAUDE_CALLBACK,
          challenge,
          state: "ui-pages",
        },
        { session: f.named },
      );
      return {
        response: new Response(start.html, {
          status: start.status,
          headers: start.headers,
        }),
        html: start.html,
      };
    },
  },
  {
    name: "/installer signed out",
    status: 200,
    load: () => fetched("/installer"),
  },
  {
    name: "/installer signed in",
    status: 200,
    load: (f) => fetched("/installer", f.named),
  },
  {
    name: "/appareils",
    status: 200,
    load: (f) => fetched("/appareils", f.named),
  },
  {
    name: "the revoke confirmation",
    status: 200,
    load: (f) => fetched(`/appareils/${f.grantId}/retirer`, f.named),
  },
  { name: "/securite", status: 200, load: () => fetched("/securite") },
  { name: "/security", status: 200, load: () => fetched("/security") },
  {
    name: "/spike/sonde/:id",
    status: 200,
    load: (f) => fetched(`/spike/sonde/${f.probeId}`),
  },
  {
    name: "the 403 page",
    status: 403,
    load: async () => {
      const response = await post(
        "/connexion/email",
        { email: freshEmail("ui"), next: "/installer" },
        {
          ip: freshIp(),
          headers: { Origin: "https://evil.example", ...BROWSER },
        },
      );
      return { response, html: await response.text() };
    },
  },
  {
    name: "the 404 page",
    status: 404,
    load: async () => {
      const response = await SELF.fetch(`${BASE}/nope`, {
        redirect: "manual",
        headers: BROWSER,
      });
      return { response, html: await response.text() };
    },
  },
];

async function buildFixtures(): Promise<Fixtures> {
  const named = await signInTestUser(freshEmail("ui"));
  // An account that has not chosen its display name yet reaches /bienvenue.
  const unnamedEmail = freshEmail("ui-sans-nom");
  const ip = freshIp();
  await post(
    "/connexion/email",
    { email: unnamedEmail, next: "/installer" },
    { ip },
  );
  const { testOutbox } = await import("../src/email/sender.ts");
  const mail = testOutbox()
    .filter((candidate) => candidate.to === unnamedEmail)
    .at(-1);
  const code = /^([0-9]{6}) /.exec(mail?.subject ?? "")?.[1] ?? "";
  const accepted = await post(
    "/connexion/code",
    { email: unnamedEmail, code, next: "/installer" },
    { ip },
  );
  const unnamed = accepted.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");

  // One connected Claude for /appareils, its confirmation page and the probe.
  const { client } = await registerClient([CLAUDE_CALLBACK], "Claude (test)");
  const authorized = await authorizeAndApprove({
    clientId: client.client_id,
    redirectUri: CLAUDE_CALLBACK,
    session: named,
  });
  const tokens = await exchangeCode({
    clientId: client.client_id,
    code: authorized.code,
    verifier: authorized.verifier,
    redirectUri: CLAUDE_CALLBACK,
  });
  const list = await page("/appareils", named);
  const grantId =
    /href="\/appareils\/([A-Za-z0-9_-]{16})\/retirer"/.exec(list.html)?.[1] ??
    "";
  const call = await mcpRpc(
    String(tokens.json.access_token),
    {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "markdown_image_probe", arguments: {} },
    },
    { protocolVersion: "2025-06-18" },
  );
  const probeId = String(call.body?.result?.structuredContent?.probeId ?? "");
  return {
    named,
    unnamed,
    probeId,
    grantId,
  };
}

// Every src and every <link href> must be same-origin and absolute-path.
function assetReferences(html: string): string[] {
  const refs: string[] = [];
  for (const match of html.matchAll(/\bsrc="([^"]*)"/g)) {
    refs.push(match[1] ?? "");
  }
  for (const match of html.matchAll(/<link\b[^>]*\bhref="([^"]*)"/g)) {
    refs.push(match[1] ?? "");
  }
  return refs;
}

function violations(
  name: string,
  testCase: PageCase,
  response: Response,
  html: string,
): string[] {
  const found: string[] = [];
  const rule = (ok: boolean, message: string) => {
    if (!ok) {
      found.push(`${name}: ${message}`);
    }
  };
  const text = decode(html);
  const headers = response.headers;
  rule(response.status === testCase.status, `status ${response.status}`);
  rule(
    (headers.get("content-type") ?? "").startsWith("text/html"),
    "content-type is not text/html",
  );
  rule(
    headers.get("content-security-policy") ===
      (testCase.csp === "authorize" ? CSP_AUTHORIZE : CSP_PAGE),
    "CSP is not the exact string of the page type",
  );
  rule(
    headers.get("x-frame-options") === "DENY",
    "X-Frame-Options is not DENY",
  );
  rule(
    headers.get("referrer-policy") === "no-referrer",
    "Referrer-Policy is not no-referrer",
  );
  rule(
    headers.get("x-content-type-options") === "nosniff",
    "X-Content-Type-Options is not nosniff",
  );
  rule(
    headers.get("cache-control") === "no-store",
    "Cache-Control is not no-store",
  );
  rule((html.match(/<h1[\s>]/g) ?? []).length === 1, "not exactly one h1");
  const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
  rule(
    levels.every((level, i) => i === 0 || level <= (levels[i - 1] ?? 0) + 1),
    `heading levels skip a rank (${levels.join("")})`,
  );
  rule(html.includes('<html lang="fr">'), "no lang fr");
  rule(
    html.includes('<a class="skip-link" href="#contenu">'),
    "no skip link to #contenu",
  );
  rule(
    html.includes('<meta name="robots" content="noindex"/>'),
    "no noindex robots meta",
  );
  rule(
    text.includes(
      `${env.PRODUCT_NAME} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
    ),
    "footer sentence missing",
  );
  rule(
    (html.match(/btn--primary/g) ?? []).length <= 1,
    "more than one primary button",
  );
  rule(!html.includes("<style"), "inline <style>");
  rule(!html.includes(" style="), "style attribute");
  rule(!html.includes("<script"), "script element");
  rule(!html.includes("unsafe-inline"), "unsafe-inline in the page");
  const refs = assetReferences(html);
  rule(refs.length > 0, "no stylesheet or asset reference at all");
  for (const ref of refs) {
    rule(
      ref.startsWith("/") && !ref.startsWith("//"),
      `cross-origin or relative asset reference ${ref}`,
    );
  }
  return found;
}

describe("page contract sweep", () => {
  it("holds every HTML page of the phase to the same contract", async () => {
    const fixtures = await buildFixtures();
    expect(fixtures.grantId).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(fixtures.probeId).toMatch(/^[0-9a-f]{32}$/);
    const all: string[] = [];
    for (const testCase of CASES) {
      const { response, html } = await testCase.load(fixtures);
      all.push(...violations(testCase.name, testCase, response, html));
    }
    expect(all).toEqual([]);
  });

  it("lists the thirteen pages of the phase", () => {
    expect(CASES).toHaveLength(13);
  });
});

describe("the probe status page in the shared shell", () => {
  it("shows its two counters as figures inside dl.facts, with attribute-free dt and dd", async () => {
    const fixtures = await buildFixtures();
    const { html } = await page(`/spike/sonde/${fixtures.probeId}`);
    expect(html).toContain('<dl class="facts facts--figures">');
    expect(html).toMatch(/<\/dt><dd>0<\/dd>/);
    expect((html.match(/<dt>/g) ?? []).length).toBe(2);
    expect((html.match(/<dd>/g) ?? []).length).toBe(2);
    expect(decode(html)).toContain(
      "<title>Sonde d'image Markdown — HopBrief</title>",
    );
    expect(html).not.toContain('aria-current="page"');
  });
});
