// Must stay the first import: libraries print to the console on their own (research Pattern 7),
// so the guard has to be evaluated before any of them.
import "./console-guard.ts";

import { type LogEvent, logEvent, routeTemplate } from "./log.ts";
import { getOAuthProvider } from "./oauth.ts";
import { runVaultMaintenance } from "./vault/rewrap.ts";

type GrantType = NonNullable<LogEvent["grantType"]>;

// Reads only grant_type from a form-encoded /token body; every other field stays untouched.
async function readGrantType(request: Request): Promise<GrantType | undefined> {
  const contentType = request.headers.get("content-type") ?? "";
  if (
    request.method !== "POST" ||
    !contentType.startsWith("application/x-www-form-urlencoded")
  ) {
    return undefined;
  }
  try {
    const form = await request.clone().formData();
    const grant = form.get("grant_type");
    if (grant === "authorization_code" || grant === "refresh_token") {
      return grant;
    }
    return "other";
  } catch {
    return undefined;
  }
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const start = Date.now();
    const { pathname } = new URL(request.url);
    const route = routeTemplate(pathname);
    const grantType =
      route === "/token" ? await readGrantType(request) : undefined;

    // No redirect is added anywhere: Claude loses the Authorization header across hosts.
    const response = await getOAuthProvider(env).fetch(request, env, ctx);

    logEvent({
      event: "http_request",
      // Validated at runtime by the log whitelist: an unknown verb yields log_rejected.
      method: request.method as LogEvent["method"],
      route,
      status: response.status,
      ms: Date.now() - start,
      grantType,
    });
    return response;
  },

  // Hourly cron (wrangler.jsonc triggers.crons): Vault key rotation. Phase 5 adds message expiry
  // to this same handler.
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(runVaultMaintenance(env));
  },
} satisfies ExportedHandler<Env>;
