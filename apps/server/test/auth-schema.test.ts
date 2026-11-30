// Identity tracer: Better Auth on the D1 binding inside workerd. Drives the library directly
// (createAuth + auth.handler) so the e-mail-code sign-in, the schema contract of migration
// 0002_auth.sql and the production defaults are proven before any page exists.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { type AuthMailer, createAuth } from "../src/auth/create-auth.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";

const BASE = "http://localhost:8787";

interface SentCode {
  to: string;
  code: string;
}

function recordingMailer(): { mailer: AuthMailer; sent: SentCode[] } {
  const sent: SentCode[] = [];
  return {
    sent,
    mailer: {
      async sendSignInCode(to, code) {
        sent.push({ to, code });
      },
    },
  };
}

function authRequest(
  path: string,
  body: unknown,
  ip: string,
  extraHeaders: Record<string, string> = {},
): Request {
  return new Request(`${BASE}/api/auth${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE,
      "cf-connecting-ip": ip,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

describe("migration 0002_auth.sql matches Better Auth 1.7.28", () => {
  it("starts with schema validation on and answers a session lookup", async () => {
    const { mailer } = recordingMailer();
    const auth = createAuth(env, mailer, { validateSchema: true });
    const session = await auth.api.getSession({ headers: new Headers() });
    expect(session).toBeNull();
  });

  it("creates the five Better Auth tables and the three indexes", async () => {
    const tables = await env.DB.prepare(
      "select name from sqlite_master where type = 'table' and name in ('user','session','account','verification','rateLimit') order by name",
    ).all<{ name: string }>();
    expect(tables.results.map((row) => row.name)).toEqual([
      "account",
      "rateLimit",
      "session",
      "user",
      "verification",
    ]);
    const indexes = await env.DB.prepare(
      "select name from sqlite_master where type = 'index' and name in ('session_userId_idx','account_userId_idx','verification_identifier_idx')",
    ).all<{ name: string }>();
    expect(indexes.results).toHaveLength(3);
  });
});

describe("e-mail code sign-in on D1", () => {
  it("delivers a hashed six-digit code and signs a new user in", async () => {
    const email = "otp-tracer@relay.invalid";
    const ip = "203.0.113.11";
    const { mailer, sent } = recordingMailer();

    const send = await createAuth(env, mailer).handler(
      authRequest(
        "/email-otp/send-verification-otp",
        { email, type: "sign-in" },
        ip,
      ),
    );
    expect(send.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe(email);
    const code = sent[0]?.code ?? "";
    expect(code).toMatch(/^\d{6}$/);

    // Stored hashed: the plain code appears in no verification row.
    const rows = await env.DB.prepare(
      "select identifier, value from verification where identifier like ?",
    )
      .bind(`%${email}%`)
      .all<{ identifier: string; value: string }>();
    expect(rows.results.length).toBeGreaterThan(0);
    for (const row of rows.results) {
      expect(row.value).not.toContain(code);
    }

    const signIn = await createAuth(env, mailer).handler(
      authRequest("/sign-in/email-otp", { email, otp: code }, ip),
    );
    expect(signIn.status).toBe(200);
    const cookies = signIn.headers.getSetCookie();
    expect(cookies.length).toBeGreaterThan(0);

    const user = await env.DB.prepare(
      'select name, "emailVerified" as verified from "user" where email = ?',
    )
      .bind(email)
      .first<{ name: string; verified: number }>();
    expect(user).toEqual({ name: "", verified: 1 });

    const cookieHeader = cookies
      .map((line) => line.split(";")[0] ?? "")
      .join("; ");
    const session = await createAuth(env, mailer).api.getSession({
      headers: new Headers({ cookie: cookieHeader }),
    });
    expect(session?.user.email).toBe(email);
  });

  it("refuses a wrong code without issuing a cookie", async () => {
    const email = "otp-wrong@relay.invalid";
    const ip = "203.0.113.12";
    const { mailer, sent } = recordingMailer();
    await createAuth(env, mailer).handler(
      authRequest(
        "/email-otp/send-verification-otp",
        { email, type: "sign-in" },
        ip,
      ),
    );
    const wrong = sent[0]?.code === "000000" ? "111111" : "000000";
    const response = await createAuth(env, mailer).handler(
      authRequest("/sign-in/email-otp", { email, otp: wrong }, ip),
    );
    expect(response.status).toBe(400);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "INVALID_OTP",
    );
    expect(response.headers.getSetCookie()).toHaveLength(0);
  });
});

describe("Better Auth logger", () => {
  it("reaches the console as auth_log with the level only", async () => {
    const email = "log-canary@relay.invalid";
    const capture = captureConsole();
    try {
      const { mailer } = recordingMailer();
      const response = await createAuth(env, mailer).handler(
        authRequest(
          "/email-otp/send-verification-otp",
          { email, type: "sign-in" },
          "203.0.113.21",
          { origin: "https://evil.example" },
        ),
      );
      expect(response.status).toBe(403);
      const lines = capture.lines.filter((line) => line.length > 0);
      expect(lines.length).toBeGreaterThan(0);
      const parsed = lines.map((line) => JSON.parse(line) as { event: string });
      expect(parsed.some((entry) => entry.event === "auth_log")).toBe(true);
      const text = capture.text();
      expect(text).not.toContain("evil.example");
      expect(text).not.toContain(email);
    } finally {
      capture.restore();
    }
  });
});

describe("production defaults", () => {
  it("fails closed when BETTER_AUTH_SECRET is shorter than 32 characters", () => {
    const { mailer } = recordingMailer();
    expect(() =>
      createAuth({ ...env, BETTER_AUTH_SECRET: "too-short" }, mailer),
    ).toThrow("auth_secret_missing");
    expect(() =>
      createAuth({ ...env, BETTER_AUTH_SECRET: "" }, mailer),
    ).toThrow("auth_secret_missing");
  });

  it("issues no schema introspection query by default", async () => {
    const { mailer } = recordingMailer();
    const defaults = watchDatabase();
    const auth = createAuth({ ...env, DB: defaults.db }, mailer);
    await auth.api.getSession({ headers: new Headers() });
    await auth.api.getSession({ headers: new Headers() });
    expect(defaults.queries.some(isIntrospection)).toBe(false);

    // Positive control: the same probe sees the introspection when validation is on.
    const validated = watchDatabase();
    await createAuth({ ...env, DB: validated.db }, mailer, {
      validateSchema: true,
    }).api.getSession({ headers: new Headers() });
    expect(validated.queries.some(isIntrospection)).toBe(true);
  });
});

const isIntrospection = (sql: string): boolean =>
  /sqlite_master|pragma_table_info/i.test(sql);

// Forwards every call to the real binding and records the SQL text it was given.
function watchDatabase(): { db: D1Database; queries: string[] } {
  const queries: string[] = [];
  const db = new Proxy(env.DB, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") {
        return value;
      }
      return (...args: unknown[]) => {
        if (typeof args[0] === "string") {
          queries.push(args[0]);
        }
        return value.apply(target, args);
      };
    },
  });
  return { db, queries };
}
