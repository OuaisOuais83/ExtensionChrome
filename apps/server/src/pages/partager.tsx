// The sender's share page of an invitation and its retire confirmation (plan 06-08, UI-SPEC P42,
// P43, D59, D62, D67, D72, D74, D76, D77). The service writes nothing to the invited person: the
// sender transmits the link themselves, by WhatsApp, by e-mail or by copying it. The link and the
// backup code are derived again from the invitation id and epoch on every GET, so the page can be
// shown any number of times and nothing secret is stored. GET never writes; the retire POST checks
// the same origin first, and the sender is part of every statement (a foreign id is a 404).
//
// The sender-facing words come from core/invite/state.ts: an inert invitation and a silenced claim
// render exactly like a pending one, a report exactly like a refusal, and the sentences « Vous avez
// retiré » and « Vous n'avez pas confirmé » exist only for the states that earn them.
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { invitationsOpen } from "../core/invite/config.ts";
import {
  deriveLink,
  formatCode,
  INVITE_ID_PATTERN,
  inviteKeys,
} from "../core/invite/crypto.ts";
import {
  getShareView,
  retireInvitation,
  type SenderInvitationRow,
} from "../core/invite/sender.ts";
import {
  mailSubject,
  mailtoLink,
  shareText,
  waLink,
} from "../core/invite/share.ts";
import { SENDER_WORDS } from "../core/invite/state.ts";
import { safeLabel } from "../core/resolve-contact.ts";
import { logEvent } from "../log.ts";
import {
  Alert,
  Button,
  CommandBlock,
  CopyField,
  DefinitionList,
  Tag,
} from "../ui/components.tsx";
import { fmtDay, fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import { Moment, redirect, requireUser } from "./contacts.tsx";
import { sizeText } from "./invite.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const COPY = {
  title: "Transmettre une invitation",
  heading: "Transmettre votre invitation",
  flashCreated:
    "Invitation créée. Transmettez le lien ci-dessous à la personne invitée.",
  flashExisting:
    "Une invitation était déjà en attente pour cette adresse : aucune nouvelle invitation n'a été créée et le nouveau brief n'est pas parti. Voici l'invitation existante.",
  closedLead: "Les invitations ne sont pas encore ouvertes.",
  closedBody:
    "Le lien ne s'ouvre pas pour le moment. Il pourra fonctionner avant sa date d'expiration si elles ouvrent.",
  lead: (product: string) =>
    `${product} n'écrit pas à la personne invitée : c'est vous qui lui transmettez ce lien, par WhatsApp, par e-mail ou autrement.`,
  invitedAddress: "Adresse invitée",
  invitedHelper: "Seuls la première lettre et le domaine sont conservés.",
  message: "Message",
  messageValue: (size: string) => `Brief de ${size}, envoyé le `,
  validUntil: "Lien valable jusqu'au",
  state: "État",
  linkLabel: "Lien à transmettre",
  linkHint:
    "Touchez le lien ou cliquez dessus pour le sélectionner, puis copiez-le.",
  shareHeading: "L'envoyer directement",
  shareWhatsapp: "Envoyer par WhatsApp",
  shareMail: "Envoyer par e-mail",
  copyLabel: "Texte à coller dans une autre application",
  copyHint:
    "Touchez le texte ou cliquez dessus pour le sélectionner, puis copiez-le.",
  backupHeading: "Si le lien ne s'ouvre pas",
  backupSentence: (base: string) =>
    `La personne peut saisir ce code sur ${base}/invitation.`,
  backupLabel: "Code de secours",
  backupHint:
    "Touchez le code ou cliquez dessus pour le sélectionner, puis copiez-le.",
  nextHeading: "Ce qui se passe ensuite",
  next: (expires: string) => [
    "La personne indique son adresse et reçoit un code : elle prouve ainsi que le message lui est destiné.",
    "Si elle accepte, vous recevez un e-mail et vous confirmez le contact depuis « Contacts ». Le brief ne lui est remis qu'après votre confirmation.",
    `Sans réponse avant le ${expires}, l'invitation expire et le texte du brief est effacé.`,
  ],
  retire: "Retirer l'invitation",
  sentTo: (hint: string) => ` envoyée à ${hint}`,
  back: "Revenir aux contacts",
  claimed: {
    heading: "Cette personne a accepté votre invitation",
    body: (expires: string) =>
      `Le brief lui sera remis quand vous aurez confirmé le contact. Sans confirmation avant le ${expires}, l'invitation prend fin et le texte du brief est effacé.`,
    address: "Adresse",
    acceptedOn: "A accepté le",
    validUntil: "Valable jusqu'au",
    examine: "Examiner la demande",
  },
  confirmed: {
    heading: "Invitation acceptée",
    body: "Vous avez confirmé ce contact : le brief lui a été remis.",
    contact: "Contact",
    confirmedOn: "Confirmée le",
    seeSend: "Voir l'envoi",
  },
  declined: {
    heading: "Invitation refusée",
    body: (product: string) =>
      `La personne invitée a refusé cette invitation. Le brief ne sera pas lu et son texte est effacé de ${product}.`,
  },
  senderDeclined: {
    heading: "Demande non confirmée",
    body: (date: string, product: string) =>
      `Vous n'avez pas confirmé ce contact le ${date}. Le brief n'a pas été remis et son texte est effacé de ${product}.`,
  },
  expired: {
    heading: "Invitation expirée",
    body: (date: string, product: string) =>
      `Aucun contact n'a été confirmé avant le ${date}. Le brief n'a pas été remis et son texte est effacé de ${product}.`,
  },
  revoked: {
    heading: "Invitation retirée",
    body: (date: string, product: string) =>
      `Vous avez retiré cette invitation le ${date}. Le lien ne fonctionne plus et le texte du brief est effacé de ${product}.`,
  },
  timezone: "Heures de Paris.",
  notFound: {
    heading: "Cette invitation est introuvable",
    body: (email: string) =>
      `Elle n'existe pas, ou elle n'a pas été créée depuis le compte ${email}.`,
    action: "Revenir aux contacts",
    bodySignedOut:
      "Connectez-vous avec le compte qui a créé cette invitation pour la retrouver.",
    signIn: "Se connecter",
  },
  retireTitle: "Retirer une invitation",
  retireHeading: "Retirer cette invitation ?",
  retireBody: (product: string) =>
    `Le lien ne fonctionnera plus, même si vous l'avez déjà transmis. Le texte du brief qu'elle contient est effacé de ${product} et ne pourra pas être lu. Pour inviter cette personne de nouveau, demandez un nouvel envoi à votre Claude.`,
  retireSentOn: "Envoyée le",
  keep: "Garder l'invitation",
} as const;

function baseUrl(env: Env): string {
  return env.PUBLIC_BASE_URL.replace(/\/+$/, "");
}

// One answer for an unknown id, a malformed id and another account's id (T-06-36): the page names
// the signed-in address so that someone who opened the link with the wrong account sees why.
function notFound(c: Ctx, email: string | null): Promise<Response> {
  if (email === null) {
    return renderStatus(404, c.env.PRODUCT_NAME, {
      shell: "app",
      nav: { signedIn: false },
      copy: {
        heading: COPY.notFound.heading,
        body: COPY.notFound.bodySignedOut,
        action: COPY.notFound.signIn,
        actionHref: "/connexion",
      },
    });
  }
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: { signedIn: true },
    activeNav: "contacts",
    copy: {
      heading: COPY.notFound.heading,
      body: COPY.notFound.body(email),
      action: COPY.notFound.action,
      actionHref: "/contacts",
    },
  });
}

function StateTag(props: { state: SenderInvitationRow["state"] }) {
  const word = SENDER_WORDS[props.state];
  return (
    <Tag variant={word.variant} icon={word.icon}>
      {word.word}
    </Tag>
  );
}

// « Adresse invitée » with its helper, then the brief and the state: the facts of every variant that
// still has an invited hint.
function HintFact(props: { hint: string }) {
  return (
    <>
      {props.hint}
      <p class="caption">{fr(COPY.invitedHelper)}</p>
    </>
  );
}

function MessageFact(props: { view: SenderInvitationRow }) {
  return (
    <>
      {COPY.messageValue(sizeText(props.view.sizeChars))}
      <Moment at={props.view.createdAt} />
    </>
  );
}

interface PendingProps {
  productName: string;
  base: string;
  view: SenderInvitationRow;
  token: string;
  code: string;
  senderName: string | undefined;
  flash: string | undefined;
  open: boolean;
}

function PendingPage(props: PendingProps) {
  const { view, productName } = props;
  const link = `${props.base}/i/${props.token}`;
  const text = shareText({
    senderName: props.senderName,
    productName,
    hint: view.hint,
    link,
  });
  return (
    <Page
      title={COPY.title}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="contacts"
    >
      <div class="flow-page">
        {props.flash === "cree" ? (
          <Alert kind="success">{fr(COPY.flashCreated)}</Alert>
        ) : null}
        {props.flash === "deja-en-attente" ? (
          <Alert kind="info">{fr(COPY.flashExisting)}</Alert>
        ) : null}
        {props.open ? null : (
          <Alert kind="warn" lead={fr(COPY.closedLead)}>
            <p>{fr(COPY.closedBody)}</p>
          </Alert>
        )}
        <h1>{COPY.heading}</h1>
        <p>{fr(COPY.lead(productName))}</p>
        <DefinitionList
          items={[
            {
              term: COPY.invitedAddress,
              detail: <HintFact hint={view.hint} />,
            },
            { term: COPY.message, detail: <MessageFact view={view} /> },
            {
              term: COPY.validUntil,
              detail: <Moment at={view.expiresAt} />,
            },
            { term: COPY.state, detail: <StateTag state="pending" /> },
          ]}
        />
        <CommandBlock
          label={COPY.linkLabel}
          text={link}
          hint={COPY.linkHint}
          id="lien-invitation"
          copy
          copyWhat="le lien d'invitation"
        />
        <section class="flow-section">
          <h2>{COPY.shareHeading}</h2>
          <div class="actions actions--pair">
            <Button variant="secondary" href={waLink(text)} external>
              {COPY.shareWhatsapp}
            </Button>
            <Button
              variant="secondary"
              href={mailtoLink(mailSubject(productName), text)}
              icon="mail"
            >
              {COPY.shareMail}
            </Button>
          </div>
          <CopyField
            id="texte-partage"
            label={COPY.copyLabel}
            value={text}
            hint={COPY.copyHint}
            rows={5}
            copy
            copyWhat="le texte à envoyer"
          />
        </section>
        <section class="flow-section">
          <h2>{COPY.backupHeading}</h2>
          <p>{fr(COPY.backupSentence(props.base))}</p>
          <CommandBlock
            label={COPY.backupLabel}
            text={formatCode(props.code)}
            hint={COPY.backupHint}
            id="code-secours"
            copy
            copyWhat="le code de secours"
          />
        </section>
        <section class="consequences">
          <h2>{COPY.nextHeading}</h2>
          <ul class="scope-list">
            {COPY.next(fmtDay(view.expiresAt)).map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </section>
        <div class="actions">
          <Button variant="secondary" href={`/partager/${view.id}/retirer`}>
            {COPY.retire}
            <span class="sr-only">{COPY.sentTo(view.hint)}</span>
          </Button>
          <Button variant="link" href="/contacts">
            {COPY.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

function ClaimedPage(props: {
  productName: string;
  view: SenderInvitationRow;
}) {
  const { view, productName } = props;
  const copy = COPY.claimed;
  return (
    <Page
      title={COPY.title}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="contacts"
    >
      <div class="flow-page">
        <h1>{copy.heading}</h1>
        <p>{fr(copy.body(fmtDay(view.expiresAt)))}</p>
        <DefinitionList
          items={[
            { term: copy.address, detail: view.email ?? "" },
            {
              term: copy.acceptedOn,
              detail: <Moment at={view.claimedAt ?? view.createdAt} withTime />,
            },
            { term: copy.validUntil, detail: <Moment at={view.expiresAt} /> },
          ]}
        />
        <p class="caption">{COPY.timezone}</p>
        <div class="actions">
          {view.requestId === null ? null : (
            <Button
              variant="secondary"
              href={`/contacts/demandes/${view.requestId}`}
            >
              {copy.examine}
            </Button>
          )}
          <Button variant="link" href="/contacts">
            {COPY.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// The decided variants: a statement of the outcome, the facts that still exist, and the way back.
// No link, no code, no share button, no retire button, no primary.
function DecidedPage(props: {
  productName: string;
  view: SenderInvitationRow;
}) {
  const { view, productName } = props;
  const resolvedDay = fmtDay(view.resolvedAt ?? view.expiresAt);
  let heading: string;
  let body: string;
  switch (view.state) {
    case "confirmed":
      heading = COPY.confirmed.heading;
      body = COPY.confirmed.body;
      break;
    case "sender_declined":
      heading = COPY.senderDeclined.heading;
      body = COPY.senderDeclined.body(resolvedDay, productName);
      break;
    case "revoked":
      heading = COPY.revoked.heading;
      body = COPY.revoked.body(resolvedDay, productName);
      break;
    case "expired":
      heading = COPY.expired.heading;
      body = COPY.expired.body(fmtDay(view.expiresAt), productName);
      break;
    default:
      // declined and reported are one rendering (the stored state is mapped before it gets here).
      heading = COPY.declined.heading;
      body = COPY.declined.body(productName);
  }
  const confirmed = view.state === "confirmed";
  const facts = confirmed
    ? [
        { term: COPY.confirmed.contact, detail: view.email ?? "" },
        {
          term: COPY.confirmed.confirmedOn,
          detail: <Moment at={view.resolvedAt ?? view.claimedAt ?? 0} />,
        },
        { term: COPY.message, detail: <MessageFact view={view} /> },
        { term: COPY.state, detail: <StateTag state={view.state} /> },
      ]
    : [
        ...(view.hint === ""
          ? []
          : [
              {
                term: COPY.invitedAddress,
                detail: <HintFact hint={view.hint} />,
              },
            ]),
        { term: COPY.message, detail: <MessageFact view={view} /> },
        { term: COPY.state, detail: <StateTag state={view.state} /> },
      ];
  return (
    <Page
      title={COPY.title}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="contacts"
    >
      <div class="flow-page">
        <h1>{heading}</h1>
        <p>{fr(body)}</p>
        <DefinitionList items={facts} />
        <div class="actions">
          {confirmed ? (
            <Button variant="secondary" href={`/envois/${view.messageId}`}>
              {COPY.confirmed.seeSend}
            </Button>
          ) : null}
          <Button variant="link" href="/contacts">
            {COPY.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

export async function partagerGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/partager/${id}`);
  if (user instanceof Response) {
    return INVITE_ID_PATTERN.test(id) ? user : notFound(c, null);
  }
  const view = await getShareView(c.env.DB, id, user.id, Date.now());
  if (view === null) {
    return notFound(c, user.email);
  }
  const productName = c.env.PRODUCT_NAME;
  if (view.state === "pending") {
    const keys = await inviteKeys(c.env.INVITATION_SECRET);
    const { token, code } = await deriveLink(
      keys.linkKey,
      view.id,
      view.linkEpoch,
    );
    return renderPage(
      <PendingPage
        productName={productName}
        base={baseUrl(c.env)}
        view={view}
        token={token}
        code={code}
        senderName={safeLabel(user.name)}
        flash={c.req.query("msg")}
        open={invitationsOpen(c.env)}
      />,
    );
  }
  if (view.state === "claimed") {
    return renderPage(<ClaimedPage productName={productName} view={view} />);
  }
  return renderPage(<DecidedPage productName={productName} view={view} />);
}

function RetirePage(props: { productName: string; view: SenderInvitationRow }) {
  const { view, productName } = props;
  return (
    <Page title={COPY.retireTitle} productName={productName} shell="focus">
      <div class="flow-page flow-page--narrow">
        <h1>{COPY.retireHeading}</h1>
        <p>{fr(COPY.retireBody(productName))}</p>
        <DefinitionList
          items={[
            { term: COPY.invitedAddress, detail: view.hint },
            {
              term: COPY.retireSentOn,
              detail: <Moment at={view.createdAt} />,
            },
            { term: COPY.validUntil, detail: <Moment at={view.expiresAt} /> },
          ]}
        />
        <div class="actions actions--pair">
          <Button variant="secondary" href={`/partager/${view.id}`}>
            {COPY.keep}
          </Button>
          <form method="post" action={`/partager/${view.id}/retirer`}>
            <Button variant="danger">{COPY.retire}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

// The confirmation, never a write. Anything that is not pending as the sender sees it goes back to
// the share page, which says what became of it.
export async function retirerInvitationGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/partager/${id}`);
  if (user instanceof Response) {
    return INVITE_ID_PATTERN.test(id) ? user : notFound(c, null);
  }
  const view = await getShareView(c.env.DB, id, user.id, Date.now());
  if (view === null) {
    return notFound(c, user.email);
  }
  if (view.state !== "pending") {
    return redirect(`/partager/${id}`, 303);
  }
  return renderPage(
    <RetirePage productName={c.env.PRODUCT_NAME} view={view} />,
  );
}

// Same origin first (nothing else is read before it), then the session, then the id. The sender is
// part of the retire statement itself; whatever it changes or not, the answer is a redirect that
// shows what the server committed. Retiring twice changes nothing the second time.
export async function retirerInvitationPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logEvent({
      event: "invitation_step",
      inviteStep: "retire",
      stepOutcome: "origin_refused",
    });
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/partager/${id}`);
  if (user instanceof Response) {
    return INVITE_ID_PATTERN.test(id) ? user : notFound(c, null);
  }
  if (!INVITE_ID_PATTERN.test(id)) {
    return notFound(c, user.email);
  }
  const now = Date.now();
  const { changed } = await retireInvitation(c.env.DB, id, user.id, now);
  logEvent({
    event: "invitation_step",
    inviteStep: "retire",
    stepOutcome: changed ? "changed" : "unchanged",
  });
  if (changed) {
    return redirect("/contacts?msg=invitation-retiree", 303);
  }
  // Nothing changed: a foreign or unknown id is the 404, an invitation of this sender goes to its
  // share page. No unvalidated id ever reaches a Location header (it matched the pattern above).
  const view = await getShareView(c.env.DB, id, user.id, now);
  return view === null
    ? notFound(c, user.email)
    : redirect(`/partager/${id}`, 303);
}
