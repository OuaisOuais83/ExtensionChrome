// The bridge between our HTML routes and Better Auth. Every sign-in write is an internal
// Request to the library's own handler, never a direct `auth.api.*` call: only the handler
// path applies the rate limiter and the origin check (research Pattern 2, Pitfall 2).
import {
  AUTH_BASE_PATH,
  type Auth,
  createAuth,
  NO_MAIL,
} from "./create-auth.ts";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
}

function baseOf(env: Env): string {
  return env.PUBLIC_BASE_URL.replace(/\/+$/, "");
}

// CSRF rule for every state-changing form of the service. All pages send
// `Referrer-Policy: no-referrer`; under that policy browsers serialise the Origin header of a
// form POST as the string "null", while Sec-Fetch-Site still reports `same-origin`. So:
//   - Sec-Fetch-Site present: it decides (same-origin passes, anything else refuses);
//   - absent (older browsers, non-browser clients): Origin must equal the public origin.
// Absent both, or "null" without Sec-Fetch-Site, is refused.
export function isSameOriginTo(request: Request, base: string): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null) {
    return site === "same-origin";
  }
  const origin = request.headers.get("origin");
  if (origin === null) {
    return false;
  }
  try {
    return new URL(origin).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

// The same rule against the public origin of the application host.
export function isSameOriginPost(request: Request, env: Env): boolean {
  return isSameOriginTo(request, env.PUBLIC_BASE_URL);
}

// JSON POST to Better Auth's handler. Only the cookie and the client address are copied from
// the incoming request, and Origin is set to the public origin because our own same-origin
// check has already passed: Better Auth's origin check is then satisfied by construction.
export async function callAuth(
  env: Env,
  auth: Auth,
  incoming: Request,
  path: string,
  body: unknown,
): Promise<Response> {
  const base = baseOf(env);
  const headers = new Headers({
    "content-type": "application/json",
    origin: base,
  });
  const cookie = incoming.headers.get("cookie");
  if (cookie) {
    headers.set("cookie", cookie);
  }
  const ip = incoming.headers.get("cf-connecting-ip");
  if (ip) {
    headers.set("cf-connecting-ip", ip);
  }
  return auth.handler(
    new Request(`${base}${AUTH_BASE_PATH}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

// One Set-Cookie line per cookie: appending each keeps them all (research Pitfall 3).
export function forwardSetCookies(from: Response, to: Headers): void {
  for (const line of from.headers.getSetCookie()) {
    to.append("Set-Cookie", line);
  }
}

// Reads are fine through `api`: nothing is written and no limiter is involved.
export async function readSession(
  env: Env,
  request: Request,
): Promise<SessionUser | null> {
  const session = await createAuth(env, NO_MAIL).api.getSession({
    headers: request.headers,
  });
  if (!session) {
    return null;
  }
  const { id, name, email, emailVerified } = session.user;
  return { id, name: name ?? "", email, emailVerified: emailVerified === true };
}
