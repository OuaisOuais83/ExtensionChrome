// Deploy check of the site configuration (plan 07-01, UI-SPEC D101 and D107, threats T-07-01 and
// T-07-02). Reads the wrangler.jsonc next to this script, or the file given as the first argument,
// and exits 1 when
// - the apex or www would be routed while one of the four LEGAL_* publisher values is unresolved
//   (the legal notice of a public page must name its publisher),
// - SITE_HOSTS lists the connector host (app.hopbrief.com would answer as the landing page),
// - the host of SITE_BASE_URL is not one of the site hosts.
// Run by hand before every deploy, and by the site checks of plans 07-09 and 07-10:
//   node apps/server/scripts/check-site-config.ts [path/to/wrangler.jsonc]
//
// Erasable TypeScript only (run directly by Node, like check-invitation-config.ts); node: built-ins
// and src/site/config.ts, which itself imports nothing. Prints one line and never a value.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { siteDeployProblems, siteRoutesPresent } from "../src/site/config.ts";

function fail(reason: string): never {
  console.error(`site config: ${reason}`);
  process.exit(1);
}

const path =
  process.argv[2] ?? join(import.meta.dirname, "..", "wrangler.jsonc");

let vars: Record<string, string>;
let routes: unknown[];
try {
  // Only full-line // comments are dropped: a // inside a string (a URL) stays intact.
  const text = readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
  const parsed = JSON.parse(text) as {
    vars?: Record<string, string>;
    routes?: unknown[];
  };
  vars = parsed.vars ?? {};
  routes = parsed.routes ?? [];
} catch {
  fail("unreadable");
}

const REASONS = {
  legal_unresolved: "legal values unresolved",
  app_host_listed: "app host listed",
  site_base_not_listed: "site base not listed",
} as const;

const [first] = siteDeployProblems(vars, routes);
if (first !== undefined) {
  fail(REASONS[first]);
}

console.log(
  `site config OK (apex routes: ${siteRoutesPresent(vars, routes) ? "yes" : "no"})`,
);
