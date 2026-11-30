import { SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logEvent, ROUTE_TEMPLATES, routeTemplate } from "../src/log.ts";

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;

let captured: string[] = [];

beforeEach(() => {
  captured = [];
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      captured.push(args.map(String).join(" "));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SAMPLE_PATHS: Record<string, string> = {
  "/": "/",
  "/authorize": "/authorize",
  "/token": "/token",
  "/register": "/register",
  "/mcp": "/mcp",
  "/.well-known/oauth-protected-resource/mcp":
    "/.well-known/oauth-protected-resource/mcp",
  "/.well-known/oauth-authorization-server":
    "/.well-known/oauth-authorization-server",
  "/p/:file": "/p/0123456789abcdef0123456789abcdef.png",
  "/spike/sonde/:id": "/spike/sonde/0123456789abcdef0123456789abcdef",
  "/spike/corpus/:size": "/spike/corpus/20000",
  "/securite": "/securite",
  "/security": "/security",
  "/connexion": "/connexion",
  "/connexion/email": "/connexion/email",
  "/connexion/code": "/connexion/code",
  "/connexion/google": "/connexion/google",
  "/bienvenue": "/bienvenue",
  "/deconnexion": "/deconnexion",
  "/installer": "/installer",
  "/appareils": "/appareils",
  "/appareils/:grantId/retirer": "/appareils/AbCdEfGh01234567/retirer",
  "/api/auth/*": "/api/auth/callback/google",
};

describe("GET / on the Worker", () => {
  it("redirects to the install guide", async () => {
    const res = await SELF.fetch("http://localhost:8787/", {
      redirect: "manual",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/installer");
  });

  it("answers 404 elsewhere and logs one metadata-only line without the query string", async () => {
    const res = await SELF.fetch(
      "http://localhost:8787/nope?secret=CANARY7F3A91",
    );
    expect(res.status).toBe(404);

    const lines = captured.filter((line) => line.startsWith("{"));
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] as string);
    expect(entry.event).toBe("http_request");
    expect(entry.route).toBe("other");
    expect(entry.status).toBe(404);
    expect(captured.join("\n")).not.toContain("CANARY7F3A91");
    expect(captured.join("\n")).not.toContain("secret=");
  });
});

describe("logEvent whitelist", () => {
  it("prints only log_rejected for a field outside the whitelist", () => {
    logEvent({ event: "http_request", email: "someone@example.test" } as never);
    expect(captured).toEqual(['{"event":"log_rejected"}']);
  });

  it("rejects a clientCaps value containing '='", () => {
    logEvent({ event: "mcp_request", clientCaps: "roots=1" });
    expect(captured).toEqual(['{"event":"log_rejected"}']);
  });

  it("prints a valid event as one JSON line", () => {
    logEvent({
      event: "http_request",
      method: "GET",
      route: "/",
      status: 200,
      ms: 3,
    });
    expect(captured).toHaveLength(1);
    expect(JSON.parse(captured[0] as string)).toEqual({
      event: "http_request",
      method: "GET",
      route: "/",
      status: 200,
      ms: 3,
    });
  });
});

describe("ROUTE_TEMPLATES", () => {
  it("ends with the catch-all 'other'", () => {
    expect(ROUTE_TEMPLATES.at(-1)).toBe("other");
  });

  for (const template of ROUTE_TEMPLATES) {
    if (template === "other") continue;

    it(`maps a sample path to ${template} and logs it without log_rejected`, () => {
      const sample = SAMPLE_PATHS[template];
      expect(sample, `no sample path for template ${template}`).toBeDefined();
      expect(routeTemplate(sample as string)).toBe(template);

      logEvent({
        event: "http_request",
        method: "GET",
        route: template,
        status: 200,
        ms: 1,
      });
      expect(captured).toHaveLength(1);
      expect(JSON.parse(captured[0] as string).event).not.toBe("log_rejected");
    });
  }

  it("maps arbitrary paths only to members of ROUTE_TEMPLATES", () => {
    const arbitrary = [
      "/nope",
      "/nope?secret=CANARY7F3A91",
      "/p/a/b",
      "/p/",
      "/spike/sonde/a/b",
      "/spike/corpus/",
      "//",
      "/mcp/extra",
      "/securite/x",
      "",
      "/appareils/x/retirer/y",
      "/connexion/x",
      "/api/auth",
      "/bienvenue/x",
    ];
    for (const path of arbitrary) {
      expect(ROUTE_TEMPLATES).toContain(routeTemplate(path));
    }
    expect(routeTemplate("/nope?secret=CANARY7F3A91")).toBe("other");
    expect(routeTemplate("/p/a/b")).toBe("other");
  });

  it("maps every phase-2 path to its own template", () => {
    const expected: Array<[string, string]> = [
      ["/connexion", "/connexion"],
      ["/connexion/email", "/connexion/email"],
      ["/connexion/code", "/connexion/code"],
      ["/connexion/google", "/connexion/google"],
      ["/bienvenue", "/bienvenue"],
      ["/deconnexion", "/deconnexion"],
      ["/installer", "/installer"],
      ["/appareils", "/appareils"],
      ["/appareils/AbCdEfGh01234567/retirer", "/appareils/:grantId/retirer"],
      ["/api/auth/callback/google", "/api/auth/*"],
      ["/api/auth/sign-in/email-otp", "/api/auth/*"],
    ];
    for (const [path, template] of expected) {
      expect(routeTemplate(path)).toBe(template);
    }
  });

  it("keeps unknown shapes under the phase-2 prefixes in 'other'", () => {
    for (const path of [
      "/appareils/x/retirer/y",
      "/connexion/x",
      "/api/auth",
      "/bienvenue/x",
    ]) {
      expect(routeTemplate(path)).toBe("other");
    }
  });

  it("never lets a grant id reach a log line", () => {
    expect(routeTemplate("/appareils/AbCdEfGh01234567/retirer")).not.toContain(
      "AbCdEfGh01234567",
    );
  });
});

describe("logEvent phase-2 events", () => {
  const accepted: Array<Parameters<typeof logEvent>[0]> = [
    { event: "auth_log", authLevel: "error" },
    { event: "signin", signinStep: "code_sent" },
    { event: "email_send", emailTransport: "test", status: 200 },
    { event: "grant_refresh", grantOutcome: "refused_revoked" },
    { event: "grant_revoked" },
    { event: "authorize_decision", decision: "account_changed" },
    { event: "authorize_decision", decision: "no_session" },
  ];

  for (const event of accepted) {
    it(`accepts ${JSON.stringify(event)}`, () => {
      logEvent(event);
      expect(captured).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    });
  }

  it("rejects an unknown signinStep and prints only log_rejected", () => {
    logEvent({ event: "signin", signinStep: "typed_the_email" } as never);
    expect(captured).toEqual(['{"event":"log_rejected"}']);
  });

  it("rejects the removed Phase 1 access-code decision value", () => {
    logEvent({ event: "authorize_decision", decision: "bad_code" } as never);
    expect(captured).toEqual(['{"event":"log_rejected"}']);
  });

  it("rejects an e-mail smuggled in a phase-2 event", () => {
    logEvent({
      event: "signin",
      signinStep: "code_sent",
      email: "canary7f3a91@relay.invalid",
    } as never);
    expect(captured).toEqual(['{"event":"log_rejected"}']);
  });
});
