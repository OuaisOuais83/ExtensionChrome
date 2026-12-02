// Wave 0 of phase 7 (plan 07-01): a typed, running proof that every phase-2 to phase-6 seam the
// identity phase renders from exists under the name and path recorded in the « Interface
// reconciliation » table of 07-01-SUMMARY.md. Phase 7 restyles every page as built and builds a
// landing page from the same components, so what matters here is the page shell, the components,
// the durations and the sentences it quotes, the invitation switch, the redirect allow-list and the
// one class-set definition. Imports are by actual path: typecheck fails if one disappears. The file
// keeps the name the phase-7 plans use (phase-N seams used by phase N+1).
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import { describe, expect, it } from "vitest";
import { isSameOriginPost } from "../src/auth/internal.ts";
import { safeNext } from "../src/auth/next-url.ts";
import {
  openInClaudePhrase,
  openInClaudeUrl,
} from "../src/core/claude-link.ts";
import { invitationsOpen, legalValues } from "../src/core/invite/config.ts";
import { fmtDuration, TAINT_TTL_MS } from "../src/core/policy/egress.ts";
import { MESSAGE_TTL_MS } from "../src/core/send-message.ts";
import { ROUTE_TEMPLATES, routeTemplate } from "../src/log.ts";
import { FREE_PLAN_SENTENCE } from "../src/pages/installer.tsx";
import { STATIC_PATHS, staticAssets } from "../src/static-assets.ts";
import {
  Button,
  Card,
  CommandBlock,
  CopyField,
  DefinitionList,
  Details,
  Icon,
  Tag,
  UntrustedBlock,
  UntrustedInline,
} from "../src/ui/components.tsx";
import { navContextMiddleware } from "../src/ui/nav-context.ts";
import { OpenInClaude } from "../src/ui/open-in-claude.tsx";
import {
  CSP_PAGE,
  fmtInt,
  fr,
  NAV_ITEMS,
  Page,
  pageHeaders,
  plural,
  renderPage,
  renderStatus,
  StatusPage,
} from "../src/ui/page.tsx";
import {
  CURRENT_CSS_CLASSES,
  classSetOf,
  PHASE6_CSS_CLASSES,
  PHASE7_CSS_CLASSES,
  PHASE8_CSS_CLASSES,
  PHASE9_CSS_CLASSES,
} from "./helpers/css-classes.ts";
import { BASE } from "./helpers/oauth-flow.ts";

describe("phase-2 to phase-6 interfaces named in the reconciliation table", () => {
  it("exports each function and component under its actual name", () => {
    const functions = {
      // page shell (src/ui/page.tsx)
      Page,
      StatusPage,
      renderPage,
      renderStatus,
      pageHeaders,
      fr,
      fmtInt,
      plural,
      // components (src/ui/components.tsx, src/ui/open-in-claude.tsx)
      Button,
      Card,
      CommandBlock,
      CopyField,
      DefinitionList,
      Details,
      Icon,
      Tag,
      UntrustedBlock,
      UntrustedInline,
      OpenInClaude,
      // request-scoped navigation, static files, routes, redirect rules
      navContextMiddleware,
      routeTemplate,
      isSameOriginPost,
      safeNext,
      staticAssets: staticAssets.fetch,
      // durations, invitation switch, fixed phrase of « Ouvrir dans Claude »
      fmtDuration,
      invitationsOpen,
      legalValues,
      openInClaudePhrase,
      openInClaudeUrl,
    };
    for (const [name, value] of Object.entries(functions)) {
      expect(typeof value, name).toBe("function");
    }
  });

  it("keeps the shell constants phase 7 replaces on purpose", () => {
    expect(CSP_PAGE).toContain("style-src 'self'");
    expect(CSP_PAGE).toContain("form-action 'self'");
    expect(NAV_ITEMS.map((item) => item.key)).toEqual([
      "messages",
      "envoyes",
      "contacts",
      "installer",
      "appareils",
      "securite",
      "connexion",
      "deconnexion",
    ]);
    expect(STATIC_PATHS).toContain("/assets/relay.css");
    expect(STATIC_PATHS).toContain("/assets/favicon.svg");
  });

  it("answers the CTA target of the landing: safeNext keeps /installer and refuses anything else outside the allow-list (D106)", () => {
    expect(safeNext("/installer")).toBe("/installer");
    expect(safeNext("//evil.example/x")).toBe("/installer");
    expect(safeNext("https://evil.example/")).toBe("/installer");
  });

  it("holds the durations the landing and the confidentiality statement quote", () => {
    // Recorded in the reconciliation table, « Facts ».
    expect(fmtDuration(TAINT_TTL_MS)).toBe("2 heures");
    expect(MESSAGE_TTL_MS / 86_400_000).toBe(30);
    expect(Number.isInteger(MESSAGE_TTL_MS / 86_400_000)).toBe(true);
  });

  it("holds the confidentiality statement without an em or en dash (D110 and D117 agree)", () => {
    expect(CONFIDENTIALITY_STATEMENT_FR.length).toBeGreaterThan(0);
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toMatch(/[–—]/);
    expect(CONFIDENTIALITY_STATEMENT_FR).toContain(
      "chiffré en transit et au repos",
    );
  });

  it("holds the Free-plan sentence of the UI-SPEC FAQ 1 row in its one constant (D110)", () => {
    expect(FREE_PLAN_SENTENCE).toBe(
      "Sur le plan gratuit de Claude, un seul connecteur personnalisé est possible. Si vous en avez déjà un, il faudra le retirer pour ajouter celui-ci.",
    );
  });

  it("reads the invitation switch and the phase-6 legal names from the bindings", () => {
    // The vitest bindings open the switch; production keeps INVITATIONS_ENABLED "false".
    expect(typeof invitationsOpen(env)).toBe("boolean");
    expect(legalValues(env)).toEqual({
      responsable: "Responsable de test",
      contactRgpd: "donnees@relay.invalid",
    });
    expect(invitationsOpen({ ...env, INVITATIONS_ENABLED: "false" })).toBe(
      false,
    );
  });

  it("ends the route templates with « other » and names the phase-6 routes", () => {
    expect(ROUTE_TEMPLATES.at(-1)).toBe("other");
    for (const template of [
      "/i/:token",
      "/invitation",
      "/premiers-pas/:id",
      "/partager/:id",
    ]) {
      expect(ROUTE_TEMPLATES, template).toContain(template);
    }
    expect(routeTemplate("/nope")).toBe("other");
  });
});

describe("the stylesheet class set has one definition", () => {
  it("declares phase 7 on top of the as-built phase-6 set, sorted and without duplicates", () => {
    // Phase 8 declares its own classes in PHASE8_CSS_CLASSES (additive edit of plan 08-04).
    expect([...CURRENT_CSS_CLASSES]).toEqual(
      [
        ...new Set([
          ...PHASE6_CSS_CLASSES,
          ...PHASE7_CSS_CLASSES,
          ...PHASE8_CSS_CLASSES,
          ...PHASE9_CSS_CLASSES,
        ]),
      ].sort(),
    );
    expect(new Set(CURRENT_CSS_CLASSES).size).toBe(CURRENT_CSS_CLASSES.length);
    // 07-01 adds nothing: every phase-7 plan that adds a class appends it to PHASE7_CSS_CLASSES.
  });

  it("serves /assets/relay.css with exactly that class set", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    expect(classSetOf(await response.text())).toEqual(CURRENT_CSS_CLASSES);
  });
});
