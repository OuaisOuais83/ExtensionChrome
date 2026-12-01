// The backup code of an invitation (plan 06-05, UI-SPEC P39, D63). A link that was mangled or
// dictated can be recovered with the 12-character code the sender was given: it opens exactly the
// link page, so it reveals nothing more than the link does. Every code that opens nothing (unknown,
// expired, closed, inert) answers one identical error and the body never echoes what was typed;
// the per-IP bucket of the invitee routes is taken before any lookup. GET never writes.
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  deriveLink,
  inviteKeys,
  normalizeCode,
  sha256Hex,
} from "../core/invite/crypto.ts";
import { logEvent } from "../log.ts";
import { Alert, Button, Field } from "../ui/components.tsx";
import { fr, Page, renderStatus } from "../ui/page.tsx";
import { readForm } from "./connexion.tsx";
import {
  admitInviteIp,
  inviteRedirect,
  inviteRender,
  withInviteHeaders,
} from "./invite.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const SUMMARY_ID = "resume-erreurs";
const TITLE = "Code d'invitation";
const TYPED_MAX = 32;

const COPY = {
  heading: "Ouvrir une invitation avec un code",
  lead: "Si le lien reçu ne s'ouvre pas, saisissez le code de secours que la personne vous a donné.",
  label: "Code d'invitation",
  helper: "12 caractères, avec ou sans tirets.",
  placeholder: "ABCD-EFGH-JKMN",
  submit: "Ouvrir l'invitation",
  malformedLead: "Code incorrect.",
  malformed:
    "Le code comporte 12 caractères, lettres et chiffres. Vérifiez-le, par exemple ABCD-EFGH-JKMN.",
  unknownLead: "Code introuvable.",
  unknown:
    "Ce code ne correspond à aucune invitation en cours. Vérifiez-le auprès de la personne qui vous l'a donné, ou demandez-lui un nouveau lien.",
  rateLimited:
    "Trop d'essais pour le moment. Patientez une minute avant de réessayer.",
} as const;

type CodeProblem = "malformed" | "unknown" | "rate-limited";

function CodePage(props: {
  productName: string;
  problem?: CodeProblem;
  typed?: string;
}) {
  const { problem } = props;
  const fieldError =
    problem === "malformed"
      ? fr(COPY.malformed)
      : problem === "unknown"
        ? fr(COPY.unknown)
        : undefined;
  return (
    <Page title={TITLE} productName={props.productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.heading}</h1>
        <p>{fr(COPY.lead)}</p>
        {fieldError !== undefined ? (
          <Alert
            kind="error"
            lead={
              problem === "malformed" ? COPY.malformedLead : COPY.unknownLead
            }
            id={SUMMARY_ID}
            tabindex={-1}
            autofocus
          >
            <p>
              <a href="#code">{fieldError}</a>
            </p>
          </Alert>
        ) : null}
        {problem === "rate-limited" ? (
          <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
            {fr(COPY.rateLimited)}
          </Alert>
        ) : null}
        <form method="post" action="/invitation">
          <Field
            name="code"
            kind="invite-code"
            label={COPY.label}
            helper={COPY.helper}
            placeholder={COPY.placeholder}
            value={props.typed}
            error={fieldError}
            required
          />
          <div class="actions">
            <Button variant="primary">{COPY.submit}</Button>
          </div>
        </form>
      </div>
    </Page>
  );
}

// GET never writes and reads nothing: the page is the same for everyone.
export async function invitationCodeGet(c: Ctx): Promise<Response> {
  return inviteRender(<CodePage productName={c.env.PRODUCT_NAME} />);
}

// POST: same origin first, then the per-IP slot (before the code is even read, so a refusal
// depends on the caller only), then the shape of the code, then one lookup of a pending,
// non-inert, unexpired row by the hash of the normalised code. The link is re-derived from the id
// and the epoch, never read: a found code answers the redirect of the link page.
export async function invitationCodePost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logEvent({
      event: "invitation_step",
      inviteStep: "backup_code",
      stepOutcome: "origin_refused",
    });
    return withInviteHeaders(await renderStatus(403, c.env.PRODUCT_NAME));
  }
  const now = Date.now();
  const slot = await admitInviteIp(c, now);
  if (!slot.admitted) {
    logEvent({
      event: "invitation_step",
      inviteStep: "backup_code",
      stepOutcome: "rate_limited",
    });
    return inviteRender(
      <CodePage productName={c.env.PRODUCT_NAME} problem="rate-limited" />,
      { status: 429, retryAfter: slot.retryAfter },
    );
  }
  const form = await readForm(c);
  const typed = (form.code ?? "").slice(0, TYPED_MAX);
  const code = normalizeCode(typed);
  if (code === null) {
    logEvent({
      event: "invitation_step",
      inviteStep: "backup_code",
      stepOutcome: "unchanged",
    });
    return inviteRender(
      <CodePage
        productName={c.env.PRODUCT_NAME}
        problem="malformed"
        typed={typed}
      />,
      { status: 400 },
    );
  }
  const row = await c.env.DB.prepare(
    `SELECT id, link_epoch FROM brief_invitation
      WHERE code_hash = ?1 AND state = 'pending' AND inert = 0 AND expires_at > ?2`,
  )
    .bind(await sha256Hex(code), now)
    .first<{ id: string; link_epoch: number }>();
  if (!row) {
    logEvent({
      event: "invitation_step",
      inviteStep: "backup_code",
      stepOutcome: "unchanged",
    });
    // One body for every cause, and nothing typed is echoed: the bodies are byte-identical.
    return inviteRender(
      <CodePage productName={c.env.PRODUCT_NAME} problem="unknown" />,
      { status: 400 },
    );
  }
  const keys = await inviteKeys(c.env.INVITATION_SECRET);
  const link = await deriveLink(keys.linkKey, row.id, row.link_epoch);
  logEvent({
    event: "invitation_step",
    inviteStep: "backup_code",
    stepOutcome: "changed",
  });
  return inviteRedirect(`/i/${link.token}`);
}
