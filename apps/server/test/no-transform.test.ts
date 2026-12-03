// Edge transformations off for every HTML response (quick 2026-12-03-no-transform). Cloudflare's
// edge injected a third-party Web Analytics beacon into the HTML served to browsers on both hosts;
// the product promises no third-party script. `Cache-Control: no-transform` makes the edge skip
// its content modifications, so the Worker entry appends it to every text/html response, in one
// place, and no route can forget it. Other responses (JSON, assets, MCP, OAuth, files) stay as
// they are. The route-by-route proof for the app host lives in copy-csp.test.ts (every state of
// every GET page), and for the apex in site-sweep.test.ts.
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { withNoTransform } from "../src/no-transform.ts";
import { BASE } from "./helpers/oauth-flow.ts";

const APEX = "https://hopbrief.com";
const HTML = { Accept: "text/html" };

function html(headers: Record<string, string>, status = 200): Response {
  return new Response("<!doctype html><p>x</p>", {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...headers },
  });
}

describe("withNoTransform", () => {
  it("appends no-transform to the existing directives of an HTML response", () => {
    expect(
      withNoTransform(html({ "Cache-Control": "no-store" })).headers.get(
        "cache-control",
      ),
    ).toBe("no-store, no-transform");
    expect(
      withNoTransform(html({ "Cache-Control": "no-cache" })).headers.get(
        "cache-control",
      ),
    ).toBe("no-cache, no-transform");
  });

  it("creates the header when an HTML response has none", () => {
    expect(withNoTransform(html({})).headers.get("cache-control")).toBe(
      "no-transform",
    );
  });

  it("does not repeat the directive", () => {
    for (const value of ["no-store, no-transform", "No-Transform, no-store"]) {
      expect(
        withNoTransform(html({ "Cache-Control": value })).headers.get(
          "cache-control",
        ),
      ).toBe(value);
    }
  });

  it("keeps status, body, other headers and every cookie", async () => {
    const source = html({ "Cache-Control": "no-store", "X-Kept": "yes" }, 403);
    source.headers.append("Set-Cookie", "a=1; Path=/");
    source.headers.append("Set-Cookie", "b=2; Path=/");
    const out = withNoTransform(source);
    expect(out.status).toBe(403);
    expect(out.headers.get("x-kept")).toBe("yes");
    expect(out.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(out.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"]);
    expect(await out.text()).toBe("<!doctype html><p>x</p>");
  });

  it("keeps a redirect that carries an HTML content type", () => {
    const redirect = html({ Location: "/installer" }, 302);
    const out = withNoTransform(redirect);
    expect(out.status).toBe(302);
    expect(out.headers.get("location")).toBe("/installer");
    expect(out.headers.get("cache-control")).toBe("no-transform");
  });

  it("leaves a response that is not HTML untouched", () => {
    for (const [type, cache] of [
      ["application/json", "no-store"],
      ["text/plain; charset=utf-8", "no-cache"],
      ["application/zip", "no-store"],
      ["text/markdown", "no-store"],
      ["text/css", "public, max-age=86400"],
    ] as const) {
      const source = new Response("x", {
        headers: { "Content-Type": type, "Cache-Control": cache },
      });
      const out = withNoTransform(source);
      expect(out, type).toBe(source);
      expect(out.headers.get("cache-control"), type).toBe(cache);
    }
    const bare = new Response("x");
    expect(withNoTransform(bare).headers.has("cache-control")).toBe(false);
  });
});

describe("the Worker entry on both hosts", () => {
  it("carries no-transform on app pages, error pages and the apex pages", async () => {
    const targets: Array<[string, number]> = [
      [`${BASE}/connexion`, 200],
      [`${BASE}/installer`, 200],
      [`${BASE}/assistants`, 200],
      [`${BASE}/page-qui-n-existe-pas`, 404],
      [`${APEX}/`, 200],
      [`${APEX}/mentions-legales`, 200],
      [`${APEX}/une-page-absente`, 404],
    ];
    for (const [url, status] of targets) {
      const response = await SELF.fetch(url, {
        redirect: "manual",
        headers: HTML,
      });
      expect(response.status, url).toBe(status);
      expect(response.headers.get("content-type"), url).toContain("text/html");
      expect(response.headers.get("cache-control"), url).toContain(
        "no-transform",
      );
      await response.text();
    }
  });

  it("keeps the other directives next to no-transform", async () => {
    const app = await SELF.fetch(`${BASE}/connexion`, { headers: HTML });
    expect(app.headers.get("cache-control")).toBe("no-store, no-transform");
    const apex = await SELF.fetch(`${APEX}/`, { headers: HTML });
    expect(apex.headers.get("cache-control")).toBe("no-cache, no-transform");
    await app.text();
    await apex.text();
  });

  it("leaves JSON, assets and OAuth metadata without no-transform", async () => {
    const targets = [
      `${BASE}/.well-known/oauth-authorization-server`,
      `${BASE}/assets/relay.css`,
      `${BASE}/assets/copier.js`,
      `${APEX}/assets/relay.css`,
      `${APEX}/robots.txt`,
    ];
    for (const url of targets) {
      const response = await SELF.fetch(url, { redirect: "manual" });
      expect(response.headers.get("content-type"), url).not.toContain(
        "text/html",
      );
      expect(response.headers.get("cache-control") ?? "", url).not.toContain(
        "no-transform",
      );
      await response.text();
    }
  });
});
