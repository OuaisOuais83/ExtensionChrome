// The « Installer » item of the signed-in nav (plan 05-08, UI-SPEC D47, decision P9): it leaves the
// nav once the account has a connected Claude, so the nav does not grow with phase 5. It stays for
// a signed-out visitor, for a signed-in account with none (or only revoked ones) and whenever the
// count cannot be read (fail visible). The install guide stays one click away from /appareils.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.ts";
import { BASE, captureConsole, signInTestUser } from "./helpers/oauth-flow.ts";
import { accountWithClaude, insertContactPair } from "./helpers/phase3.ts";
import { decode, freshEmail, post } from "./helpers/signin.ts";

const BROWSER = { Accept: "text/html,application/xhtml+xml" };
const DETAILS_CANARY = "D1_ERROR: simulated connector_grant failure";

async function browse(path: string, cookie?: string) {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { ...BROWSER, ...(cookie ? { Cookie: cookie } : {}) },
  });
  return { response, html: await response.text() };
}

function navOf(html: string): string[] {
  const nav = /<nav class="nav"[^>]*>(.*?)<\/nav>/s.exec(html)?.[1] ?? "";
  return [...nav.matchAll(/<li>(.*?)<\/li>/gs)].map((match) =>
    decode((match[1] ?? "").replace(/<[^>]*>/g, "")).trim(),
  );
}

async function plainAccount(prefix: string) {
  const email = freshEmail(prefix);
  return { email, cookie: await signInTestUser(email) };
}

async function grantIdOf(email: string): Promise<string> {
  const row = await env.DB.prepare(
    `SELECT g.grant_id AS grant_id FROM connector_grant g
       JOIN "user" u ON u.id = g.user_id WHERE u.email = ?1`,
  )
    .bind(email)
    .first<{ grant_id: string }>();
  if (!row) {
    throw new Error("no grant for the account");
  }
  return row.grant_id;
}

// A signed-in page served by the app with a database whose connector_grant statements throw.
async function withBrokenGrantCount(
  path: string,
  cookie: string,
): Promise<{ response: Response; html: string }> {
  const db = new Proxy(env.DB, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property === "prepare") {
        return (sql: string) => {
          if (sql.includes("connector_grant")) {
            throw new Error(DETAILS_CANARY);
          }
          return target.prepare(sql);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  // biome-ignore lint/suspicious/noExplicitAny: OAUTH_PROVIDER is attached to env by the provider at runtime
  const provider = (env as any).OAUTH_PROVIDER;
  const broken = { ...env, DB: db, OAUTH_PROVIDER: provider } as unknown as Env;
  const response = await app.fetch(
    new Request(`${BASE}${path}`, {
      headers: { ...BROWSER, Cookie: cookie },
    }),
    broken,
    {
      waitUntil() {},
      passThroughOnException() {},
    } as unknown as ExecutionContext,
  );
  return { response, html: await response.text() };
}

describe("the « Installer » item of the nav", () => {
  let capture: ReturnType<typeof captureConsole>;

  beforeEach(() => {
    capture = captureConsole();
  });

  afterEach(() => {
    capture.restore();
  });

  it("is in the nav between « Contacts » and « Assistants connectés » for an account with no Claude", async () => {
    const { cookie } = await plainAccount("nav-none");
    for (const path of ["/messages", "/contacts", "/envois", "/appareils"]) {
      const { response, html } = await browse(path, cookie);
      expect(response.status, path).toBe(200);
      expect(navOf(html), path).toEqual([
        "Messages",
        "Messages envoyés",
        "Contacts",
        "Installer",
        "Assistants connectés",
        "Sécurité",
        "Se déconnecter",
      ]);
    }
  });

  it("leaves the nav of every page of a connected account, and nothing else changes", async () => {
    const account = await accountWithClaude("nav-conn", "Claude Connecté");
    for (const path of ["/contacts", "/messages", "/envois", "/appareils"]) {
      const { response, html } = await browse(path, account.cookie);
      expect(response.status, path).toBe(200);
      expect(navOf(html), path).toEqual([
        "Messages",
        "Messages envoyés",
        "Contacts",
        "Assistants connectés",
        "Sécurité",
        "Se déconnecter",
      ]);
      const nav = /<nav class="nav"[^>]*>.*?<\/nav>/s.exec(html)?.[0] ?? "";
      expect(nav, path).not.toContain('href="/installer"');
    }
  });

  it("keeps the whole signed-in order, with a held send, for a connected account", async () => {
    const owner = await accountWithClaude("nav-held", "Nav Held");
    const other = await accountWithClaude("nav-held-o", "Nav Held Other");
    await insertContactPair(owner.id, other.id);
    const id = "d".repeat(32);
    await env.DB.prepare(
      `INSERT INTO pending_send (id, user_id, recipient_id, recipient_contact_id,
              content_sha256, size_chars, created_at, expires_at, status)
       VALUES (?1, ?2, ?3, 'ct_x', ?4, 10, ?5, ?6, 'pending')`,
    )
      .bind(
        id,
        owner.id,
        other.id,
        "a".repeat(64),
        Date.now() - 1000,
        Date.now() + 20 * 60_000,
      )
      .run();
    const { html } = await browse("/messages", owner.cookie);
    expect(navOf(html)).toEqual([
      "Messages",
      "Messages envoyés",
      "Envois en attente (1)",
      "Contacts",
      "Assistants connectés",
      "Sécurité",
      "Se déconnecter",
    ]);
    await env.DB.prepare("DELETE FROM pending_send WHERE id = ?1")
      .bind(id)
      .run();
  });

  it("stays in the nav of a signed-out visitor, on every public page", async () => {
    for (const path of ["/installer", "/securite"]) {
      const { html } = await browse(path);
      expect(navOf(html), path).toEqual([
        "Installer",
        "Sécurité",
        "Se connecter",
      ]);
    }
  });

  it("comes back once the only Claude is revoked", async () => {
    const account = await accountWithClaude("nav-revoke", "Nav Revoke");
    expect(
      navOf((await browse("/messages", account.cookie)).html),
    ).not.toContain("Installer");
    const grantId = await grantIdOf(account.email);
    const revoked = await post(
      `/appareils/${grantId}/retirer`,
      {},
      { cookie: account.cookie },
    );
    expect(revoked.status).toBe(302);
    for (const path of ["/messages", "/contacts", "/appareils"]) {
      expect(navOf((await browse(path, account.cookie)).html), path).toEqual([
        "Messages",
        "Messages envoyés",
        "Contacts",
        "Installer",
        "Assistants connectés",
        "Sécurité",
        "Se déconnecter",
      ]);
    }
  });

  it("counts the account's own Claudes only: another account's connection does not hide it", async () => {
    await accountWithClaude("nav-other", "Nav Other");
    const { cookie } = await plainAccount("nav-lonely");
    expect(navOf((await browse("/messages", cookie)).html)).toContain(
      "Installer",
    );
  });

  describe("when the count cannot be read", () => {
    it("shows « Installer », answers 200 and logs no error text", async () => {
      const account = await accountWithClaude("nav-fail", "Nav Fail");
      expect(
        navOf((await browse("/messages", account.cookie)).html),
      ).not.toContain("Installer");
      const { response, html } = await withBrokenGrantCount(
        "/messages",
        account.cookie,
      );
      expect(response.status).toBe(200);
      expect(navOf(html)).toEqual([
        "Messages",
        "Messages envoyés",
        "Contacts",
        "Installer",
        "Assistants connectés",
        "Sécurité",
        "Se déconnecter",
      ]);
      expect(capture.text()).not.toContain(DETAILS_CANARY);
    });
  });
});
