// Sign-in by e-mail code (UI-SPEC P1 and P2). Plain forms, no client script. Every write goes
// through Better Auth's HTTP handler (callAuth), after our own same-origin check. No state
// exists before the code is verified: the address travels in a hidden field of the code page.
import type { Context } from "hono";
import { z } from "zod";
import {
  createAuth,
  NO_MAIL,
  OTP_ALLOWED_ATTEMPTS,
} from "../auth/create-auth.ts";
import {
  callAuth,
  forwardSetCookies,
  isSameOriginPost,
  readSession,
} from "../auth/internal.ts";
import { DEFAULT_NEXT, safeNext } from "../auth/next-url.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { INVITE_LIMITS } from "../core/invite/config.ts";
import { deleteSubscription } from "../core/push-subscriptions.ts";
import { trackedMailer } from "../email/sender.ts";
import { logEvent } from "../log.ts";
import { Alert, Button, Field } from "../ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import { boundSubscriptionId, clearedCookieHeader } from "./notifications.tsx";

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
  lockedLead: "Trop d'essais : ce code n'est plus valable.",
  lockedBody: "Demandez un nouveau code pour continuer.",
  expiredLead: "Ce code a expiré.",
  expiredBody: "Les codes sont valables 10 minutes. Demandez-en un nouveau.",
  newCode: "Recevoir un nouveau code",
  malformedCode: "Le code comporte 6 chiffres.",
  generic:
    "Une erreur est survenue de notre côté. Réessayez dans un instant. Si elle continue, prévenez la personne qui vous a invité(e).",
  inviteTitle: "Entrez votre code",
  inviteLead: (email: string) =>
    `Si ${email} est bien l'adresse de cette invitation, nous venons d'y envoyer un code à 6 chiffres. Il est valable 10 minutes.`,
  inviteResentLead: (email: string) =>
    `Si ${email} est bien l'adresse de cette invitation, un nouveau code vient d'y être envoyé.`,
  inviteNoMailLead: "Rien reçu ?",
  inviteNoMail: (max: number) =>
    `Regardez dans vos courriers indésirables. Si rien n'arrive, cette adresse n'est sans doute pas celle que l'expéditeur a utilisée : dans ce cas, aucun code n'est envoyé. Après ${max} demandes, ce lien n'envoie plus de code : demandez alors un nouveau lien à l'expéditeur.`,
  inviteCodeHelper: (product: string) =>
    `Il se trouve dans l'e-mail de connexion ${product} le plus récent.`,
  inviteVerify: "Vérifier le code",
  inviteResend: "Renvoyer un code",
  googleLink: "Continuer avec Google",
  googleDivider: "ou",
  googleFailed:
    "La connexion avec Google n'a pas abouti. Réessayez, ou recevez un code par e-mail.",
  invitationContext:
    "Vous avez reçu une invitation à devenir contact. Connectez-vous pour la consulter. Si vous n'avez pas encore de compte, il sera créé à votre première connexion.",
  briefInviteContext:
    "Vous avez reçu une invitation avec un message. Connectez-vous avec l'adresse e-mail à laquelle elle vous a été envoyée.",
  messageContext:
    "Vous avez reçu un message. Connectez-vous avec l'adresse e-mail qui l'a reçu pour le consulter.",
  requestContext:
    "Quelqu'un a répondu à votre invitation. Connectez-vous pour la consulter.",
  continueContext: "Connectez-vous pour continuer.",
  confirmationContext:
    "Votre Claude a demandé un envoi qui attend votre confirmation. Connectez-vous avec le compte relié à votre Claude pour l'examiner.",
  pendingListContext: "Connectez-vous pour consulter vos envois en attente.",
  notificationsContext: "Connectez-vous pour régler vos notifications.",
  sentContext: "Connectez-vous pour consulter vos messages envoyés.",
  googleUnverified:
    "Google n'a pas confirmé cette adresse e-mail. Recevez plutôt un code par e-mail.",
} as const;

const GOOGLE_AUTH_ORIGIN = "https://accounts.google.com/";

export type Notice =
  | "authorize"
  | "deconnecte"
  | "session-expiree"
  // Phase 6: an invitation that holds a brief (the link /i/<token>).
  | "invitation-message"
  // Phase 3: why a visitor without a session is asked to sign in, from the validated next.
  | "invitation"
  | "message"
  | "demande"
  | "continuer"
  // Phase 4: a held send awaiting its confirmation, and the list of held sends.
  | "confirmation"
  | "envois-en-attente"
  // Phase 04.1: the notifications settings page.
  | "notifications"
  // Phase 5: the sender's pages.
  | "envoyes";

const NOTICE_COPY: Record<Notice, string> = {
  authorize: COPY.authorizeContext,
  deconnecte: COPY.signedOut,
  "session-expiree": COPY.sessionExpired,
  "invitation-message": COPY.briefInviteContext,
  invitation: COPY.invitationContext,
  message: COPY.messageContext,
  demande: COPY.requestContext,
  continuer: COPY.continueContext,
  confirmation: COPY.confirmationContext,
  "envois-en-attente": COPY.pendingListContext,
  notifications: COPY.notificationsContext,
  envoyes: COPY.sentContext,
};

// The context follows the validated destination only, never the raw query.
function contextOf(next: string): Notice | undefined {
  if (next.startsWith("/i/")) {
    return "invitation-message";
  }
  if (next.startsWith("/invitations/")) {
    return "invitation";
  }
  if (next.startsWith("/messages/")) {
    return "message";
  }
  if (next.startsWith("/contacts/demandes/")) {
    return "demande";
  }
  if (next.startsWith("/confirmer/")) {
    return "confirmation";
  }
  if (next === "/envois-en-attente") {
    return "envois-en-attente";
  }
  if (next === "/notifications") {
    return "notifications";
  }
  // The held sends are « /envois-en-attente », handled above: only the sender's pages match here.
  if (next === "/envois" || next.startsWith("/envois/")) {
    return "envoyes";
  }
  // /contacts/ct_…: the generic sentence (phase 5 pages of one contact).
  if (
    next === "/contacts" ||
    next === "/messages" ||
    next.startsWith("/contacts/ct_")
  ) {
    return "continuer";
  }
  return undefined;
}

export type EmailError = "invalid-email" | "send-failed" | "rate-limited";

// Fixed set: the page never echoes the query parameter that selected one of them.
export type GoogleError = "failed" | "unverified";

export interface ConnexionPageProps {
  productName: string;
  next: string;
  email: string;
  notices: readonly Notice[];
  error?: EmailError;
  // True when both Google credentials are set: only then do the divider and the link exist.
  google: boolean;
  googleError?: GoogleError;
}

function NoticeAlert(props: { notice: Notice }) {
  return <Alert kind="info">{fr(NOTICE_COPY[props.notice])}</Alert>;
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
        {props.googleError ? (
          <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
            {fr(
              props.googleError === "unverified"
                ? COPY.googleUnverified
                : COPY.googleFailed,
            )}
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
        {props.google ? (
          <>
            <p class="divider">
              <span>{COPY.googleDivider}</span>
            </p>
            <div class="actions">
              <Button
                variant="secondary"
                href={`/connexion/google?next=${encodeURIComponent(props.next)}`}
              >
                {COPY.googleLink}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Page>
  );
}

export type CodeError =
  | "wrong-code"
  | "locked"
  | "expired"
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

// The link token of a validated next that points at an invitation (/i/<40 hex>), or null.
const INVITE_NEXT = /^\/i\/([0-9a-f]{40})$/;

export function inviteTokenOf(next: string): string | null {
  return INVITE_NEXT.exec(next)?.[1] ?? null;
}

// The error alerts of the code page, in the order of the phase-2 page; the invitation variant
// shows the same ones with the same sentences.
function CodeErrorAlerts(props: { error: CodeError | undefined }) {
  const fieldError = codeFieldError(props.error);
  return (
    <>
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
    </>
  );
}

// P34: the code page of an invitation (UI-SPEC P33b). The typed address is the only thing it
// shows back, and it stays in POST bodies and hidden fields: « Changer d'adresse e-mail » goes to
// the link page with nothing in the URL, and « Renvoyer un code » posts to the link's own route.
function InviteCodePage(props: CodePageProps & { token: string }) {
  const fieldError = codeFieldError(props.error);
  const hasSummary = props.error !== undefined;
  const resendAction = `/i/${props.token}/code`;
  const changeAddress = `/i/${props.token}`;
  const noMail = (
    <Alert kind="info" lead={fr(COPY.inviteNoMailLead)}>
      <p>{fr(COPY.inviteNoMail(INVITE_LIMITS.maxOtpSends))}</p>
    </Alert>
  );
  if (props.error === "locked" || props.error === "expired") {
    const locked = props.error === "locked";
    return (
      <Page
        title={COPY.inviteTitle}
        productName={props.productName}
        shell="focus"
      >
        <div class="form-page">
          <h1>{COPY.inviteTitle}</h1>
          {noMail}
          <Alert
            kind="error"
            lead={fr(locked ? COPY.lockedLead : COPY.expiredLead)}
            id={SUMMARY_ID}
            tabindex={-1}
            autofocus
          >
            <p>{fr(locked ? COPY.lockedBody : COPY.expiredBody)}</p>
          </Alert>
          <form method="post" action={resendAction}>
            <input type="hidden" name="email" value={props.email} />
            <input type="hidden" name="resend" value="1" />
            <div class="actions">
              <Button variant="primary">{COPY.newCode}</Button>
            </div>
          </form>
          <div class="actions">
            <Button variant="link" href={changeAddress}>
              Changer d'adresse e-mail
            </Button>
          </div>
        </div>
      </Page>
    );
  }
  return (
    <Page
      title={COPY.inviteTitle}
      productName={props.productName}
      shell="focus"
    >
      <div class="form-page">
        <h1>{COPY.inviteTitle}</h1>
        <p class="account-email">
          {fr(
            props.resent
              ? COPY.inviteResentLead(props.email)
              : COPY.inviteLead(props.email),
          )}
        </p>
        {noMail}
        <CodeErrorAlerts error={props.error} />
        <form method="post" action="/connexion/code">
          <input type="hidden" name="email" value={props.email} />
          <input type="hidden" name="next" value={props.next} />
          <Field
            name="code"
            label="Code à 6 chiffres"
            kind="code"
            helper={fr(COPY.inviteCodeHelper(props.productName))}
            error={fieldError}
            required
            autofocus={!hasSummary}
          />
          <div class="actions">
            <Button variant="primary">{COPY.inviteVerify}</Button>
          </div>
        </form>
        <div class="actions">
          <form method="post" action={resendAction}>
            <input type="hidden" name="email" value={props.email} />
            <input type="hidden" name="resend" value="1" />
            <Button variant="secondary">{COPY.inviteResend}</Button>
          </form>
          <Button variant="link" href={changeAddress}>
            Changer d'adresse e-mail
          </Button>
        </div>
      </div>
    </Page>
  );
}

// P2: code entry.
export function CodePage(props: CodePageProps) {
  const inviteToken = inviteTokenOf(props.next);
  if (inviteToken !== null) {
    return <InviteCodePage {...props} token={inviteToken} />;
  }
  const fieldError = codeFieldError(props.error);
  const hasSummary = props.error !== undefined;
  const changeAddress = `/connexion?email=${encodeURIComponent(props.email)}&next=${encodeURIComponent(props.next)}`;
  if (props.error === "locked" || props.error === "expired") {
    // The code can no longer be tried: no field, no « Se connecter ». The anchor becomes the
    // primary « Recevoir un nouveau code » (UI-SPEC P2 "Ancre visuelle").
    const locked = props.error === "locked";
    return (
      <Page title="Se connecter" productName={props.productName} shell="focus">
        <div class="form-page">
          <p class="caption">Étape 2 sur 2</p>
          <h1>Entrez votre code</h1>
          <Alert
            kind="error"
            lead={fr(locked ? COPY.lockedLead : COPY.expiredLead)}
            id={SUMMARY_ID}
            tabindex={-1}
            autofocus
          >
            <p>{fr(locked ? COPY.lockedBody : COPY.expiredBody)}</p>
          </Alert>
          <form method="post" action="/connexion/email">
            <input type="hidden" name="email" value={props.email} />
            <input type="hidden" name="next" value={props.next} />
            <input type="hidden" name="resend" value="1" />
            <div class="actions">
              <Button variant="primary">{COPY.newCode}</Button>
            </div>
          </form>
          <div class="actions">
            <Button variant="link" href={changeAddress}>
              Changer d'adresse e-mail
            </Button>
          </div>
        </div>
      </Page>
    );
  }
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
        <CodeErrorAlerts error={props.error} />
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

export function googleEnabled(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID) && Boolean(env.GOOGLE_CLIENT_SECRET);
}

// Better Auth appends `error=<code>` to the error callback URL; only the one code that has its
// own sentence is read, everything else is the generic Google failure.
function googleErrorOf(
  erreur: string | undefined,
  error: string | undefined,
): GoogleError | undefined {
  if (erreur === "google-email" || error === "email_not_verified") {
    return "unverified";
  }
  return erreur === "google" ? "failed" : undefined;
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
  const context = contextOf(next);
  if (context) {
    notices.push(context);
  }
  // « Changer d'adresse e-mail » comes back here: the field is prefilled only with a valid
  // address, anything else is dropped.
  const email = parseEmail(c.req.query("email")) ?? "";
  return renderPage(
    <ConnexionPage
      productName={c.env.PRODUCT_NAME}
      next={next}
      email={email}
      notices={notices}
      google={googleEnabled(c.env)}
      googleError={
        googleEnabled(c.env)
          ? googleErrorOf(c.req.query("erreur"), c.req.query("error"))
          : undefined
      }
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
        google={googleEnabled(c.env)}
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
          google={googleEnabled(c.env)}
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
        google={googleEnabled(c.env)}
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
  if (errorCode === "TOO_MANY_ATTEMPTS") {
    logEvent({ event: "signin", signinStep: "code_locked" });
    return renderPage(page("locked"), { status: 403 });
  }
  if (errorCode === "OTP_EXPIRED") {
    logEvent({ event: "signin", signinStep: "code_expired" });
    return renderPage(page("expired"), { status: 400 });
  }
  if (response.status === 400 && errorCode === "INVALID_OTP") {
    // The library answers the same code for a wrong code, an exhausted one and a verification
    // that no longer exists: the row tells them apart.
    const state = await verificationState(c.env, email);
    if (state === "missing") {
      logEvent({ event: "signin", signinStep: "code_expired" });
      return renderPage(page("expired"), { status: 400 });
    }
    if (state === "exhausted") {
      logEvent({ event: "signin", signinStep: "code_locked" });
      return renderPage(page("locked"), { status: 403 });
    }
    logEvent({ event: "signin", signinStep: "code_rejected" });
    return renderPage(page("wrong-code"), { status: 400 });
  }
  // Anything else is ours to explain: the library's text and codes are never shown.
  logEvent({ event: "signin", signinStep: "code_rejected" });
  return renderPage(page("generic"), { status: 500 });
}

// State of the sign-in verification row after a wrong code. Better Auth keeps the hashed code
// and the number of wrong tries in one value, `<hash>:<tries>`, under `sign-in-otp-<email>`.
// A row that cannot be read or parsed counts as still open: the wrong-code page is the safe
// answer, and the library refuses the next try anyway.
type VerificationState = "missing" | "exhausted" | "open";

async function verificationState(
  env: Env,
  email: string,
): Promise<VerificationState> {
  try {
    const row = await env.DB.prepare(
      'select value from verification where identifier = ? order by "createdAt" desc limit 1',
    )
      .bind(`sign-in-otp-${email}`)
      .first<{ value: string }>();
    if (!row) {
      return "missing";
    }
    const tries = Number.parseInt(
      row.value.slice(row.value.lastIndexOf(":") + 1),
      10,
    );
    return Number.isFinite(tries) && tries >= OTP_ALLOWED_ATTEMPTS
      ? "exhausted"
      : "open";
  } catch {
    return "open";
  }
}

// The Google link: Better Auth builds the Google URL and the state cookie; the page
// only relays them. The destination is rebuilt from safeNext and the welcome step, so a Google
// sign-in lands where an e-mail code would.
export async function connexionGoogleGet(c: Ctx): Promise<Response> {
  const next = safeNext(c.req.query("next"));
  const errorUrl = `/connexion?erreur=google&next=${encodeURIComponent(next)}`;
  const refused = () => {
    logEvent({ event: "signin", signinStep: "google_refused" });
    return new Response(null, {
      status: 302,
      headers: { Location: errorUrl, "Cache-Control": "no-store" },
    });
  };
  if (!googleEnabled(c.env)) {
    return refused();
  }
  let response: Response;
  try {
    response = await callAuth(
      c.env,
      createAuth(c.env, NO_MAIL),
      c.req.raw,
      "/sign-in/social",
      {
        provider: "google",
        callbackURL: `/bienvenue?next=${encodeURIComponent(next)}`,
        errorCallbackURL: errorUrl,
      },
    );
  } catch {
    return refused();
  }
  let target = "";
  if (response.ok) {
    try {
      const body: unknown = await response.json();
      if (typeof body === "object" && body !== null && "url" in body) {
        target = typeof body.url === "string" ? body.url : "";
      }
    } catch {
      // No JSON body: refused below.
    }
  }
  // Only Google's own authorisation endpoint is ever a redirect target.
  if (!target.startsWith(GOOGLE_AUTH_ORIGIN)) {
    return refused();
  }
  logEvent({ event: "signin", signinStep: "google_started" });
  const headers = new Headers({
    Location: target,
    "Cache-Control": "no-store",
  });
  forwardSetCookies(response, headers);
  return new Response(null, { status: 302, headers });
}

// Sign-out: the library deletes the session row and clears the cookies; the old cookie is then
// worthless even if a copy exists. The way back carries a next only when it is allow-listed.
// A shared computer must stop notifying the account that signs out (plan 04.1-05, T-04.1-05):
// the subscription this browser's relay_push cookie names is deleted when it belongs to the session
// user. Best effort: nothing here may keep the person signed in.
async function unbindBrowser(c: Ctx): Promise<void> {
  try {
    const id = boundSubscriptionId(c);
    if (id === null) {
      return;
    }
    const user = await readSession(c.env, c.req.raw);
    if (user && (await deleteSubscription(c.env.DB, user.id, id))) {
      logEvent({
        event: "push_subscription",
        subscriptionChange: "unbound_signout",
      });
    }
  } catch {
    // The sign-out goes on.
  }
}

export async function deconnexionPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const form = await readForm(c);
  await unbindBrowser(c);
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
  headers.append("Set-Cookie", clearedCookieHeader());
  return new Response(null, { status: 302, headers });
}
