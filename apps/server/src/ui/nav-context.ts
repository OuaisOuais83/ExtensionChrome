// The request-scoped facts that the shared navigation needs (plan 04-09, decision R16): the
// number of held sends waiting for the signed-in person and (plan 05-08, decision P9) the number of
// Claudes connected to their account. Both are read once per HTML page request by a middleware and
// read back by Page while it renders, so no page has to pass them down and none can forget them.
// A lookup that fails is null, and each item decides what null means: no held-send item (UI-SPEC
// D26), but « Installer » stays visible (UI-SPEC D47, fail visible). A failing count never takes
// a page down and never logs: the error text can carry request data.
import { AsyncLocalStorage } from "node:async_hooks";
import type { MiddlewareHandler } from "hono";
import { readSession } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { countOpenPendings } from "../core/policy/egress.ts";
import { listConnectedClaudes } from "../oauth/grants.ts";

interface NavContext {
  pendingCount: number | null;
  connectedCount: number | null;
}

const store = new AsyncLocalStorage<NavContext>();

// What is not a page of the site: the connector, the OAuth endpoints, the library's own routes
// and the static files.
const EXCLUDED = [
  /^\/mcp(?:\/|$)/,
  /^\/authorize(?:\/|$)/,
  /^\/token(?:\/|$)/,
  /^\/register(?:\/|$)/,
  /^\/\.well-known(?:\/|$)/,
  /^\/api\/auth(?:\/|$)/,
  /^\/assets(?:\/|$)/,
];

function appliesTo(request: Request): boolean {
  if (request.method !== "GET") {
    return false;
  }
  if (!(request.headers.get("Accept") ?? "").includes("text/html")) {
    return false;
  }
  const { pathname } = new URL(request.url);
  return !EXCLUDED.some((pattern) => pattern.test(pathname));
}

// The connected Claudes use the very predicate of the /appareils list (05-01 hand-off: there is
// no SQL-only predicate): KV grants that have a live D1 mirror row. A D1 mirror with no live row
// is a certain zero, which spares the KV listing to every account that has nothing connected.
async function countConnected(env: AuthorizeBindings, userId: string) {
  const live = await env.DB.prepare(
    "SELECT 1 AS live FROM connector_grant WHERE user_id = ?1 AND revoked_at IS NULL LIMIT 1",
  )
    .bind(userId)
    .first();
  if (live === null) {
    return 0;
  }
  const { items } = await listConnectedClaudes(env, env.OAUTH_PROVIDER, userId);
  return items.length;
}

// Any failure (session lookup, database) is null, never a thrown error and never a log line. The
// two counts fail independently: a broken one does not hide the other.
async function lookup(
  env: AuthorizeBindings,
  request: Request,
): Promise<NavContext> {
  const none: NavContext = { pendingCount: null, connectedCount: null };
  let userId: string;
  try {
    const user = await readSession(env, request);
    if (user === null) {
      return none;
    }
    userId = user.id;
  } catch {
    return none;
  }
  const [pendingCount, connectedCount] = await Promise.all([
    countOpenPendings(env.DB, userId, Date.now()).catch(() => null),
    countConnected(env, userId).catch(() => null),
  ]);
  return { pendingCount, connectedCount };
}

export const navContextMiddleware: MiddlewareHandler<{
  Bindings: AuthorizeBindings;
}> = async (c, next) => {
  if (!appliesTo(c.req.raw)) {
    await next();
    return;
  }
  await store.run(await lookup(c.env, c.req.raw), next);
};

// The count of open held sends of the signed-in person; null outside a request that has a
// context, when nobody is signed in and when the lookup failed.
export function currentPendingCount(): number | null {
  return store.getStore()?.pendingCount ?? null;
}

// The number of Claudes connected to the signed-in person's account; null outside a request that
// has a context, when nobody is signed in and when the lookup failed (null shows « Installer »).
export function currentConnectedCount(): number | null {
  return store.getStore()?.connectedCount ?? null;
}
