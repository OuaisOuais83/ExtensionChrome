// Static files (stylesheet, fonts, favicon, the two push scripts, the copy script) served by the
// Worker itself. The files under public/assets are bundled as modules (wrangler.jsonc "rules"), so
// the deploy needs no Workers Static Assets upload; headers mirror what public/_headers used to
// give them. The copy script of phase 8 is a TypeScript constant: wrangler.jsonc lists the push
// scripts by exact path and is not edited.
import favicon from "../public/assets/favicon.svg";
import fontMono from "../public/assets/fonts/geist-mono-regular-1.9.2.woff2";
import fontSans from "../public/assets/fonts/geist-sans-1.9.2.woff2";
import fontLicence from "../public/assets/fonts/OFL.txt";
import activerScript from "../public/assets/push/activer.js";
import swScript from "../public/assets/push/sw.js";
import stylesheet from "../public/assets/relay.css";
import robots from "../public/robots.txt";
import { COPIER_SCRIPT } from "./ui/copier-script.ts";

interface StaticFile {
  body: string | ArrayBuffer;
  headers: Record<string, string>;
}

const REVALIDATE = {
  "Cache-Control": "public, max-age=3600, must-revalidate",
  "X-Content-Type-Options": "nosniff",
};
const IMMUTABLE = { "Cache-Control": "public, max-age=31536000, immutable" };
// The two browser scripts of /notifications (plan 04.1-06). no-cache: the browser revalidates, so
// a fix to the worker reaches every browser at its next update check. The worker's own policy
// comes from its response (a worker does not inherit the page's) and lets it load nothing.
const SCRIPT = {
  "Content-Type": "text/javascript; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-cache",
};

const FILES: ReadonlyMap<string, StaticFile> = new Map([
  [
    "/assets/relay.css",
    {
      body: stylesheet,
      headers: { "Content-Type": "text/css; charset=utf-8", ...REVALIDATE },
    },
  ],
  [
    "/assets/favicon.svg",
    {
      body: favicon,
      headers: { "Content-Type": "image/svg+xml", ...REVALIDATE },
    },
  ],
  [
    "/assets/fonts/geist-sans-1.9.2.woff2",
    { body: fontSans, headers: { "Content-Type": "font/woff2", ...IMMUTABLE } },
  ],
  [
    "/assets/fonts/geist-mono-regular-1.9.2.woff2",
    { body: fontMono, headers: { "Content-Type": "font/woff2", ...IMMUTABLE } },
  ],
  [
    "/assets/fonts/OFL.txt",
    {
      body: fontLicence,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...IMMUTABLE },
    },
  ],
  [
    "/assets/push/sw.js",
    {
      body: swScript,
      headers: { ...SCRIPT, "Content-Security-Policy": "default-src 'none'" },
    },
  ],
  ["/assets/push/activer.js", { body: activerScript, headers: { ...SCRIPT } }],
  // Plan 08-06: loaded by any page that holds a copy button, under CSP_COPY (script-src 'self').
  ["/assets/copier.js", { body: COPIER_SCRIPT, headers: { ...SCRIPT } }],
]);

export const STATIC_PATHS: readonly string[] = [...FILES.keys()];

// What only the public site serves (plan 07-02, UI-SPEC D102 and P61): robots.txt. The application
// host keeps its 404 for it, so this map is kept apart from FILES and never joins STATIC_PATHS.
const SITE_FILES: ReadonlyMap<string, StaticFile> = new Map([
  [
    "/robots.txt",
    {
      body: robots,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...REVALIDATE },
    },
  ],
]);

export const SITE_STATIC_PATHS: readonly string[] = [...SITE_FILES.keys()];

// The files the public site shares with the application: the stylesheet, the favicon, the fonts
// and the font licence. The two push scripts belong to /notifications and the copy script to the
// pages with a copy field: none of them is served there.
export const SITE_SHARED_PATHS: readonly string[] = STATIC_PATHS.filter(
  (path) => !path.startsWith("/assets/push/") && path !== "/assets/copier.js",
);

function fetcherOf(files: ReadonlyMap<string, StaticFile>) {
  return {
    // Fetcher-like: exact paths only, GET and HEAD only, anything else is a 404 / 405.
    async fetch(
      input: Request | string | URL,
      init?: RequestInit,
    ): Promise<Response> {
      const request = new Request(input, init);
      const method = request.method.toUpperCase();
      const file = files.get(new URL(request.url).pathname);
      if (method !== "GET" && method !== "HEAD") {
        return new Response("Method Not Allowed", {
          status: 405,
          headers: { Allow: "GET, HEAD" },
        });
      }
      if (!file) {
        return new Response("Not found", { status: 404 });
      }
      return new Response(method === "HEAD" ? null : file.body, {
        status: 200,
        headers: file.headers,
      });
    },
  };
}

export const staticAssets = fetcherOf(FILES);

export const siteStaticAssets = fetcherOf(SITE_FILES);

export type StaticFetcher = Pick<typeof staticAssets, "fetch">;
