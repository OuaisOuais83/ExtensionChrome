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

const REQUEST_ID = "inv_AbCdEfGhIjKlMnOpQrStUv";
const MESSAGE_ID = "msg_AbCdEfGhIjKlMnOpQrStUv";
const INVITATION_TOKEN = "A".repeat(43);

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
  "/contacts": "/contacts",
  "/contacts/invitations": "/contacts/invitations",
  "/contacts/invitations/lien/:ticket": "/contacts/invitations/lien/t1.AbCd",
  "/contacts/demandes/:id": `/contacts/demandes/${REQUEST_ID}`,
  "/contacts/demandes/:id/:action": `/contacts/demandes/${REQUEST_ID}/confirmer`,
  "/invitations/:token": `/invitations/${INVITATION_TOKEN}`,
  "/invitations/:token/:action": `/invitations/${INVITATION_TOKEN}/accepter`,
  "/messages": "/messages",
  "/messages/:id": `/messages/${MESSAGE_ID}`,
  "/messages/:id/:action": `/messages/${MESSAGE_ID}/accepter`,
  "/messages/:id/original.md": `/messages/${MESSAGE_ID}/original.md`,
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
      "/messages/x/y/z",
      "/contacts/x",
      "/invitations",
      "/contacts/demandes",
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

describe("phase-3 routes", () => {
  it("collapses every token, ticket and id into its template", () => {
    for (const [template, sample] of Object.entries(SAMPLE_PATHS)) {
      expect(routeTemplate(sample)).toBe(template);
    }
  });

  it("keeps unknown shapes under the phase-3 prefixes in 'other'", () => {
    for (const path of ["/messages/x/y/z", "/contacts/x", "/invitations"]) {
      expect(routeTemplate(path)).toBe("other");
    }
    expect(ROUTE_TEMPLATES).toContain(routeTemplate("/contacts/demandes"));
  });

  it("never lets a token, a ticket or an id reach an http_request line", () => {
    for (const sample of [
      `/invitations/${INVITATION_TOKEN}`,
      `/invitations/${INVITATION_TOKEN}/accepter`,
      "/contacts/invitations/lien/t1.AbCd",
      `/contacts/demandes/${REQUEST_ID}`,
      `/messages/${MESSAGE_ID}`,
      `/messages/${MESSAGE_ID}/original.md`,
    ]) {
      captured = [];
      logEvent({
        event: "http_request",
        method: "GET",
        route: routeTemplate(sample),
        status: 200,
        ms: 1,
      });
      const line = captured.join("\n");
      expect(line).not.toContain(INVITATION_TOKEN);
      expect(line).not.toContain("t1.AbCd");
      expect(line).not.toContain("inv_");
      expect(line).not.toContain("msg_");
      expect(line).not.toContain("log_rejected");
    }
  });
});

describe("logEvent phase-3 events", () => {
  const accepted: Array<Parameters<typeof logEvent>[0]> = [
    { event: "message_send", sendOutcome: "duplicate" },
    { event: "message_decision", messageDecision: "accepted" },
    { event: "contact_step", contactStep: "invitation_created" },
    {
      event: "notification",
      notifyKind: "message_received",
      notifyOutcome: "suppressed",
      emailTransport: "test",
    },
    { event: "vault_rewrap", rewrapped: 3, remaining: 0, orphaned: 0 },
    { event: "console_suppressed", consoleLevel: "warn" },
  ];

  for (const event of accepted) {
    it(`accepts ${JSON.stringify(event)}`, () => {
      logEvent(event);
      expect(captured).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    });
  }

  it("rejects an unknown sendOutcome and prints only log_rejected", () => {
    logEvent({ event: "message_send", sendOutcome: "sent_to_paul" } as never);
    expect(captured).toEqual(['{"event":"log_rejected"}']);
  });

  it("rejects free text smuggled in a phase-3 field", () => {
    logEvent({
      event: "contact_step",
      contactStep: "invitation_created",
      email: "canary@relay.invalid",
    } as never);
    expect(captured).toEqual(['{"event":"log_rejected"}']);
    logEvent({ event: "vault_rewrap", rewrapped: -1 } as never);
    expect(captured[1]).toBe('{"event":"log_rejected"}');
  });
});
