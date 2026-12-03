// Plan 11-04 (11-CONTEXT G3, G9; 11-UI-SPEC D172, threats T-11-14 to T-11-16): /appareils is the
// list of every assistant linked to the account. Each row names its kind (one surface line per
// kind), a grant written before phase 11 keeps today's line from its surface, and the revoke flow
// cuts a ChatGPT or Le Chat access exactly like a Claude one.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listConnectedClaudes } from "../src/oauth/grants.ts";
import { AppareilsPage } from "../src/pages/appareils.tsx";
import { NAV_ITEMS } from "../src/ui/page.tsx";
import {
  authorizeAndApprove,
  BASE,
  type ConsoleCapture,
  captureConsole,
  exchangeCode,
  mcpRpc,
  pkcePair,
  registerClient,
  signInTestUser,
  TEST_NAME,
} from "./helpers/oauth-flow.ts";
import {
  approveAsBrowser,
  CHATGPT_CALLBACK,
  CHATGPT_CIMD_ID,
  chatgptCimdSpy,
  LECHAT_CALLBACK,
  LOCAL_CALLBACK,
  OTHER_CALLBACK,
  redirectUriOf,
  startAuthorizeRaw,
  userIdOf,
} from "./helpers/phase11.ts";
import { decode, freshEmail, page, post } from "./helpers/signin.ts";

let capture: ConsoleCapture;

beforeEach(() => {
  capture = captureConsole();
});

afterEach(() => {
  capture.restore();
  vi.restoreAllMocks();
});

// biome-ignore lint/suspicious/noExplicitAny: OAUTH_PROVIDER is attached to env by the provider at runtime
function oauthApi(): any {
  // biome-ignore lint/suspicious/noExplicitAny: same reason
  return (env as any).OAUTH_PROVIDER;
}

interface Connection {
  accessToken: string;
  grantId: string;
}

// One more assistant on the account behind `cookie`, through the callback of its kind.
async function connect(
  cookie: string,
  name: string,
  redirectUri: string,
): Promise<Connection> {
  const { client } = await registerClient([redirectUri], name);
  const authorized = await authorizeAndApprove({
    clientId: client.client_id,
    redirectUri,
    session: cookie,
  });
  const tokens = await exchangeCode({
    clientId: client.client_id,
    code: authorized.code,
    verifier: authorized.verifier,
    redirectUri,
  });
  const accessToken = String(tokens.json.access_token);
  const unwrapped = await oauthApi().unwrapToken(accessToken);
  return { accessToken, grantId: unwrapped.grantId as string };
}

async function newAccount(): Promise<{ cookie: string; email: string }> {
  const email = freshEmail("assist");
  return { cookie: await signInTestUser(email), email };
}

async function pingStatus(token: string): Promise<number> {
  return (
    await mcpRpc(
      token,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "ping", arguments: {} },
      },
      { protocolVersion: "2025-06-18" },
    )
  ).status;
}

// The <li class="row card"> blocks of the list, in page order, decoded.
function rowsOf(html: string): string[] {
  return html
    .split('<li class="row card">')
    .slice(1)
    .map((chunk) => decode(chunk.split("</li>")[0] ?? ""));
}

function rowNamed(rows: readonly string[], name: string): string {
  const row = rows.find((candidate) => candidate.includes(name));
  if (row === undefined) {
    throw new Error(`no row named ${name}`);
  }
  return row;
}

function mirror(grantId: string) {
  return env.DB.prepare(
    "SELECT revoked_at FROM connector_grant WHERE grant_id = ?1",
  )
    .bind(grantId)
    .first<{ revoked_at: number | null }>();
}

describe("one row per assistant kind (D172)", () => {
  it("lists the five kinds of one account with their five surface lines", async () => {
    const { cookie } = await newAccount();
    await connect(cookie, "App claude", redirectUriOf("claude"));
    await connect(cookie, "App local", LOCAL_CALLBACK);
    await connect(cookie, "App chatgpt", CHATGPT_CALLBACK);
    await connect(cookie, "App lechat", LECHAT_CALLBACK);
    await connect(cookie, "App other", OTHER_CALLBACK);

    const { response, html } = await page("/appareils", cookie);
    expect(response.status).toBe(200);
    const rows = rowsOf(html);
    expect(rows).toHaveLength(5);
    expect(rowNamed(rows, "App claude")).toContain(
      "Claude — claude.ai, Desktop ou mobile",
    );
    expect(rowNamed(rows, "App local")).toContain(
      "Claude Code ou une autre application de votre ordinateur",
    );
    expect(rowNamed(rows, "App chatgpt")).toContain("ChatGPT, sur le web");
    expect(rowNamed(rows, "App lechat")).toContain("Le Chat (Mistral)");
    expect(rowNamed(rows, "App other")).toContain("Autre assistant");
    // Each line sits in the row of its own kind only.
    expect(rowNamed(rows, "App claude")).not.toContain("ChatGPT");
    expect(rowNamed(rows, "App chatgpt")).not.toContain("Claude —");
    expect(rowNamed(rows, "App other")).not.toContain("sur le web");
  });

  it("keeps the declared name of an unknown application marked as unverified, and never lets it pass for ChatGPT (T-11-14)", async () => {
    const { cookie } = await newAccount();
    await connect(cookie, "ChatGPT", OTHER_CALLBACK);
    const { html } = await page("/appareils", cookie);
    const rows = rowsOf(html);
    expect(rows).toHaveLength(1);
    const row = rows[0] ?? "";
    expect(row).toContain("Autre assistant");
    expect(row).not.toContain("ChatGPT, sur le web");
    expect(row).toContain("Nom déclaré par l'application, non vérifié");
  });

  // Phase-11 review F1: the name of a client registered through DCR is declared by that client,
  // whatever kind its redirect URI gives; only a CIMD client is named by a document its domain
  // serves. Every DCR row carries the mention, the CIMD row does not.
  it("shows the declared-name mention on every DCR row whatever its kind, and not on a CIMD row", async () => {
    const { cookie, email } = await newAccount();
    await connect(cookie, "App chatgpt", CHATGPT_CALLBACK);
    await connect(cookie, "App claude", redirectUriOf("claude"));
    await connect(cookie, "App lechat", LECHAT_CALLBACK);
    await connect(cookie, "App local", LOCAL_CALLBACK);

    chatgptCimdSpy(vi);
    const { verifier, challenge } = await pkcePair();
    const start = await startAuthorizeRaw(
      {
        clientId: CHATGPT_CIMD_ID,
        redirectUri: CHATGPT_CALLBACK,
        challenge,
        state: `s${Date.now().toString(36)}`,
        scope: "mcp:tools offline_access",
      },
      cookie,
    );
    const approved = await approveAsBrowser(start);
    const code = new URL(approved.location ?? "").searchParams.get("code");
    const tokens = await exchangeCode({
      clientId: CHATGPT_CIMD_ID,
      code: String(code),
      verifier,
      redirectUri: CHATGPT_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    expect(email).not.toBe("");

    const { html } = await page("/appareils", cookie);
    const rows = rowsOf(html);
    expect(rows).toHaveLength(5);
    const MENTION = "Nom déclaré par l'application, non vérifié";
    for (const name of [
      "App chatgpt",
      "App claude",
      "App lechat",
      "App local",
    ]) {
      expect(rowNamed(rows, name), name).toContain(MENTION);
    }
    const cimd = rows.find((row) => !row.includes("App "));
    expect(cimd).toBeDefined();
    expect(cimd).toContain("ChatGPT, sur le web");
    expect(cimd).not.toContain(MENTION);
  });

  it("escapes a declared name written as markup (T-11-16)", async () => {
    const { cookie } = await newAccount();
    await connect(cookie, "<b>gras</b>", OTHER_CALLBACK);
    const { html } = await page("/appareils", cookie);
    expect(html).not.toContain("<b>gras</b>");
    expect(html).toContain("&lt;b&gt;gras&lt;/b&gt;");
  });
});

describe("a grant written before phase 11 (no stored kind)", () => {
  // A real user (the mirror row has a foreign key), a stubbed KV listing for the grant metadata.
  async function setup(metadata: unknown, clientId = "client") {
    const email = freshEmail("legacy");
    await signInTestUser(email);
    const userId = await userIdOf(email);
    const grantId = `Legacy${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await env.DB.prepare(
      "INSERT INTO connector_grant (grant_id, user_id, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)",
    )
      .bind(grantId, userId, Date.now())
      .run();
    const stub = {
      async listUserGrants() {
        return {
          items: [
            {
              id: grantId,
              clientId,
              userId,
              scope: ["mcp:tools"],
              metadata,
              createdAt: 0,
            },
          ],
        };
      },
    };
    return { userId, email, stub };
  }

  async function renderedRow(
    metadata: unknown,
    clientId = "client",
  ): Promise<string> {
    const { userId, email, stub } = await setup(metadata, clientId);
    const { items } = await listConnectedClaudes(env, stub, userId);
    const node = AppareilsPage({
      productName: env.PRODUCT_NAME,
      account: { id: userId, name: TEST_NAME, email, emailVerified: true },
      claudes: items,
      truncated: false,
      retired: false,
    });
    const html = String(await Promise.resolve(node.toString()));
    const rows = rowsOf(html);
    expect(rows).toHaveLength(1);
    return rows[0] ?? "";
  }

  // Phase-11 review F3: from phase 11 on a Claude grant stores « claude », so a hosted grant
  // without a kind was written before phase 11 and may have gone anywhere. It reads as Claude only
  // when its stored domain (the CIMD host) is exactly claude.ai or claude.com; otherwise a neutral
  // line that says the destination is not verified.
  for (const domain of ["claude.ai", "claude.com"]) {
    it(`a hosted grant without a kind whose stored domain is ${domain} reads as Claude`, async () => {
      const row = await renderedRow(
        { v: 1, client: "Claude", domain, surface: "hosted" },
        `https://${domain}/oauth/mcp-oauth-client-metadata`,
      );
      expect(row).toContain("Claude — claude.ai, Desktop ou mobile");
      expect(row).not.toContain("Accès antérieur");
      expect(row).not.toContain("non vérifié");
    });
  }

  it("a hosted grant without a kind and without a domain shows the neutral line, never the Claude one", async () => {
    const row = await renderedRow({
      v: 1,
      client: "Client ancien",
      surface: "hosted",
    });
    expect(row).toContain("Client ancien");
    expect(row).toContain("Accès antérieur, destination non vérifiée");
    expect(row).not.toContain("claude.ai, Desktop ou mobile");
    // A DCR client (its id is not a CIMD URL): its name is declared (phase-11 review F1).
    expect(row).toContain("Nom déclaré par l'application, non vérifié");
  });

  for (const domain of [
    "chatgpt.com",
    "claude.ai.evil.example",
    "www.claude.ai",
    "CLAUDE.AI",
    "evil.example",
  ]) {
    it(`a hosted grant without a kind whose stored domain is ${domain} shows the neutral line`, async () => {
      const row = await renderedRow(
        { v: 1, client: "Client ancien", domain, surface: "hosted" },
        `https://${domain}/client.json`,
      );
      expect(row).toContain("Accès antérieur, destination non vérifiée");
      expect(row).not.toContain("claude.ai, Desktop ou mobile");
    });
  }

  it("a local grant without a kind shows today's « Claude Code, sur un ordinateur »", async () => {
    const row = await renderedRow({
      v: 1,
      client: "Claude Code",
      surface: "local",
    });
    expect(row).toContain("Claude Code, sur un ordinateur");
    expect(row).not.toContain("votre ordinateur");
  });

  it("unreadable metadata falls back to « Application » and the neutral line (F3)", async () => {
    const row = await renderedRow({ email: "someone@relay.invalid" });
    expect(row).toContain("Application");
    expect(row).toContain("Accès antérieur, destination non vérifiée");
    expect(row).not.toContain("claude.ai, Desktop ou mobile");
  });

  it("a stored kind wins over the surface", async () => {
    const row = await renderedRow({
      v: 1,
      client: "Mistral",
      surface: "hosted",
      assistant: "lechat",
    });
    expect(row).toContain("Le Chat (Mistral)");
    expect(row).not.toContain("claude.ai");
  });

  it("the listing carries the kind: stored, claude for a legacy hosted grant of claude.ai, legacy-unverified for another, null for a local one", async () => {
    const read = async (metadata: unknown) => {
      const { userId, stub } = await setup(metadata);
      return (await listConnectedClaudes(env, stub, userId)).items[0]
        ?.assistant;
    };
    expect(
      await read({ v: 1, client: "A", surface: "hosted", assistant: "other" }),
    ).toBe("other");
    expect(
      await read({ v: 1, client: "A", surface: "hosted", assistant: "claude" }),
    ).toBe("claude");
    expect(
      await read({
        v: 1,
        client: "A",
        domain: "claude.ai",
        surface: "hosted",
      }),
    ).toBe("claude");
    expect(await read({ v: 1, client: "A", surface: "hosted" })).toBe(
      "legacy-unverified",
    );
    expect(await read({ v: 1, client: "A", surface: "local" })).toBeNull();
  });
});

describe("revoking a non-Claude access", () => {
  for (const [kind, callback] of [
    ["chatgpt", CHATGPT_CALLBACK],
    ["lechat", LECHAT_CALLBACK],
  ] as const) {
    it(`cuts the ${kind} grant at once, with the neutral flash, and leaves the Claude grant working`, async () => {
      const { cookie } = await newAccount();
      const claude = await connect(
        cookie,
        "App claude",
        redirectUriOf("claude"),
      );
      const doomed = await connect(cookie, `App ${kind}`, callback);
      expect(await pingStatus(doomed.accessToken)).toBe(200);

      const confirm = await page(
        `/appareils/${doomed.grantId}/retirer`,
        cookie,
      );
      expect(confirm.response.status).toBe(200);
      expect(confirm.text).toContain(
        `<h1>Retirer l'accès de App ${kind} ?</h1>`,
      );
      expect(confirm.text).toContain(
        "il faudra autoriser à nouveau depuis cet assistant.",
      );
      // GET changed nothing.
      expect(await pingStatus(doomed.accessToken)).toBe(200);

      const response = await post(
        `/appareils/${doomed.grantId}/retirer`,
        {},
        { cookie },
      );
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe("/appareils?retire=1");

      const done = await page("/appareils?retire=1", cookie);
      expect(done.text).toContain(
        `L'accès a été retiré. Cet assistant devra se reconnecter pour utiliser ${env.PRODUCT_NAME}.`,
      );
      expect(done.text).toContain("App claude");
      expect(done.text).not.toContain(`App ${kind}`);

      expect(await pingStatus(doomed.accessToken)).toBe(401);
      expect(await pingStatus(claude.accessToken)).toBe(200);
      expect((await mirror(doomed.grantId))?.revoked_at).not.toBeNull();
      expect((await mirror(claude.grantId))?.revoked_at).toBeNull();
    });
  }

  it("never lets another account revoke it (T-11-15)", async () => {
    const alice = await newAccount();
    const bob = await newAccount();
    const grant = await connect(alice.cookie, "App chatgpt", CHATGPT_CALLBACK);
    const attempt = await post(
      `/appareils/${grant.grantId}/retirer`,
      {},
      { cookie: bob.cookie },
    );
    expect(attempt.status).toBe(404);
    expect(await pingStatus(grant.accessToken)).toBe(200);
    expect((await mirror(grant.grantId))?.revoked_at).toBeNull();
  });
});

describe("the page copy of D172", () => {
  it("shows the empty state for an account with no grant", async () => {
    const { cookie } = await newAccount();
    const { html, text } = await page("/appareils", cookie);
    expect(text).toContain("<h1>Assistants connectés</h1>");
    expect(text).toContain("Aucun assistant n'est relié à votre compte.");
    expect(html).toMatch(
      /<a class="btn btn--primary" href="\/installer">Relier mon assistant<\/a>/,
    );
  });

  it("names the page « Assistants connectés » in the nav and nowhere says « Claudes connectés » (G9, nav item unchanged)", async () => {
    const { cookie } = await newAccount();
    const { html, text } = await page("/appareils", cookie);
    expect(html).toMatch(
      /<a href="\/appareils" aria-current="page">Assistants connectés<\/a>/,
    );
    expect(text).not.toContain("Claudes connectés");
    // Label only: phase9-interfaces pins the keys, so no item was added or removed.
    expect(NAV_ITEMS.find((item) => item.key === "appareils")?.label).toBe(
      "Assistants connectés",
    );
  });

  it("links the install guide and the guides of the other assistants from the « another » paragraph", async () => {
    const { cookie } = await newAccount();
    await connect(cookie, "App chatgpt", CHATGPT_CALLBACK);
    const { html, text } = await page("/appareils", cookie);
    expect(text).toContain(
      "Pour relier un autre assistant (Claude sur un autre appareil, Claude Code, ChatGPT ou Le Chat), suivez à nouveau l'installation.",
    );
    expect(html).toMatch(
      /<a [^>]*href="\/installer"[^>]*>Voir l(?:'|&#39;)installation<\/a>/,
    );
    expect(html).toMatch(
      /<a [^>]*href="\/assistants"[^>]*>Autres assistants<\/a>/,
    );
  });

  it("answers the missing-grant page with the neutral action", async () => {
    const { cookie } = await newAccount();
    const response = await SELF.fetch(
      `${BASE}/appareils/Unknown000000001/retirer`,
      { redirect: "manual", headers: { Cookie: cookie } },
    );
    expect(response.status).toBe(404);
    expect(decode(await response.text())).toContain(
      "Retour aux assistants connectés",
    );
  });
});
