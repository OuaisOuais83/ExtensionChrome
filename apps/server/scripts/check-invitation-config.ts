// Production configuration check of the invitation flag (plan 06-01, decision P13, owner decision
// 2026-11-30). Reads the production vars of wrangler.jsonc next to this script and exits 1 when
// they would open invitations with an unresolved legal value, so the flag cannot be turned on
// before the two legal values are filled. Run by smoke-local.sh; also runnable by hand before a
// deploy: node apps/server/scripts/check-invitation-config.ts
//
// Erasable TypeScript only (run directly by Node, like smoke.ts) and node: built-ins only. Prints
// no value other than the flag itself.
import { readFileSync } from "node:fs";
import { join } from "node:path";

function fail(reason: string): never {
  console.error(`invitation config: ${reason}`);
  process.exit(1);
}

const path = join(import.meta.dirname, "..", "wrangler.jsonc");

let vars: Record<string, unknown>;
try {
  // Only full-line // comments are dropped: a // inside a string (a URL) stays intact.
  const text = readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
  const parsed = JSON.parse(text) as { vars?: Record<string, unknown> };
  vars = parsed.vars ?? {};
} catch {
  fail("unreadable");
}

const flag = vars.INVITATIONS_ENABLED;
if (typeof flag !== "string") {
  fail("flag missing");
}

function unresolved(value: unknown): boolean {
  return (
    typeof value !== "string" || value.trim() === "" || value.includes("{")
  );
}

if (
  flag === "true" &&
  (unresolved(vars.LEGAL_RESPONSABLE) || unresolved(vars.LEGAL_CONTACT_RGPD))
) {
  fail("legal values unresolved");
}

console.log(`invitation config OK (flag ${flag})`);
