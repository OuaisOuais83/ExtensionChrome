// The site configuration of phase 7 (plan 07-01, UI-SPEC D101 and D107, decisions B2 and B7): which
// hosts are site hosts, which one is canonical, which publisher values the legal notice needs, and
// what a deploy must refuse. The functions are pure (no Worker needed); the bound environment is
// checked last. The connector host can never be a site host (threat T-07-02), and the apex or www
// cannot be routed while a publisher value is unresolved (threat T-07-01).
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  PLACEHOLDER_FR,
  publisherResolved,
  publisherValues,
  siteDeployProblems,
  siteHostKind,
  siteHosts,
  unresolvedPublisherFields,
} from "../src/site/config.ts";

const PRODUCTION = {
  PUBLIC_BASE_URL: "https://app.hopbrief.com",
  SITE_BASE_URL: "https://hopbrief.com",
  SITE_HOSTS: "hopbrief.com,www.hopbrief.com",
  LEGAL_PUBLISHER: "",
  LEGAL_ADDRESS: "",
  LEGAL_DIRECTOR: "",
  LEGAL_CONTACT_EMAIL: "",
};

const FILLED = {
  ...PRODUCTION,
  LEGAL_PUBLISHER: "Exemple SAS",
  LEGAL_ADDRESS: "1 rue de l'Exemple, 75001 Paris",
  LEGAL_DIRECTOR: "Camille Exemple",
  LEGAL_CONTACT_EMAIL: "contact@exemple.invalid",
};

const APP_ROUTE = { pattern: "app.hopbrief.com", custom_domain: true };
const APEX_ROUTE = { pattern: "hopbrief.com", custom_domain: true };
const WWW_ROUTE = { pattern: "www.hopbrief.com", custom_domain: true };

describe("siteHostKind", () => {
  it("tells the canonical host, an alias, and everything else", () => {
    expect(siteHostKind(PRODUCTION, "https://hopbrief.com/x")).toBe(
      "canonical",
    );
    expect(siteHostKind(PRODUCTION, "https://www.hopbrief.com/")).toBe("alias");
    expect(siteHostKind(PRODUCTION, "https://app.hopbrief.com/mcp")).toBeNull();
    expect(siteHostKind(PRODUCTION, "https://evil.example/")).toBeNull();
    expect(siteHostKind(PRODUCTION, new URL("https://hopbrief.com/"))).toBe(
      "canonical",
    );
  });

  it("trims entries and compares in lower case", () => {
    const loose = {
      ...PRODUCTION,
      SITE_HOSTS: " HopBrief.com , WWW.hopbrief.COM ",
    };
    expect(siteHostKind(loose, "https://hopbrief.com/")).toBe("canonical");
    expect(siteHostKind(loose, "https://www.hopbrief.com/")).toBe("alias");
    expect(siteHosts(loose)).toEqual(["hopbrief.com", "www.hopbrief.com"]);
  });

  it("compares the host with its port", () => {
    const local = {
      PUBLIC_BASE_URL: "http://localhost:8787",
      SITE_BASE_URL: "http://localhost:8788",
      SITE_HOSTS: "localhost:8788",
    };
    expect(siteHostKind(local, "http://localhost:8788/")).toBe("canonical");
    expect(siteHostKind(local, "http://localhost:8787/")).toBeNull();
    expect(siteHostKind(local, "http://localhost/")).toBeNull();
  });

  it("is off, for every URL, when SITE_HOSTS is empty or absent", () => {
    for (const hosts of ["", "  ", undefined]) {
      const off = { ...PRODUCTION, SITE_HOSTS: hosts };
      expect(
        siteHostKind(off, "https://hopbrief.com/"),
        String(hosts),
      ).toBeNull();
      expect(siteHosts(off), String(hosts)).toEqual([]);
    }
  });

  it("fails closed when the base URL is missing or unreadable", () => {
    expect(
      siteHostKind(
        { ...PRODUCTION, SITE_BASE_URL: undefined },
        "https://hopbrief.com/",
      ),
    ).toBeNull();
    expect(
      siteHostKind(
        { ...PRODUCTION, SITE_BASE_URL: "not a url" },
        "https://hopbrief.com/",
      ),
    ).toBeNull();
    expect(siteHostKind(PRODUCTION, "not a url")).toBeNull();
  });

  it("never treats the connector host as a site host, even when it is listed (T-07-02)", () => {
    const mistaken = {
      ...PRODUCTION,
      SITE_HOSTS: "hopbrief.com,www.hopbrief.com,app.hopbrief.com",
    };
    expect(siteHostKind(mistaken, "https://app.hopbrief.com/mcp")).toBeNull();
    expect(siteHostKind(mistaken, "https://app.hopbrief.com/")).toBeNull();
    expect(siteHosts(mistaken)).toEqual(["hopbrief.com", "www.hopbrief.com"]);
    expect(siteDeployProblems(mistaken, [APP_ROUTE])).toContain(
      "app_host_listed",
    );
    // Even a base URL that points at the connector host never makes it a site host.
    const worse = {
      ...PRODUCTION,
      SITE_BASE_URL: "https://app.hopbrief.com",
      SITE_HOSTS: "app.hopbrief.com",
    };
    expect(siteHostKind(worse, "https://app.hopbrief.com/")).toBeNull();
  });
});

describe("publisher values", () => {
  it("trims the four values", () => {
    expect(
      publisherValues({
        LEGAL_PUBLISHER: "  Exemple SAS ",
        LEGAL_ADDRESS: " 1 rue ",
        LEGAL_DIRECTOR: "\tCamille\n",
        LEGAL_CONTACT_EMAIL: " a@b.invalid ",
      }),
    ).toEqual({
      publisher: "Exemple SAS",
      address: "1 rue",
      director: "Camille",
      contactEmail: "a@b.invalid",
    });
    expect(publisherValues({})).toEqual({
      publisher: "",
      address: "",
      director: "",
      contactEmail: "",
    });
  });

  it("lists the empty, braced and bracketed values as unresolved", () => {
    expect(unresolvedPublisherFields(PRODUCTION)).toEqual([
      "LEGAL_PUBLISHER",
      "LEGAL_ADDRESS",
      "LEGAL_DIRECTOR",
      "LEGAL_CONTACT_EMAIL",
    ]);
    expect(
      unresolvedPublisherFields({
        ...FILLED,
        LEGAL_ADDRESS: "{ADRESSE}",
        LEGAL_DIRECTOR: "[À COMPLÉTER PAR LE PORTEUR]",
      }),
    ).toEqual(["LEGAL_ADDRESS", "LEGAL_DIRECTOR"]);
    expect(unresolvedPublisherFields(FILLED)).toEqual([]);
  });

  it("is resolved only when nothing is unresolved", () => {
    expect(publisherResolved(PRODUCTION)).toBe(false);
    expect(publisherResolved({ ...FILLED, LEGAL_ADDRESS: "  " })).toBe(false);
    expect(publisherResolved(FILLED)).toBe(true);
  });

  it("has the one placeholder of the legal notice", () => {
    expect(PLACEHOLDER_FR).toBe("[À COMPLÉTER PAR LE PORTEUR]");
  });
});

describe("siteDeployProblems", () => {
  it("accepts the production values with only the app route", () => {
    expect(siteDeployProblems(PRODUCTION, [APP_ROUTE])).toEqual([]);
    expect(siteDeployProblems(PRODUCTION, [])).toEqual([]);
  });

  it("refuses an apex or www route while a publisher value is unresolved (T-07-01)", () => {
    for (const route of [
      APEX_ROUTE,
      WWW_ROUTE,
      { pattern: "hopbrief.com/*" },
    ]) {
      expect(siteDeployProblems(PRODUCTION, [APP_ROUTE, route])).toEqual([
        "legal_unresolved",
      ]);
    }
    expect(
      siteDeployProblems(
        { ...FILLED, LEGAL_DIRECTOR: "[À COMPLÉTER PAR LE PORTEUR]" },
        [APEX_ROUTE],
      ),
    ).toEqual(["legal_unresolved"]);
  });

  it("accepts the same routes once the four values are filled", () => {
    expect(
      siteDeployProblems(FILLED, [APP_ROUTE, APEX_ROUTE, WWW_ROUTE]),
    ).toEqual([]);
  });

  it("does not take the app route for a site route", () => {
    expect(siteDeployProblems(PRODUCTION, ["app.hopbrief.com"])).toEqual([]);
  });

  it("reports a base URL that is not in the host list", () => {
    expect(
      siteDeployProblems({ ...PRODUCTION, SITE_HOSTS: "www.hopbrief.com" }, [
        APP_ROUTE,
      ]),
    ).toEqual(["site_base_not_listed"]);
  });
});

describe("the bound environment of the tests (decision B7)", () => {
  it("carries the site vars and four empty publisher values", () => {
    expect(env.SITE_BASE_URL).toBe("https://hopbrief.com");
    expect(env.SITE_HOSTS).toBe("hopbrief.com,www.hopbrief.com");
    expect(env.LEGAL_PUBLISHER).toBe("");
    expect(env.LEGAL_ADDRESS).toBe("");
    expect(env.LEGAL_DIRECTOR).toBe("");
    expect(env.LEGAL_CONTACT_EMAIL).toBe("");
    expect(publisherResolved(env)).toBe(false);
  });

  it("never lists the test connector host as a site host", () => {
    expect(siteHostKind(env, `${env.PUBLIC_BASE_URL}/mcp`)).toBeNull();
    expect(siteHostKind(env, "https://hopbrief.com/")).toBe("canonical");
  });
});
