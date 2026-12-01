// The request-scoped facts that the shared navigation needs (plan 04-09, decision R16): the
// number of held sends waiting for the signed-in person. It is read once per HTML page request by
// a middleware and read back by Page while it renders, so no page has to pass it down and none
// can forget it. A lookup that fails is null, and null means « show nothing »: a failing count
// never takes a page down (UI-SPEC D26). Later nav items that depend on the account (phase 5)
// belong in the same store.
import { AsyncLocalStorage } from "node:async_hooks";
import type { MiddlewareHandler } from "hono";
import { readSession } from "../auth/internal.ts";
import { countOpenPendings } from "../core/policy/egress.ts";

interface NavContext {
  pendingCount: number | null;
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

// Any failure (session lookup, database) is null, never a thrown error and never a log line: the
// error text can carry request data.
async function lookup(env: Env, request: Request): Promise<number | null> {
  try {
    const user = await readSession(env, request);
    return user === null
      ? null
      : await countOpenPendings(env.DB, user.id, Date.now());
  } catch {
    return null;
  }
}

export const navContextMiddleware: MiddlewareHandler<{
  Bindings: Env;
}> = async (c, next) => {
  if (!appliesTo(c.req.raw)) {
    await next();
    return;
  }
  const pendingCount = await lookup(c.env, c.req.raw);
  await store.run({ pendingCount }, next);
};

// The count of open held sends of the signed-in person; null outside a request that has a
// context, when nobody is signed in and when the lookup failed.
export function currentPendingCount(): number | null {
  return store.getStore()?.pendingCount ?? null;
}
