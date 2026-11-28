// Spike consent page (phase 1 only). Follows the library's docs/consent-page.md: the page shows
// the client name, the redirect host and the linked account in plain text, and approval needs the
// spike access code. Phase 2 replaces the access code by a real sign-in (AUTH-03).
import {
  AuthorizationError,
  CimdFetchError,
  type ConsentDescription,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import type { Context } from "hono";
import { logEvent } from "./log.ts";
import {
  isAccessCodeValid,
  SpikePropsSchema,
  spikeUserId,
} from "./spike/identity.ts";

export type AuthorizeBindings = Env & { OAUTH_PROVIDER: OAuthHelpers };
type AuthorizeContext = Context<{ Bindings: AuthorizeBindings }>;

const GRANTABLE_SCOPES: readonly string[] = ["mcp:tools", "offline_access"];

// No form-action directive on purpose: Chrome applies it to the redirect that follows the
// submit, which goes to the client callback.
const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'";

function intersectScopes(requested: readonly string[]): string[] {
  return requested.filter((scope) => GRANTABLE_SCOPES.includes(scope));
}

function clientKindOf(clientId: string): "cimd" | "dcr" {
  return clientId.startsWith("https://") ? "cimd" : "dcr";
}

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

interface PageProps {
  productName: string;
  accountLabel: string;
  details: ConsentDescription;
  handle: string;
  errorMessage?: string;
}

// hono/jsx escapes every interpolated string: client metadata never reaches the page raw.
function ConsentPage(props: PageProps) {
  const { details } = props;
  const scopes = intersectScopes(details.scope);
  return (
    <html lang="fr">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`Relier un Claude — ${props.productName} (spike)`}</title>
        <style>
          {
            "body{font-family:system-ui,sans-serif;max-width:34rem;margin:2rem auto;padding:0 1rem;line-height:1.5}button{font-size:1rem;padding:.5rem 1rem;margin-right:.5rem}.err{color:#b00020}"
          }
        </style>
      </head>
      <body>
        <h1>{`Relier un Claude — ${props.productName} (spike)`}</h1>
        <p>{`Application : ${details.clientName}`}</p>
        <p>
          {details.clientDomain
            ? `publiée par ${details.clientDomain}`
            : "nom déclaré par l'application, non vérifié"}
        </p>
        <p>{`L'accès sera envoyé à : ${details.redirectHost}`}</p>
        {details.redirectIsLoopback ? (
          <p>
            Cet accès part vers une application de votre ordinateur (Claude Code
            par exemple). Continuez seulement si vous venez de lancer la
            connexion.
          </p>
        ) : null}
        <p>{`Compte relié : ${props.accountLabel}`}</p>
        {props.errorMessage ? <p class="err">{props.errorMessage}</p> : null}
        <form method="post">
          <input type="hidden" name="handle" value={props.handle} />
          {scopes.map((scope) => (
            <input type="hidden" name="scope" value={scope} />
          ))}
          <p>
            <label>
              Code d'accès du spike{" "}
              <input
                type="password"
                name="access_code"
                autocomplete="off"
                required
              />
            </label>
          </p>
          <p>
            <button type="submit" name="decision" value="approve">
              Autoriser
            </button>
            <button type="submit" name="decision" value="deny" formnovalidate>
              Refuser
            </button>
          </p>
        </form>
      </body>
    </html>
  );
}

function pageHeaders(base?: Headers): Headers {
  const headers = new Headers(base);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Content-Security-Policy", CSP);
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "no-store");
  return headers;
}

async function renderPage(
  props: PageProps,
  status: number,
  base?: Headers,
): Promise<Response> {
  const html = await Promise.resolve(ConsentPage(props).toString());
  return new Response(`<!doctype html>${html}`, {
    status,
    headers: pageHeaders(base),
  });
}

function textError(status: number, message: string): Response {
  return new Response(escapeText(message), {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function mapError(error: unknown): Response {
  if (error instanceof AuthorizationError && error.redirectTo) {
    return new Response(null, {
      status: 302,
      headers: { Location: error.redirectTo },
    });
  }
  if (error instanceof AuthorizationError) {
    return textError(
      400,
      `Demande d'autorisation refusée : ${error.description}`,
    );
  }
  if (error instanceof CimdFetchError) {
    return textError(400, "Cette application n'a pas pu être vérifiée.");
  }
  throw error;
}

export async function authorizeGet(c: AuthorizeContext): Promise<Response> {
  const oauth = c.env.OAUTH_PROVIDER;
  try {
    const authRequest = await oauth.parseAuthRequest(c.req.raw);
    // describeConsent first: a failed client lookup leaves nothing in KV.
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    return await renderPage(
      {
        productName: c.env.PRODUCT_NAME,
        accountLabel: c.env.SPIKE_ACCOUNT_EMAIL,
        details,
        handle: consent.handle,
      },
      200,
      consent.headers,
    );
  } catch (error) {
    return mapError(error);
  }
}

export async function authorizePost(c: AuthorizeContext): Promise<Response> {
  const oauth = c.env.OAUTH_PROVIDER;
  const request = c.req.raw;
  try {
    const form = await request.formData();
    const handle = String(form.get("handle") ?? "");
    const decision = String(form.get("decision") ?? "");

    if (decision !== "approve") {
      const denied = await oauth.denyConsent(request, handle);
      logEvent({
        event: "authorize_decision",
        decision: "deny",
        clientKind: clientKindOf(denied.request.clientId),
      });
      return new Response(null, { status: 302, headers: denied.headers });
    }

    // The access code is checked BEFORE approveConsent: a wrong code must not consume the
    // handle, so the owner can try again on the same page.
    const accessCode = String(form.get("access_code") ?? "");
    if (!(await isAccessCodeValid(accessCode, c.env.SPIKE_ACCESS_CODE))) {
      const authRequest = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(authRequest);
      logEvent({
        event: "authorize_decision",
        decision: "bad_code",
        clientKind: clientKindOf(authRequest.clientId),
      });
      return await renderPage(
        {
          productName: c.env.PRODUCT_NAME,
          accountLabel: c.env.SPIKE_ACCOUNT_EMAIL,
          details,
          handle,
          errorMessage: "Code d'accès incorrect.",
        },
        400,
      );
    }

    const scope = form
      .getAll("scope")
      .map(String)
      .filter((value) => GRANTABLE_SCOPES.includes(value));
    const approved = await oauth.approveConsent(request, handle, { scope });
    const userId = await spikeUserId(c.env.SPIKE_ACCOUNT_EMAIL);
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId,
      metadata: { kind: "spike" },
      scope: approved.request.scope,
      props: SpikePropsSchema.parse({
        userId,
        authorizedAt: new Date().toISOString(),
      }),
    });
    logEvent({
      event: "authorize_decision",
      decision: "approve",
      clientKind: clientKindOf(approved.request.clientId),
    });
    approved.headers.set("Location", redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    return mapError(error);
  }
}
