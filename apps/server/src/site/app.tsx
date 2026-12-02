// The router of the public site hosts (plan 07-02; UI-SPEC D101, P55 to P59; decision B3).
//
// It answers on the apex and on www only, and it reads nothing private: no session, no database,
// no key-value store. It imports nothing from the OAuth provider, the MCP server, the consent page,
// the sign-in library or the application pages, so no request to a site host can reach that code
// (threat T-07-03). Every path that is not listed here is a 404, /mcp and the OAuth endpoints
// included.
import { type Context, Hono } from "hono";
import {
  SITE_SHARED_PATHS,
  SITE_STATIC_PATHS,
  siteStaticAssets,
  staticAssets,
} from "../static-assets.ts";
import { handleApparence, themeMiddleware } from "../ui/theme.tsx";
import { siteHostKind } from "./config.ts";
import { landingGet } from "./landing.tsx";
import { renderSite, SiteStatusPage } from "./layout.tsx";
import { legalGet } from "./legal.tsx";

type SiteContext = Context<{ Bindings: Env }>;

export const siteApp = new Hono<{ Bindings: Env }>();

siteApp.onError(
  () =>
    new Response("Internal error", {
      status: 500,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }),
);

// A secondary host (www) goes to the canonical base, whatever the method. The query is dropped on
// purpose: the Location is built from the configured base and the path only.
siteApp.use("*", async (c, next) => {
  if (siteHostKind(c.env, c.req.url) === "alias") {
    const base = c.env.SITE_BASE_URL.replace(/\/+$/, "");
    const { pathname } = new URL(c.req.url);
    return new Response(null, {
      status: 301,
      headers: { Location: `${base}${pathname}` },
    });
  }
  await next();
});

siteApp.use("*", themeMiddleware);

function statusPage(c: SiteContext, status: 403 | 404): Promise<Response> {
  return renderSite(
    <SiteStatusPage
      status={status}
      productName={c.env.PRODUCT_NAME}
      publicBaseUrl={c.env.PUBLIC_BASE_URL.replace(/\/+$/, "")}
    />,
    { status },
  );
}

siteApp.get("/", landingGet);

siteApp.get("/mentions-legales", legalGet);

// Exact paths only: anything else under /assets falls through to the 404.
siteApp.get("/assets/*", (c, next) =>
  SITE_SHARED_PATHS.includes(new URL(c.req.url).pathname)
    ? staticAssets.fetch(c.req.raw)
    : next(),
);

siteApp.get("/robots.txt", (c, next) =>
  SITE_STATIC_PATHS.includes(new URL(c.req.url).pathname)
    ? siteStaticAssets.fetch(c.req.raw)
    : next(),
);

siteApp.post("/apparence", (c) =>
  handleApparence(c.req.raw, c.env.SITE_BASE_URL, () => statusPage(c, 403)),
);

siteApp.all("*", (c) => {
  if ((c.req.header("accept") ?? "").includes("text/html")) {
    return statusPage(c, 404);
  }
  return new Response("Not found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
