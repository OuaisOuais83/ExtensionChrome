// Consent page (UI-SPEC P4), the trust-critical moment of the product: Claude asks for access
// and the signed-in user sees, in plain words, which account will be linked.
//
// Gate order: parse the request (library) -> no session -> /connexion -> unverified e-mail ->
// 403 -> empty display name -> /bienvenue -> consent page. The approval is bound to the account
// the page named by an HMAC proof (research Pattern 4): if the browser session changed between
// display and click, the approval is refused and the page is shown again for the current account.
//
// Follows the library's docs/consent-page.md. The texts the library attaches to its failures are
// English and attacker-influenced: they are never rendered, only mapped to fixed French pages.
import {
  AuthorizationError,
  CimdFetchError,
  type ConsentDescription,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import type { Context } from "hono";
import {
  AccountPropsSchema,
  grantMetadataFor,
  signAccountProof,
  verifyAccountProof,
} from "./auth/account.ts";
import {
  isSameOriginPost,
  readSession,
  type SessionUser,
} from "./auth/internal.ts";
import { safeNext } from "./auth/next-url.ts";
import { logEvent } from "./log.ts";
import {
  type AssistantKind,
  assistantName,
  assistantOf,
} from "./oauth/assistant.ts";
import { Alert, Button, Card, DefinitionList } from "./ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "./ui/page.tsx";

export type AuthorizeBindings = Env & { OAUTH_PROVIDER: OAuthHelpers };
type AuthorizeContext = Context<{ Bindings: AuthorizeBindings }>;

const GRANTABLE_SCOPES: readonly string[] = ["mcp:tools", "offline_access"];

// The heading names what is being linked, from the kind the full verified redirect URI gives
// (UI-SPEC D170, phase-11 review F1: a host alone would name ChatGPT for any chatgpt.com URI). Claude and a local application keep the bytes of before phase 11.
const CLAUDE_HEADING = "Relier un Claude à votre compte";
const HEADINGS: Record<AssistantKind, string> = {
  claude: CLAUDE_HEADING,
  local: CLAUDE_HEADING,
  chatgpt: "Relier ChatGPT à votre compte",
  lechat: "Relier Le Chat à votre compte",
  other: "Relier un assistant à votre compte",
};

const COPY = {
  title: "Autoriser l'accès",
  accountLabel: "Cet accès sera relié au compte",
  changeAccount: "Ce n'est pas vous ? Changer de compte",
  application: "Application",
  publisher: "Éditeur",
  destination: "L'accès sera envoyé à",
  unverifiedPublisher: "nom déclaré par l'application, non vérifié",
  loopback:
    "Cet accès part vers une application de votre ordinateur (Claude Code par exemple). Continuez seulement si vous venez de lancer la connexion.",
  consequences: "Ce que cette application pourra faire",
  removal:
    "Vous pourrez retirer cet accès à tout moment depuis « Assistants connectés ».",
  verify: "Vérifiez que le compte ci-dessus est le vôtre avant d'autoriser.",
  approve: "Autoriser l'accès",
  deny: "Refuser l'accès",
  accountChanged:
    "Votre compte a changé depuis l'affichage de cette page. Vérifiez le compte ci-dessus, puis autorisez à nouveau.",
  invalidRequest: {
    heading: "Cette demande de connexion n'est pas valide",
    body: "Retournez dans votre assistant (Claude, ChatGPT ou Le Chat) et relancez l'ajout du connecteur.",
  },
  expired: {
    heading: "Cette demande a expiré",
    body: "Retournez dans votre assistant (Claude, ChatGPT ou Le Chat) et relancez l'ajout du connecteur.",
  },
  unverifiable: {
    heading: "Cette application n'a pas pu être vérifiée",
    body: "Retournez dans votre assistant (Claude, ChatGPT ou Le Chat) et réessayez. Si cela continue, prévenez la personne qui vous a invité(e).",
  },
} as const;

// « Claude » for Claude and a local application (Claude Code), the product name for ChatGPT and
// Le Chat, « cet assistant » when the host names none.
function scopeLine(
  scope: string,
  productName: string,
  kind: AssistantKind,
): string {
  return scope === "mcp:tools"
    ? `Utiliser ${productName} en votre nom, depuis vos conversations avec ${assistantName(kind) ?? "cet assistant"}.`
    : "Rester connectée sans vous redemander votre accord, jusqu'à ce que vous retiriez l'accès.";
}

function intersectScopes(requested: readonly string[]): string[] {
  return requested.filter((scope) => GRANTABLE_SCOPES.includes(scope));
}

// The scopes the page offers: the grantable ones the client asked for, and when it asked for
// nothing grantable (no scope parameter, an empty one, or names only we do not know: ChatGPT and
// Le Chat may send any of these) the one scope a connector needs, « mcp:tools » (11-CONTEXT G4).
// It is listed on the page and posted back as a hidden field, so the user sees what is granted
// and the approval below hands the library an explicit scope (its approveConsent contract: « scope
// is what the user approved »). « offline_access » is never defaulted, and a request that names
// any grantable scope keeps today's intersection exactly (« offline_access » alone stays alone).
function requestedScopes(details: ConsentDescription): string[] {
  const requested = intersectScopes(details.scope);
  return requested.length === 0 ? ["mcp:tools"] : requested;
}

function clientKindOf(clientId: string): "cimd" | "dcr" {
  return clientId.startsWith("https://") ? "cimd" : "dcr";
}

// The consent URL as the browser sent it: the sign-in and sign-out pages bring the user back to
// exactly this request, which the library then validates again from scratch.
function consentPath(request: Request): string {
  return `/authorize${new URL(request.url).search}`;
}

export interface ConsentPageProps {
  productName: string;
  user: { name: string; email: string };
  details: ConsentDescription;
  handle: string;
  proof: string;
  returnTo: string;
  error?: "account-changed";
}

// hono/jsx escapes every interpolated string: client metadata never reaches the page raw. Long
// values wrap through the shared classes (overflow-wrap: anywhere), nothing is truncated.
export function ConsentPage(props: ConsentPageProps) {
  const { details, user, productName } = props;
  const scopes = requestedScopes(details);
  const assistant = assistantOf(details);
  const hasName = user.name.trim() !== "";
  return (
    <Page title={fr(COPY.title)} productName={productName} shell="focus">
      <div class="form-page consent">
        <h1>{fr(HEADINGS[assistant])}</h1>
        {props.error === "account-changed" ? (
          <Alert kind="error" id="resume-erreurs">
            {fr(COPY.accountChanged)}
          </Alert>
        ) : null}
        <Card>
          <p class="caption">{fr(COPY.accountLabel)}</p>
          {hasName ? <p class="account-name">{user.name}</p> : null}
          <p class={hasName ? "account-email" : "account-name"}>{user.email}</p>
          <form method="post" action="/deconnexion">
            <input type="hidden" name="next" value={props.returnTo} />
            <Button variant="link">{fr(COPY.changeAccount)}</Button>
          </form>
        </Card>
        <DefinitionList
          items={[
            { term: fr(COPY.application), detail: details.clientName },
            {
              term: fr(COPY.publisher),
              detail: details.clientDomain
                ? fr(`publiée par ${details.clientDomain}`)
                : fr(COPY.unverifiedPublisher),
            },
            { term: fr(COPY.destination), detail: details.redirectHost },
          ]}
        />
        {details.redirectIsLoopback ? (
          <Alert kind="warn">{fr(COPY.loopback)}</Alert>
        ) : null}
        <form method="post">
          <input type="hidden" name="handle" value={props.handle} />
          {scopes.map((scope) => (
            <input type="hidden" name="scope" value={scope} />
          ))}
          <input type="hidden" name="account_proof" value={props.proof} />
          <section class="consequences">
            <h2>{fr(COPY.consequences)}</h2>
            <ul class="scope-list">
              {scopes.map((scope) => (
                <li>{fr(scopeLine(scope, productName, assistant))}</li>
              ))}
            </ul>
            <p>{fr(COPY.removal)}</p>
          </section>
          <p class="verify">{fr(COPY.verify)}</p>
          <div class="actions">
            <Button variant="primary" name="decision" value="approve">
              {fr(COPY.approve)}
            </Button>
            <Button
              variant="secondary"
              name="decision"
              value="deny"
              formnovalidate
            >
              {fr(COPY.deny)}
            </Button>
          </div>
        </form>
      </div>
    </Page>
  );
}

type StatusKey = "invalidRequest" | "expired" | "unverifiable";

// Every failure page of the consent flow: fixed French copy, focus shell, the consent CSP.
function failurePage(c: AuthorizeContext, key: StatusKey): Promise<Response> {
  return renderStatus(400, c.env.PRODUCT_NAME, {
    shell: "focus",
    csp: "authorize",
    copy: COPY[key],
  });
}

function refusedPage(c: AuthorizeContext): Promise<Response> {
  return renderStatus(403, c.env.PRODUCT_NAME, {
    shell: "focus",
    csp: "authorize",
  });
}

// Maps a library failure of the request phase. The library's own wording is never rendered.
function mapRequestError(
  error: unknown,
  c: AuthorizeContext,
): Response | Promise<Response> {
  if (error instanceof AuthorizationError && error.redirectTo) {
    return new Response(null, {
      status: 302,
      headers: { Location: error.redirectTo },
    });
  }
  if (error instanceof AuthorizationError) {
    return failurePage(c, "invalidRequest");
  }
  if (error instanceof CimdFetchError) {
    return failurePage(c, "unverifiable");
  }
  throw error;
}

function redirect(location: string, base?: Headers): Response {
  const headers = new Headers(base);
  headers.set("Location", location);
  headers.set("Cache-Control", "no-store");
  return new Response(null, { status: 302, headers });
}

function signInUrl(returnTo: string, message?: "session-expiree"): string {
  const next = safeNext(returnTo, "");
  const query = [
    next === "" ? "" : `next=${encodeURIComponent(next)}`,
    message ? `msg=${message}` : "",
  ]
    .filter((part) => part !== "")
    .join("&");
  return query === "" ? "/connexion" : `/connexion?${query}`;
}

function welcomeUrl(returnTo: string): string {
  return `/bienvenue?next=${encodeURIComponent(safeNext(returnTo))}`;
}

// Account gates shared by the page and the decision: the e-mail must be verified and the
// display name set, otherwise the consent page could not name the account.
function gateFor(
  user: SessionUser,
  returnTo: string,
): { kind: "forbidden" } | { kind: "welcome"; to: string } | null {
  if (!user.emailVerified) {
    return { kind: "forbidden" };
  }
  if (user.name.trim() === "") {
    return { kind: "welcome", to: welcomeUrl(returnTo) };
  }
  return null;
}

export async function authorizeGet(c: AuthorizeContext): Promise<Response> {
  const oauth = c.env.OAUTH_PROVIDER;
  try {
    // Validation first: a malformed request, an unregistered redirect or a missing PKCE
    // challenge is answered before any session is looked at.
    const authRequest = await oauth.parseAuthRequest(c.req.raw);
    const returnTo = consentPath(c.req.raw);
    if (safeNext(returnTo, "") === "") {
      return await failurePage(c, "invalidRequest");
    }
    const user = await readSession(c.env, c.req.raw);
    if (!user) {
      logEvent({
        event: "authorize_decision",
        decision: "no_session",
        clientKind: clientKindOf(authRequest.clientId),
      });
      return redirect(signInUrl(returnTo));
    }
    const gate = gateFor(user, returnTo);
    if (gate?.kind === "forbidden") {
      return await refusedPage(c);
    }
    if (gate?.kind === "welcome") {
      return redirect(gate.to);
    }
    // describeConsent first: a failed client lookup leaves nothing in KV.
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    const proof = await signAccountProof(
      c.env.BETTER_AUTH_SECRET,
      consent.handle,
      user.id,
    );
    return await renderPage(
      <ConsentPage
        productName={c.env.PRODUCT_NAME}
        user={user}
        details={details}
        handle={consent.handle}
        proof={proof}
        returnTo={returnTo}
      />,
      { headers: consent.headers, csp: "authorize" },
    );
  } catch (error) {
    return mapRequestError(error, c);
  }
}

export async function authorizePost(c: AuthorizeContext): Promise<Response> {
  const oauth = c.env.OAUTH_PROVIDER;
  const request = c.req.raw;
  // Before anything else, and without touching the handle: a foreign page cannot spend it.
  if (!isSameOriginPost(request, c.env)) {
    return refusedPage(c);
  }
  try {
    const form = await request.formData();
    const handle = String(form.get("handle") ?? "");
    const decision = String(form.get("decision") ?? "");

    if (decision !== "approve") {
      let denied: Awaited<ReturnType<OAuthHelpers["denyConsent"]>>;
      try {
        denied = await oauth.denyConsent(request, handle);
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return await failurePage(c, "expired");
        }
        throw error;
      }
      logEvent({
        event: "authorize_decision",
        decision: "deny",
        clientKind: clientKindOf(denied.request.clientId),
      });
      return new Response(null, { status: 302, headers: denied.headers });
    }

    const returnTo = consentPath(request);
    const user = await readSession(c.env, request);
    if (!user) {
      logEvent({ event: "authorize_decision", decision: "no_session" });
      return redirect(signInUrl(returnTo, "session-expiree"));
    }
    const gate = gateFor(user, returnTo);
    if (gate?.kind === "forbidden") {
      return await refusedPage(c);
    }
    if (gate?.kind === "welcome") {
      return redirect(gate.to);
    }

    // The proof is checked BEFORE approveConsent, which consumes the handle: a refused
    // approval leaves the handle usable for the account the page is shown again for.
    const proof = String(form.get("account_proof") ?? "");
    if (
      !(await verifyAccountProof(
        c.env.BETTER_AUTH_SECRET,
        handle,
        user.id,
        proof,
      ))
    ) {
      const authRequest = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(authRequest);
      logEvent({
        event: "authorize_decision",
        decision: "account_changed",
        clientKind: clientKindOf(authRequest.clientId),
      });
      return await renderPage(
        <ConsentPage
          productName={c.env.PRODUCT_NAME}
          user={user}
          details={details}
          handle={handle}
          proof={
            await signAccountProof(c.env.BETTER_AUTH_SECRET, handle, user.id)
          }
          returnTo={returnTo}
          error="account-changed"
        />,
        { status: 400, csp: "authorize" },
      );
    }

    const scope = form
      .getAll("scope")
      .map(String)
      .filter((value) => GRANTABLE_SCOPES.includes(value));
    let approved: Awaited<ReturnType<OAuthHelpers["approveConsent"]>>;
    try {
      approved = await oauth.approveConsent(request, handle, { scope });
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return await failurePage(c, "expired");
      }
      throw error;
    }
    const details = await oauth.describeConsent(approved.request);
    // The same kind feeds the page copy, the grant metadata and the props (G1, G3): a label from
    // the full verified redirect URI, never a permission.
    const assistant = assistantOf(details);
    // The metadata of a Claude grant stays byte-identical to what 58b2066 wrote (an absent kind
    // reads as Claude's own words and surface lines, and tracer.flow.test.ts pins the metadata
    // keys to v, client, domain, surface): only the other kinds add the key. The props always
    // carry the kind.
    const metadataKind = assistant === "claude" ? undefined : assistant;
    // The user's earlier grants are kept: replacing them would sign out their other Claude
    // installations (research Pitfall 9).
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: user.id,
      metadata: grantMetadataFor(details, metadataKind),
      scope: approved.request.scope,
      props: AccountPropsSchema.parse({
        userId: user.id,
        authorizedAt: new Date().toISOString(),
        assistant,
      }),
    });
    logEvent({
      event: "authorize_decision",
      decision: "approve",
      clientKind: clientKindOf(approved.request.clientId),
      assistant,
    });
    approved.headers.set("Location", redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    return mapRequestError(error, c);
  }
}
