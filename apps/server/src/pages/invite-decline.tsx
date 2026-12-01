// The way out of an invitation, for anyone holding the link (plan 06-06, UI-SPEC P37, P38, P40,
// D22, D61, D62, D74). Refusing and reporting need no account: they close this one invitation and
// erase the held brief in the same batch. The global opt-out (« ne plus recevoir d'invitation »)
// exists only for a visitor who proved the mailbox: a field forged by someone holding a forwarded
// link is ignored, so nobody can suppress another person's address. Refusing is never red (D22).
// GETs write nothing; every POST checks the same origin first and a repeat answers the same
// redirect and writes nothing more. The sender is told « refusée » whatever the visitor chose
// (D62, D74): nothing here reaches the sender but the stored state.
import { isSameOriginPost, type SessionUser } from "../auth/internal.ts";
import { invitationsOpen, legalValues } from "../core/invite/config.ts";
import { addressHmac, inviteKeys } from "../core/invite/crypto.ts";
import {
  declineInvitation,
  findByToken,
  hasSuppression,
  type InvitationByToken,
  parseReportReason,
  reportInvitation,
} from "../core/invite/visitor.ts";
import { logEvent } from "../log.ts";
import {
  Alert,
  Button,
  ChoiceField,
  type ChoiceOption,
} from "../ui/components.tsx";
import { fr, Page, renderStatus } from "../ui/page.tsx";
import { readForm } from "./connexion.tsx";
import {
  type Ctx,
  DecisionFacts,
  endedResponse,
  Facts,
  invitationsClosedResponse,
  inviteRedirect,
  inviteRender,
  sessionOf,
  withInviteHeaders,
} from "./invite.tsx";

// One generic title for the two pages that carry a link token (D70): a preview card copies the
// title, and a title of its own would tell a live link from a dead one.
const TOKEN_TITLE = "Un message vous attend";

const SUMMARY_ID = "resume-erreurs";
const OPT_OUT_FIELD = "ne_plus_recevoir";
const REASON_FIELD = "reason";

type Motif =
  | "refusee"
  | "refusee-sans-suite"
  | "signalee"
  | "signalee-sans-suite";
const MOTIFS: readonly Motif[] = [
  "refusee",
  "refusee-sans-suite",
  "signalee",
  "signalee-sans-suite",
];

const COPY = {
  refuseHeading: "Refuser cette invitation ?",
  consequencesHeading: "Ce qui se passe si vous refusez",
  consequences: [
    "Le lien ne fonctionne plus et le message ne sera jamais affiché.",
    "La personne qui vous l'a envoyé voit que l'invitation a été refusée.",
  ],
  noAccount: "Aucun compte n'est créé.",
  accountStays: (product: string) =>
    `Refuser ne ferme pas votre compte ${product}.`,
  optOutLabel: (product: string, address: string) =>
    `Ne plus recevoir d'invitation de ${product} à ${address}`,
  optOutHelper: (product: string) =>
    `Cela vaut pour toutes les personnes qui utilisent ${product}. Nous gardons alors une empreinte de cette adresse, pas l'adresse elle-même, pour bloquer les prochaines invitations.`,
  optOutRoutes: (product: string, contact: string) =>
    `Ce refus ferme seulement cette invitation. Pour ne plus recevoir aucune invitation de ${product}, prouvez d'abord que l'adresse est la vôtre en recevant un code (cela crée un compte ${product}), ou écrivez à ${contact}.`,
  back: "Revenir à l'invitation",
  refuse: "Refuser l'invitation",
  reportHeading: "Signaler cette invitation",
  reportLead:
    "Votre signalement ferme l'invitation. Il nous aide à repérer les comptes qui abusent des invitations.",
  reasonLegend: "Pourquoi la signalez-vous ?",
  reasons: [
    { value: "inconnu", label: "Je ne connais pas cette personne" },
    { value: "spam", label: "Je n'ai pas demandé ce message" },
    {
      value: "phishing",
      label: "Cela ressemble à une tentative d'hameçonnage",
    },
    { value: "autre", label: "Autre raison" },
  ],
  reasonSummary: "Choisissez une raison.",
  reasonError: "Choisissez la raison qui correspond le mieux.",
  reportNote:
    "La personne qui vous a envoyé l'invitation voit seulement qu'elle a été refusée.",
  send: "Envoyer le signalement",
  home: "Aller à l'accueil",
  refusedHeading: "Invitation refusée",
  refusedBody: "Le lien ne fonctionne plus et le message ne sera pas affiché.",
  reportedHeading: "Signalement enregistré",
  reportedBody:
    "Merci. L'invitation est fermée : le lien ne fonctionne plus et le message ne sera pas affiché.",
  noMore: (product: string, contact: string) =>
    `Vous ne recevrez plus d'invitation de ${product} à cette adresse, de la part de personne. Si vous changez d'avis, écrivez à ${contact}.`,
} as const;

// The visitor proved the mailbox when a verified session carries the very address whose HMAC the
// invitation holds. Nothing else makes a visitor « proven »: not a field, not a cookie of ours.
async function provenAddress(
  c: Ctx,
  row: InvitationByToken,
  user: SessionUser | null,
): Promise<string | null> {
  if (!user?.emailVerified || row.invitee_hmac === null) {
    return null;
  }
  const keys = await inviteKeys(c.env.INVITATION_SECRET);
  return (await addressHmac(keys.piiKey, user.email)) === row.invitee_hmac
    ? user.email
    : null;
}

// A pending, non-inert invitation that someone else than its sender opens: the only case in which
// the way-out pages are shown. The sender never closes their own invitation from the link.
function openForVisitor(
  row: InvitationByToken | null,
  user: SessionUser | null,
): row is InvitationByToken {
  return (
    row !== null &&
    row.state === "pending" &&
    row.inert === 0 &&
    user?.id !== row.sender_id
  );
}

// The two ways to leave the page: the safe one first, the irreversible one last.
function Actions(props: { token: string; submit: string }) {
  return (
    <div class="actions actions--pair">
      <Button variant="secondary" href={`/i/${props.token}`}>
        {COPY.back}
      </Button>
      <Button variant="primary">{props.submit}</Button>
    </div>
  );
}

// The global opt-out: a checkbox for the proven visitor, the two routes in words for anyone else.
function OptOut(props: {
  productName: string;
  contact: string;
  address: string | null;
  ticked: boolean;
}) {
  if (props.address === null) {
    return (
      <p class="caption">
        {fr(COPY.optOutRoutes(props.productName, props.contact))}
      </p>
    );
  }
  return (
    <ChoiceField
      type="checkbox"
      name={OPT_OUT_FIELD}
      options={[
        {
          value: "1",
          label: COPY.optOutLabel(props.productName, props.address),
          helper: fr(COPY.optOutHelper(props.productName)),
          checked: props.ticked,
        },
      ]}
    />
  );
}

function FactsBlock(props: {
  productName: string;
  row: InvitationByToken;
  proven: boolean;
}) {
  return props.proven ? (
    <DecisionFacts productName={props.productName} row={props.row} />
  ) : (
    <Facts row={props.row} />
  );
}

function RefusePage(props: {
  productName: string;
  contact: string;
  token: string;
  row: InvitationByToken;
  address: string | null;
  hasSession: boolean;
}) {
  const { productName, token } = props;
  return (
    <Page title={TOKEN_TITLE} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{fr(COPY.refuseHeading)}</h1>
        <FactsBlock
          productName={productName}
          row={props.row}
          proven={props.address !== null}
        />
        <section class="consequences">
          <h2>{COPY.consequencesHeading}</h2>
          <ul class="scope-list">
            {COPY.consequences.map((item) => (
              <li>{fr(item)}</li>
            ))}
            <li>
              {fr(
                props.hasSession
                  ? COPY.accountStays(productName)
                  : COPY.noAccount,
              )}
            </li>
          </ul>
        </section>
        <form method="post" action={`/i/${token}/refuser`}>
          <OptOut
            productName={productName}
            contact={props.contact}
            address={props.address}
            ticked={false}
          />
          <Actions token={token} submit={COPY.refuse} />
        </form>
      </div>
    </Page>
  );
}

function ReportPage(props: {
  productName: string;
  contact: string;
  token: string;
  row: InvitationByToken;
  address: string | null;
  ticked: boolean;
  missingReason: boolean;
}) {
  const { productName, token } = props;
  const options: ChoiceOption[] = COPY.reasons.map((reason) => ({
    value: reason.value,
    label: fr(reason.label),
  }));
  return (
    <Page title={TOKEN_TITLE} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.reportHeading}</h1>
        <p>{fr(COPY.reportLead)}</p>
        <form method="post" action={`/i/${token}/signaler`}>
          {props.missingReason ? (
            <Alert kind="error" id={SUMMARY_ID} tabindex={-1} autofocus>
              <p>
                <a href={`#${REASON_FIELD}-${COPY.reasons[0].value}`}>
                  {COPY.reasonSummary}
                </a>
              </p>
            </Alert>
          ) : null}
          <ChoiceField
            type="radio"
            name={REASON_FIELD}
            legend={COPY.reasonLegend}
            options={options}
            error={props.missingReason ? COPY.reasonError : undefined}
          />
          <OptOut
            productName={productName}
            contact={props.contact}
            address={props.address}
            ticked={props.ticked}
          />
          <p class="caption">{fr(COPY.reportNote)}</p>
          <Actions token={token} submit={COPY.send} />
        </form>
      </div>
    </Page>
  );
}

function OutcomePage(props: {
  productName: string;
  contact: string;
  motif: Motif;
  hasSession: boolean;
}) {
  const { productName, motif } = props;
  const reported = motif.startsWith("signalee");
  return (
    <Page
      title={reported ? COPY.reportedHeading : COPY.refusedHeading}
      productName={productName}
      shell="focus"
    >
      <div class="status">
        <h1>{reported ? COPY.reportedHeading : COPY.refusedHeading}</h1>
        <p>{fr(reported ? COPY.reportedBody : COPY.refusedBody)}</p>
        {motif.endsWith("sans-suite") ? (
          <p>{fr(COPY.noMore(productName, props.contact))}</p>
        ) : null}
        {props.hasSession ? <p>{fr(COPY.accountStays(productName))}</p> : null}
        <div class="actions">
          <Button variant="secondary" href="/">
            {fr(COPY.home)}
          </Button>
        </div>
      </div>
    </Page>
  );
}

async function refusedOrigin(
  c: Ctx,
  step: "decline" | "report",
): Promise<Response> {
  logEvent({
    event: "invitation_step",
    inviteStep: step,
    stepOutcome: "origin_refused",
  });
  return withInviteHeaders(await renderStatus(403, c.env.PRODUCT_NAME));
}

// P37, GET: shown for a pending invitation only; every other case is the neutral ended page.
export async function refuseGet(c: Ctx): Promise<Response> {
  if (!invitationsOpen(c.env)) {
    return invitationsClosedResponse(c.env);
  }
  const token = c.req.param("token") ?? "";
  const row = await findByToken(c.env.DB, token, Date.now());
  const user = await sessionOf(c);
  if (!openForVisitor(row, user)) {
    return endedResponse(c);
  }
  return inviteRender(
    <RefusePage
      productName={c.env.PRODUCT_NAME}
      contact={legalValues(c.env).contactRgpd}
      token={token}
      row={row}
      address={await provenAddress(c, row, user)}
      hasSession={user !== null}
    />,
  );
}

// Where a closed invitation sends the visitor: the « sans suite » variant only when the opt-out
// really exists for this proven visitor, so a forwarded link never reads anything about an address.
async function motifFor(
  c: Ctx,
  row: InvitationByToken,
  proven: boolean,
  kind: "refusee" | "signalee",
): Promise<Motif> {
  const silenced =
    proven &&
    row.invitee_hmac !== null &&
    (await hasSuppression(c.env.DB, row.invitee_hmac));
  return silenced ? `${kind}-sans-suite` : kind;
}

// P37, POST: same origin first; the opt-out counts only when the visitor is proven AND ticked it.
export async function refusePost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return refusedOrigin(c, "decline");
  }
  if (!invitationsOpen(c.env)) {
    return invitationsClosedResponse(c.env);
  }
  const token = c.req.param("token") ?? "";
  const now = Date.now();
  const row = await findByToken(c.env.DB, token, now);
  const user = await sessionOf(c);
  if (row === null || user?.id === row.sender_id) {
    return endedResponse(c);
  }
  const form = await readForm(c);
  const proven = (await provenAddress(c, row, user)) !== null;
  const done = await declineInvitation(c.env.DB, row, {
    suppress: proven && form[OPT_OUT_FIELD] === "1",
    now,
  });
  if (done.outcome === "closed") {
    return endedResponse(c);
  }
  logEvent({
    event: "invitation_step",
    inviteStep: "decline",
    stepOutcome: done.outcome === "declined" ? "changed" : "unchanged",
  });
  return inviteRedirect(
    `/invitation-fermee?motif=${await motifFor(c, row, proven, "refusee")}`,
  );
}

// P38, GET.
export async function reportGet(c: Ctx): Promise<Response> {
  if (!invitationsOpen(c.env)) {
    return invitationsClosedResponse(c.env);
  }
  const token = c.req.param("token") ?? "";
  const row = await findByToken(c.env.DB, token, Date.now());
  const user = await sessionOf(c);
  if (!openForVisitor(row, user)) {
    return endedResponse(c);
  }
  return inviteRender(
    <ReportPage
      productName={c.env.PRODUCT_NAME}
      contact={legalValues(c.env).contactRgpd}
      token={token}
      row={row}
      address={await provenAddress(c, row, user)}
      ticked={false}
      missingReason={false}
    />,
  );
}

// P38, POST: a reason of the four is required (400 re-render otherwise, the ticked box kept); one
// report row per invitation, the state `reported` and the erasure in one batch; a repeat of the
// same report answers the same redirect.
export async function reportPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return refusedOrigin(c, "report");
  }
  if (!invitationsOpen(c.env)) {
    return invitationsClosedResponse(c.env);
  }
  const token = c.req.param("token") ?? "";
  const now = Date.now();
  const row = await findByToken(c.env.DB, token, now);
  const user = await sessionOf(c);
  if (row === null || user?.id === row.sender_id) {
    return endedResponse(c);
  }
  const repeat = row.state === "reported";
  if (!repeat && !openForVisitor(row, user)) {
    return endedResponse(c);
  }
  const form = await readForm(c);
  const address = await provenAddress(c, row, user);
  const ticked = address !== null && form[OPT_OUT_FIELD] === "1";
  const reason = parseReportReason(form[REASON_FIELD]);
  if (reason === null && !repeat) {
    return inviteRender(
      <ReportPage
        productName={c.env.PRODUCT_NAME}
        contact={legalValues(c.env).contactRgpd}
        token={token}
        row={row}
        address={address}
        ticked={ticked}
        missingReason
      />,
      { status: 400 },
    );
  }
  const done = await reportInvitation(c.env.DB, row, {
    reason: reason ?? "autre",
    suppress: ticked,
    now,
  });
  if (done.outcome === "closed") {
    return endedResponse(c);
  }
  logEvent({
    event: "invitation_step",
    inviteStep: "report",
    stepOutcome: done.outcome === "reported" ? "changed" : "unchanged",
  });
  return inviteRedirect(
    `/invitation-fermee?motif=${await motifFor(c, row, address !== null, "signalee")}`,
  );
}

// P40: the outcome, by an allow-listed motif (anything else reads as a plain refusal). It reads no
// invitation: only the query and whether a session exists.
export async function closedOutcomeGet(c: Ctx): Promise<Response> {
  const asked = c.req.query("motif");
  const motif = MOTIFS.find((candidate) => candidate === asked) ?? "refusee";
  return inviteRender(
    <OutcomePage
      productName={c.env.PRODUCT_NAME}
      contact={legalValues(c.env).contactRgpd}
      motif={motif}
      hasSession={(await sessionOf(c)) !== null}
    />,
  );
}
