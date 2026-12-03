// Edge transformations off for every HTML response. Cloudflare's edge injected a third-party Web
// Analytics beacon into the HTML served to browser-like requests on both hosts, against the
// product promise of no third-party script (the CSP blocked it, but the markup still carried it).
// `Cache-Control: no-transform` makes the edge skip its content modifications (beacon, e-mail
// obfuscation, minification). It is applied here, once, on the way out of the Worker entry, so no
// route can forget it. Only text/html is touched: JSON, assets, MCP, OAuth endpoints and files
// keep their headers exactly.
const NO_TRANSFORM = /(^|[\s,])no-transform(\s*(,|;|$)|=)/i;

function isHtml(response: Response): boolean {
  return (response.headers.get("content-type") ?? "")
    .trimStart()
    .toLowerCase()
    .startsWith("text/html");
}

// Returns the same response when nothing has to change, otherwise a copy with the directive
// appended to the existing Cache-Control (created when absent). The copy keeps status, body and
// every header, Set-Cookie lines included.
export function withNoTransform(response: Response): Response {
  if (!isHtml(response)) {
    return response;
  }
  const current = response.headers.get("cache-control");
  if (current !== null && NO_TRANSFORM.test(current)) {
    return response;
  }
  const out = new Response(response.body, response);
  out.headers.set(
    "Cache-Control",
    current === null || current.trim() === ""
      ? "no-transform"
      : `${current}, no-transform`,
  );
  return out;
}
