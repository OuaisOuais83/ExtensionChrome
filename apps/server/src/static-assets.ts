// Static files (stylesheet, fonts, favicon, the two push scripts) served by the Worker itself. They are bundled as
// modules (wrangler.jsonc "rules"), so the deploy needs no Workers Static Assets upload. The
// sources stay in public/assets; headers mirror what public/_headers used to give them.
import favicon from "../public/assets/favicon.svg";
import fontMono from "../public/assets/fonts/geist-mono-regular-1.9.2.woff2";
import fontSans from "../public/assets/fonts/geist-sans-1.9.2.woff2";
import fontLicence from "../public/assets/fonts/OFL.txt";
import activerScript from "../public/assets/push/activer.js";
import swScript from "../public/assets/push/sw.js";
import stylesheet from "../public/assets/relay.css";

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
]);

export const STATIC_PATHS: readonly string[] = [...FILES.keys()];

// Fetcher-like: exact paths only, GET and HEAD only, anything else is a 404 / 405.
export const staticAssets = {
  async fetch(
    input: Request | string | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const request = new Request(input, init);
    const method = request.method.toUpperCase();
    const file = FILES.get(new URL(request.url).pathname);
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

export type StaticFetcher = Pick<typeof staticAssets, "fetch">;
