// Real-HTTP check of the public site (plan 07-09; UI-SPEC D101, D107, D102; threats T-07-22, T-07-25).
// It answers one question: does this base serve the landing and the legal notice, and nothing of the
// connector? Run it on a local preview (scripts/site-local.sh, port 8788) and, after the deploy step,
// on production:
//   node apps/server/scripts/check-site.ts <siteBase> [--www <wwwBase>] [--publish]
//     <siteBase>  the canonical site base, for example http://localhost:8788 or https://hopbrief.com
//     --www       also check that this secondary base answers 301 to <siteBase>{path}
//     --publish   also refuse a legal notice that still shows « [À COMPLÉTER » (D107)
// Steps, in order: landing, legal, isolation, robots, assets, theme, then www. Each prints
// « ok <name> » or « FAIL <name> » and nothing else: never a header value, a cookie, a body or a URL.
// It exits 1 at the first failure and prints « SITE OK » when every step passed.
//
// Erasable TypeScript only (run directly by Node, like smoke.ts): fetch with redirect « manual »,
// node built-ins, no dependency, no secret, no request to any host but the ones given.

// The page CSP, written out on purpose: this check is independent of the constant it verifies
// (src/ui/page.tsx CSP_PAGE), like scripts/smoke.ts.
// An empty export makes this file a module, so that top-level await type-checks.
export {};

const EXPECTED_PAGE_CSP =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const LANDING_MAX_BYTES = 60_000;
const TIMEOUT_MS = 10_000;
const PLACEHOLDER = "[À COMPLÉTER";

function usage(): never {
  console.error(
    "usage: node scripts/check-site.ts <siteBase> [--www <wwwBase>] [--publish]",
  );
  process.exit(2);
}

function parseArgs(argv: string[]): {
  base: string;
  www: string | null;
  publish: boolean;
} {
  let base: string | null = null;
  let www: string | null = null;
  let publish = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--publish") {
      publish = true;
    } else if (arg === "--www") {
      const value = argv[i + 1];
      if (value === undefined) {
        usage();
      }
      www = value;
      i += 1;
    } else if (arg !== undefined && !arg.startsWith("--") && base === null) {
      base = arg;
    } else {
      usage();
    }
  }
  if (base === null) {
    usage();
  }
  const clean = (value: string) => value.replace(/\/+$/, "");
  return { base: clean(base), www: www === null ? null : clean(www), publish };
}

function request(
  url: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
): Promise<Response> {
  return fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...init,
  });
}

// True when a <link> or an element with a src points outside the page's own origin. A canonical link
// names the site itself and is not an asset.
function hasCrossOriginAsset(html: string): boolean {
  const absolute = /^\s*(?:https?:|\/\/)/i;
  for (const match of html.matchAll(/\bsrc\s*=\s*["']([^"']*)["']/gi)) {
    if (absolute.test(match[1] ?? "")) {
      return true;
    }
  }
  for (const tag of html.matchAll(/<link\b[^>]*>/gi)) {
    const text = tag[0];
    const rel = /\brel\s*=\s*["']([^"']*)["']/i.exec(text)?.[1] ?? "";
    if (rel.toLowerCase().split(/\s+/).includes("canonical")) {
      continue;
    }
    const href = /\bhref\s*=\s*["']([^"']*)["']/i.exec(text)?.[1] ?? "";
    if (absolute.test(href)) {
      return true;
    }
  }
  return false;
}

type Step = (ctx: {
  base: string;
  www: string | null;
  publish: boolean;
}) => Promise<boolean>;

const landing: Step = async ({ base }) => {
  const response = await request(`${base}/`, {
    headers: { Accept: "text/html" },
  });
  if (response.status !== 200) {
    return false;
  }
  if (response.headers.get("content-security-policy") !== EXPECTED_PAGE_CSP) {
    return false;
  }
  if (response.headers.get("cache-control") !== "no-cache") {
    return false;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const html = new TextDecoder().decode(bytes);
  return (
    html.includes("<h1") &&
    !/<script/i.test(html) &&
    !hasCrossOriginAsset(html) &&
    bytes.byteLength <= LANDING_MAX_BYTES
  );
};

const legal: Step = async ({ base, publish }) => {
  const response = await request(`${base}/mentions-legales`, {
    headers: { Accept: "text/html" },
  });
  if (response.status !== 200) {
    return false;
  }
  const html = await response.text();
  if (!html.includes("<h1")) {
    return false;
  }
  return !(publish && html.includes(PLACEHOLDER));
};

const CLOSED: ReadonlyArray<readonly [string, string]> = [
  ["GET", "/mcp"],
  ["GET", "/authorize"],
  ["GET", "/.well-known/oauth-protected-resource/mcp"],
  ["GET", "/.well-known/oauth-authorization-server"],
  ["POST", "/token"],
  ["POST", "/register"],
];

const isolation: Step = async ({ base }) => {
  for (const [method, path] of CLOSED) {
    const response = await request(`${base}${path}`, {
      method,
      ...(method === "POST"
        ? {
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: "",
          }
        : {}),
    });
    if (
      response.status !== 404 ||
      response.headers.get("www-authenticate") !== null
    ) {
      return false;
    }
    await response.arrayBuffer();
  }
  return true;
};

const robots: Step = async ({ base }) => {
  const response = await request(`${base}/robots.txt`);
  if (response.status !== 200) {
    return false;
  }
  const type = response.headers.get("content-type") ?? "";
  const body = await response.text();
  return type.startsWith("text/plain") && body.includes("Allow: /");
};

const assets: Step = async ({ base }) => {
  for (const path of ["/assets/relay.css", "/assets/favicon.svg"]) {
    const response = await request(`${base}${path}`);
    await response.arrayBuffer();
    if (response.status !== 200) {
      return false;
    }
  }
  // The notification scripts belong to the application host only (D101).
  const push = await request(`${base}/assets/push/sw.js`);
  await push.arrayBuffer();
  return push.status === 404;
};

const theme: Step = async ({ base }) => {
  const form = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  const own = await request(`${base}/apparence`, {
    method: "POST",
    headers: { ...form, Origin: base },
    body: "apparence=clair&retour=/",
  });
  await own.arrayBuffer();
  const cookie = own.headers.get("set-cookie") ?? "";
  if (own.status !== 303 || !cookie.startsWith("apparence=clair")) {
    return false;
  }
  const foreign = await request(`${base}/apparence`, {
    method: "POST",
    headers: { ...form, Origin: "https://evil.example" },
    body: "apparence=clair&retour=/",
  });
  await foreign.arrayBuffer();
  return foreign.status === 403;
};

const wwwStep: Step = async ({ base, www }) => {
  if (www === null) {
    return false;
  }
  const response = await request(`${www}/x?y=1`);
  await response.arrayBuffer();
  return (
    response.status === 301 && response.headers.get("location") === `${base}/x`
  );
};

async function run(name: string, step: Step, ctx: Parameters<Step>[0]) {
  let passed = false;
  try {
    passed = await step(ctx);
  } catch {
    passed = false;
  }
  console.log(`${passed ? "ok" : "FAIL"} ${name}`);
  if (!passed) {
    process.exit(1);
  }
}

const ctx = parseArgs(process.argv.slice(2));
await run("landing", landing, ctx);
await run("legal", legal, ctx);
await run("isolation", isolation, ctx);
await run("robots", robots, ctx);
await run("assets", assets, ctx);
await run("theme", theme, ctx);
if (ctx.www !== null) {
  await run("www", wwwStep, ctx);
}
console.log("SITE OK");
