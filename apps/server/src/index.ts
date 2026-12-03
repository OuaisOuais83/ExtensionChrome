// Must stay the first import: libraries print to the console on their own (research Pattern 7),
// so the guard has to be evaluated before any of them.
import "./console-guard.ts";

import { retryStuckNotifications } from "./core/notify.ts";
import { runEgressMaintenance } from "./core/policy/egress.ts";
import { runPushMaintenance } from "./core/push.ts";
import { type LogEvent, logEvent, routeTemplate } from "./log.ts";
import { withNoTransform } from "./no-transform.ts";
import { getOAuthProvider } from "./oauth.ts";
import { siteApp } from "./site/app.tsx";
import { siteHostKind } from "./site/config.ts";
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

// A maintenance job that throws or rejects is swallowed here: nothing is logged because an error
// message can carry request data, and the next hourly run tries again.
async function isolated(job: () => Promise<void>): Promise<void> {
  try {
    await job();
  } catch {
    // Left for the next run.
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
    // The host dispatch is the first step (UI-SPEC D101): a site host (the apex, www) goes to the
    // site router only and never reaches the OAuth provider, /mcp or any page of the application.
    const onSite = siteHostKind(env, request.url) !== null;
    const grantType =
      !onSite && route === "/token" ? await readGrantType(request) : undefined;

    // No redirect is added anywhere: Claude loses the Authorization header across hosts.
    const response = onSite
      ? await siteApp.fetch(request, env, ctx)
      : await getOAuthProvider(env).fetch(request, env, ctx);

    logEvent({
      event: "http_request",
      // Validated at runtime by the log whitelist: an unknown verb yields log_rejected.
      method: request.method as LogEvent["method"],
      route,
      status: response.status,
      ms: Date.now() - start,
      grantType,
    });
    // Every HTML answer of both hosts asks the edge not to transform it (no injected beacon).
    return withNoTransform(response);
  },

  // Hourly cron (wrangler.jsonc triggers.crons): Vault key rotation, the purge of held sends past
  // their validity and of the old rate-limit windows, and the purge of expired or long-failing
  // browser subscriptions. Each job is isolated from the others: one failing never skips another.
  // Phase 5 adds, in this same handler: the alignment and erasure of expired and closed messages
  // and the closing of expired requests (inside the egress maintenance), and the recovery of
  // e-mails left in « pending » or « sending » (retryStuckNotifications).
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(isolated(() => runVaultMaintenance(env)));
    ctx.waitUntil(isolated(() => runEgressMaintenance(env.DB, Date.now())));
    ctx.waitUntil(isolated(() => runPushMaintenance(env.DB, Date.now())));
    ctx.waitUntil(
      isolated(async () => {
        await retryStuckNotifications(env, Date.now());
      }),
    );
  },
} satisfies ExportedHandler<Env>;
