// The static files ship inside the Worker bundle (no Workers Static Assets binding): same bytes
// as public/, same Content-Type and headers as the former public/_headers, GET and HEAD only.

import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { STATIC_PATHS, staticAssets } from "../src/static-assets.ts";

const BASE = "http://localhost:8787";
const bindings = env as unknown as Record<string, string>;
// SHA-256 of every file under public/, computed by vitest.config.ts (workerd has no file system).
const PUBLIC_SHA256: Record<string, string> = JSON.parse(
  bindings.TEST_PUBLIC_SHA256 ?? "{}",
);

async function sha256(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", view);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

const REVALIDATE = "public, max-age=3600, must-revalidate";
const IMMUTABLE = "public, max-age=31536000, immutable";

const EXPECTED: Record<
  string,
  { type: string; cache: string; nosniff: boolean }
> = {
  "/assets/relay.css": {
    type: "text/css; charset=utf-8",
    cache: REVALIDATE,
    nosniff: true,
  },
  "/assets/favicon.svg": {
    type: "image/svg+xml",
    cache: REVALIDATE,
    nosniff: true,
  },
  "/assets/fonts/geist-sans-1.9.2.woff2": {
    type: "font/woff2",
    cache: IMMUTABLE,
    nosniff: false,
  },
  "/assets/fonts/geist-mono-regular-1.9.2.woff2": {
    type: "font/woff2",
    cache: IMMUTABLE,
    nosniff: false,
  },
  "/assets/fonts/OFL.txt": {
    type: "text/plain; charset=utf-8",
    cache: IMMUTABLE,
    nosniff: false,
  },
};

describe("bundled static files", () => {
  it("covers exactly the expected paths", () => {
    expect([...STATIC_PATHS].sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const [urlPath, expected] of Object.entries(EXPECTED)) {
    it(`serves ${urlPath} byte-identical to public/ with its headers`, async () => {
      const response = await SELF.fetch(`${BASE}${urlPath}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(expected.type);
      expect(response.headers.get("cache-control")).toBe(expected.cache);
      expect(response.headers.get("x-content-type-options")).toBe(
        expected.nosniff ? "nosniff" : null,
      );
      expect(PUBLIC_SHA256[urlPath]).toMatch(/^[0-9a-f]{64}$/);
      expect(await sha256(await response.arrayBuffer())).toBe(
        PUBLIC_SHA256[urlPath],
      );

      const head = await SELF.fetch(`${BASE}${urlPath}`, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("content-type")).toBe(expected.type);
      expect(head.headers.get("cache-control")).toBe(expected.cache);
      expect(await head.text()).toBe("");
    });
  }

  it("answers 404 for unknown files and 405 for other methods", async () => {
    expect(
      (await staticAssets.fetch(`${BASE}/installer/etape-1.png`)).status,
    ).toBe(404);
    const unknown = await SELF.fetch(`${BASE}/assets/nope.css`);
    expect(unknown.status).toBe(404);
    expect(
      (await staticAssets.fetch(`${BASE}/assets/relay.css`, { method: "POST" }))
        .status,
    ).toBe(405);
  });
});

describe("wrangler.jsonc", () => {
  it("has no assets binding", () => {
    const config = bindings.TEST_WRANGLER_CONFIG ?? "";
    expect(config).toContain('"main"');
    expect(config).not.toMatch(/^\s*"assets"\s*:/m);
    expect(config).not.toContain("ASSETS");
  });
});
