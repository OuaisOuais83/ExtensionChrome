// AUTH-05: the user sees every Claude connected to the account on /appareils and cuts one off
// from a confirmation page. Covers the list (empty, one, many, same name twice, 50-row cap),
// Paris time, the revoke flow end to end (access 401, refresh invalid_grant, the other Claude
// untouched), the same-origin rule, cross-account refusal (IDOR) and the installer banner.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type ConnectedClaude,
  listConnectedClaudes,
} from "../src/oauth/grants.ts";
import { AppareilsPage } from "../src/pages/appareils.tsx";
import { InstallerPage } from "../src/pages/installer.tsx";
import { CSP_PAGE } from "../src/ui/page.tsx";
import {
  authorizeAndApprove,
  BASE,
  CLAUDE_CALLBACK,
  type ConsoleCapture,
  captureConsole,
  exchangeCode,
  mcpRpc,
  refreshTokens,
  registerClient,
  signInTestUser,
  TEST_EMAIL,
  TEST_NAME,
} from "./helpers/oauth-flow.ts";
import { decode, freshEmail, page, post } from "./helpers/signin.ts";

const LOOPBACK = "http://127.0.0.1:53682/callback";
const SIGN_IN = "/connexion?next=%2Fappareils";

let capture: ConsoleCapture;

beforeEach(() => {
  capture = captureConsole();
});

afterEach(() => {
  capture.restore();
});

// biome-ignore lint/suspicious/noExplicitAny: OAUTH_PROVIDER is attached to env by the provider at runtime
function oauthApi(): any {
  // biome-ignore lint/suspicious/noExplicitAny: same reason
  return (env as any).OAUTH_PROVIDER;
}

interface Connection {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  grantId: string;
}

// One more Claude on the account behind `cookie`.
async function connect(
  cookie: string,
  name: string,
  redirectUri = CLAUDE_CALLBACK,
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
  return {
    clientId: client.client_id,
    accessToken,
    refreshToken: String(tokens.json.refresh_token),
    grantId: unwrapped.grantId as string,
  };
}

async function newAccount(): Promise<{ cookie: string; email: string }> {
  const email = freshEmail("conn");
  return { cookie: await signInTestUser(email), email };
}

function pingBody() {
  return {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "ping", arguments: {} },
  };
}

async function pingStatus(token: string): Promise<number> {
  return (await mcpRpc(token, pingBody(), { protocolVersion: "2025-06-18" }))
    .status;
}

// The <li class="row card"> blocks of the list, in page order.
function rowsOf(html: string): string[] {
  return html
    .split('<li class="row card">')
    .slice(1)
    .map((chunk) => chunk.split("</li>")[0] ?? "");
}

function mirror(grantId: string) {
  return env.DB.prepare(
    "SELECT created_at, last_seen_at, revoked_at FROM connector_grant WHERE grant_id = ?1",
  )
    .bind(grantId)
    .first<{
      created_at: number;
      last_seen_at: number;
      revoked_at: number | null;
    }>();
}

describe("GET /appareils", () => {
  it("sends a signed-out visitor to the sign-in page with the allow-listed next", async () => {
    const { response } = await page("/appareils");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(SIGN_IN);
  });

  it("shows the empty state with one primary button toward the install guide", async () => {
    const { cookie, email } = await newAccount();
    const { response, html, text } = await page("/appareils", cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
    expect(text).toContain(
      `<title>Assistants connectés — ${env.PRODUCT_NAME}</title>`,
    );
    expect(text).toContain("<h1>Assistants connectés</h1>");
    expect(text).toContain(
      `Ces assistants peuvent utiliser ${env.PRODUCT_NAME} avec votre compte. Retirez l'accès de ceux que vous n'utilisez plus.`,
    );
    expect(text).toContain(`Compte : ${TEST_NAME} · ${email}`);
    expect(text).toContain("Aucun assistant n'est relié à votre compte.");
    expect(text).toContain(
      `Reliez votre assistant pour qu'il puisse utiliser ${env.PRODUCT_NAME} en votre nom.`,
    );
    const primary = html.match(
      /<a class="btn btn--primary" href="\/installer">([^<]*)<\/a>/g,
    );
    expect(primary).toHaveLength(1);
    expect(decode(primary?.[0] ?? "")).toContain("Relier mon assistant");
    expect(html).not.toContain('<li class="row card">');
    // The navigation marks the page as current and sits between Installer and Sécurité.
    expect(html).toMatch(
      /<a href="\/appareils" aria-current="page">Assistants connectés<\/a>/,
    );
    const nav = /<nav[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
    expect(nav.indexOf("Installer")).toBeLessThan(
      nav.indexOf("Assistants connectés"),
    );
    expect(nav.indexOf("Assistants connectés")).toBeLessThan(
      nav.indexOf("Sécurité"),
    );
  });

  it("shows the link line to the notifications page under the lead, with and without a connected Claude", async () => {
    const line =
      'Pour être prévenu(e) d\'un nouveau message dans Claude ou par votre navigateur, <a href="/notifications">régler les notifications</a>.';
    const empty = await newAccount();
    const withoutClaude = await page("/appareils", empty.cookie);
    expect(withoutClaude.text).toContain(`<p>${line}</p>`);
    expect(withoutClaude.text.split(line)).toHaveLength(2);
    expect(withoutClaude.text.indexOf("Retirez l'accès de ceux")).toBeLessThan(
      withoutClaude.text.indexOf(line),
    );
    expect(withoutClaude.text.indexOf(line)).toBeLessThan(
      withoutClaude.text.indexOf("Aucun assistant n'est relié à votre compte."),
    );
    // A text link: no new primary button, no nav item.
    expect(withoutClaude.html.match(/btn--primary/g)).toHaveLength(1);
    expect(withoutClaude.html).not.toMatch(
      /<nav[\s\S]*\/notifications[\s\S]*<\/nav>/,
    );

    const connected = await newAccount();
    await connect(connected.cookie, "Claude (test)");
    const withClaude = await page("/appareils", connected.cookie);
    expect(withClaude.text).toContain(`<p>${line}</p>`);
    expect(withClaude.text.split(line)).toHaveLength(2);
    expect(withClaude.text.indexOf(line)).toBeLessThan(
      withClaude.text.indexOf('<ul class="rows">'),
    );
    expect(withClaude.html).not.toMatch(
      /<nav[\s\S]*\/notifications[\s\S]*<\/nav>/,
    );
  });

  it("keeps the connected-assistants link out of the signed-out navigation", async () => {
    const { html } = await page("/installer");
    expect(html).not.toContain("Assistants connectés");
    expect(html).not.toContain("Claudes connectés");
  });

  it("keeps the install guide one click away under a non-empty list, once « Installer » has left the nav (UI-SPEC P29, D47)", async () => {
    const line =
      "Pour relier un autre assistant (Claude sur un autre appareil, Claude Code, ChatGPT ou Le Chat), suivez à nouveau l'installation.";
    const { cookie } = await newAccount();
    const empty = await page("/appareils", cookie);
    expect(empty.text).not.toContain("suivez à nouveau l'installation");
    expect(empty.html).not.toContain("Voir l'installation");

    await connect(cookie, "Claude (test)");
    const shown = await page("/appareils", cookie);
    expect(shown.text).toContain(line);
    // The nav context is read for a browser (Accept: text/html), like every real visit.
    const browser = await SELF.fetch(`${BASE}/appareils`, {
      headers: { Accept: "text/html", Cookie: cookie },
    });
    const nav =
      /<nav class="nav"[\s\S]*?<\/nav>/.exec(await browser.text())?.[0] ?? "";
    expect(nav).toContain("Assistants connectés");
    expect(nav).not.toContain("Claudes connectés");
    expect(nav).not.toContain("Installer");
    expect(shown.html).toMatch(
      /<a [^>]*href="\/installer"[^>]*>Voir l(?:'|&#39;)installation<\/a>/,
    );
    expect(shown.text.split("Voir l'installation")).toHaveLength(2);
    // D172: a second link toward the guides of the other assistants (route added by plan 11-05).
    expect(shown.html).toMatch(
      /<a [^>]*href="\/assistants"[^>]*>Autres assistants<\/a>/,
    );
    expect(shown.text.split("Autres assistants")).toHaveLength(2);
    // Under the list, and « Installer » is gone from the nav.
    expect(shown.text.indexOf(line)).toBeGreaterThan(
      shown.text.indexOf("Retirer l'accès"),
    );
  });

  it("lists two connections of the account, most recent activity first, each with its facts and action", async () => {
    const { cookie } = await newAccount();
    const hosted = await connect(cookie, "Claude (test)");
    const local = await connect(cookie, "Claude Code (test)", LOOPBACK);

    // Neither has refreshed: both « Aucune activité », newest connection first.
    let view = await page("/appareils", cookie);
    let rows = rowsOf(view.html);
    expect(rows).toHaveLength(2);
    expect(decode(rows[0] ?? "")).toContain("Claude Code (test)");
    expect(decode(rows[1] ?? "")).toContain("Claude (test)");
    for (const row of rows) {
      expect(decode(row)).toContain("Aucune activité depuis la connexion");
      expect(decode(row)).toMatch(
        /Connecté le <time datetime="[^"]+">\d{1,2}(?:er)? \S+ \d{4}<\/time>/,
      );
    }
    // The grant of a loopback client stores the kind « local » (11-02): the D172 line of that kind.
    expect(decode(rows[0] ?? "")).toContain(
      "Claude Code ou une autre application de votre ordinateur",
    );
    expect(decode(rows[1] ?? "")).toContain(
      "Claude — claude.ai, Desktop ou mobile",
    );

    // The older (hosted) Claude refreshes: it now comes first and shows its last activity.
    const renewed = await refreshTokens({
      clientId: hosted.clientId,
      refreshToken: hosted.refreshToken,
    });
    expect(renewed.status).toBe(200);
    view = await page("/appareils", cookie);
    rows = rowsOf(view.html);
    expect(decode(rows[0] ?? "")).toContain(
      "Claude — claude.ai, Desktop ou mobile",
    );
    expect(decode(rows[0] ?? "")).toMatch(
      /Dernière activité : <time datetime="[^"]+">\d{1,2}(?:er)? \S+ \d{4} à \d{2}:\d{2}<\/time>/,
    );
    expect(decode(rows[1] ?? "")).toContain(
      "Aucune activité depuis la connexion",
    );

    expect(view.text).toContain("Heures de Paris.");
    expect(view.text).not.toContain("Les 50 accès les plus récents");
    // Every action is an outline danger link to its own confirmation page, named for its row.
    expect(rows[0]).toContain(`href="/appareils/${hosted.grantId}/retirer"`);
    expect(rows[1]).toContain(`href="/appareils/${local.grantId}/retirer"`);
    expect(rows[0]).toContain('class="btn btn--danger-outline"');
    expect(decode(rows[0] ?? "")).toContain(
      `Retirer l'accès<span class="sr-only"> de Claude (test)</span>`,
    );
    expect(view.html).not.toContain('btn--danger"');
  });

  it("tells two rows with the same application name apart by their dates", async () => {
    const { cookie } = await newAccount();
    const first = await connect(cookie, "Claude (test)");
    const second = await connect(cookie, "Claude (test)");
    await env.DB.prepare(
      "UPDATE connector_grant SET created_at = ?2, last_seen_at = ?2 WHERE grant_id = ?1",
    )
      .bind(first.grantId, Date.UTC(2026, 10, 28, 9, 0))
      .run();
    const { html } = await page("/appareils", cookie);
    const rows = rowsOf(html).map(decode);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.includes("Claude (test)"))).toBe(true);
    expect(rows[1]).toContain("28 novembre 2026");
    expect(rows[0]).not.toContain("28 novembre 2026");
    expect(rows[0]).toContain(`/appareils/${second.grantId}/retirer`);
  });

  it("shows times in Paris, winter and summer", async () => {
    const { cookie } = await newAccount();
    const winter = await connect(cookie, "Claude hiver");
    const summer = await connect(cookie, "Claude été");
    await env.DB.prepare(
      "UPDATE connector_grant SET created_at = ?2, last_seen_at = ?3 WHERE grant_id = ?1",
    )
      .bind(
        winter.grantId,
        Date.UTC(2026, 10, 28, 8, 0),
        Date.UTC(2026, 10, 30, 13, 5),
      )
      .run();
    await env.DB.prepare(
      "UPDATE connector_grant SET created_at = ?2, last_seen_at = ?3 WHERE grant_id = ?1",
    )
      .bind(
        summer.grantId,
        Date.UTC(2026, 6, 1, 8, 0),
        Date.UTC(2026, 6, 14, 12, 5),
      )
      .run();
    const { html } = await page("/appareils", cookie);
    const rows = rowsOf(html);
    const winterRow = decode(
      rows.find((row) => row.includes("Claude hiver")) ?? "",
    );
    const summerRow = decode(
      rows.find((row) => row.includes("Claude été")) ?? "",
    );
    expect(winterRow).toContain(
      'Connecté le <time datetime="2026-11-28T08:00:00.000Z">28 novembre 2026</time>',
    );
    expect(winterRow).toContain("30 novembre 2026 à 14:05");
    expect(summerRow).toContain("14 juillet 2026 à 14:05");
    // Review fix 5: the first of the month is « 1er », through the one shared formatter.
    expect(summerRow).toContain(
      'Connecté le <time datetime="2026-07-01T08:00:00.000Z">1er juillet 2026</time>',
    );
  });

  it("hides a grant revoked in D1 even though KV still lists it", async () => {
    const { cookie } = await newAccount();
    const kept = await connect(cookie, "Claude gardé");
    const lagging = await connect(cookie, "Claude retardataire");
    await env.DB.prepare(
      "UPDATE connector_grant SET revoked_at = ?2 WHERE grant_id = ?1",
    )
      .bind(lagging.grantId, Date.now())
      .run();
    const { text } = await page("/appareils", cookie);
    expect(text).toContain("Claude gardé");
    expect(text).not.toContain("Claude retardataire");
    expect(kept.grantId).not.toBe(lagging.grantId);
  });

  it("shows one account's grants to that account only", async () => {
    const alice = await newAccount();
    const bob = await newAccount();
    await connect(alice.cookie, "Claude d'Alice");
    const seen = await page("/appareils", bob.cookie);
    expect(seen.text).not.toContain("Claude d'Alice");
    expect(seen.text).toContain("Aucun assistant n'est relié à votre compte.");
  });
});

describe("the 50-row cap", () => {
  const account = {
    id: "Abcdefgh12345678",
    name: TEST_NAME,
    email: TEST_EMAIL,
    emailVerified: true,
  };

  function claudes(count: number): ConnectedClaude[] {
    return Array.from({ length: count }, (_unused, index) => ({
      grantId: `Grant${String(index).padStart(11, "0")}`,
      client: `Application ${index}`,
      surface: "hosted" as const,
      declaredName: true,
      assistant: "claude" as const,
      createdAt: Date.UTC(2026, 10, 1) + index * 1000,
      lastSeenAt: null,
    }));
  }

  it("renders only 50 rows and says so", async () => {
    const node = AppareilsPage({
      productName: env.PRODUCT_NAME,
      account,
      claudes: claudes(50),
      truncated: true,
      retired: false,
    });
    const html = await Promise.resolve(node.toString());
    expect(rowsOf(html)).toHaveLength(50);
    expect(decode(html)).toContain(
      "Les 50 accès les plus récents sont affichés.",
    );
  });

  it("cuts a long list to the 50 most recent, whatever the pagination of KV", async () => {
    const { cookie, email } = await newAccount();
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(email)
      .first<{ id: string }>();
    const userId = row?.id ?? "";
    const total = 60;
    const base = Date.UTC(2026, 10, 1);
    const items = Array.from({ length: total }, (_unused, index) => ({
      id: `Grant${String(index).padStart(11, "0")}`,
      clientId: "client",
      userId,
      scope: ["mcp:tools"],
      metadata: { v: 1, client: `Application ${index}`, surface: "hosted" },
      createdAt: 0,
    }));
    await env.DB.batch(
      items.map((item, index) =>
        env.DB.prepare(
          "INSERT INTO connector_grant (grant_id, user_id, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)",
        ).bind(item.id, userId, base + index * 1000),
      ),
    );
    // Two KV pages, the first one with a cursor.
    const stub = {
      async listUserGrants(_user: string, options?: { cursor?: string }) {
        return options?.cursor === undefined
          ? { items: items.slice(0, 40), cursor: "next" }
          : { items: items.slice(40) };
      },
    };
    const result = await listConnectedClaudes(env, stub, userId);
    expect(result.items).toHaveLength(50);
    expect(result.truncated).toBe(true);
    expect(result.items[0]?.client).toBe("Application 59");
    expect(result.items[49]?.client).toBe("Application 10");
    expect(cookie).not.toBe("");
  });

  it("falls back to « Application » when the grant label is unreadable", async () => {
    const { email } = await newAccount();
    const row = await env.DB.prepare(
      'SELECT "id" FROM "user" WHERE "email" = ?1',
    )
      .bind(email)
      .first<{ id: string }>();
    const userId = row?.id ?? "";
    await env.DB.prepare(
      "INSERT INTO connector_grant (grant_id, user_id, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)",
    )
      .bind("Badlabel00000001", userId, Date.now())
      .run();
    const stub = {
      async listUserGrants() {
        return {
          items: [
            {
              id: "Badlabel00000001",
              clientId: "client",
              userId,
              scope: [],
              metadata: { email: TEST_EMAIL },
              createdAt: 0,
            },
          ],
        };
      },
    };
    const result = await listConnectedClaudes(env, stub, userId);
    expect(result.items.map((item) => item.client)).toEqual(["Application"]);
  });
});

describe("GET /appareils/:grantId/retirer", () => {
  it("shows the confirmation, Garder first and the only solid danger button after it, without changing anything", async () => {
    const { cookie } = await newAccount();
    const claude = await connect(cookie, "Claude (test)");
    const { response, html, text } = await page(
      `/appareils/${claude.grantId}/retirer`,
      cookie,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(text).toContain("<h1>Retirer l'accès de Claude (test) ?</h1>");
    expect(text).toContain(
      `Après cela, cette application ne pourra plus utiliser ${env.PRODUCT_NAME} avec votre compte. L'accès est coupé en quelques instants. Pour la reconnecter, il faudra autoriser à nouveau depuis cet assistant.`,
    );
    expect(text).toContain("Application");
    expect(text).toContain("Connecté le");
    expect(text).toContain("Dernière activité");
    expect(text).toContain("Aucune activité depuis la connexion");
    const keep = decode(html).indexOf("Garder l'accès");
    const remove = decode(html).indexOf('class="btn btn--danger"');
    expect(keep).toBeGreaterThan(-1);
    expect(remove).toBeGreaterThan(keep);
    expect(html.match(/class="btn btn--danger"/g)).toHaveLength(1);
    expect(html).toContain('href="/appareils"');
    expect(html).toMatch(
      new RegExp(
        `<form method="post" action="/appareils/${claude.grantId}/retirer">`,
      ),
    );
    // The focus shell has no navigation.
    expect(html).not.toContain('aria-label="Navigation principale"');
    // GET is read-only.
    expect(await pingStatus(claude.accessToken)).toBe(200);
    expect((await mirror(claude.grantId))?.revoked_at).toBeNull();
  });

  it("answers 404 for an unknown, malformed or foreign grant id, and redirects a visitor without session", async () => {
    const alice = await newAccount();
    const bob = await newAccount();
    const claude = await connect(alice.cookie, "Claude d'Alice");
    for (const id of ["Unknown000000001", "short", "x".repeat(40)]) {
      const result = await page(`/appareils/${id}/retirer`, alice.cookie);
      expect(result.response.status).toBe(404);
      expect(result.text).toContain("Cet accès n'existe plus");
    }
    const foreign = await page(
      `/appareils/${claude.grantId}/retirer`,
      bob.cookie,
    );
    expect(foreign.response.status).toBe(404);
    expect(foreign.text).not.toContain("Claude d'Alice");
    const anonymous = await page(`/appareils/${claude.grantId}/retirer`);
    expect(anonymous.response.status).toBe(302);
    expect(anonymous.response.headers.get("location")).toBe(SIGN_IN);
  });
});

describe("POST /appareils/:grantId/retirer", () => {
  it("refuses a foreign origin and leaves the grant intact", async () => {
    const { cookie } = await newAccount();
    const claude = await connect(cookie, "Claude (test)");
    const path = `/appareils/${claude.grantId}/retirer`;
    const foreign = await post(
      path,
      {},
      { cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    const crossSite = await post(
      path,
      {},
      { cookie, headers: { "Sec-Fetch-Site": "cross-site" } },
    );
    expect(crossSite.status).toBe(403);
    const noOrigin = await post(path, {}, { cookie, withOrigin: false });
    expect(noOrigin.status).toBe(403);
    expect(await pingStatus(claude.accessToken)).toBe(200);
    expect((await mirror(claude.grantId))?.revoked_at).toBeNull();
  });

  it("sends a same-origin visitor without session to the sign-in page, grant intact", async () => {
    const { cookie } = await newAccount();
    const claude = await connect(cookie, "Claude (test)");
    const response = await post(`/appareils/${claude.grantId}/retirer`, {});
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(SIGN_IN);
    expect(await pingStatus(claude.accessToken)).toBe(200);
  });

  it("cuts one Claude off at once and leaves the other working", async () => {
    const { cookie } = await newAccount();
    const doomed = await connect(cookie, "Claude à retirer");
    const other = await connect(cookie, "Claude gardé", LOOPBACK);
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
    expect(done.html).toContain('class="alert alert--success"');
    expect(done.text).toContain("Claude gardé");
    expect(done.text).not.toContain("Claude à retirer");

    expect(await pingStatus(doomed.accessToken)).toBe(401);
    const refreshed = await refreshTokens({
      clientId: doomed.clientId,
      refreshToken: doomed.refreshToken,
    });
    expect(refreshed.status).toBe(400);
    expect(refreshed.json.error).toBe("invalid_grant");
    expect(await pingStatus(other.accessToken)).toBe(200);
    expect((await mirror(doomed.grantId))?.revoked_at).not.toBeNull();
    expect((await mirror(other.grantId))?.revoked_at).toBeNull();

    const logs = capture.text();
    expect(logs).toContain('"event":"grant_revoked"');
    expect(logs).toContain('"route":"/appareils/:grantId/retirer"');
    for (const secret of [
      doomed.grantId,
      doomed.accessToken,
      doomed.refreshToken,
      TEST_EMAIL,
    ]) {
      expect(logs).not.toContain(secret);
    }
  });

  it("lands a second revoke of the same grant on the « n'existe plus » page", async () => {
    const { cookie } = await newAccount();
    const claude = await connect(cookie, "Claude (test)");
    const path = `/appareils/${claude.grantId}/retirer`;
    expect((await post(path, {}, { cookie })).status).toBe(302);
    const again = await post(path, {}, { cookie });
    expect(again.status).toBe(404);
    const text = decode(await again.text());
    expect(text).toContain("Cet accès n'existe plus");
    expect(text).toContain(
      "Il a déjà été retiré, ou il n'a jamais été relié à votre compte.",
    );
    expect(text).toContain("Retour aux assistants connectés");
  });

  it("never revokes another account's grant", async () => {
    const alice = await newAccount();
    const bob = await newAccount();
    const claude = await connect(alice.cookie, "Claude d'Alice");
    const attempt = await post(
      `/appareils/${claude.grantId}/retirer`,
      {},
      { cookie: bob.cookie },
    );
    expect(attempt.status).toBe(404);
    // A user id smuggled in the form changes nothing: it is never read.
    const smuggled = await post(
      `/appareils/${claude.grantId}/retirer`,
      { userId: "anything", user_id: "anything" },
      { cookie: bob.cookie },
    );
    expect(smuggled.status).toBe(404);
    expect(await pingStatus(claude.accessToken)).toBe(200);
    expect((await mirror(claude.grantId))?.revoked_at).toBeNull();
  });

  it("answers 404 for a malformed grant id", async () => {
    const { cookie } = await newAccount();
    for (const id of ["short", "x".repeat(40), "Unknown000000001"]) {
      const response = await post(`/appareils/${id}/retirer`, {}, { cookie });
      expect(response.status).toBe(404);
    }
  });
});

describe("the connected banner of /installer", () => {
  it("shows « Un Claude est déjà relié » with the link, and every step, once a Claude is connected", async () => {
    const { cookie } = await newAccount();
    await connect(cookie, "Claude (test)");
    const { html, text } = await page("/installer", cookie);
    expect(text).toContain("Un Claude est déjà relié à votre compte.");
    expect(html).toMatch(
      /<a [^>]*href="\/appareils"[^>]*>Voir les assistants connectés<\/a>/,
    );
    expect(html).toContain('class="alert alert--success"');
    // The six steps all stay; the section of phase 04.1 after them has two h3 headings of its own.
    const steps = /<ol class="steps">[\s\S]*?<\/ol>/.exec(html)?.[0] ?? "";
    expect(steps.match(/<h3>/g)).toHaveLength(6);
  });

  it("shows no banner without a connected Claude, or once it is revoked", async () => {
    const { cookie } = await newAccount();
    expect((await page("/installer", cookie)).text).not.toContain("déjà relié");
    const claude = await connect(cookie, "Claude (test)");
    expect((await page("/installer", cookie)).text).toContain("déjà relié");
    await post(`/appareils/${claude.grantId}/retirer`, {}, { cookie });
    expect((await page("/installer", cookie)).text).not.toContain("déjà relié");
    expect((await page("/installer")).text).not.toContain("déjà relié");
  });

  it("renders the banner from the page props", async () => {
    const node = InstallerPage({
      env,
      account: {
        id: "Abcdefgh12345678",
        name: TEST_NAME,
        email: TEST_EMAIL,
        emailVerified: true,
      },
      connected: true,
    });
    const text = decode(await Promise.resolve(node.toString()));
    expect(text).toContain("Un Claude est déjà relié à votre compte.");
    expect(text).toContain("Voir les assistants connectés");
  });
});

describe("the web session is not what keeps a Claude connected", () => {
  it("keeps the connector working after the web session is gone", async () => {
    const { cookie } = await newAccount();
    const claude = await connect(cookie, "Claude (test)");
    await env.DB.prepare("DELETE FROM session").run();
    expect(await pingStatus(claude.accessToken)).toBe(200);
    const anonymous = await page("/appareils", cookie);
    expect(anonymous.response.status).toBe(302);
  });
});
