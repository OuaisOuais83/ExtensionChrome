// The single-Worker OAuth 2.1 authorization server Claude expects, in front of /mcp.
// CIMD (needs the global_fetch_strictly_public flag, set in wrangler.jsonc) with DCR as the
// fallback, PKCE S256, RFC 8414 / 9728 discovery and refresh rotation all come from the library.
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { app } from "./app.ts";
import { logEvent } from "./log.ts";
import { mcpApiHandler } from "./mcp/handler.ts";
import {
  ACCESS_TOKEN_TTL,
  onTokenExchange,
  REFRESH_TOKEN_IDLE_TTL,
  REFRESH_TOKEN_TTL,
} from "./oauth/grants.ts";

let cached: { key: string; provider: OAuthProvider<Env> } | undefined;

// Memoized per isolate on the two values that shape the provider configuration.
export function getOAuthProvider(env: Env): OAuthProvider<Env> {
  const key = `${env.PUBLIC_BASE_URL}|${env.PRODUCT_NAME}`;
  if (cached?.key === key) {
    return cached.provider;
  }
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  const provider = new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler: mcpApiHandler,
    defaultHandler: app,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/token",
    clientRegistrationEndpoint: "/register",
    scopesSupported: ["mcp:tools", "offline_access"],
    resourceMetadata: {
      resource: `${base}/mcp`,
      authorization_servers: [base],
      bearer_methods_supported: ["header"],
      resource_name: env.PRODUCT_NAME,
    },
    requiredScopes: ["mcp:tools"],
    clientIdMetadataDocumentEnabled: true,
    // Lifetimes of a connection (AUTH-04, research A2): one hour access tokens, a refresh token
    // that lives 90 days and slides 90 days at each refresh. The 365-day absolute cap and the
    // revocation check live in the callback, which also mirrors every grant in D1.
    accessTokenTTL: ACCESS_TOKEN_TTL,
    refreshTokenTTL: REFRESH_TOKEN_TTL,
    refreshTokenIdleTTL: REFRESH_TOKEN_IDLE_TTL,
    tokenExchangeCallback: onTokenExchange,
    onError: ({ code, status, internal }) => {
      // Code, status and reason slug only: never description, detail, headers or request.
      logEvent({
        event: "oauth_error",
        oauthCode: code,
        status,
        oauthReason: internal.reason,
      });
    },
  });
  cached = { key, provider };
  return provider;
}
