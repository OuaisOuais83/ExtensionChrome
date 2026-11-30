// Sign-in by e-mail code (UI-SPEC P1 and P2). Plain forms, no client script. Every write goes
// through Better Auth's HTTP handler (callAuth), after our own same-origin check. No state
// exists before the code is verified: the address travels in a hidden field of the code page.
import type { Context } from "hono";
import { z } from "zod";
import { createAuth, NO_MAIL } from "../auth/create-auth.ts";
import {
  callAuth,
  forwardSetCookies,
  isSameOriginPost,
} from "../auth/internal.ts";
import { DEFAULT_NEXT, safeNext } from "../auth/next-url.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { trackedMailer } from "../email/sender.ts";
import { logEvent } from "../log.ts";
import { Alert, Button, Field } from "../ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const EMAIL_MAX = 254;
const CODE_PATTERN = /^[0-9]{6}$/;
const EmailSchema = z.email().max(EMAIL_MAX);

const SUMMARY_ID = "resume-erreurs";

const COPY = {
  lead: "Entrez votre adresse e-mail : nous vous envoyons un code à 6 chiffres. Il n'y a pas de mot de passe. Si vous n'avez pas encore de compte, il est créé à votre première connexion.",
  authorizeContext:
    "Vous êtes en train de relier un Claude à votre compte. Connectez-vous d'abord pour continuer.",
  signedOut: "Vous êtes déconnecté.",
  sessionExpired: "Votre session a expiré. Reconnectez-vous pour continuer.",
  invalidEmail:
    "Cette adresse e-mail n'est pas valide. Vérifiez-la, par exemple prenom@societe.fr.",
  sendFailed:
    "Nous n'avons pas pu envoyer l'e-mail. Réessayez dans un instant.",
  rateLimitSend:
    "Trop de demandes pour le moment. Patientez une minute, puis demandez un nouveau code.",
  rateLimitVerify:
    "Trop de tentatives. Patientez une minute avant de réessayer.",
  wrongCodeLead: "Code incorrect.",
  wrongCodeBody:
    "Vérifiez le code dans l'e-mail le plus récent. Après 3 essais, il faudra demander un nouveau code.",
  wrongCodeField: "Ce code n'est pas le bon.",
  malformedCode: "Le code comporte 6 chiffres.",
  generic:
    "Une erreur est survenue de notre côté. Réessayez dans un instant. Si elle continue, prévenez la personne qui vous a invité(e).",
} as const;

export type Notice = "authorize" | "deconnecte" | "session-expiree";

export type EmailError = "invalid-email" | "send-failed" | "rate-limited";

export interface ConnexionPageProps {
  productName: string;
  next: string;
  email: string;
  notices: readonly Notice[];
  error?: EmailError;
}

function NoticeAlert(props: { notice: Notice }) {
  const text =
    props.notice === "authorize"
      ? COPY.authorizeContext
      : props.notice === "deconnecte"
        ? COPY.signedOut
        : COPY.sessionExpired;
  return <Alert kind="info">{fr(text)}</Alert>;
}

// P1: e-mail entry.
export function ConnexionPage(props: ConnexionPageProps) {
  const fieldError =
    props.error === "invalid-email" ? fr(COPY.invalidEmail) : undefined;
  return (
    <Page title="Se connecter" productName={props.productName} shell="focus">
      <div class="form-page">
        <p class="caption">Étape 1 sur 2</p>
        <h1>{fr(`Se connecter à ${props.productName}`)}</h1>
        <p>{fr(COPY.lead)}</p>
        {props.notices.map((notice) => (
          <NoticeAlert notice={notice} />
        ))}
        {props.error === "invalid-email" ? (
          <Alert
            kind="error"
            lead="Adresse e-mail incorrecte."
            id={SUMMARY_ID}
            tabindex={-1}
            autofocus
          >
            <p>
              <a href="#email">{fieldError}</a>
            </p>
          </Alert>
        ) : null}
        {props.error === "send-failed" ? (
          <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
            {fr(COPY.sendFailed)}
          </Alert>
        ) : null}
        {props.error === "rate-limited" ? (
          <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
            {fr(COPY.rateLimitSend)}
          </Alert>
        ) : null}
        <form method="post" action="/connexion/email">
          <input type="hidden" name="next" value={props.next} />
          <Field
            name="email"
            label="Adresse e-mail"
            kind="email"
            value={props.email}
            placeholder="prenom@societe.fr"
            autocomplete="email"
            maxlength={EMAIL_MAX}
            required
            error={fieldError}
          />
          <div class="actions">
            <Button variant="primary">Recevoir le code</Button>
          </div>
        </form>
      </div>
    </Page>
  );
}

export type CodeError =
  | "wrong-code"
  | "malformed-code"
  | "rate-limited"
  | "send-failed"
  | "generic";

export interface CodePageProps {
  productName: string;
  next: string;
  email: string;
  error?: CodeError;
  // The page follows « Renvoyer un code »: a polite confirmation of the new send.
  resent?: boolean;
}

function codeFieldError(error: CodeError | undefined): string | undefined {
  if (error === "wrong-code") {
    return fr(COPY.wrongCodeField);
  }
  if (error === "malformed-code") {
    return fr(COPY.malformedCode);
  }
  return undefined;
}

// P2: code entry.
export function CodePage(props: CodePageProps) {
  const fieldError = codeFieldError(props.error);
  const hasSummary = props.error !== undefined;
  const changeAddress = `/connexion?email=${encodeURIComponent(props.email)}&next=${encodeURIComponent(props.next)}`;
  return (
    <Page title="Se connecter" productName={props.productName} shell="focus">
      <div class="form-page">
        <p class="caption">Étape 2 sur 2</p>
        <h1>Entrez votre code</h1>
        <p>
          {fr(
            `Nous avons envoyé un code à 6 chiffres à ${props.email}. Il est valable 10 minutes.`,
          )}
        </p>
        {props.resent && !hasSummary ? (
          <Alert kind="success">
            {fr(`Un nouveau code vient d'être envoyé à ${props.email}.`)}
          </Alert>
        ) : null}
        {fieldError ? (
          <Alert
            kind="error"
            lead={fr(COPY.wrongCodeLead)}
            id={SUMMARY_ID}
            tabindex={-1}
            autofocus
          >
            {props.error === "wrong-code" ? (
              <p>{fr(COPY.wrongCodeBody)}</p>
            ) : null}
            <p>
              <a href="#code">{fieldError}</a>
            </p>
          </Alert>
        ) : null}
        {props.error === "rate-limited" ? (
          <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
            {fr(COPY.rateLimitVerify)}
          </Alert>
        ) : null}
        {props.error === "send-failed" ? (
          <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
            {fr(COPY.sendFailed)}
          </Alert>
        ) : null}
        {props.error === "generic" ? (
          <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
            {fr(COPY.generic)}
          </Alert>
        ) : null}
        <form method="post" action="/connexion/code">
          <input type="hidden" name="email" value={props.email} />
          <input type="hidden" name="next" value={props.next} />
          <Field
            name="code"
            label="Code à 6 chiffres"
            kind="code"
            helper={fr("Rien reçu ? Regardez dans vos courriers indésirables.")}
            error={fieldError}
            required
            autofocus={!hasSummary}
          />
          <div class="actions">
            <Button variant="primary">Se connecter</Button>
          </div>
        </form>
        <div class="actions">
          <form method="post" action="/connexion/email">
            <input type="hidden" name="email" value={props.email} />
            <input type="hidden" name="next" value={props.next} />
            <input type="hidden" name="resend" value="1" />
            <Button variant="secondary">Renvoyer un code</Button>
          </form>
          <Button variant="link" href={changeAddress}>
            Changer d'adresse e-mail
          </Button>
        </div>
      </div>
    </Page>
  );
}

// Only string fields are read; a file part or an array is ignored.
export async function readForm(c: Ctx): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const body = await c.req.parseBody();
    for (const [key, value] of Object.entries(body)) {
      if (typeof value === "string") {
        out[key] = value;
      }
    }
  } catch {
    // An unreadable body is an empty form: the validation below refuses it.
  }
  return out;
}

function parseEmail(value: string | undefined): string | undefined {
  const parsed = EmailSchema.safeParse((value ?? "").trim().toLowerCase());
  return parsed.success ? parsed.data : undefined;
}

// Better Auth sends the wait in seconds as x-retry-after; fall back to the 60 s window.
function retryAfterOf(response: Response): number {
  const raw = response.headers.get("x-retry-after");
  const seconds = raw === null ? Number.NaN : Number.parseInt(raw, 10);
  return Number.isFinite(seconds) && seconds >= 1 && seconds <= 3600
    ? seconds
    : 60;
}

async function errorCodeOf(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "code" in body) {
      return typeof body.code === "string" ? body.code : undefined;
    }
  } catch {
    // No JSON body: no code.
  }
  return undefined;
}

export async function connexionGet(c: Ctx): Promise<Response> {
  const next = safeNext(c.req.query("next"));
  const msg = c.req.query("msg");
  const notices: Notice[] = [];
  if (msg === "deconnecte" || msg === "session-expiree") {
    notices.push(msg);
  }
  if (next.startsWith("/authorize")) {
    notices.push("authorize");
  }
  const email = (c.req.query("email") ?? "").slice(0, EMAIL_MAX);
  return renderPage(
    <ConnexionPage
      productName={c.env.PRODUCT_NAME}
      next={next}
      email={email}
      notices={notices}
    />,
  );
}

export async function connexionEmailPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const form = await readForm(c);
  const next = safeNext(form.next);
  const productName = c.env.PRODUCT_NAME;
  const resend = form.resend === "1";
  const email = parseEmail(form.email);
  if (!email) {
    return renderPage(
      <ConnexionPage
        productName={productName}
        next={next}
        email={(form.email ?? "").trim().slice(0, EMAIL_MAX)}
        notices={[]}
        error="invalid-email"
      />,
      { status: 400 },
    );
  }

  const tracked = trackedMailer(c.env);
  const auth = createAuth(c.env, tracked.mailer);
  const response = await callAuth(
    c.env,
    auth,
    c.req.raw,
    "/email-otp/send-verification-otp",
    { email, type: "sign-in" },
  );

  // The library answers 200 even when the sender threw (see trackedMailer): the send itself
  // decides between the code page and the 502.
  if (response.ok && tracked.delivered()) {
    logEvent({ event: "signin", signinStep: "code_sent" });
    return renderPage(
      <CodePage
        productName={productName}
        next={next}
        email={email}
        resent={resend}
      />,
    );
  }
  if (response.status === 429) {
    logEvent({ event: "signin", signinStep: "rate_limited" });
    const retryAfter = retryAfterOf(response);
    return renderPage(
      resend ? (
        <CodePage
          productName={productName}
          next={next}
          email={email}
          error="rate-limited"
        />
      ) : (
        <ConnexionPage
          productName={productName}
          next={next}
          email={email}
          notices={[]}
          error="rate-limited"
        />
      ),
      { status: 429, retryAfter },
    );
  }
  // The library's own error text is never shown: it is English and may carry provider text.
  logEvent({ event: "signin", signinStep: "send_failed" });
  return renderPage(
    resend ? (
      <CodePage
        productName={productName}
        next={next}
        email={email}
        error="send-failed"
      />
    ) : (
      <ConnexionPage
        productName={productName}
        next={next}
        email={email}
        notices={[]}
        error="send-failed"
      />
    ),
    { status: 502 },
  );
}

// A refresh or a bookmark of the code page has no state to restore: back to the first step.
export function connexionCodeGet(c: Ctx): Response {
  return c.redirect("/connexion", 302);
}

export async function connexionCodePost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const form = await readForm(c);
  const next = safeNext(form.next);
  const productName = c.env.PRODUCT_NAME;
  const email = parseEmail(form.email);
  if (!email) {
    return renderStatus(400, productName);
  }
  const page = (error: CodeError) => (
    <CodePage
      productName={productName}
      next={next}
      email={email}
      error={error}
    />
  );
  // Whitespace inside a pasted code ("123 456") is dropped before the format check.
  const code = (form.code ?? "").replace(/\s+/g, "");
  if (!CODE_PATTERN.test(code)) {
    return renderPage(page("malformed-code"), { status: 400 });
  }

  const auth = createAuth(c.env, NO_MAIL);
  const response = await callAuth(
    c.env,
    auth,
    c.req.raw,
    "/sign-in/email-otp",
    {
      email,
      otp: code,
    },
  );

  if (response.ok) {
    let userName = "";
    try {
      const body: unknown = await response.clone().json();
      if (
        typeof body === "object" &&
        body !== null &&
        "user" in body &&
        typeof body.user === "object" &&
        body.user !== null &&
        "name" in body.user &&
        typeof body.user.name === "string"
      ) {
        userName = body.user.name.trim();
      }
    } catch {
      // Treated as an unnamed user: the welcome step asks for the name.
    }
    logEvent({ event: "signin", signinStep: "code_accepted" });
    const headers = new Headers({ "Cache-Control": "no-store" });
    headers.set(
      "Location",
      userName === ""
        ? `/bienvenue?next=${encodeURIComponent(next)}`
        : safeNext(next, DEFAULT_NEXT),
    );
    forwardSetCookies(response, headers);
    return new Response(null, { status: 302, headers });
  }
  if (response.status === 429) {
    logEvent({ event: "signin", signinStep: "rate_limited" });
    return renderPage(page("rate-limited"), {
      status: 429,
      retryAfter: retryAfterOf(response),
    });
  }
  const errorCode = await errorCodeOf(response);
  if (response.status === 400 && errorCode === "INVALID_OTP") {
    logEvent({ event: "signin", signinStep: "code_rejected" });
    return renderPage(page("wrong-code"), { status: 400 });
  }
  // Locked-out and expired codes get their dedicated screens in plan 02-06; until then they
  // share the generic sentence.
  logEvent({
    event: "signin",
    signinStep:
      errorCode === "TOO_MANY_ATTEMPTS"
        ? "code_locked"
        : errorCode === "OTP_EXPIRED"
          ? "code_expired"
          : "code_rejected",
  });
  return renderPage(page("generic"), { status: 500 });
}

// Sign-out: the library deletes the session row and clears the cookies; the old cookie is then
// worthless even if a copy exists. The way back carries a next only when it is allow-listed.
export async function deconnexionPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const form = await readForm(c);
  const response = await callAuth(
    c.env,
    createAuth(c.env, NO_MAIL),
    c.req.raw,
    "/sign-out",
    {},
  );
  logEvent({ event: "signin", signinStep: "signed_out" });
  const next = safeNext(form.next, "");
  const headers = new Headers({
    Location:
      next === ""
        ? "/connexion?msg=deconnecte"
        : `/connexion?msg=deconnecte&next=${encodeURIComponent(next)}`,
    "Cache-Control": "no-store",
  });
  forwardSetCookies(response, headers);
  return new Response(null, { status: 302, headers });
}
