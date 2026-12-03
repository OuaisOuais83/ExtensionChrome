// /mcp resource handler, reached only after the OAuthProvider validated the bearer token and its
// audience. Stateless: one module-level createMcpHandler, a fresh McpServer per request.
// The SDK default posture (2025-era traffic served statelessly next to 2026-07-28) is kept on
// purpose; the strict modern-only variant would cut clients that still open with `initialize`.
import type { OAuthResourceContext } from "@cloudflare/workers-oauth-provider";
import {
  type AuthInfo,
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  createMcpHandler,
  isJsonContentType,
  originValidationResponse,
  validateHostHeader,
} from "@modelcontextprotocol/server";
import { type AccountProps, AccountPropsSchema } from "../auth/account.ts";
import { logEvent, routeTemplate } from "../log.ts";
import type { AssistantWordsKind } from "../oauth/assistant.ts";
import { checkGrantActive, grantIdFromToken } from "../oauth/grants.ts";
import { buildMcpServer, type RequestMeta } from "./server.ts";

const MAX_BODY_BYTES = 4_194_304;
// Same scope hint as the library's own challenge (requiredScopes of the provider).
const MCP_SCOPES = "mcp:tools";
const RPC_METHOD = /^[a-z][a-zA-Z/_]{0,63}$/;
const TOOL_NAME = /^[a-z0-9_]{1,64}$/;
const CLIENT_NAME = /^[A-Za-z0-9 ._-]{1,48}$/;
const CLIENT_VERSION = /^[0-9A-Za-z.+-]{1,24}$/;
const CAPABILITY_KEY = /^[a-z]{1,32}$/;
const MAX_CAPS_LENGTH = 128;

const encoder = new TextEncoder();

// The browser origins of the supported assistants (decision of 11-07, G17). /mcp is authenticated
// by a bearer token, never by cookies, so an Origin check adds no CSRF protection here; a wrong 403
// would silently cut an assistant whose web client sends its own Origin. These four exact strings
// pass, nothing broader (no other scheme, port or sub-domain); every other Origin keeps the 403.
const ASSISTANT_ORIGINS: ReadonlySet<string> = new Set([
  "https://claude.ai",
  "https://claude.com",
  "https://chatgpt.com",
  "https://chat.mistral.ai",
]);

function isAssistantOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin !== null && ASSISTANT_ORIGINS.has(origin);
}

interface McpExtra {
  props: AccountProps;
  env: Env;
  meta: RequestMeta;
  // The Worker's ctx.waitUntil, bound: background work that may outlive the answer.
  waitUntil: (promise: Promise<unknown>) => void;
  // The grant of this connected Claude, already verified active by checkGrantActive. It keys the
  // call rate (plan 04-08) and is never logged.
  grantId: string;
}

// Metadata only: never the arguments, the props or any content.
interface RequestMetadata {
  rpcMethod?: string;
  tool?: string;
  argBytes?: number;
  clientName?: string;
  clientVersion?: string;
  clientCaps?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function keep(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function capabilityKeys(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const keys: string[] = [];
  let length = 0;
  for (const key of Object.keys(value)) {
    if (!CAPABILITY_KEY.test(key)) {
      continue;
    }
    const next = length + key.length + (keys.length > 0 ? 1 : 0);
    if (next > MAX_CAPS_LENGTH) {
      break;
    }
    keys.push(key);
    length = next;
  }
  return keys.length > 0 ? keys.join(",") : undefined;
}

async function extractMetadata(request: Request): Promise<RequestMetadata> {
  const out: RequestMetadata = {};
  if (request.method !== "POST") {
    return out;
  }
  if (!isJsonContentType(request.headers.get("content-type"))) {
    return out;
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) {
    return out;
  }
  let parsed: unknown;
  try {
    const text = await request.clone().text();
    if (encoder.encode(text).byteLength > MAX_BODY_BYTES) {
      return out;
    }
    parsed = JSON.parse(text);
  } catch {
    return out;
  }
  const message = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!isRecord(message)) {
    return out;
  }
  out.rpcMethod = keep(message.method, RPC_METHOD);
  const params = isRecord(message.params) ? message.params : {};
  if (message.method === "tools/call") {
    out.tool = keep(params.name, TOOL_NAME);
    const serialized =
      params.arguments === undefined
        ? undefined
        : JSON.stringify(params.arguments);
    out.argBytes = serialized ? encoder.encode(serialized).byteLength : 0;
  }
  const requestMeta = isRecord(params._meta) ? params._meta : {};
  const clientInfo = isRecord(params.clientInfo)
    ? params.clientInfo
    : requestMeta[CLIENT_INFO_META_KEY];
  if (isRecord(clientInfo)) {
    out.clientName = keep(clientInfo.name, CLIENT_NAME);
    out.clientVersion = keep(clientInfo.version, CLIENT_VERSION);
  }
  out.clientCaps = capabilityKeys(
    params.capabilities ?? requestMeta[CLIENT_CAPABILITIES_META_KEY],
  );
  return out;
}

function readExtra(authInfo: AuthInfo | undefined): McpExtra {
  const relay = authInfo?.extra?.relay;
  if (!isRecord(relay)) {
    throw new Error("missing_request_context");
  }
  return relay as unknown as McpExtra;
}

const mcp = createMcpHandler((rc) => {
  const { props, env, meta, waitUntil, grantId } = readExtra(rc.authInfo);
  meta.era = rc.era;
  return buildMcpServer({ props, env, meta, waitUntil, grantId });
});

// Same 403 JSON-RPC answer as the SDK's hostHeaderValidationResponse. The Host header is not
// always exposed on a Worker request (it is absent through service bindings and in tests), so
// the request URL host, which a Worker derives from it, is the fallback source.
function hostRefusal(
  request: Request,
  allowedHostname: string,
): Response | undefined {
  const hostHeader = request.headers.get("host") ?? new URL(request.url).host;
  const result = validateHostHeader(hostHeader, [allowedHostname]);
  if (result.ok) {
    return undefined;
  }
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32000, message: result.message },
      id: null,
    }),
    { status: 403, headers: { "Content-Type": "application/json" } },
  );
}

function internalError(): Response {
  return new Response("Erreur interne.", {
    status: 500,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

// The 401 the library itself sends for an invalid token (same Bearer challenge, same scope hint,
// resource metadata URL derived from the audience the token was accepted for), so a Claude that
// meets it refreshes or reconnects exactly as for an expired token.
function revokedTokenResponse(audience: string): Response {
  const resource = new URL(audience);
  const suffix = resource.pathname === "/" ? "" : resource.pathname;
  const metadataUrl = `${resource.origin}/.well-known/oauth-protected-resource${suffix}${resource.search}`;
  return new Response(null, {
    status: 401,
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "WWW-Authenticate": `Bearer realm="OAuth", resource_metadata="${metadataUrl}", error="invalid_token", scope="${MCP_SCOPES}"`,
    },
  });
}

// A D1 outage must not look like a revoked grant: the client retries, the grant survives.
function unavailable(): Response {
  return new Response("Service temporairement indisponible.", {
    status: 503,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Retry-After": "5",
    },
  });
}

export const mcpApiHandler = {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const start = Date.now();
    const { pathname } = new URL(request.url);
    const baseHost = new URL(env.PUBLIC_BASE_URL).hostname;
    const meta: RequestMeta = { era: undefined, clientCaps: undefined };
    let metadata: RequestMetadata = {};
    // Known once the props are verified: the kind of the grant (absent: written before phase 11).
    let assistant: AssistantWordsKind | undefined;

    const finish = (response: Response): Response => {
      logEvent({
        event: "mcp_request",
        method: request.method as "GET",
        route: routeTemplate(pathname),
        status: response.status,
        ms: Date.now() - start,
        era: meta.era,
        ...(assistant === undefined ? {} : { assistant }),
        ...metadata,
      });
      return response;
    };

    // DNS rebinding and cross-site protection. An absent Origin passes: Anthropic's cloud
    // sends none. The Host check always runs; the four assistant origins skip only the Origin one.
    const refused =
      hostRefusal(request, baseHost) ??
      (isAssistantOrigin(request)
        ? undefined
        : originValidationResponse(request, [baseHost]));
    if (refused) {
      return finish(refused);
    }

    const rawProps = (ctx as ExecutionContext<unknown>).props;
    const props = AccountPropsSchema.safeParse(rawProps);
    const auth = (ctx as Partial<OAuthResourceContext<unknown>>).auth;
    if (!props.success || !auth) {
      return finish(internalError());
    }

    assistant = props.data.assistant ?? "legacy";
    meta.assistant = assistant;

    // Strongly consistent revocation guard (research Pattern 6, Pitfall 7): KV may still hold a
    // valid token for up to a minute after a revoke, D1 never does. Runs before the MCP server
    // is built; a token whose grant is unknown or revoked is refused like an invalid one.
    const userId = props.data.userId;
    const grantId = grantIdFromToken(auth.token, userId);
    let state: "active" | "revoked" | "unknown" = "unknown";
    if (grantId !== null) {
      try {
        state = await checkGrantActive(env.DB, userId, grantId);
      } catch {
        return finish(unavailable());
      }
    }
    if (grantId === null || state !== "active") {
      return finish(revokedTokenResponse(auth.audience));
    }

    metadata = await extractMetadata(request);
    meta.clientCaps = metadata.clientCaps;

    const authInfo: AuthInfo = {
      token: auth.token,
      clientId: auth.clientId ?? "unknown",
      scopes: auth.scope,
      ...(auth.expiresAt === undefined ? {} : { expiresAt: auth.expiresAt }),
      extra: {
        relay: {
          props: props.data,
          env,
          meta,
          waitUntil: (promise) => ctx.waitUntil(promise),
          grantId,
        } satisfies McpExtra,
      },
    };
    return finish(await mcp.fetch(request, { authInfo }));
  },
} satisfies ExportedHandler<Env>;
