// Display-name step shown once, right after the first sign-in (UI-SPEC P3, research A4).
// An e-mail-code sign-in creates the user with an empty name; the consent page of plan 02-04
// shows that name, so it is asked here before anything shows the account.
import type { Context } from "hono";
import { createAuth, NO_MAIL } from "../auth/create-auth.ts";
import {
  callAuth,
  forwardSetCookies,
  isSameOriginPost,
  readSession,
} from "../auth/internal.ts";
import { safeNext } from "../auth/next-url.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { logEvent } from "../log.ts";
import { Alert, Button, Field } from "../ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import { readForm } from "./connexion.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const NAME_MIN = 2;
const NAME_MAX = 80;
const SUMMARY_ID = "resume-erreurs";

const COPY = {
  lead: "Ce nom s'affiche pour confirmer à quel compte votre Claude est relié.",
  // Added when the person comes from an invitation link (next = /i/<token>).
  inviteLead:
    "Ce nom sera visible par la personne qui vous a invité(e) et par vos futurs contacts.",
  helper: "Au moins 2 caractères.",
  invalid: "Indiquez votre nom (2 caractères minimum, 80 maximum).",
  generic:
    "Une erreur est survenue de notre côté. Réessayez dans un instant. Si elle continue, prévenez la personne qui vous a invité(e).",
} as const;

export interface BienvenuePageProps {
  productName: string;
  next: string;
  name: string;
  error?: "invalid-name" | "generic";
}

export function BienvenuePage(props: BienvenuePageProps) {
  const fieldError =
    props.error === "invalid-name" ? fr(COPY.invalid) : undefined;
  return (
    <Page title="Votre nom" productName={props.productName} shell="focus">
      <div class="form-page">
        <h1>Votre nom</h1>
        <p>
          {fr(
            props.next.startsWith("/i/")
              ? `${COPY.lead} ${COPY.inviteLead}`
              : COPY.lead,
          )}
        </p>
        {fieldError ? (
          <Alert
            kind="error"
            lead="Nom incorrect."
            id={SUMMARY_ID}
            tabindex={-1}
            autofocus
          >
            <p>
              <a href="#name">{fieldError}</a>
            </p>
          </Alert>
        ) : null}
        {props.error === "generic" ? (
          <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
            {fr(COPY.generic)}
          </Alert>
        ) : null}
        <form method="post" action="/bienvenue">
          <input type="hidden" name="next" value={props.next} />
          <Field
            name="name"
            label="Prénom et nom"
            value={props.name}
            helper={COPY.helper}
            error={fieldError}
            autocomplete="name"
            minlength={NAME_MIN}
            maxlength={NAME_MAX}
            required
          />
          <div class="actions">
            <Button variant="primary">Enregistrer et continuer</Button>
          </div>
        </form>
      </div>
    </Page>
  );
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

// Trimmed, 2 to 80 characters (counted as characters, not UTF-16 units), no control character.
export function validName(raw: string): string | undefined {
  const name = raw.trim();
  const length = Array.from(name).length;
  if (length < NAME_MIN || length > NAME_MAX || hasControlCharacter(name)) {
    return undefined;
  }
  return name;
}

const SIGN_IN_FIRST = `/connexion?next=${encodeURIComponent("/bienvenue")}`;

export async function bienvenueGet(c: Ctx): Promise<Response> {
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return c.redirect(SIGN_IN_FIRST, 302);
  }
  const next = safeNext(c.req.query("next"));
  if (user.name.trim() !== "") {
    return c.redirect(next, 302);
  }
  return renderPage(
    <BienvenuePage productName={c.env.PRODUCT_NAME} next={next} name="" />,
  );
}

export async function bienvenuePost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return c.redirect(SIGN_IN_FIRST, 302);
  }
  const form = await readForm(c);
  const next = safeNext(form.next);
  // The step is only for a new account: a named user is simply passed on.
  if (user.name.trim() !== "") {
    return c.redirect(next, 302);
  }
  const name = validName(form.name ?? "");
  if (name === undefined) {
    return renderPage(
      <BienvenuePage
        productName={c.env.PRODUCT_NAME}
        next={next}
        name={(form.name ?? "").trim().slice(0, 200)}
        error="invalid-name"
      />,
      { status: 400 },
    );
  }
  // The write goes through the library's handler, with the user's own cookie.
  const response = await callAuth(
    c.env,
    createAuth(c.env, NO_MAIL),
    c.req.raw,
    "/update-user",
    { name },
  );
  if (!response.ok) {
    return renderPage(
      <BienvenuePage
        productName={c.env.PRODUCT_NAME}
        next={next}
        name={name}
        error="generic"
      />,
      { status: 500 },
    );
  }
  logEvent({ event: "signin", signinStep: "name_saved" });
  const headers = new Headers({
    Location: next,
    "Cache-Control": "no-store",
  });
  forwardSetCookies(response, headers);
  return new Response(null, { status: 302, headers });
}
