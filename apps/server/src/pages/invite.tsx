// The invited person's pages (plan 06-03, UI-SPEC P33, P33b, P35, P35b and the neutral ended
// page; the full copy and every other state arrive with plans 06-04 and 06-05). The link page is
// read-only for any GET or HEAD: a mail scanner or a chat preview that opens it any number of
// times changes nothing and learns nothing, because the secret is the mailbox, never the link.
// Every response under /i/:token carries one generic title (D70), no description, Open Graph or
// Twitter tag, and the headers of the link page (no-store, no-referrer, noindex, no framing).
// The name the sender chose is third-party text: it appears only inside an inline untrusted
// element, never in the title, a heading or a button.
import type { Context } from "hono";
import { createAuth } from "../auth/create-auth.ts";
import { isSameOriginPost, readSession } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { INVITE_LIMITS, invitationsOpen } from "../core/invite/config.ts";
import {
  addressHmac,
  inviteKeys,
  ipBucketDigest,
} from "../core/invite/crypto.ts";
import {
  claimInvitation,
  findByToken,
  hasBlocked,
  type InvitationByToken,
  requestCode,
} from "../core/invite/visitor.ts";
import { dispatchNotification } from "../core/notify.ts";
import { fmtDuration } from "../core/policy/egress.ts";
import {
  admitBucket,
  nextWindowStart,
  windowStart,
} from "../core/policy/limits.ts";
import { trackedMailer } from "../email/sender.ts";
import { logEvent } from "../log.ts";
import {
  Alert,
  Button,
  Card,
  DefinitionList,
  Field,
  Icon,
  UntrustedInline,
} from "../ui/components.tsx";
import {
  CSP_PAGE,
  fmtInt,
  fr,
  Page,
  plural,
  renderPage,
  renderStatus,
} from "../ui/page.tsx";
import {
  OTHER_ASSISTANTS_LINK,
  otherAssistantsEntryText,
} from "./assistants.tsx";
import { CodePage, googleEnabled, readForm } from "./connexion.tsx";
import { Moment, redirect } from "./contacts.tsx";

export type Ctx = Context<{ Bindings: AuthorizeBindings }>;

// The one title of every /i/:token response (D70): it names the product and nothing a stranger
// wrote. The Page component appends « — {PRODUCT_NAME} ».
const TITLE = "Un message vous attend";

const COPY = {
  heading: "Un message vous attend",
  lead: (product: string) =>
    `Quelqu'un vous a écrit avec ${product}, un service qui permet d'envoyer un brief d'un Claude à un autre. Ce lien vous a été transmis par cette personne.`,
  ownAccountBefore: "Vous êtes connecté(e) avec ",
  ownAccountAfter:
    ". Si ce message a été envoyé à une autre de vos adresses, indiquez-la ci-dessous : vous serez alors connecté(e) avec celle-ci.",
  signOut: "Se déconnecter",
  cardLabel: "Ce que nous pouvons vous montrer pour l'instant",
  nameLabel: "Nom choisi par l'expéditeur, non vérifié",
  contentLabel: "Contenu",
  content: "Un brief, en texte",
  sizeLabel: "Taille",
  sentOn: "Envoyé le",
  validUntil: "Lien valable jusqu'au",
  underCard:
    "L'adresse de l'expéditeur et le texte du message s'affichent seulement quand vous avez prouvé que ce message vous est destiné, puis que l'expéditeur a confirmé.",
  openHeading: "Ouvrir le message",
  openLead: (product: string) =>
    `Indiquez l'adresse e-mail à laquelle ce message vous est destiné. Si c'est la bonne, vous y recevez un code à 6 chiffres. Si vous n'avez pas encore de compte ${product}, il est créé quand vous saisissez ce code. Après votre acceptation, l'expéditeur confirme de son côté, puis le message s'ouvre.`,
  emailLabel: "Votre adresse e-mail",
  emailHelper: "Le message qui vous a transmis ce lien l'indique en partie.",
  emailPlaceholder: "prenom@exemple.fr",
  receiveCode: "Recevoir le code",
  notice: (kept: string) =>
    `L'expéditeur nous a donné votre adresse e-mail pour vous transmettre ce message. Nous n'en gardons qu'une empreinte, pas l'adresse elle-même, effacée au plus tard ${kept} après l'envoi si vous ne faites rien. Nous ne vous écrivons pas, sauf pour le code que vous demandez ici. Vous pouvez refuser cette invitation sans créer de compte.`,
  moreData: "En savoir plus sur vos données",
  googleDivider: "ou",
  googleLink: "Continuer avec Google",
  wayOutHeading: "Vous ne voulez pas de ce message ?",
  wayOutBody:
    "Vous pouvez refuser cette invitation sans créer de compte. Si elle vous semble suspecte, signalez-la.",
  refuse: "Refuser l'invitation",
  report: "Signaler l'invitation",
  rateLimited:
    "Trop de demandes pour le moment. Patientez une minute, puis recommencez.",
  closedHeading: "Les invitations ne sont pas encore ouvertes",
  closedBody: (product: string) =>
    `${product} est en phase de test : l'ouverture d'un message par lien n'est pas encore disponible. Demandez à la personne qui vous a envoyé ce lien de vous transmettre son brief autrement, ou de vous inviter à devenir son contact.`,
  decisionHeading: "Vous avez reçu un message et une invitation",
  sentBy: "Message envoyé par",
  verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
  noPreview: "Le texte du message ne s'affiche pas avant votre décision.",
  consequences: "Ce qui se passe si vous acceptez",
  consequenceItems: (sender: string) => [
    `${sender} confirme ensuite de son côté. Cette personne verra votre adresse e-mail et le nom que vous avez choisi.`,
    "Tant qu'elle n'a pas confirmé, aucun contact n'est créé et le message reste fermé. Un e-mail vous prévient quand c'est fait.",
    "Une fois le contact confirmé, le message s'affiche en entier : vous pouvez le lire, le copier et le télécharger ici sans rien installer, ou le lire dans votre Claude.",
    "L'expéditeur verra que vous avez accepté, puis si le message a été transmis à votre Claude.",
  ],
  verify:
    "Acceptez seulement si vous connaissez cette adresse et attendiez un message de sa part.",
  refuseNote:
    "Si vous refusez, le message reste fermé et ne pourra pas être lu.",
  reportLink: "Signaler cette invitation",
  blockedHeading: "Vous avez bloqué cette personne",
  blockedBefore: (email: string) =>
    `${email} fait partie de vos contacts bloqués, donc vous ne pouvez pas accepter son invitation. Pour l'accepter, débloquez d'abord cette personne depuis « Contacts », puis rouvrez ce lien avant le `,
  blockedAction: "Voir mes contacts",
  accept: "Accepter l'invitation",
  account: (email: string) => `Vous êtes connecté(e) avec ${email}.`,
  switchAccount: "Ce n'est pas vous ? Changer de compte",
  endedHeading: "Cette invitation a pris fin",
  endedBody:
    "Ce lien ne permet plus d'ouvrir de message : l'invitation a peut-être expiré, déjà servi ou été retirée. Si vous attendiez un message, demandez à la personne qui vous l'a envoyé de vous transmettre un nouveau lien.",
  home: "Aller à l'accueil",
  ownHeading: "C'est votre propre invitation",
  ownBody:
    "Ce lien est destiné à la personne que vous avez invitée. Transmettez-le-lui : vous ne pouvez pas l'ouvrir à sa place.",
  ownAction: "Voir l'invitation",
} as const;

// The headers every /i/:token answer carries on top of the phase-2 page set (which already holds
// no-store, no-referrer and no framing): the page is never indexed.
export function withInviteHeaders(response: Response): Response {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex");
  response.headers.set("X-Frame-Options", "DENY");
  // A redirect has no page, but it carries the same set as the page it leaves from.
  response.headers.set("X-Content-Type-Options", "nosniff");
  if (!response.headers.has("Content-Security-Policy")) {
    response.headers.set("Content-Security-Policy", CSP_PAGE);
  }
  return response;
}

export async function inviteRender(
  node: { toString(): string | Promise<string> },
  init: { status?: number; retryAfter?: number } = {},
): Promise<Response> {
  return withInviteHeaders(await renderPage(node, init));
}

export function inviteRedirect(location: string): Response {
  return withInviteHeaders(redirect(location, 303));
}

export function sizeText(chars: number): string {
  return `${fmtInt(chars)} ${plural(chars, "caractère", "caractères")}`;
}

function EndedPage(props: { productName: string }) {
  return (
    <Page title={TITLE} productName={props.productName} shell="focus">
      <div class="status">
        <h1>{COPY.endedHeading}</h1>
        <p>{fr(COPY.endedBody)}</p>
        <div class="actions">
          <Button variant="secondary" href="/">
            {fr(COPY.home)}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// The neutral page of every cause: unknown, malformed, expired, already used, closed. One body.
export function endedResponse(c: Ctx): Promise<Response> {
  return inviteRender(<EndedPage productName={c.env.PRODUCT_NAME} />, {
    status: 404,
  });
}

function OwnPage(props: { productName: string; invitationId: string }) {
  return (
    <Page title={TITLE} productName={props.productName} shell="focus">
      <div class="status">
        <h1>{COPY.ownHeading}</h1>
        <p>{fr(COPY.ownBody)}</p>
        <div class="actions">
          <Button variant="secondary" href={`/partager/${props.invitationId}`}>
            {COPY.ownAction}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// P41: invitations are not open (the flag, or an unresolved legal value). One page for every
// token and every route of the family: global state, so no token can tell anything.
function ClosedPage(props: { productName: string }) {
  return (
    <Page title={TITLE} productName={props.productName} shell="focus">
      <div class="status">
        <h1>{COPY.closedHeading}</h1>
        <p>{fr(COPY.closedBody(props.productName))}</p>
        <div class="actions">
          <Button variant="secondary" href="/">
            {fr(COPY.home)}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// 503 without Retry-After: nobody is told when it opens. Nothing is read to build it.
export function invitationsClosedResponse(
  env: Pick<Env, "PRODUCT_NAME">,
): Promise<Response> {
  return inviteRender(<ClosedPage productName={env.PRODUCT_NAME} />, {
    status: 503,
  });
}

export function Facts(props: { row: InvitationByToken }) {
  const { row } = props;
  const hasName = (row.sender_name ?? "").trim() !== "";
  return (
    <DefinitionList
      items={[
        ...(hasName
          ? [
              {
                term: COPY.nameLabel,
                detail: <UntrustedInline text={row.sender_name ?? ""} />,
              },
            ]
          : []),
        { term: COPY.contentLabel, detail: COPY.content },
        { term: COPY.sizeLabel, detail: sizeText(row.size_chars) },
        { term: COPY.sentOn, detail: <Moment at={row.created_at} /> },
        { term: COPY.validUntil, detail: <Moment at={row.expires_at} /> },
      ]}
    />
  );
}

// The e-mail form of the landing: shared by the full landing and by its lookup-free 429 variant.
function CodeRequestForm(props: { token: string }) {
  return (
    <form method="post" action={`/i/${props.token}/code`}>
      <Field
        name="email"
        kind="email"
        label={COPY.emailLabel}
        helper={fr(COPY.emailHelper)}
        placeholder={COPY.emailPlaceholder}
        autocomplete="email"
        maxlength={254}
        required
      />
      <div class="actions">
        <Button variant="primary">{COPY.receiveCode}</Button>
      </div>
    </form>
  );
}

// P33: what a person who may never have heard of the service can be shown, and how to open it.
// The only address on the page is the visitor's own session address, in the account notice.
function LandingPage(props: {
  productName: string;
  token: string;
  row: InvitationByToken;
  ownEmail: string | null;
  google: boolean;
}) {
  const { productName, token, row } = props;
  const kept = fmtDuration(
    INVITE_LIMITS.linkTtlMs + INVITE_LIMITS.purgeGraceMs,
  );
  return (
    <Page title={TITLE} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.heading}</h1>
        <p>{fr(COPY.lead(productName))}</p>
        {props.ownEmail === null ? null : (
          <Alert kind="info">
            <p>
              {COPY.ownAccountBefore}
              <span class="account-email" data-own-account="">
                {props.ownEmail}
              </span>
              {fr(COPY.ownAccountAfter)}
            </p>
            <form method="post" action="/deconnexion">
              <input type="hidden" name="next" value={`/i/${token}`} />
              <Button variant="link">{COPY.signOut}</Button>
            </form>
          </Alert>
        )}
        <Card>
          <p class="caption">{COPY.cardLabel}</p>
          <Facts row={row} />
        </Card>
        <p class="caption">{fr(COPY.underCard)}</p>
        <section class="consequences">
          <h2>{COPY.openHeading}</h2>
          <p>{fr(COPY.openLead(productName))}</p>
          <CodeRequestForm token={token} />
          {props.google ? (
            <>
              <p class="divider">
                <span>{COPY.googleDivider}</span>
              </p>
              <div class="actions">
                <Button
                  variant="secondary"
                  href={`/connexion/google?next=${encodeURIComponent(`/i/${token}`)}`}
                >
                  {COPY.googleLink}
                </Button>
              </div>
            </>
          ) : null}
          <p class="caption">{fr(COPY.notice(kept))}</p>
          <p class="caption">
            <a href="/securite#invitations">{COPY.moreData}</a>
          </p>
          <p>
            {otherAssistantsEntryText(productName)}{" "}
            <a href="/assistants">{OTHER_ASSISTANTS_LINK}</a>
          </p>
        </section>
        <section class="consequences">
          <h2>{fr(COPY.wayOutHeading)}</h2>
          <p>{fr(COPY.wayOutBody)}</p>
          <div class="actions actions--pair">
            <Button variant="secondary" href={`/i/${token}/refuser`}>
              {COPY.refuse}
            </Button>
            <Button variant="secondary" href={`/i/${token}/signaler`}>
              {COPY.report}
            </Button>
          </div>
        </section>
      </div>
    </Page>
  );
}

// P33 with the per-IP refusal (429): it is built before any lookup, so it holds none of the
// invitation's facts. The heading, the lead and the form are the landing's; nothing depends on
// the row, which is how a refusal tells nothing about the link.
function RateLimitedPage(props: { productName: string; token: string }) {
  const { productName, token } = props;
  return (
    <Page title={TITLE} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.heading}</h1>
        <p>{fr(COPY.lead(productName))}</p>
        <Alert kind="error" id="resume-erreurs" tabindex={-1} autofocus>
          {fr(COPY.rateLimited)}
        </Alert>
        <section class="consequences">
          <h2>{COPY.openHeading}</h2>
          <CodeRequestForm token={token} />
        </section>
      </div>
    </Page>
  );
}

// What the proven invitee is shown about the message (P35 step 2, reused by P37 and P38): the
// sender's verified address at heading size, the name only inside the untrusted box, the date,
// the size and the validity. Never the text.
export function DecisionFacts(props: {
  productName: string;
  row: InvitationByToken;
}) {
  const { productName, row } = props;
  const hasName = (row.sender_name ?? "").trim() !== "";
  return (
    <Card>
      <p class="caption">{COPY.sentBy}</p>
      <p class="account-name">{row.sender_email}</p>
      <p class="caption">{fr(COPY.verifiedBy(productName))}</p>
      <DefinitionList
        items={[
          ...(hasName
            ? [
                {
                  term: COPY.nameLabel,
                  detail: <UntrustedInline text={row.sender_name ?? ""} />,
                },
              ]
            : []),
          { term: COPY.sentOn, detail: <Moment at={row.created_at} /> },
          { term: COPY.sizeLabel, detail: sizeText(row.size_chars) },
          {
            term: COPY.validUntil,
            detail: <Moment at={row.expires_at} />,
          },
        ]}
      />
    </Card>
  );
}

// P35: shown only to a verified session whose address is the invited one, after the name step.
// Metadata only: the text of the message stays closed until the sender has confirmed (D57).
function DecisionPage(props: {
  productName: string;
  token: string;
  row: InvitationByToken;
  viewerEmail: string;
}) {
  const { productName, token, row } = props;
  return (
    <Page title={TITLE} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.decisionHeading}</h1>
        <DecisionFacts productName={productName} row={row} />
        <p>{fr(COPY.noPreview)}</p>
        <section class="consequences">
          <h2>{COPY.consequences}</h2>
          <ul class="scope-list">
            {COPY.consequenceItems(row.sender_email).map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </section>
        <p class="verify">{fr(COPY.verify)}</p>
        <div class="actions actions--pair">
          <Button variant="secondary" href={`/i/${token}/refuser`}>
            {COPY.refuse}
          </Button>
          <form method="post" action={`/i/${token}/accepter`}>
            <Button variant="primary">{COPY.accept}</Button>
          </form>
        </div>
        <p class="caption">{fr(COPY.refuseNote)}</p>
        <div class="account-line">
          <p class="caption">{fr(COPY.account(props.viewerEmail))}</p>
          <form method="post" action="/deconnexion">
            <input type="hidden" name="next" value={`/i/${token}`} />
            <Button variant="link">{fr(COPY.switchAccount)}</Button>
          </form>
        </div>
        <p class="caption">
          <a href={`/i/${token}/signaler`}>{COPY.reportLink}</a>
        </p>
      </div>
    </Page>
  );
}

// P35-X: the invited person blocked the sender (UI-SPEC D76, phase-5 D44). A normal page with the
// sender's verified address as data and no button that accepts; the invitation stays pending, so
// the sender, who cannot tell a block from a delete, keeps seeing an unanswered invitation.
function BlockedPage(props: { productName: string; row: InvitationByToken }) {
  return (
    <Page title={TITLE} productName={props.productName} shell="focus">
      <div class="status">
        <h1>
          <Icon name="ban" /> {COPY.blockedHeading}
        </h1>
        <p>
          {fr(COPY.blockedBefore(props.row.sender_email))}
          <Moment at={props.row.expires_at} />.
        </p>
        <div class="actions">
          <Button variant="secondary" href="/contacts">
            {COPY.blockedAction}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// A session that cannot be read is no session: the page then answers as for a stranger.
export async function sessionOf(c: Ctx) {
  try {
    return await readSession(c.env, c.req.raw);
  } catch {
    return null;
  }
}

// GET and HEAD of the link: a dispatcher that never writes (the order is the one of P33).
export async function inviteGet(c: Ctx): Promise<Response> {
  const token = c.req.param("token") ?? "";
  if (!invitationsOpen(c.env)) {
    return invitationsClosedResponse(c.env);
  }
  const now = Date.now();
  const row = await findByToken(c.env.DB, token, now);
  if (!row) {
    return endedResponse(c);
  }
  const user = await sessionOf(c);
  // The sender sees a pending invitation as their own whatever it is inert for: suppression is
  // never told to the sender (D62). Any other state is a dead link, for the sender too.
  if (user && user.id === row.sender_id && row.state === "pending") {
    return inviteRender(
      <OwnPage productName={c.env.PRODUCT_NAME} invitationId={row.id} />,
    );
  }
  if (
    user &&
    row.claimed_by === user.id &&
    (row.state === "claimed" || row.state === "confirmed")
  ) {
    return inviteRedirect(`/premiers-pas/${row.id}`);
  }
  if (row.state !== "pending" || row.inert === 1) {
    return endedResponse(c);
  }
  if (user?.emailVerified && row.invitee_hmac !== null) {
    const keys = await inviteKeys(c.env.INVITATION_SECRET);
    if ((await addressHmac(keys.piiKey, user.email)) === row.invitee_hmac) {
      if (user.name.trim() === "") {
        return inviteRedirect(
          `/bienvenue?next=${encodeURIComponent(`/i/${token}`)}`,
        );
      }
      // The invitee blocked the sender: the phase-5 page, with no way to accept (D76).
      if (await hasBlocked(c.env.DB, user.id, row.sender_id)) {
        return inviteRender(
          <BlockedPage productName={c.env.PRODUCT_NAME} row={row} />,
        );
      }
      return inviteRender(
        <DecisionPage
          productName={c.env.PRODUCT_NAME}
          token={token}
          row={row}
          viewerEmail={user.email}
        />,
      );
    }
  }
  return inviteRender(
    <LandingPage
      productName={c.env.PRODUCT_NAME}
      token={token}
      row={row}
      ownEmail={user?.email ?? null}
      google={googleEnabled(c.env)}
    />,
  );
}

// The per-IP slot of the invitee routes (decision P18): one bucket per client address per minute,
// keyed by a keyed digest so the table never holds an address. Taken before any lookup, so a
// refusal depends on the caller only and never on the invitation.
export async function admitInviteIp(
  c: Ctx,
  now: number,
): Promise<{ admitted: boolean; retryAfter: number }> {
  const keys = await inviteKeys(c.env.INVITATION_SECRET);
  const address = c.req.header("CF-Connecting-IP") ?? "";
  const key = `inv_ip:${await ipBucketDigest(keys.piiKey, address)}`;
  const slot = await admitBucket(
    c.env.DB,
    key,
    windowStart(now, "minute"),
    INVITE_LIMITS.ipPerMinute,
  );
  return {
    admitted: slot !== null,
    retryAfter: Math.max(
      1,
      Math.ceil((nextWindowStart(now, "minute") - now) / 1000),
    ),
  };
}

// P33b: the code request. The answer is the same page and the same status whether the typed
// address is the invited one or not; only the invited one receives a mail. Only the per-IP limit,
// taken before the invitation is read, answers differently.
export async function inviteCodePost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logEvent({
      event: "invitation_step",
      inviteStep: "code_request",
      stepOutcome: "origin_refused",
    });
    return withInviteHeaders(await renderStatus(403, c.env.PRODUCT_NAME));
  }
  if (!invitationsOpen(c.env)) {
    return invitationsClosedResponse(c.env);
  }
  const token = c.req.param("token") ?? "";
  const now = Date.now();
  const slot = await admitInviteIp(c, now);
  if (!slot.admitted) {
    logEvent({
      event: "invitation_step",
      inviteStep: "code_request",
      stepOutcome: "rate_limited",
    });
    return inviteRender(
      <RateLimitedPage productName={c.env.PRODUCT_NAME} token={token} />,
      { status: 429, retryAfter: slot.retryAfter },
    );
  }
  const form = await readForm(c);
  const typed = (form.email ?? "").trim().toLowerCase().slice(0, 254);
  const row = await findByToken(c.env.DB, token, now);
  if (row?.state !== "pending" || row.inert === 1) {
    return endedResponse(c);
  }
  const keys = await inviteKeys(c.env.INVITATION_SECRET);
  // The library instance is built only when a code is really sent (see requestCode).
  await requestCode(
    c.env,
    () => createAuth(c.env, trackedMailer(c.env).mailer),
    c.req.raw,
    row,
    typed,
    keys,
    now,
  );
  return inviteRender(
    <CodePage
      productName={c.env.PRODUCT_NAME}
      next={`/i/${token}`}
      email={typed}
      resent={form.resend === "1"}
    />,
  );
}

// P35b: the invited person accepts. A verified session for the invited address is required;
// the claim batch re-checks it. A replay answers the same redirect and writes nothing.
export async function inviteAcceptPost(c: Ctx): Promise<Response> {
  const token = c.req.param("token") ?? "";
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logEvent({
      event: "invitation_step",
      inviteStep: "claim",
      stepOutcome: "origin_refused",
    });
    return withInviteHeaders(await renderStatus(403, c.env.PRODUCT_NAME));
  }
  if (!invitationsOpen(c.env)) {
    return invitationsClosedResponse(c.env);
  }
  const user = await sessionOf(c);
  if (!user) {
    return inviteRedirect(`/i/${token}`);
  }
  const now = Date.now();
  const row = await findByToken(c.env.DB, token, now);
  if (!row) {
    return endedResponse(c);
  }
  const keys = await inviteKeys(c.env.INVITATION_SECRET);
  // A forged acceptance by the person who blocked the sender gets the page of the block and
  // writes nothing. Only the proven invitee is told, so the page never shows the sender's address
  // to another session.
  if (
    user.emailVerified &&
    row.state === "pending" &&
    row.inert === 0 &&
    row.invitee_hmac !== null &&
    (await addressHmac(keys.piiKey, user.email)) === row.invitee_hmac &&
    (await hasBlocked(c.env.DB, user.id, row.sender_id))
  ) {
    logEvent({
      event: "invitation_step",
      inviteStep: "claim",
      stepOutcome: "unchanged",
    });
    return inviteRender(
      <BlockedPage productName={c.env.PRODUCT_NAME} row={row} />,
    );
  }
  const claim = await claimInvitation(c.env.DB, row, user, keys, now);
  if (claim.outcome === "lost") {
    logEvent({
      event: "invitation_step",
      inviteStep: "claim",
      stepOutcome: "unchanged",
    });
    return endedResponse(c);
  }
  if (claim.notificationId !== null) {
    // The redirect never waits for the e-mail: the page is the source of truth.
    c.executionCtx.waitUntil(dispatchNotification(c.env, claim.notificationId));
  }
  logEvent({
    event: "invitation_step",
    inviteStep: "claim",
    stepOutcome: claim.outcome === "claimed" ? "changed" : "unchanged",
  });
  return inviteRedirect(`/premiers-pas/${row.id}`);
}
