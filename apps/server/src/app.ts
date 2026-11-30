// Default handler of the OAuthProvider: everything that is not /mcp, /token, /register or a
// discovery document. Mounts the consent page and keeps the plan-01 status page and 404.
import { generateSpikeCorpus, SPIKE_CORPUS_SIZES } from "@relay/shared";
import { type Context, Hono } from "hono";
import {
  type AuthorizeBindings,
  authorizeGet,
  authorizePost,
} from "./authorize.tsx";
import {
  connexionCodeGet,
  connexionCodePost,
  connexionEmailPost,
  connexionGet,
} from "./pages/connexion.tsx";
import { renderSecuritePage } from "./pages/securite.tsx";
import { renderSondePage } from "./pages/sonde.tsx";
import {
  getProbe,
  isAnthropicEgress,
  PROBE_ID_PATTERN,
  recordHit,
} from "./spike/image-probe.ts";
import { renderStatus } from "./ui/page.tsx";

const TEXT_PLAIN = "text/plain; charset=utf-8";

const PROBE_FILE = /^([0-9a-f]{32})\.png$/;

// 1x1 transparent PNG, constant: the response never depends on the request.
const PIXEL_PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  ),
  (char) => char.charCodeAt(0),
);

export const app = new Hono<{ Bindings: AuthorizeBindings }>();

// Browser navigations get the French status pages; every other client keeps plain text.
function wantsHtml(c: Context): boolean {
  return (c.req.header("Accept") ?? "").includes("text/html");
}

// Never renders or logs the error itself: it can carry request data or provider text. The
// status line of the request log still records the 500.
export function handleUnexpectedError(
  _error: Error,
  c: Context,
): Response | Promise<Response> {
  return wantsHtml(c)
    ? renderStatus(500, (c.env as Env).PRODUCT_NAME)
    : c.text("Erreur interne.", 500, { "Content-Type": TEXT_PLAIN });
}
app.onError(handleUnexpectedError);

app.get("/", (c) =>
  c.text(
    `${c.env.PRODUCT_NAME} — service en cours de test.\nSécurité et confidentialité : ${c.env.PUBLIC_BASE_URL}/securite`,
    200,
    { "Content-Type": TEXT_PLAIN },
  ),
);
// Public confidentiality page; both paths serve the same page, no redirect.
app.get("/securite", (c) => renderSecuritePage(c.env.PRODUCT_NAME));
app.get("/security", (c) => renderSecuritePage(c.env.PRODUCT_NAME));
// Sign-in by e-mail code (plan 02-03). Writes check the same origin before any state change.
app.get("/connexion", connexionGet);
app.post("/connexion/email", connexionEmailPost);
app.get("/connexion/code", connexionCodeGet);
app.post("/connexion/code", connexionCodePost);
app.get("/authorize", authorizeGet);
app.post("/authorize", authorizePost);
// Public probe image. Only an existing row is updated; the query string is ignored and the
// origin is reduced to a boolean class before it reaches the database.
app.get("/p/:file", async (c) => {
  const match = PROBE_FILE.exec(c.req.param("file"));
  if (!match?.[1]) {
    return c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN });
  }
  await recordHit(
    c.env.DB,
    match[1],
    isAnthropicEgress(c.req.header("CF-Connecting-IP")),
  );
  return new Response(PIXEL_PNG, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
// Owner-facing result of a probe, read from D1. The id is validated before any lookup.
app.get("/spike/sonde/:id", async (c) => {
  const id = c.req.param("id");
  const probe = PROBE_ID_PATTERN.test(id) ? await getProbe(c.env.DB, id) : null;
  if (!probe) {
    return c.text("Sonde inconnue.", 404, { "Content-Type": TEXT_PLAIN });
  }
  return renderSondePage(probe);
});
// Public reference corpora for the argument-fidelity spike: open on a phone, select all, copy,
// paste into Claude. Only the three pinned sizes exist; the body is generated, never stored.
app.get("/spike/corpus/:size", (c) => {
  const size = SPIKE_CORPUS_SIZES.find(
    (candidate) => String(candidate) === c.req.param("size"),
  );
  if (size === undefined) {
    return c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN });
  }
  return c.text(generateSpikeCorpus(size), 200, {
    "Content-Type": TEXT_PLAIN,
    "Cache-Control": "public, max-age=86400",
  });
});
app.all("*", async (c) => {
  if (wantsHtml(c)) {
    return renderStatus(404, c.env.PRODUCT_NAME);
  }
  return c.text("Introuvable.", 404, { "Content-Type": TEXT_PLAIN });
});
