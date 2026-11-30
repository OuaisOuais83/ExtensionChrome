// Google sign-in end to end inside workerd, offline: Better Auth only decodes the id_token that
// Google's token endpoint returns, so a fetch spy that answers that one URL stands in for Google
// (plan 02-06, research Code Example 3). Also the public allow-list of /api/auth/*.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.ts";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import {
  cookieJar,
  decode,
  freshEmail,
  freshIp,
  page,
  signIn,
} from "./helpers/signin.ts";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const CALLBACK = `${BASE}/api/auth/callback/google`;
const GENERIC =
  "La connexion avec Google n'a pas abouti. Réessayez, ou recevez un code par e-mail.";
const UNVERIFIED =
  "Google n'a pas confirmé cette adresse e-mail. Recevez plutôt un code par e-mail.";

function b64(value: unknown): string {
  return btoa(JSON.stringify(value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

interface GoogleProfile {
  sub: string;
  email: string;
  email_verified: boolean;
  name: string;
  picture: string;
}

// Answers ONLY Google's token URL, with an unsigned id_token; everything else is delegated.
function spyOnGoogle(profile: GoogleProfile) {
  const original = globalThis.fetch;
  const idToken = `${b64({ alg: "none" })}.${b64(profile)}.sig`;
  const tokenRequests: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === TOKEN_URL) {
      const body =
        input instanceof Request ? await input.clone().text() : init?.body;
      tokenRequests.push(String(body));
      return new Response(
        JSON.stringify({
          access_token: "at-CANARY7F3A91",
          refresh_token: "rt-CANARY7F3A91",
          id_token: idToken,
          expires_in: 3600,
          token_type: "Bearer",
        }),
        { headers: { "content-type": "application/json" } },
      );
    }
    return original(input, init);
  });
  return { idToken, tokenRequests };
}

afterEach(() => {
  vi.restoreAllMocks();
});

async function start(next?: string, ip = freshIp()) {
  const query = next === undefined ? "" : `?next=${encodeURIComponent(next)}`;
  const response = await SELF.fetch(`${BASE}/connexion/google${query}`, {
    redirect: "manual",
    headers: { "CF-Connecting-IP": ip },
  });
  return { response, ip, cookie: cookieJar(response) };
}

async function callback(
  state: string,
  cookie: string,
  ip = freshIp(),
  code = "auth-code",
) {
  return SELF.fetch(
    `${CALLBACK}?code=${code}&state=${encodeURIComponent(state)}`,
    {
      redirect: "manual",
      headers: {
        "CF-Connecting-IP": ip,
        ...(cookie ? { Cookie: cookie } : {}),
      },
    },
  );
}

function stateOf(response: Response): string {
  const location = response.headers.get("location") ?? "";
  return new URL(location).searchParams.get("state") ?? "";
}

// Runs the whole round trip for a Google identity and returns the callback answer.
async function signInWithGoogle(profile: GoogleProfile, next?: string) {
  const google = spyOnGoogle(profile);
  const started = await start(next);
  const answer = await callback(
    stateOf(started.response),
    started.cookie,
    started.ip,
  );
  return { ...google, started, answer };
}

function profile(overrides: Partial<GoogleProfile> = {}): GoogleProfile {
  return {
    sub: `g-${Math.random().toString(36).slice(2)}`,
    email: "Erin@Example.com",
    email_verified: true,
    name: "Erin Test",
    picture: "https://x/y.png",
    ...overrides,
  };
}

async function rowsFor(email: string) {
  const users = await env.DB.prepare(
    'select id, name, email, "emailVerified", image from "user" where email = ?',
  )
    .bind(email)
    .all<{ id: string; name: string; image: string | null }>();
  return users.results;
}

describe("GET /connexion with Google configured", () => {
  it("offers the divider and a text-only secondary link below the e-mail form", async () => {
    const { html, text } = await page("/connexion");
    expect(text).toContain("Continuer avec Google");
    expect(html).toContain('class="divider"');
    expect(html).toContain("<span>ou</span>");
    const link =
      /<a[^>]*class="btn btn--secondary"[^>]*href="\/connexion\/google[^"]*"[^>]*>[^<]*<\/a>/.exec(
        html,
      )?.[0] ?? "";
    expect(link).toContain('href="/connexion/google?next=%2Finstaller"');
    expect(link).not.toContain("<img");
    expect(html).not.toContain("<img");
    // After the e-mail form, not before.
    expect(html.indexOf("</form>")).toBeLessThan(
      html.indexOf("Continuer avec Google"),
    );
    expect(html.match(/btn--primary/g)?.length).toBe(1);
  });

  it("keeps the allow-listed next in the link", async () => {
    const next = "/authorize?client_id=x&state=y";
    const { html } = await page(`/connexion?next=${encodeURIComponent(next)}`);
    expect(decode(html)).toContain(
      `href="/connexion/google?next=${encodeURIComponent(next)}"`,
    );
  });

  it("has neither the divider nor the link when Google is not configured", async () => {
    for (const unset of [
      { GOOGLE_CLIENT_ID: "" },
      { GOOGLE_CLIENT_SECRET: "" },
    ]) {
      const response = await app.request(
        `${BASE}/connexion?erreur=google`,
        { headers: { Accept: "text/html" } },
        { ...env, ...unset },
      );
      const html = await response.text();
      expect(response.status).toBe(200);
      expect(html).not.toContain("Continuer avec Google");
      expect(html).not.toContain('class="divider"');
      expect(html).not.toContain("/connexion/google");
      // Without credentials the stale error parameter shows nothing either.
      expect(decode(html)).not.toContain(GENERIC);
    }
  });
});

describe("GET /connexion/google", () => {
  it("redirects to Google with the callback URL, a state and the state cookie", async () => {
    const { response, cookie } = await start("/authorize?client_id=x&state=y");
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "");
    expect(`${location.origin}${location.pathname}`).toBe(GOOGLE_AUTH);
    expect(location.searchParams.get("redirect_uri")).toBe(CALLBACK);
    expect(location.searchParams.get("state")).toBeTruthy();
    expect(location.searchParams.get("scope")?.split(/[ +]/).sort()).toEqual([
      "email",
      "openid",
      "profile",
    ]);
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("client_id")).toBe(env.GOOGLE_CLIENT_ID);
    expect(response.headers.getSetCookie().length).toBeGreaterThan(0);
    expect(cookie).toContain("state");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers the French error page route when Google is not configured", async () => {
    const response = await app.request(
      `${BASE}/connexion/google`,
      { headers: { "CF-Connecting-IP": freshIp() } },
      { ...env, GOOGLE_CLIENT_ID: "" },
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/connexion?erreur=google&next=%2Finstaller",
    );
  });
});

describe("the Google callback", () => {
  it("signs a verified Google user in, stores no token and no avatar, and lands on the welcome step then next", async () => {
    const next = "/authorize?client_id=x&state=y";
    const { answer, tokenRequests } = await signInWithGoogle(
      profile({ sub: "g-123" }),
      next,
    );
    expect(answer.status).toBe(302);
    const location = answer.headers.get("location") ?? "";
    expect(new URL(location, BASE).pathname).toBe("/bienvenue");
    expect(new URL(location, BASE).searchParams.get("next")).toBe(next);
    const cookie = cookieJar(answer);
    expect(cookie).toContain("session_token");

    // The token request carried our redirect URI.
    expect(tokenRequests.join("\n")).toContain(encodeURIComponent(CALLBACK));

    // The name came from Google: the welcome step passes the user straight on.
    const welcome = await SELF.fetch(
      `${BASE}/bienvenue?next=${encodeURIComponent(next)}`,
      {
        redirect: "manual",
        headers: { Cookie: cookie },
      },
    );
    expect(welcome.status).toBe(302);
    expect(welcome.headers.get("location")).toBe(next);

    const users = await rowsFor("erin@example.com");
    expect(users).toHaveLength(1);
    expect(users[0]?.name).toBe("Erin Test");
    // 02-01 noted mapProfileToUser returns { image: undefined }: it must still end up NULL.
    expect(users[0]?.image).toBeNull();
    const accounts = await env.DB.prepare(
      'select "providerId", "accountId", "accessToken", "refreshToken", "idToken" from "account" where "userId" = ?',
    )
      .bind(users[0]?.id)
      .all<{
        providerId: string;
        accountId: string;
        accessToken: string | null;
        refreshToken: string | null;
        idToken: string | null;
      }>();
    expect(accounts.results).toHaveLength(1);
    expect(accounts.results[0]).toEqual({
      providerId: "google",
      accountId: "g-123",
      accessToken: null,
      refreshToken: null,
      idToken: null,
    });
  });

  it("rebuilds an external next from the allow-list: the landing is /installer", async () => {
    const { answer } = await signInWithGoogle(
      profile({ email: "Ext@Example.com" }),
      "https://evil.example",
    );
    expect(answer.status).toBe(302);
    const location = answer.headers.get("location") ?? "";
    expect(location).not.toContain("evil");
    expect(new URL(location, BASE).searchParams.get("next")).toBe("/installer");
  });

  it("reaches the same account as a first sign-in by e-mail code", async () => {
    const email = freshEmail("g-link");
    await signIn(email);
    expect(await rowsFor(email)).toHaveLength(1);
    const { answer } = await signInWithGoogle(
      profile({ email: email.toUpperCase(), name: "Autre Nom" }),
    );
    expect(answer.status).toBe(302);
    expect(cookieJar(answer)).toContain("session_token");
    expect(await rowsFor(email)).toHaveLength(1);
  });

  it("creates nothing for an address Google did not verify and explains it in French", async () => {
    const { answer } = await signInWithGoogle(
      profile({ email: "unverified@example.com", email_verified: false }),
    );
    expect(answer.status).toBe(302);
    const location = answer.headers.get("location") ?? "";
    expect(new URL(location, BASE).pathname).toBe("/connexion");
    expect(cookieJar(answer)).not.toContain("session_token");
    expect(await rowsFor("unverified@example.com")).toHaveLength(0);
    // Better Auth appends error=email_not_verified (and error_description) to the error URL.
    expect(new URL(location, BASE).searchParams.get("error")).toBe(
      "email_not_verified",
    );

    const { response, text } = await page(location.replace(BASE, ""));
    expect(response.status).toBe(200);
    expect(text).toContain(UNVERIFIED);
    expect(text).not.toContain(GENERIC);
    // The library's own error code is never echoed.
    expect(text).not.toContain("email_not_verified");
  });

  it("ends on the generic Google message when the state cookie is missing", async () => {
    spyOnGoogle(profile({ email: "nostate@example.com" }));
    const started = await start();
    const answer = await callback(stateOf(started.response), "", started.ip);
    expect(answer.status).toBe(302);
    const location = answer.headers.get("location") ?? "";
    expect(cookieJar(answer)).not.toContain("session_token");
    expect(await rowsFor("nostate@example.com")).toHaveLength(0);
    const target = new URL(location, BASE);
    expect(target.pathname).toBe("/connexion");
    const { text } = await page(`${target.pathname}${target.search}`);
    expect(text).toContain(GENERIC);
  });

  it("ends on the generic Google message for an unknown state", async () => {
    spyOnGoogle(profile({ email: "unknown-state@example.com" }));
    const answer = await callback("not-a-state", "");
    const location = answer.headers.get("location") ?? "";
    expect(answer.status).toBe(302);
    const target = new URL(location, BASE);
    expect(target.pathname).toBe("/connexion");
    expect(await rowsFor("unknown-state@example.com")).toHaveLength(0);
  });

  it("shows the generic message when Google refuses the exchange", async () => {
    const original = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === TOKEN_URL) {
        return new Response('{"error":"invalid_grant"}', { status: 400 });
      }
      return original(input, init);
    });
    const started = await start();
    const answer = await callback(
      stateOf(started.response),
      started.cookie,
      started.ip,
    );
    const target = new URL(answer.headers.get("location") ?? "", BASE);
    expect(target.pathname).toBe("/connexion");
    const { text } = await page(`${target.pathname}${target.search}`);
    expect(text).toContain(GENERIC);
  });
});

describe("the public surface of /api/auth", () => {
  it("answers 404 to every Better Auth endpoint except the Google callback", async () => {
    const calls: [string, string][] = [
      ["GET", "/api/auth/get-session"],
      ["POST", "/api/auth/update-user"],
      ["POST", "/api/auth/sign-in/email-otp"],
      ["POST", "/api/auth/email-otp/send-verification-otp"],
      ["GET", "/api/auth/list-sessions"],
      ["POST", "/api/auth/sign-in/social"],
      ["POST", "/api/auth/callback/google"],
      ["GET", "/api/auth/error"],
      ["GET", "/api/auth/ok"],
    ];
    for (const [method, path] of calls) {
      const response = await SELF.fetch(`${BASE}${path}`, {
        method,
        redirect: "manual",
        headers: { "CF-Connecting-IP": freshIp() },
        ...(method === "POST" ? { body: "{}" } : {}),
      });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
  });

  it("shows the French 404 page to a browser", async () => {
    const response = await SELF.fetch(`${BASE}/api/auth/get-session`, {
      headers: { Accept: "text/html", "CF-Connecting-IP": freshIp() },
    });
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("text/html");
  });
});

describe("console hygiene of the Google flow", () => {
  it("never logs the Google address, the client secret or the id_token", async () => {
    const capture = captureConsole();
    try {
      const address = "Canary-Google-7F3A91@Example.com";
      const { idToken } = await signInWithGoogle(
        profile({ email: address, name: "Canary Gname" }),
      );
      await signInWithGoogle(
        profile({
          email: "canary-unverified-7f3a91@example.com",
          email_verified: false,
        }),
      );
      const logged = capture.text();
      expect(logged).toContain("google_started");
      expect(logged).toContain("google_accepted");
      expect(logged).toContain("google_refused");
      expect(logged.toLowerCase()).not.toContain("canary-google-7f3a91");
      expect(logged.toLowerCase()).not.toContain("canary-unverified-7f3a91");
      expect(logged).not.toContain("Canary Gname");
      expect(logged).not.toContain(env.GOOGLE_CLIENT_SECRET);
      expect(logged).not.toContain("CANARY7F3A91");
      expect(logged).not.toContain(idToken);
    } finally {
      capture.restore();
    }
  });
});
