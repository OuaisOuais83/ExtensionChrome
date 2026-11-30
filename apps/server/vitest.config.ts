import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations(
  path.join(import.meta.dirname, "migrations"),
);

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
          // test-only keyring
          VAULT_KEYRING: JSON.stringify({
            current: "t1",
            keys: { t1: "q7n8jQNT7oN98TLQM6j_LF3x1wUUnGy0cfXuFUdMZTE" },
          }),
          TEST_MIGRATIONS: migrations,
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/apply-migrations.ts"],
  },
});
