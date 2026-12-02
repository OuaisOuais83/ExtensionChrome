// The static files ship inside the Worker bundle (no Workers Static Assets binding): same bytes
// as public/, same Content-Type and headers as the former public/_headers, GET and HEAD only.

import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  SITE_SHARED_PATHS,
  STATIC_PATHS,
  staticAssets,
} from "../src/static-assets.ts";
import { COPIER_SCRIPT } from "../src/ui/copier-script.ts";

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
  { type: string; cache: string; nosniff: boolean; csp?: string }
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
  // Plan 04.1-06: the service worker takes its own policy from its response (a worker does not
  // inherit the page's); the opt-in script is loaded by one page and needs none of its own.
  "/assets/push/sw.js": {
    type: "text/javascript; charset=utf-8",
    cache: "no-cache",
    nosniff: true,
    csp: "default-src 'none'",
  },
  "/assets/push/activer.js": {
    type: "text/javascript; charset=utf-8",
    cache: "no-cache",
    nosniff: true,
  },
  // Plan 08-06: the copy script is a TypeScript constant (wrangler.jsonc lists the push scripts
  // by exact path and is not edited), so its bytes are compared with the constant.
  "/assets/copier.js": {
    type: "text/javascript; charset=utf-8",
    cache: "no-cache",
    nosniff: true,
  },
};

// Paths whose source is a TypeScript constant and not a file under public/.
const CONSTANT_SOURCES: Record<string, string> = {
  "/assets/copier.js": COPIER_SCRIPT,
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
      expect(response.headers.get("content-security-policy")).toBe(
        expected.csp ?? null,
      );
      const constant = CONSTANT_SOURCES[urlPath];
      const expectedSha =
        constant === undefined
          ? PUBLIC_SHA256[urlPath]
          : await sha256(new TextEncoder().encode(constant));
      expect(expectedSha).toMatch(/^[0-9a-f]{64}$/);
      expect(await sha256(await response.arrayBuffer())).toBe(expectedSha);

      const head = await SELF.fetch(`${BASE}${urlPath}`, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("content-type")).toBe(expected.type);
      expect(head.headers.get("cache-control")).toBe(expected.cache);
      expect(await head.text()).toBe("");
    });
  }

  it("serves the copy script on the application host only: the public site answers 404", async () => {
    const asset = await staticAssets.fetch(`${BASE}/assets/copier.js`);
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe(COPIER_SCRIPT);
    expect(SITE_SHARED_PATHS).not.toContain("/assets/copier.js");
    expect(SITE_SHARED_PATHS).toContain("/assets/relay.css");
    expect(
      (
        await staticAssets.fetch(`${BASE}/assets/copier.js`, {
          method: "POST",
        })
      ).status,
    ).toBe(405);
  });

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

  it("serves the two push scripts for GET and HEAD only, and nothing else under /assets/push/", async () => {
    for (const urlPath of ["/assets/push/sw.js", "/assets/push/activer.js"]) {
      const response = await staticAssets.fetch(`${BASE}${urlPath}`, {
        method: "POST",
      });
      expect(response.status, urlPath).toBe(405);
      expect(response.headers.get("allow"), urlPath).toBe("GET, HEAD");
    }
    for (const urlPath of [
      "/assets/push/",
      "/assets/push",
      "/assets/push/x.js",
      "/assets/push/sw.js/",
      "/assets/push/../relay.css/x",
      "/assets/push/SW.JS",
    ]) {
      expect(
        (await staticAssets.fetch(`${BASE}${urlPath}`)).status,
        urlPath,
      ).toBe(404);
    }
  });

  it("serves the worker as text, so that a library module is never swallowed by the rule", async () => {
    const worker = await (await SELF.fetch(`${BASE}/assets/push/sw.js`)).text();
    expect(worker).toContain("showNotification");
    expect(worker).toContain("notificationclick");
    expect(worker).not.toMatch(/["']fetch["']/);
  });
});

describe("wrangler.jsonc", () => {
  it("types two exact paths as text and no wildcard script", () => {
    const config = bindings.TEST_WRANGLER_CONFIG ?? "";
    expect(config).toContain('"**/public/assets/push/sw.js"');
    expect(config).toContain('"**/public/assets/push/activer.js"');
    expect(config).not.toMatch(/"\*\*\/\*\.m?js"|"\*\.m?js"|\/push\/\*/);
  });

  it("has no assets binding", () => {
    const config = bindings.TEST_WRANGLER_CONFIG ?? "";
    expect(config).toContain('"main"');
    expect(config).not.toMatch(/^\s*"assets"\s*:/m);
    expect(config).not.toContain("ASSETS");
  });
});
