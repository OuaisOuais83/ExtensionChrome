// Consent page edge cases (UI-SPEC P4): gates, French failure pages, account binding, hostile
// client data. Every case runs through SELF.fetch inside workerd, like a real browser would.
import { env, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsentPage } from "../src/authorize.tsx";
import { CSP_AUTHORIZE } from "../src/ui/page.tsx";
import {
  BASE,
  CLAUDE_CALLBACK,
  exchangeCode,
  mcpRpc,
  pkcePair,
  registerClient,
  signInTestUser,
  startAuthorize,
  submitConsent,
  TEST_EMAIL,
  TEST_NAME,
} from "./helpers/oauth-flow.ts";
import { decode, freshEmail, signIn } from "./helpers/signin.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

// UI-SPEC D171 (11-02): the failure pages know no client, so they name the three assistants.
const INVALID_BODY =
  "Retournez dans votre assistant (Claude, ChatGPT ou Le Chat) et relancez l'ajout du connecteur.";
const UNVERIFIABLE_BODY =
  "Retournez dans votre assistant (Claude, ChatGPT ou Le Chat) et réessayez. Si cela continue, prévenez la personne qui vous a invité(e).";

async function freshStart(options: { session?: string | null } = {}) {
  const { client } = await registerClient([CLAUDE_CALLBACK]);
  const { verifier, challenge } = await pkcePair();
  const start = await startAuthorize(
    {
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
      challenge,
      state: "state-consent-0123",
    },
    options,
  );
  return { client, verifier, challenge, start };
}

function whoamiBody() {
  return {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "whoami", arguments: {} },
  };
}

describe("gates before the consent page", () => {
  it("sends a signed-out user to /connexion and back to the same request", async () => {
    const { start } = await freshStart({ session: null });
    expect(start.status).toBe(302);
    const location = start.location as string;
    expect(location.startsWith("/connexion?next=")).toBe(true);
    const next = new URL(location, BASE).searchParams.get("next") as string;
    expect(next).toBe(`/authorize${new URL(start.url).search}`);

    // The sign-in page accepts that destination and tells the user why they are there.
    const signInPage = await SELF.fetch(`${BASE}${location}`, {
      redirect: "manual",
    });
    expect(signInPage.status).toBe(200);
    expect(decode(await signInPage.text())).toContain(
      "Vous êtes en train de relier un Claude à votre compte",
    );

    // After signing in, the very same URL renders the consent page.
    const session = await signInTestUser();
    const page = await SELF.fetch(`${BASE}${next}`, {
      redirect: "manual",
      headers: { Cookie: session },
    });
    expect(page.status).toBe(200);
    expect(decode(await page.text())).toContain(
      "Relier un Claude à votre compte",
    );
  });

  it("sends a session without a display name to /bienvenue", async () => {
    const unnamed = await signIn();
    const { start } = await freshStart({ session: unnamed.cookie });
    expect(start.status).toBe(302);
    const location = start.location as string;
    expect(location.startsWith("/bienvenue?next=")).toBe(true);
    const next = new URL(location, BASE).searchParams.get("next") as string;
    expect(next.startsWith("/authorize?")).toBe(true);
  });

  it("refuses a session whose e-mail is not verified", async () => {
    const session = await signInTestUser();
    await env.DB.prepare(
      'UPDATE "user" SET "emailVerified" = 0 WHERE "email" = ?1',
    )
      .bind(TEST_EMAIL)
      .run();
    const { start } = await freshStart({ session });
    expect(start.status).toBe(403);
    expect(start.handle).toBe("");
    expect(start.headers.get("content-security-policy")).toBe(CSP_AUTHORIZE);
  });
});

describe("French failure pages, never the library's words", () => {
  it("answers an unknown client with the invalid-request page", async () => {
    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: "client-that-was-never-registered",
      redirectUri: CLAUDE_CALLBACK,
      challenge,
      state: "state-unknown-client",
    });
    expect(start.status).toBe(400);
    expect(start.headers.get("content-security-policy")).toBe(CSP_AUTHORIZE);
    const text = decode(start.html);
    expect(text).toContain("Cette demande de connexion n'est pas valide");
    expect(text).toContain(INVALID_BODY);
    expect(text).not.toContain("Retournez dans Claude");
    expect(text).not.toContain("Invalid client_id");
    expect(text).not.toContain("invalid_request");
    expect(start.handle).toBe("");
  });

  it("answers a client whose metadata cannot be fetched with the unverifiable page", async () => {
    const metadataUrl = "https://unreachable.example/oauth/metadata.json";
    const original = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          input instanceof Request ? input.url : new URL(input).toString();
        if (url === metadataUrl) {
          return new Response("not found", { status: 404 });
        }
        return original(input, init);
      },
    );
    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: metadataUrl,
      redirectUri: CLAUDE_CALLBACK,
      challenge,
      state: "state-cimd-404",
    });
    expect(start.status).toBe(400);
    const text = decode(start.html);
    expect(text).toContain("Cette application n'a pas pu être vérifiée");
    expect(text).toContain(UNVERIFIABLE_BODY);
    expect(text).not.toContain("Retournez dans Claude");
    expect(text).not.toContain("HTTP 404");
  });

  it("answers a second approval with the same handle with the expired page", async () => {
    const { start } = await freshStart();
    const first = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(first.status).toBe(302);
    const second = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(second.status).toBe(400);
    expect(second.location).toBeNull();
    const text = decode(second.html);
    expect(text).toContain("Cette demande a expiré");
    expect(text).toContain(INVALID_BODY);
    expect(text).not.toContain("Retournez dans Claude");
    expect(text).not.toContain("start again");
  });

  it("refuses a foreign origin without spending the handle", async () => {
    const { start } = await freshStart();
    const foreign = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
      origin: "https://evil.example",
    });
    expect(foreign.status).toBe(403);
    expect(foreign.location).toBeNull();
    const genuine = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(genuine.status).toBe(302);
  });

  it("sends an approval without a session back to sign-in, handle intact", async () => {
    const { start } = await freshStart();
    const consentOnly = start.cookie.split("; ").slice(-1)[0] as string;
    expect(consentOnly.startsWith("__Host-")).toBe(true);
    const refused = await submitConsent({
      url: start.url,
      cookie: consentOnly,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(refused.status).toBe(302);
    const location = refused.location as string;
    expect(location.startsWith("/connexion?next=")).toBe(true);
    expect(location.endsWith("&msg=session-expiree")).toBe(true);
  });
});

describe("approval is bound to the account the page named", () => {
  it("refuses A's proof under B's session, re-renders for B, and grants B", async () => {
    const emailA = freshEmail("alice");
    const emailB = freshEmail("bruno");
    const sessionA = await signInTestUser(emailA, "Alice Martin");
    const sessionB = await signInTestUser(emailB, "Bruno Durand");
    const { client, verifier, start } = await freshStart({
      session: sessionA,
    });
    expect(decode(start.html)).toContain("Alice Martin");
    expect(decode(start.html)).toContain(emailA);
    const consentCookies = start.cookie.slice(sessionA.length + 2);

    const mismatch = await submitConsent({
      url: start.url,
      cookie: `${sessionB}; ${consentCookies}`,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(mismatch.status).toBe(400);
    expect(mismatch.location).toBeNull();
    const text = decode(mismatch.html);
    expect(text).toContain(
      "Votre compte a changé depuis l'affichage de cette page.",
    );
    expect(text).toContain("Bruno Durand");
    expect(text).toContain(emailB);
    expect(text).not.toContain("Alice Martin");
    const freshProof =
      /name="account_proof" value="([^"]*)"/.exec(mismatch.html)?.[1] ?? "";
    expect(freshProof).not.toBe("");
    expect(freshProof).not.toBe(start.accountProof);

    // The handle was not consumed: B can now approve with the proof of the page shown to B.
    const approved = await submitConsent({
      url: start.url,
      cookie: `${sessionB}; ${consentCookies}`,
      handle: start.handle,
      decision: "approve",
      accountProof: freshProof,
    });
    expect(approved.status).toBe(302);
    const code = new URL(approved.location as string).searchParams.get(
      "code",
    ) as string;
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code,
      verifier,
      redirectUri: CLAUDE_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    const whoami = await mcpRpc(
      tokens.json.access_token as string,
      whoamiBody(),
    );
    expect(whoami.body?.result?.content?.[0]?.text).toBe(
      `Ce Claude est relié au compte de Bruno Durand (${emailB}) sur HopBrief.`,
    );
  });
});

describe("hostile and unusual client data", () => {
  it("escapes a script-like client name, wraps it whole, and keeps the grant label short", async () => {
    const name = `<script>alert(1)</script>${"A".repeat(70)}`;
    const { status, client } = await registerClient([CLAUDE_CALLBACK], name);
    expect(status).toBe(201);
    const { verifier, challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
      challenge,
      state: "state-hostile-name",
    });
    expect(start.status).toBe(200);
    expect(start.html).not.toContain("<script");
    expect(start.html).toContain(
      `&lt;script&gt;alert(1)&lt;/script&gt;${"A".repeat(70)}`,
    );
    expect(decode(start.html)).toContain(TEST_EMAIL);

    const approved = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(approved.status).toBe(302);
    const code = new URL(approved.location as string).searchParams.get(
      "code",
    ) as string;
    expect(
      (
        await exchangeCode({
          clientId: client.client_id,
          code,
          verifier,
          redirectUri: CLAUDE_CALLBACK,
        })
      ).status,
    ).toBe(200);

    let checked = 0;
    const listing = await env.OAUTH_KV.list({ prefix: "grant:" });
    for (const key of listing.keys) {
      const record = JSON.parse(
        (await env.OAUTH_KV.get(key.name, "text")) as string,
      ) as { metadata?: { client?: string } };
      expect((record.metadata?.client ?? "").length).toBeLessThanOrEqual(64);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("warns about a loopback destination", async () => {
    const { client } = await registerClient([
      "http://127.0.0.1/callback",
      "http://localhost/callback",
    ]);
    const { challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri: "http://127.0.0.1:49152/callback",
      challenge,
      state: "state-loopback",
    });
    expect(start.status).toBe(200);
    const text = decode(start.html);
    expect(text).toContain(
      "Cet accès part vers une application de votre ordinateur (Claude Code par exemple). Continuez seulement si vous venez de lancer la connexion.",
    );
    expect(text).toContain(TEST_EMAIL);
  });

  it("names the account by its e-mail alone when the display name is empty", () => {
    const html = String(
      ConsentPage({
        productName: "Relay",
        user: { name: "", email: TEST_EMAIL },
        details: {
          clientId: "c",
          clientName: "Claude (test)",
          redirectUri: CLAUDE_CALLBACK,
          redirectHost: "claude.ai",
          redirectIsLoopback: false,
          scope: ["mcp:tools"],
        } as never,
        handle: "h",
        proof: "p",
        returnTo: "/authorize?x=1",
      }),
    );
    expect(html).toContain(TEST_EMAIL);
    expect(html).not.toContain("undefined");
    expect(html).not.toContain(TEST_NAME);
  });
});

// W7 (11-02): the page a Claude client sees is the page of 58b2066. The literal below is that
// page's document for the fixed inputs of claudePage(), captured from the code of 58b2066 (its
// ConsentPage differs from the code before this plan only by the default scope, which these inputs
// do not reach); it was never regenerated from the code under test. The only deliberate difference
// is the removal link label (UI-SPEC D170, « Assistants connectés »), swapped back before comparing.
const CLAUDE_CONSENT_PAGE_58B2066 = [
  '<html lang="fr" data-theme="sombre">',
  "<head>",
  '<meta charset="utf-8"/>',
  '<meta name="viewport" content="width=device-width, initial-scale=1"/>',
  '<meta name="color-scheme" content="dark"/>',
  '<meta name="theme-color" content="#070A0A"/>',
  '<meta name="robots" content="noindex"/>',
  "<title>Autoriser l&#39;accès \u2014 HopBrief</title>",
  '<link rel="preload" href="/assets/fonts/geist-sans-1.9.2.woff2" as="font" type="font/woff2" crossorigin=""/>',
  '<link rel="stylesheet" href="/assets/relay.css"/>',
  '<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml"/>',
  "</head>",
  "<body>",
  '<a class="skip-link" href="#contenu">Aller au contenu</a>',
  '<header class="site-header">',
  '<div class="wrap wrap--wide">',
  '<a class="wordmark" href="/">',
  '<svg class="brand-mark" viewBox="0 0 32 32" width="24" height="24" aria-hidden="true" focusable="false">',
  '<rect class="brand-tile" width="32" height="32" rx="9">',
  "</rect>",
  '<rect class="brand-ink" x="7" y="7.5" width="3.5" height="17" rx="1.75">',
  "</rect>",
  '<rect class="brand-ink" x="21.5" y="12" width="3.5" height="12.5" rx="1.75">',
  "</rect>",
  '<path class="brand-stroke" d="M10.5 16.5C13 9 19 8 23.25 12">',
  "</path>",
  "</svg>",
  "<span>HopBrief</span>",
  "</a>",
  "</div>",
  "</header>",
  '<main id="contenu" tabindex="-1">',
  '<div class="wrap">',
  '<div class="form-page consent">',
  "<h1>Relier un Claude à votre compte</h1>",
  '<section class="card">',
  '<p class="caption">Cet accès sera relié au compte</p>',
  '<p class="account-name">Alice Test</p>',
  '<p class="account-email">alice@relay.invalid</p>',
  '<form method="post" action="/deconnexion">',
  '<input type="hidden" name="next" value="/authorize?x=1"/>',
  '<button class="btn btn--link" type="submit">Ce n&#39;est pas vous\u00a0? Changer de compte</button>',
  "</form>",
  "</section>",
  '<dl class="facts">',
  "<div>",
  "<dt>Application</dt>",
  "<dd>Claude</dd>",
  "</div>",
  "<div>",
  "<dt>Éditeur</dt>",
  "<dd>nom déclaré par l&#39;application, non vérifié</dd>",
  "</div>",
  "<div>",
  "<dt>L&#39;accès sera envoyé à</dt>",
  "<dd>claude.ai</dd>",
  "</div>",
  "</dl>",
  '<form method="post">',
  '<input type="hidden" name="handle" value="handle-1"/>',
  '<input type="hidden" name="scope" value="mcp:tools"/>',
  '<input type="hidden" name="scope" value="offline_access"/>',
  '<input type="hidden" name="account_proof" value="proof-1"/>',
  '<section class="consequences">',
  "<h2>Ce que cette application pourra faire</h2>",
  '<ul class="scope-list">',
  "<li>Utiliser HopBrief en votre nom, depuis vos conversations avec Claude.</li>",
  "<li>Rester connectée sans vous redemander votre accord, jusqu&#39;à ce que vous retiriez l&#39;accès.</li>",
  "</ul>",
  "<p>Vous pourrez retirer cet accès à tout moment depuis «\u00a0Claudes connectés\u00a0».</p>",
  "</section>",
  '<p class="verify">Vérifiez que le compte ci-dessus est le vôtre avant d&#39;autoriser.</p>',
  '<div class="actions">',
  '<button class="btn btn--primary" type="submit" name="decision" value="approve">Autoriser l&#39;accès</button>',
  '<button class="btn btn--secondary" type="submit" name="decision" value="deny" formnovalidate="">Refuser l&#39;accès</button>',
  "</div>",
  "</form>",
  "</div>",
  "</div>",
  "</main>",
  '<footer class="site-footer">',
  '<div class="wrap">',
  "<p>HopBrief fonctionne avec Claude\u00a0; ce service n&#39;est pas affilié à Anthropic.</p>",
  '<div class="footer-links">',
  '<a href="/securite">Sécurité et confidentialité</a>',
  "</div>",
  "</div>",
  "</footer>",
  "</body>",
  "</html>",
].join("");

const REMOVAL_58B2066 =
  "<p>Vous pourrez retirer cet accès à tout moment depuis «\u00a0Claudes connectés\u00a0».</p>";
const REMOVAL_NOW =
  "<p>Vous pourrez retirer cet accès à tout moment depuis «\u00a0Assistants connectés\u00a0».</p>";

function claudePage(redirectHost: string, redirectIsLoopback: boolean) {
  return String(
    ConsentPage({
      productName: "HopBrief",
      user: { name: "Alice Test", email: "alice@relay.invalid" },
      details: {
        clientId: "client-1",
        clientName: "Claude",
        redirectUri: `https://${redirectHost}/api/mcp/auth_callback`,
        redirectHost,
        redirectIsLoopback,
        scope: ["mcp:tools", "offline_access"],
      },
      handle: "handle-1",
      proof: "proof-1",
      returnTo: "/authorize?x=1",
    }),
  );
}

describe("the consent page of a Claude client is the page of 58b2066", () => {
  it("is byte-identical for claude.ai, apart from the renamed removal link", () => {
    const html = claudePage("claude.ai", false);
    expect(html.includes(REMOVAL_NOW)).toBe(true);
    expect(html.replace(REMOVAL_NOW, REMOVAL_58B2066)).toBe(
      CLAUDE_CONSENT_PAGE_58B2066,
    );
  });

  it("keeps the heading and the scope line of a Claude client for claude.com", () => {
    const html = claudePage("claude.com", false);
    expect(html.includes("<h1>Relier un Claude à votre compte</h1>")).toBe(
      true,
    );
    expect(
      html.includes(
        "<li>Utiliser HopBrief en votre nom, depuis vos conversations avec Claude.</li>",
      ),
    ).toBe(true);
  });
});
