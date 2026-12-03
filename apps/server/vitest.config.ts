import { createHash, webcrypto } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations(
  path.join(import.meta.dirname, "migrations"),
);

// workerd has no file system: the Node side of the config hashes the public/ sources and reads
// wrangler.jsonc, and the static-assets test compares them with what the Worker serves.
function publicHashes(dir: string, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      Object.assign(out, publicHashes(full, `${prefix}/${name}`));
    } else {
      out[`${prefix}/${name}`] = createHash("sha256")
        .update(readFileSync(full))
        .digest("hex");
    }
  }
  return out;
}
const PUBLIC_SHA256 = publicHashes(path.join(import.meta.dirname, "public"));
const WRANGLER_CONFIG = readFileSync(
  path.join(import.meta.dirname, "wrangler.jsonc"),
  "utf8",
);

// Test-only VAPID pair, generated fresh at every config load: no key is committed (decision N9).
async function testVapidPair(): Promise<{
  publicKey: string;
  privateKey: string;
}> {
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const raw = await webcrypto.subtle.exportKey("raw", pair.publicKey);
  const jwk = await webcrypto.subtle.exportKey("jwk", pair.privateKey);
  return {
    publicKey: Buffer.from(raw).toString("base64url"),
    privateKey: String(jwk.d),
  };
}
const VAPID = await testVapidPair();

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          PUBLIC_BASE_URL: "http://localhost:8787",
          BETTER_AUTH_SECRET: "test-secret-CANARY7F3A91-0123456789abcdef",
          EMAIL_TRANSPORT: "test",
          EMAIL_FROM: "Relay <connexion@relay.invalid>",
          GOOGLE_CLIENT_ID: "test-google-client.apps.googleusercontent.com",
          GOOGLE_CLIENT_SECRET: "test-google-secret-CANARY7F3A91",
          RESEND_API_KEY: "",
          // "on" keeps the phase-1 spike tests; the production tool list (off) is tested
          // in-process in test/spike-gate.test.ts.
          SPIKE_TOOLS: "on",
          // test-only keyring
          VAULT_KEYRING: JSON.stringify({
            current: "t1",
            keys: { t1: "q7n8jQNT7oN98TLQM6j_LF3x1wUUnGy0cfXuFUdMZTE" },
          }),
          // test-only Web Push configuration, regenerated per run
          VAPID_PUBLIC_KEY: VAPID.publicKey,
          VAPID_PRIVATE_KEY: VAPID.privateKey,
          VAPID_SUBJECT: "https://relay.invalid",
          // test-only invitation configuration (phase 6): the flag is open here, never in production
          INVITATION_SECRET:
            "test-invitation-secret-CANARY7F3A91-0123456789abcdef",
          INVITATIONS_ENABLED: "true",
          LEGAL_RESPONSABLE: "Responsable de test",
          LEGAL_CONTACT_RGPD: "donnees@relay.invalid",
          // test-only site configuration (phase 7, decision B7): the hosts of production, and the
          // four publisher values pinned to "" so that no test depends on a deploy-time value;
          // the resolved state is tested in-process with a copy of the environment.
          SITE_BASE_URL: "https://hopbrief.com",
          SITE_HOSTS: "hopbrief.com,www.hopbrief.com",
          LEGAL_PUBLISHER: "",
          LEGAL_ADDRESS: "",
          LEGAL_DIRECTOR: "",
          LEGAL_CONTACT_EMAIL: "",
          // Deliberate regeneration of the tool-surface goldens (test/helpers/golden.ts): off unless
          // the developer sets UPDATE_GOLDEN=1 on the Node side.
          UPDATE_GOLDEN: process.env.UPDATE_GOLDEN === "1" ? "1" : "",
          TEST_MIGRATIONS: migrations,
          TEST_PUBLIC_SHA256: JSON.stringify(PUBLIC_SHA256),
          TEST_WRANGLER_CONFIG: WRANGLER_CONFIG,
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/apply-migrations.ts"],
  },
});
