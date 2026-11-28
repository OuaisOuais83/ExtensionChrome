import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          PUBLIC_BASE_URL: "http://localhost:8787",
          SPIKE_ACCESS_CODE: "test-access-code-CANARY7F3A91",
          SPIKE_ACCOUNT_EMAIL: "canary7f3a91@relay.invalid",
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
  },
});
