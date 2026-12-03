import { SELF } from "cloudflare:test";
import { SKILL_RULES } from "@relay/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { logEvent, ROUTE_TEMPLATES, routeTemplate } from "../src/log.ts";
import { type ConsoleCapture, captureConsole } from "./helpers/oauth-flow.ts";

let capture: ConsoleCapture;
let captured: string[] = [];

// Reads the console guard's sink: what the platform would receive, after filtering.
beforeEach(() => {
  capture = captureConsole();
  captured = capture.lines;
});

afterEach(() => {
  capture.restore();
});

const REQUEST_ID = "inv_AbCdEfGhIjKlMnOpQrStUv";
const MESSAGE_ID = "msg_AbCdEfGhIjKlMnOpQrStUv";
const INVITATION_TOKEN = "A".repeat(43);
const PENDING_ID = "0123456789abcdef0123456789abcdef";
const CONTACT_ID = "ct_AbCdEfGhIjKlMnOpQrStUv";
// Phase 6: the link token is 40 lowercase hex, an invitation id 32.
const LINK_TOKEN = "0123456789abcdef0123456789abcdef01234567";
const INVITATION_ID = "fedcba9876543210fedcba9876543210";
// Phase 9: an installed received skill, sk_ and 22 base64url characters.
const SKILL_INSTALL_ID = "sk_xxxxxxxxxxxxxxxxxxxxxx";
// Phase 10: a send list, ls_ and 22 base64url characters.
const LIST_ID = "ls_xxxxxxxxxxxxxxxxxxxxxx";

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
  "/confirmer/:id": `/confirmer/${PENDING_ID}`,
  "/confirmer/:id/:action": `/confirmer/${PENDING_ID}/envoyer`,
  "/envois-en-attente": "/envois-en-attente",
  "/envois": "/envois",
  "/envois/:id": `/envois/${MESSAGE_ID}`,
  "/envois/:id/:action": `/envois/${MESSAGE_ID}/rappeler`,
  "/contacts/:id": `/contacts/${CONTACT_ID}`,
  "/contacts/:id/:action": `/contacts/${CONTACT_ID}/bloquer`,
  "/notifications": "/notifications",
  "/notifications/:action": "/notifications/rappels",
  "/i/:token": `/i/${LINK_TOKEN}`,
  "/i/:token/:action": `/i/${LINK_TOKEN}/accepter`,
  "/invitation": "/invitation",
  "/invitation-fermee": "/invitation-fermee",
  "/premiers-pas/:id": `/premiers-pas/${INVITATION_ID}`,
  "/partager/:id": `/partager/${INVITATION_ID}`,
  "/partager/:id/retirer": `/partager/${INVITATION_ID}/retirer`,
  "/apparence": "/apparence",
  "/mentions-legales": "/mentions-legales",
  "/robots.txt": "/robots.txt",
  "/skills": "/skills",
  "/skills/envoyer": "/skills/envoyer",
  "/skills/:id": `/skills/${SKILL_INSTALL_ID}`,
  "/skills/:id/:action": `/skills/${SKILL_INSTALL_ID}/telecharger`,
  "/listes": "/listes",
  "/listes/:id": `/listes/${LIST_ID}`,
  "/listes/:id/:action": `/listes/${LIST_ID}/membres`,
  "/briefs/nouveau": "/briefs/nouveau",
  "/assistants": "/assistants",
  "/assistants/chatgpt": "/assistants/chatgpt",
  "/assistants/le-chat": "/assistants/le-chat",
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
      captured.length = 0;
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

describe("phase-4 routes", () => {
  it("folds every /confirmer segment into one of two templates", () => {
    expect(routeTemplate(`/confirmer/${PENDING_ID}`)).toBe("/confirmer/:id");
    expect(routeTemplate(`/confirmer/${PENDING_ID}/envoyer`)).toBe(
      "/confirmer/:id/:action",
    );
    expect(routeTemplate(`/confirmer/${PENDING_ID}/annuler`)).toBe(
      "/confirmer/:id/:action",
    );
    expect(routeTemplate("/confirmer/not-an-id")).toBe("/confirmer/:id");
    expect(routeTemplate("/confirmer/not-an-id/whatever")).toBe(
      "/confirmer/:id/:action",
    );
    expect(routeTemplate("/envois-en-attente")).toBe("/envois-en-attente");
  });

  it("keeps unknown shapes under the phase-4 prefixes in 'other'", () => {
    for (const path of [
      "/confirmer",
      "/confirmer/",
      "/confirmer/a/b/c",
      "/envois-en-attente/x",
    ]) {
      expect(routeTemplate(path)).toBe("other");
    }
  });

  it("never lets a pending id reach an http_request line", () => {
    for (const sample of [
      `/confirmer/${PENDING_ID}`,
      `/confirmer/${PENDING_ID}/envoyer`,
      `/confirmer/${PENDING_ID}/annuler`,
      "/envois-en-attente",
    ]) {
      captured.length = 0;
      const route = routeTemplate(sample);
      logEvent({
        event: "http_request",
        method: "POST",
        route,
        status: 200,
        ms: 1,
      });
      expect(route).not.toContain(PENDING_ID);
      expect(captured.join("\n")).not.toContain(PENDING_ID);
      expect(captured.join("\n")).not.toContain("log_rejected");
    }
  });
});

describe("logEvent phase-4 events", () => {
  const TOOL_OUTCOMES = [
    "ok",
    "refused",
    "failed",
    "not_found",
    "not_accepted",
    "page_out_of_range",
    "taint_failed",
    "held",
    "held_existing",
    "replayed",
    "limited",
  ] as const;
  const LIMIT_CODES = [
    "limite_appels",
    "limite_envois_heure",
    "limite_envois_jour",
    "limite_destinataires_jour",
    "limite_destinataire",
    "limite_en_attente_destinataire",
    "limite_attentes",
    "limite_demandes_heure",
  ] as const;
  const PENDING_DECISIONS = [
    "confirmed",
    "duplicate",
    "cancelled",
    "expired",
    "already_decided",
    "refused_cap",
    "recipient_invalid",
    "content_mismatch",
    "origin_refused",
    "not_found",
  ] as const;

  it("accepts the exact tool_outcome example", () => {
    logEvent({
      event: "tool_outcome",
      tool: "open_message",
      toolOutcome: "taint_failed",
    });
    expect(captured).toEqual([
      '{"event":"tool_outcome","tool":"open_message","toolOutcome":"taint_failed"}',
    ]);
  });

  for (const toolOutcome of TOOL_OUTCOMES) {
    it(`accepts toolOutcome ${toolOutcome}`, () => {
      logEvent({ event: "tool_outcome", tool: "list_inbox", toolOutcome });
      expect(JSON.parse(captured[0] as string)).toEqual({
        event: "tool_outcome",
        tool: "list_inbox",
        toolOutcome,
      });
    });
  }

  for (const limitCode of LIMIT_CODES) {
    it(`accepts limitCode ${limitCode}`, () => {
      logEvent({ event: "rate_limit", tool: "send_message", limitCode });
      expect(JSON.parse(captured[0] as string)).toEqual({
        event: "rate_limit",
        tool: "send_message",
        limitCode,
      });
    });
  }

  for (const pendingDecision of PENDING_DECISIONS) {
    it(`accepts pendingDecision ${pendingDecision}`, () => {
      logEvent({
        event: "pending_decision",
        route: "/confirmer/:id/:action",
        pendingDecision,
      });
      expect(JSON.parse(captured[0] as string)).toEqual({
        event: "pending_decision",
        route: "/confirmer/:id/:action",
        pendingDecision,
      });
    });
  }

  it("accepts the notifyKind send_pending", () => {
    logEvent({
      event: "notification",
      notifyKind: "send_pending",
      notifyOutcome: "queued",
    });
    expect(JSON.parse(captured[0] as string)).toEqual({
      event: "notification",
      notifyKind: "send_pending",
      notifyOutcome: "queued",
    });
  });

  it("accepts the notifyKind skill_withdrawn (plan 09-09, B2)", () => {
    logEvent({
      event: "notification",
      notifyKind: "skill_withdrawn",
      notifyOutcome: "queued",
    });
    expect(JSON.parse(captured[0] as string)).toEqual({
      event: "notification",
      notifyKind: "skill_withdrawn",
      notifyOutcome: "queued",
    });
  });

  it("rejects an out-of-enum value without echoing it", () => {
    logEvent({
      event: "tool_outcome",
      tool: "open_message",
      toolOutcome: "CANARY-04-LOG",
    } as never);
    logEvent({
      event: "rate_limit",
      limitCode: "CANARY-04-LOG",
    } as never);
    logEvent({
      event: "pending_decision",
      pendingDecision: "CANARY-04-LOG",
    } as never);
    expect(captured).toEqual([
      '{"event":"log_rejected"}',
      '{"event":"log_rejected"}',
      '{"event":"log_rejected"}',
    ]);
    expect(captured.join("\n")).not.toContain("CANARY-04-LOG");
  });

  it("rejects an extra field (recipient, id, size)", () => {
    for (const extra of [
      { recipient: "paul@relay.invalid" },
      { id: PENDING_ID },
      { size: 1234 },
    ]) {
      captured.length = 0;
      logEvent({
        event: "tool_outcome",
        tool: "send_message",
        toolOutcome: "held",
        ...extra,
      } as never);
      expect(captured).toEqual(['{"event":"log_rejected"}']);
    }
  });
});

describe("phase 04.1 log seam", () => {
  it("maps the notification routes to their templates", () => {
    expect(routeTemplate("/notifications")).toBe("/notifications");
    expect(routeTemplate("/notifications/rappels")).toBe(
      "/notifications/:action",
    );
    expect(routeTemplate("/notifications/abonnements")).toBe(
      "/notifications/:action",
    );
    expect(routeTemplate("/notifications/a/b")).toBe("other");
    expect(routeTemplate("/notifications/")).toBe("other");
  });

  const accepted: Array<[string, Parameters<typeof logEvent>[0]]> = [
    [
      "reminder_pref",
      {
        event: "reminder_pref",
        reminderChange: "off_refused_tainted",
        reminderVia: "claude",
      },
    ],
    [
      "reminder_pref unchanged",
      {
        event: "reminder_pref",
        reminderChange: "unchanged",
        reminderVia: "web",
      },
    ],
    [
      "push_send",
      {
        event: "push_send",
        pushKind: "arrivee",
        pushService: "google",
        pushOutcome: "sent",
        status: 201,
      },
    ],
    [
      "push_subscription",
      {
        event: "push_subscription",
        pushService: "mozilla",
        subscriptionChange: "created",
        route: "/notifications/:action",
      },
    ],
    [
      "push_cleanup",
      { event: "push_cleanup", purgedSubscriptions: 3, remaining: 0 },
    ],
    [
      "tool_outcome with reminderLine",
      {
        event: "tool_outcome",
        tool: "ping",
        toolOutcome: "ok",
        reminderLine: "shown",
      },
    ],
  ];
  for (const [name, event] of accepted) {
    it(`accepts ${name}`, () => {
      logEvent(event);
      expect(captured).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    });
  }

  it("accepts every value of the new enums", () => {
    const values: Array<[string, string[]]> = [
      ["reminderLine", ["shown", "failed"]],
      [
        "reminderChange",
        [
          "off",
          "on",
          "unchanged",
          "off_refused_tainted",
          "off_refused_unreadable",
        ],
      ],
      ["reminderVia", ["claude", "web"]],
      ["pushKind", ["arrivee", "essai"]],
      ["pushService", ["google", "mozilla", "apple", "microsoft"]],
      [
        "pushOutcome",
        [
          "sent",
          "gone",
          "rejected",
          "rate_limited",
          "failed",
          "timeout",
          "too_large",
          "endpoint_refused",
          "not_configured",
        ],
      ],
      [
        "subscriptionChange",
        [
          "created",
          "updated",
          "moved",
          "replaced",
          "refused_endpoint",
          "refused_invalid",
          "refused_rate",
          "deleted",
          "deleted_all",
          "unbound_signout",
          "origin_refused",
        ],
      ],
    ];
    for (const [field, list] of values) {
      for (const value of list) {
        captured.length = 0;
        logEvent({ event: "push_send", [field]: value } as never);
        expect(
          JSON.parse(captured[0] as string).event,
          `${field}=${value}`,
        ).toBe("push_send");
      }
    }
  });

  it("rejects an out-of-enum value, a string count and an unknown field", () => {
    const bad = [
      { event: "push_send", pushOutcome: "CANARY-041" },
      {
        event: "push_send",
        pushService: "https://push.example.test/CANARY-041",
      },
      { event: "push_subscription", subscriptionChange: "CANARY-041" },
      { event: "reminder_pref", reminderChange: "CANARY-041" },
      { event: "reminder_pref", reminderVia: "CANARY-041" },
      { event: "tool_outcome", tool: "ping", reminderLine: "CANARY-041" },
      { event: "push_cleanup", purgedSubscriptions: "3" },
      { event: "push_cleanup", purgedSubscriptions: -1 },
      { event: "push_send", endpoint: "https://push.example.test/CANARY-041" },
      { event: "push_subscription", subscriptionId: "psh_CANARY-041" },
    ];
    for (const event of bad) {
      captured.length = 0;
      logEvent(event as never);
      expect(captured).toEqual(['{"event":"log_rejected"}']);
    }
    expect(captured.join("\n")).not.toContain("CANARY-041");
  });
});

describe("phase 5 log seam", () => {
  it("maps the sender's pages and the contact pages to their templates", () => {
    expect(routeTemplate("/envois")).toBe("/envois");
    expect(routeTemplate(`/envois/${MESSAGE_ID}`)).toBe("/envois/:id");
    expect(routeTemplate(`/envois/${MESSAGE_ID}/rappeler`)).toBe(
      "/envois/:id/:action",
    );
    expect(routeTemplate(`/contacts/${CONTACT_ID}`)).toBe("/contacts/:id");
    expect(routeTemplate(`/contacts/${CONTACT_ID}/supprimer`)).toBe(
      "/contacts/:id/:action",
    );
    expect(routeTemplate(`/contacts/${CONTACT_ID}/bloquer`)).toBe(
      "/contacts/:id/:action",
    );
    expect(routeTemplate(`/contacts/${CONTACT_ID}/debloquer`)).toBe(
      "/contacts/:id/:action",
    );
  });

  it("keeps the earlier templates of the same families", () => {
    expect(routeTemplate("/envois-en-attente")).toBe("/envois-en-attente");
    expect(routeTemplate(`/contacts/demandes/${REQUEST_ID}`)).toBe(
      "/contacts/demandes/:id",
    );
    expect(routeTemplate(`/contacts/demandes/${REQUEST_ID}/confirmer`)).toBe(
      "/contacts/demandes/:id/:action",
    );
    expect(routeTemplate("/contacts/invitations")).toBe(
      "/contacts/invitations",
    );
    expect(routeTemplate("/contacts/invitations/lien/t1.AbCd")).toBe(
      "/contacts/invitations/lien/:ticket",
    );
    expect(routeTemplate("/contacts")).toBe("/contacts");
  });

  it("keeps unknown shapes under the phase-5 prefixes in 'other'", () => {
    for (const path of [
      "/envois/",
      "/envois/a/b/c",
      "/envois-en-attente/x",
      "/contacts/x",
      "/contacts/x/y",
      `/contacts/${CONTACT_ID}/a/b`,
      "/contacts/",
    ]) {
      expect(routeTemplate(path), path).toBe("other");
    }
  });

  it("never lets a message or contact id reach an http_request line", () => {
    for (const path of [
      `/envois/${MESSAGE_ID}`,
      `/envois/${MESSAGE_ID}/rappeler`,
      `/contacts/${CONTACT_ID}`,
      `/contacts/${CONTACT_ID}/bloquer`,
    ]) {
      const template = routeTemplate(path);
      expect(template).not.toContain(MESSAGE_ID);
      expect(template).not.toContain(CONTACT_ID);
    }
  });

  const accepted: Array<[string, Parameters<typeof logEvent>[0]]> = [
    ["message_recall", { event: "message_recall", recallOutcome: "recalled" }],
    [
      "message_recall origin_refused",
      { event: "message_recall", recallOutcome: "origin_refused" },
    ],
    [
      "contact_change",
      {
        event: "contact_change",
        contactChange: "blocked",
        changeOutcome: "changed",
      },
    ],
    [
      "purge",
      {
        event: "purge",
        purgeOutcome: "ok",
        purgedMessages: 4,
        expiredMessages: 2,
        expiredRequests: 0,
        retriedNotifications: 1,
      },
    ],
  ];
  for (const [name, event] of accepted) {
    it(`accepts ${name}`, () => {
      logEvent(event);
      expect(captured).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    });
  }

  it("accepts every value of the new enums", () => {
    const values: Array<[string, string, string[]]> = [
      [
        "message_recall",
        "recallOutcome",
        [
          "recalled",
          "too_late",
          "already_closed",
          "not_found",
          "origin_refused",
        ],
      ],
      ["contact_change", "contactChange", ["removed", "blocked", "unblocked"]],
      [
        "contact_change",
        "changeOutcome",
        ["changed", "unchanged", "origin_refused"],
      ],
      ["purge", "purgeOutcome", ["ok", "partial"]],
    ];
    for (const [event, field, list] of values) {
      for (const value of list) {
        captured.length = 0;
        logEvent({ event, [field]: value } as never);
        expect(
          JSON.parse(captured[0] as string).event,
          `${field}=${value}`,
        ).toBe(event);
      }
    }
  });

  it("rejects an out-of-enum value, a string count and an unknown field", () => {
    const bad = [
      { event: "message_recall", recallOutcome: "CANARY-05" },
      {
        event: "message_recall",
        recallOutcome: "recalled",
        messageId: MESSAGE_ID,
      },
      { event: "contact_change", contactChange: "CANARY-05" },
      { event: "contact_change", changeOutcome: "CANARY-05" },
      { event: "contact_change", contactChange: "blocked", email: "a@b.test" },
      { event: "purge", purgeOutcome: "CANARY-05" },
      { event: "purge", purgedMessages: "4" },
      { event: "purge", purgedMessages: -1 },
      { event: "purge", purgedMessages: 1.5 },
      { event: "purge", expiredMessages: "CANARY-05" },
      { event: "purge", expiredRequests: -3 },
      { event: "purge", retriedNotifications: "1" },
    ];
    for (const event of bad) {
      captured.length = 0;
      logEvent(event as never);
      expect(captured).toEqual(['{"event":"log_rejected"}']);
    }
    expect(captured.join("\n")).not.toContain("CANARY-05");
  });
});

describe("phase-6 routes", () => {
  it("maps every invitation path to its own template", () => {
    const expected: Array<[string, string]> = [
      [`/i/${LINK_TOKEN}`, "/i/:token"],
      [`/i/${LINK_TOKEN}/code`, "/i/:token/:action"],
      [`/i/${LINK_TOKEN}/accepter`, "/i/:token/:action"],
      [`/i/${LINK_TOKEN}/refuser`, "/i/:token/:action"],
      [`/i/${LINK_TOKEN}/signaler`, "/i/:token/:action"],
      ["/invitation", "/invitation"],
      ["/invitation-fermee", "/invitation-fermee"],
      [`/premiers-pas/${INVITATION_ID}`, "/premiers-pas/:id"],
      [`/partager/${INVITATION_ID}`, "/partager/:id"],
      [`/partager/${INVITATION_ID}/retirer`, "/partager/:id/retirer"],
    ];
    for (const [path, template] of expected) {
      expect(routeTemplate(path), path).toBe(template);
    }
  });

  it("keeps the phase-3 invitation family and every earlier template", () => {
    expect(routeTemplate(`/invitations/${INVITATION_TOKEN}`)).toBe(
      "/invitations/:token",
    );
    expect(routeTemplate(`/invitations/${INVITATION_TOKEN}/accepter`)).toBe(
      "/invitations/:token/:action",
    );
    expect(routeTemplate("/contacts/invitations")).toBe(
      "/contacts/invitations",
    );
    expect(routeTemplate(`/contacts/${CONTACT_ID}`)).toBe("/contacts/:id");
    expect(routeTemplate(`/envois/${MESSAGE_ID}`)).toBe("/envois/:id");
    expect(routeTemplate(`/confirmer/${PENDING_ID}`)).toBe("/confirmer/:id");
    expect(routeTemplate("/installer")).toBe("/installer");
    expect(routeTemplate("/")).toBe("/");
  });

  it("keeps what only resembles an invitation path in 'other'", () => {
    for (const path of [
      "/i",
      "/i/",
      `/i/${LINK_TOKEN.slice(1)}`,
      `/i/${LINK_TOKEN}0`,
      `/i/${LINK_TOKEN.toUpperCase()}`,
      `/i/${LINK_TOKEN}/accepter/x`,
      `/i/${LINK_TOKEN}/inconnue`,
      "/i/CANARY7F3A91",
      "/invitation/x",
      "/invitation-fermee/x",
      "/premiers-pas",
      "/premiers-pas/",
      `/premiers-pas/${INVITATION_ID.slice(1)}`,
      `/premiers-pas/${INVITATION_ID}/x`,
      "/partager",
      `/partager/${INVITATION_ID}0`,
      `/partager/${INVITATION_ID}/autre`,
      `/partager/${INVITATION_ID.toUpperCase()}`,
      `/partager/${INVITATION_ID}/retirer/x`,
    ]) {
      expect(routeTemplate(path), path).toBe("other");
    }
  });

  it("never lets a token or an invitation id reach an http_request line", () => {
    for (const path of [
      `/i/${LINK_TOKEN}`,
      `/i/${LINK_TOKEN}/accepter`,
      `/premiers-pas/${INVITATION_ID}`,
      `/partager/${INVITATION_ID}`,
      `/partager/${INVITATION_ID}/retirer`,
    ]) {
      captured.length = 0;
      logEvent({
        event: "http_request",
        method: "GET",
        route: routeTemplate(path),
        status: 200,
        ms: 1,
      });
      const line = captured.join("\n");
      expect(line).not.toContain(LINK_TOKEN);
      expect(line).not.toContain(INVITATION_ID);
      expect(line).not.toContain("log_rejected");
    }
  });
});

describe("logEvent phase-6 events", () => {
  const accepted: Array<[string, Parameters<typeof logEvent>[0]]> = [
    [
      "invitation_create",
      { event: "invitation_create", inviteOutcome: "created" },
    ],
    [
      "invitation_step",
      {
        event: "invitation_step",
        inviteStep: "claim",
        stepOutcome: "changed",
      },
    ],
    [
      "invitation_maintenance",
      {
        event: "invitation_maintenance",
        expiredInvitations: 2,
        erasedInvitations: 1,
        purgedInvitations: 0,
        purgedReports: 3,
      },
    ],
    [
      "invitation_config",
      { event: "invitation_config", configProblem: "legal_unresolved" },
    ],
  ];
  for (const [name, event] of accepted) {
    it(`accepts ${name}`, () => {
      logEvent(event);
      expect(captured).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    });
  }

  it("accepts every value of the new enums", () => {
    const values: Array<[string, string, string[]]> = [
      [
        "invitation_create",
        "inviteOutcome",
        [
          "created",
          "replay",
          "exists",
          "accepted_awaiting",
          "held",
          "exists_withheld",
          "cap_day",
          "cap_young",
          "cap_open",
          "service",
          "closed",
          "invalid_address",
          "own_address",
        ],
      ],
      [
        "invitation_step",
        "inviteStep",
        [
          "code_request",
          "claim",
          "decline",
          "report",
          "retire",
          "confirm",
          "sender_decline",
          "backup_code",
        ],
      ],
      [
        "invitation_step",
        "stepOutcome",
        ["changed", "unchanged", "origin_refused", "rate_limited"],
      ],
      ["invitation_config", "configProblem", ["flag_off", "legal_unresolved"]],
    ];
    for (const [event, field, list] of values) {
      for (const value of list) {
        captured.length = 0;
        logEvent({ event, [field]: value } as never);
        expect(
          JSON.parse(captured[0] as string).event,
          `${field}=${value}`,
        ).toBe(event);
      }
    }
  });

  it("rejects an out-of-enum value, a string count and an unknown field", () => {
    const bad = [
      { event: "invitation_create", inviteOutcome: "CANARY-06" },
      { event: "invitation_step", inviteStep: "CANARY-06" },
      { event: "invitation_step", stepOutcome: "CANARY-06" },
      { event: "invitation_config", configProblem: "CANARY-06" },
      { event: "invitation_maintenance", expiredInvitations: "2" },
      { event: "invitation_maintenance", erasedInvitations: -1 },
      { event: "invitation_maintenance", purgedInvitations: 1.5 },
      { event: "invitation_maintenance", purgedReports: "CANARY-06" },
      {
        event: "invitation_create",
        inviteOutcome: "created",
        token: LINK_TOKEN,
      },
      {
        event: "invitation_create",
        inviteOutcome: "created",
        hint: "p***@gmail.com",
      },
      {
        event: "invitation_step",
        inviteStep: "claim",
        email: "canary7f3a91@relay.invalid",
      },
    ];
    for (const event of bad) {
      captured.length = 0;
      logEvent(event as never);
      expect(captured).toEqual(['{"event":"log_rejected"}']);
    }
    expect(captured.join("\n")).not.toContain("CANARY-06");
  });
});

describe("logEvent phase-8 reply fields (plan 08-01)", () => {
  it("accepts sendKind brief and reply and the two reply refusal outcomes", () => {
    const accepted: Array<Parameters<typeof logEvent>[0]> = [
      { event: "message_send", sendKind: "brief", sendOutcome: "sent" },
      { event: "message_send", sendKind: "reply", sendOutcome: "sent" },
      { event: "message_send", sendKind: "reply", sendOutcome: "duplicate" },
      {
        event: "message_send",
        sendKind: "reply",
        sendOutcome: "refused_reply_unavailable",
      },
      {
        event: "message_send",
        sendKind: "reply",
        sendOutcome: "refused_reply_not_accepted",
      },
    ];
    for (const event of accepted) {
      captured.length = 0;
      logEvent(event);
      expect(captured).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    }
  });

  it("rejects any other sendKind and any outcome outside the closed enum", () => {
    for (const bad of [
      { event: "message_send", sendKind: "forward" },
      { event: "message_send", sendKind: "msg_AbCdEfGhIjKlMnOpQrStUv" },
      { event: "message_send", sendKind: "CANARY-08" },
      { event: "message_send", sendOutcome: "refused_reply_blocked" },
    ]) {
      captured.length = 0;
      logEvent(bad as never);
      expect(captured).toEqual(['{"event":"log_rejected"}']);
    }
    expect(captured.join("\n")).not.toContain("CANARY-08");
  });

  it("adds no free-text field: an id, a size or a text smuggled beside sendKind is rejected", () => {
    for (const extra of [
      { replyTo: MESSAGE_ID },
      { text: "CANARY-08" },
      { sizeChars: 12 },
      { email: "canary@relay.invalid" },
    ]) {
      captured.length = 0;
      logEvent({
        event: "message_send",
        sendKind: "reply",
        sendOutcome: "sent",
        ...extra,
      } as never);
      expect(captured).toEqual(['{"event":"log_rejected"}']);
    }
  });
});

describe("logEvent phase-9 skill fields (plan 09-01)", () => {
  it("accepts sendKind skill beside the other kinds", () => {
    const event = {
      event: "message_send",
      sendKind: "skill",
      sendOutcome: "sent",
    } as const;
    logEvent(event);
    expect(captured).toHaveLength(1);
    expect(JSON.parse(captured[0] as string)).toEqual(event);
  });

  it("accepts the five skill events with their closed outcomes", () => {
    const accepted: Array<Parameters<typeof logEvent>[0]> = [
      ...(
        [
          "held",
          "refused_rule",
          "refused_contact",
          "refused_cap",
          "duplicate",
          "failed",
        ] as const
      ).map((skillShareOutcome) => ({
        event: "skill_share" as const,
        skillShareOutcome,
        surface: "tool" as const,
      })),
      {
        event: "skill_share",
        skillShareOutcome: "refused_rule",
        skillRule: "champ_de_pouvoir",
        surface: "web",
      },
      ...(
        [
          "installed",
          "refused",
          "already_decided",
          "not_found",
          "failed",
        ] as const
      ).map((skillInstallOutcome) => ({
        event: "skill_install" as const,
        skillInstallOutcome,
      })),
      { event: "skill_zip", skillZipOutcome: "served" },
      { event: "skill_zip", skillZipOutcome: "refused" },
      { event: "skill_withdraw", skillWithdrawOutcome: "withdrawn" },
      { event: "skill_withdraw", skillWithdrawOutcome: "already_closed" },
      { event: "skill_withdraw", skillWithdrawOutcome: "not_found" },
      { event: "skill_removed" },
    ];
    for (const event of accepted) {
      captured.length = 0;
      logEvent(event);
      expect(captured, JSON.stringify(event)).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    }
  });

  it("accepts every rule code of the validator and the web-only pas_skill_md, and nothing else", () => {
    for (const skillRule of [...SKILL_RULES, "pas_skill_md"]) {
      captured.length = 0;
      logEvent({
        event: "skill_share",
        skillShareOutcome: "refused_rule",
        skillRule,
        surface: "web",
      } as never);
      expect(JSON.parse(captured[0] as string).skillRule).toBe(skillRule);
    }
    for (const bad of ["trop_long", "CANARY-09", "Champ_De_Pouvoir", ""]) {
      captured.length = 0;
      logEvent({
        event: "skill_share",
        skillShareOutcome: "refused_rule",
        skillRule: bad,
      } as never);
      expect(captured).toEqual(['{"event":"log_rejected"}']);
    }
  });

  it("rejects an unknown outcome, an unknown surface and a free-text field, without echoing them", () => {
    for (const bad of [
      { event: "skill_share", skillShareOutcome: "sent" },
      { event: "skill_share", skillShareOutcome: "held", surface: "mobile" },
      { event: "skill_install", skillInstallOutcome: "refused_rule" },
      { event: "skill_zip", skillZipOutcome: "CANARY-09" },
      { event: "skill_withdraw", skillWithdrawOutcome: "recalled" },
      { event: "skill_removed", skillName: "CANARY-09" },
      { event: "skill_share", skillShareOutcome: "held", name: "CANARY-09" },
      { event: "skill_share", skillShareOutcome: "held", sizeBytes: 12 },
      { event: "message_send", sendKind: "skills" },
    ]) {
      captured.length = 0;
      logEvent(bad as never);
      expect(captured, JSON.stringify(bad)).toEqual([
        '{"event":"log_rejected"}',
      ]);
    }
    expect(captured.join("\n")).not.toContain("CANARY-09");
  });

  it("maps the skill routes to their four templates and keeps the look-alikes in 'other'", () => {
    const id = "sk_xxxxxxxxxxxxxxxxxxxxxx";
    expect(routeTemplate("/skills")).toBe("/skills");
    expect(routeTemplate("/skills/envoyer")).toBe("/skills/envoyer");
    expect(routeTemplate(`/skills/${id}`)).toBe("/skills/:id");
    expect(routeTemplate(`/skills/${id}/telecharger`)).toBe(
      "/skills/:id/:action",
    );
    expect(routeTemplate(`/skills/${id}/retiree`)).toBe("/skills/:id/:action");
    for (const path of [
      "/skills/",
      "/skills/x",
      "/skills/sk_short",
      "/skills/envoyer/x",
      `/skills/${id}/a/b`,
      "/skills/msg_AbCdEfGhIjKlMnOpQrStUv",
    ]) {
      expect(routeTemplate(path), path).toBe("other");
    }
    for (const template of [
      "/skills",
      "/skills/envoyer",
      "/skills/:id",
      "/skills/:id/:action",
    ]) {
      expect(ROUTE_TEMPLATES).toContain(template);
    }
    expect(ROUTE_TEMPLATES.at(-1)).toBe("other");
  });

  it("never lets a skill id reach an http_request line", () => {
    const id = "sk_AbCdEfGhIjKlMnOpQrStUv";
    logEvent({
      event: "http_request",
      method: "GET",
      route: routeTemplate(`/skills/${id}/telecharger`),
      status: 200,
      ms: 1,
    });
    expect(captured).toHaveLength(1);
    expect(captured[0]).not.toContain(id);
    expect(captured[0]).toContain("/skills/:id/:action");
  });
});

describe("logEvent phase-10 seam (plan 10-01)", () => {
  it("accepts sendKind version beside the other kinds and the three new send outcomes", () => {
    const accepted: Array<Parameters<typeof logEvent>[0]> = [
      { event: "message_send", sendKind: "version", sendOutcome: "sent" },
      { event: "message_send", sendKind: "version", sendOutcome: "duplicate" },
      {
        event: "message_send",
        sendKind: "version",
        sendOutcome: "refused_version_unavailable",
      },
      {
        event: "message_send",
        sendKind: "version",
        sendOutcome: "refused_version_identical",
      },
      {
        event: "message_send",
        sendKind: "brief",
        sendOutcome: "refused_option",
      },
    ];
    for (const event of accepted) {
      captured.length = 0;
      logEvent(event);
      expect(captured, JSON.stringify(event)).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    }
  });

  it("accepts toolOutcome superseded", () => {
    const event = { event: "tool_outcome", toolOutcome: "superseded" } as const;
    logEvent(event);
    expect(JSON.parse(captured[0] as string)).toEqual(event);
  });

  it("accepts the four events with their closed outcomes and integer counts", () => {
    const accepted: Array<Parameters<typeof logEvent>[0]> = [
      ...(
        [
          "created",
          "renamed",
          "members_set",
          "deleted",
          "refused_cap",
          "refused_name",
          "refused_member",
        ] as const
      ).map((listOutcome) => ({ event: "list_change" as const, listOutcome })),
      ...(
        [
          "held",
          "confirmed",
          "partial",
          "refused_changed",
          "refused_capacity",
          "refused_empty",
          "refused_unknown",
        ] as const
      ).map((listSendOutcome) => ({
        event: "list_send" as const,
        listSendOutcome,
      })),
      {
        event: "list_send",
        listSendOutcome: "partial",
        memberCount: 4,
        sentCount: 3,
      },
      { event: "list_send", listSendOutcome: "held", memberCount: 0 },
      { event: "read_once", readOnceOutcome: "consumed", surface: "tool" },
      { event: "read_once", readOnceOutcome: "already_read", surface: "web" },
      { event: "action_progress", progressOutcome: "marked" },
      { event: "action_progress", progressOutcome: "shared" },
      { event: "action_progress", progressOutcome: "unshared" },
    ];
    for (const event of accepted) {
      captured.length = 0;
      logEvent(event);
      expect(captured, JSON.stringify(event)).toHaveLength(1);
      expect(JSON.parse(captured[0] as string)).toEqual(event);
    }
  });

  it("rejects an outcome outside the closed enums and a non-integer or negative count", () => {
    for (const bad of [
      { event: "list_change", listOutcome: "listed" },
      { event: "list_send", listSendOutcome: "sent" },
      { event: "read_once", readOnceOutcome: "erased" },
      { event: "action_progress", progressOutcome: "ticked" },
      { event: "list_send", listSendOutcome: "held", memberCount: -1 },
      { event: "list_send", listSendOutcome: "held", memberCount: 1.5 },
      { event: "list_send", listSendOutcome: "held", sentCount: "3" },
      { event: "message_send", sendKind: "versions" },
      { event: "message_send", sendOutcome: "refused_version" },
      { event: "tool_outcome", toolOutcome: "superseded_by" },
    ]) {
      captured.length = 0;
      logEvent(bad as never);
      expect(captured, JSON.stringify(bad)).toEqual([
        '{"event":"log_rejected"}',
      ]);
    }
  });

  it("prints only log_rejected when a list name, a template id or an action text rides in any field", () => {
    const canary = "CANARY-10";
    const extras: Array<Record<string, unknown>> = [
      { listName: canary },
      { name: canary },
      { template: "passation" },
      { templateId: "freelance" },
      { action: canary },
      { actions: [canary] },
      { member: "membre@exemple.test" },
      { listId: LIST_ID },
      { listOutcome: canary },
      { surface: "passation" },
    ];
    for (const extra of extras) {
      captured.length = 0;
      logEvent({
        event: "list_change",
        listOutcome: "created",
        ...extra,
      } as never);
      expect(captured, JSON.stringify(extra)).toEqual([
        '{"event":"log_rejected"}',
      ]);
    }
    expect(captured.join("\n")).not.toContain(canary);
  });

  it("maps the list and composer routes to their four templates and keeps the look-alikes in 'other'", () => {
    expect(routeTemplate("/listes")).toBe("/listes");
    expect(routeTemplate("/briefs/nouveau")).toBe("/briefs/nouveau");
    expect(routeTemplate(`/listes/${LIST_ID}`)).toBe("/listes/:id");
    expect(routeTemplate(`/listes/${LIST_ID}/membres`)).toBe(
      "/listes/:id/:action",
    );
    expect(routeTemplate(`/listes/${LIST_ID}/supprimer`)).toBe(
      "/listes/:id/:action",
    );
    for (const path of [
      "/listes/",
      "/listes/x",
      "/listes/ls_short",
      `/listes/${LIST_ID}/a/b`,
      "/listes/msg_AbCdEfGhIjKlMnOpQrStUv",
      "/briefs",
      "/briefs/",
      "/briefs/nouveau/x",
      "/briefs/autre",
    ]) {
      expect(routeTemplate(path), path).toBe("other");
    }
    for (const template of [
      "/listes",
      "/listes/:id",
      "/listes/:id/:action",
      "/briefs/nouveau",
    ]) {
      expect(ROUTE_TEMPLATES).toContain(template);
    }
    expect(ROUTE_TEMPLATES.at(-1)).toBe("other");
  });

  it("never lets a list id reach an http_request line", () => {
    const id = "ls_AbCdEfGhIjKlMnOpQrStUv";
    logEvent({
      event: "http_request",
      method: "POST",
      route: routeTemplate(`/listes/${id}/membres`),
      status: 303,
      ms: 1,
    });
    expect(captured).toHaveLength(1);
    expect(captured[0]).not.toContain(id);
    expect(captured[0]).toContain("/listes/:id/:action");
  });
});

describe("logEvent phase-11 seam (plan 11-01)", () => {
  const KINDS = [
    "claude",
    "chatgpt",
    "lechat",
    "local",
    "other",
    "legacy",
  ] as const;

  it("accepts assistant, a closed enum, on authorize_decision and mcp_request", () => {
    for (const assistant of KINDS) {
      for (const event of [
        { event: "authorize_decision", decision: "approve", assistant },
        { event: "mcp_request", status: 200, assistant },
      ] as const) {
        captured.length = 0;
        logEvent(event);
        expect(captured, JSON.stringify(event)).toHaveLength(1);
        expect(JSON.parse(captured[0] as string)).toEqual(event);
      }
    }
  });

  it("prints only log_rejected when a host, a URL, a client name or an unknown assistant rides in that field", () => {
    for (const value of [
      "chatgpt.com",
      "https://chat.mistral.ai/oauth/callback",
      "Client Example",
      "gemini",
      "ChatGPT",
      "",
      "claude ",
    ]) {
      for (const event of ["authorize_decision", "mcp_request"] as const) {
        captured.length = 0;
        logEvent({ event, assistant: value } as never);
        expect(captured, `${event} ${JSON.stringify(value)}`).toEqual([
          '{"event":"log_rejected"}',
        ]);
      }
    }
  });

  it("maps the three assistant guides to their templates and keeps the look-alikes in 'other'", () => {
    expect(routeTemplate("/assistants")).toBe("/assistants");
    expect(routeTemplate("/assistants/chatgpt")).toBe("/assistants/chatgpt");
    expect(routeTemplate("/assistants/le-chat")).toBe("/assistants/le-chat");
    for (const path of [
      "/assistants/other",
      "/assistants/",
      "/assistants/chatgpt/x",
      "/assistants/le-chat/",
      "/assistants/lechat",
      "/assistant",
      "/assistants/mistral",
    ]) {
      expect(routeTemplate(path), path).toBe("other");
    }
    for (const template of [
      "/assistants",
      "/assistants/chatgpt",
      "/assistants/le-chat",
    ]) {
      expect(ROUTE_TEMPLATES).toContain(template);
    }
  });

  it("logs the three guide routes without log_rejected", () => {
    for (const route of [
      "/assistants",
      "/assistants/chatgpt",
      "/assistants/le-chat",
    ] as const) {
      captured.length = 0;
      logEvent({ event: "http_request", method: "GET", route, status: 200 });
      expect(JSON.parse(captured[0] as string).route).toBe(route);
    }
  });
});
