// The site configuration of phase 7 (plan 07-01; UI-SPEC D101 and D107, decisions B2 and B7).
//
// The public site (the landing page and the legal notice) answers on hosts of its own, alongside
// the application host. This file only reads configuration: which hosts are site hosts, which one
// is canonical, which publisher values the legal notice needs, and what a deploy must refuse. It
// routes nothing.
//
// Two rules that are never relaxed:
// - The site hosts never include the connector host (PUBLIC_BASE_URL). An entry equal to it is
//   ignored, so a configuration mistake cannot turn the application host into the landing page and
//   break /mcp, OAuth and sign-in for everyone (threat T-07-02). The deploy check reports it.
// - The apex and www are routed only once the four publisher values are filled (owner decision
//   2026-12-01 through the UI-SPEC D107): the legal notice of a public page must name its
//   publisher. The deploy check refuses an apex or www route otherwise (threat T-07-01).
//
// Erasable TypeScript only and no import statement at all: scripts/check-site-config.ts imports this
// file through Node's type stripping, outside the Worker bundle.

// The text a not-yet-filled publisher field shows on the legal page, never anywhere else.
export const PLACEHOLDER_FR = "[À COMPLÉTER PAR LE PORTEUR]";

// Structural input: the generated Env satisfies it, and so does the `vars` object of wrangler.jsonc.
export interface SiteEnv {
  PUBLIC_BASE_URL?: string;
  SITE_BASE_URL?: string;
  SITE_HOSTS?: string;
  LEGAL_PUBLISHER?: string;
  LEGAL_ADDRESS?: string;
  LEGAL_DIRECTOR?: string;
  LEGAL_CONTACT_EMAIL?: string;
  // Owner waiver (2026-12-02): the owner chose to publish the landing before filling the publisher
  // values. While it is set, routing the site hosts is allowed with unresolved values; the footer
  // hides « Mentions légales » until the four values are resolved.
  SITE_LEGAL_WAIVER?: string;
}

export type SiteHostKind = "canonical" | "alias";

export type SiteDeployProblem =
  | "legal_unresolved"
  | "app_host_listed"
  | "site_base_not_listed";

export const PUBLISHER_FIELDS = [
  "LEGAL_PUBLISHER",
  "LEGAL_ADDRESS",
  "LEGAL_DIRECTOR",
  "LEGAL_CONTACT_EMAIL",
] as const;

export type PublisherField = (typeof PUBLISHER_FIELDS)[number];

// `host` of a URL (hostname and port, lower case), or null for anything that is not an absolute URL.
function hostOf(value: string | URL | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  try {
    const host = new URL(value).host.toLowerCase();
    return host === "" ? null : host;
  } catch {
    return null;
  }
}

// The configured entries, trimmed and in lower case, before the connector host is taken out.
function listedHosts(env: SiteEnv): string[] {
  return (env.SITE_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "");
}

// The site hosts: SITE_HOSTS without the connector host. Empty or absent means the site is off.
export function siteHosts(env: SiteEnv): string[] {
  const app = hostOf(env.PUBLIC_BASE_URL);
  return listedHosts(env).filter((host) => host !== app);
}

// What a request URL is for the site: its canonical host, an alias that gets a 301 to the canonical
// base, or null (not a site host: the application, or an unknown host). Fails closed: a missing or
// unreadable base URL, an unreadable request URL or an empty list answer null.
export function siteHostKind(
  env: SiteEnv,
  url: string | URL,
): SiteHostKind | null {
  const canonical = hostOf(env.SITE_BASE_URL);
  const host = hostOf(url);
  if (canonical === null || host === null) {
    return null;
  }
  if (canonical === hostOf(env.PUBLIC_BASE_URL)) {
    return null;
  }
  if (!siteHosts(env).includes(host)) {
    return null;
  }
  return host === canonical ? "canonical" : "alias";
}

// The four values the legal notice names, trimmed; an absent binding reads as empty.
export function publisherValues(env: SiteEnv): {
  publisher: string;
  address: string;
  director: string;
  contactEmail: string;
} {
  return {
    publisher: (env.LEGAL_PUBLISHER ?? "").trim(),
    address: (env.LEGAL_ADDRESS ?? "").trim(),
    director: (env.LEGAL_DIRECTOR ?? "").trim(),
    contactEmail: (env.LEGAL_CONTACT_EMAIL ?? "").trim(),
  };
}

// A value is resolved when it is filled and holds neither « { » (an unreplaced {PLACEHOLDER}) nor
// « [À » (the visible placeholder of the legal page).
function isResolved(value: string): boolean {
  return value !== "" && !value.includes("{") && !value.includes("[À");
}

// The names of the publisher fields that are still empty, braced or bracketed, in the order of
// PUBLISHER_FIELDS.
export function unresolvedPublisherFields(env: SiteEnv): PublisherField[] {
  const values = publisherValues(env);
  const byField: Record<PublisherField, string> = {
    LEGAL_PUBLISHER: values.publisher,
    LEGAL_ADDRESS: values.address,
    LEGAL_DIRECTOR: values.director,
    LEGAL_CONTACT_EMAIL: values.contactEmail,
  };
  return PUBLISHER_FIELDS.filter((field) => !isResolved(byField[field]));
}

export function publisherResolved(env: SiteEnv): boolean {
  return unresolvedPublisherFields(env).length === 0;
}

// The host of a route of wrangler.jsonc: a string, or an object with a `pattern`. A scheme, a path and
// a wildcard path are dropped, so « hopbrief.com/* » is the host « hopbrief.com ».
function routeHost(route: unknown): string | null {
  const pattern =
    typeof route === "string"
      ? route
      : typeof route === "object" && route !== null && "pattern" in route
        ? (route as { pattern: unknown }).pattern
        : null;
  if (typeof pattern !== "string") {
    return null;
  }
  const host = pattern
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split("/")[0];
  return host === undefined || host === "" ? null : host;
}

// True when a route of the list is a site host (apex or www).
export function siteRoutesPresent(
  env: SiteEnv,
  routes: readonly unknown[],
): boolean {
  const hosts = siteHosts(env);
  return routes.some((route) => {
    const host = routeHost(route);
    return host !== null && hosts.includes(host);
  });
}

// What a deploy must refuse, in the order the check script reports it:
// - legal_unresolved: a site host is routed while a publisher value is unresolved;
// - app_host_listed: SITE_HOSTS lists the connector host;
// - site_base_not_listed: the host of SITE_BASE_URL is not one of the site hosts.
export function siteDeployProblems(
  env: SiteEnv,
  routes: readonly unknown[],
): SiteDeployProblem[] {
  const problems: SiteDeployProblem[] = [];
  const waived = (env.SITE_LEGAL_WAIVER ?? "").trim() !== "";
  if (siteRoutesPresent(env, routes) && !publisherResolved(env) && !waived) {
    problems.push("legal_unresolved");
  }
  const app = hostOf(env.PUBLIC_BASE_URL);
  if (app !== null && listedHosts(env).includes(app)) {
    problems.push("app_host_listed");
  }
  const base = hostOf(env.SITE_BASE_URL);
  if (
    listedHosts(env).length > 0 &&
    (base === null || !siteHosts(env).includes(base))
  ) {
    problems.push("site_base_not_listed");
  }
  return problems;
}
