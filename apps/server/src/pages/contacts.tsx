// The contact book and the one-time invitation link (UI-SPEC P11, P12a, P12a-bis; plan 03-06).
// Every write is a same-origin POST. The link page is the one documented exception to « GET
// never writes »: its ticket is consumed by the first successful GET, which is what makes a
// refresh harmless. Nothing here logs, echoes or stores the raw link.
import type { Context } from "hono";
import {
  isSameOriginPost,
  readSession,
  type SessionUser,
} from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  type ContactsPageData,
  consumeDisplay,
  createInvitation,
  INVITATION_OPEN_MAX,
  INVITATION_TTL_DAYS,
  listContactsPage,
  openInvitationsCount,
} from "../core/contacts.ts";
import { INVITE_LIMITS, invitationsOpen } from "../core/invite/config.ts";
import {
  type InvitationCounter,
  invitationCounter,
  listSenderInvitations,
  type SenderInvitationRow,
} from "../core/invite/sender.ts";
import { SENDER_WORDS } from "../core/invite/state.ts";
import { fmtDuration } from "../core/policy/egress.ts";
import { logEvent } from "../log.ts";
import {
  Alert,
  Button,
  CommandBlock,
  ListRow,
  MetaTail,
  Tag,
  UntrustedInline,
} from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import {
  fmtDay,
  fmtInt,
  fmtTime,
  fr,
  Page,
  plural,
  renderPage,
  renderStatus,
} from "../ui/page.tsx";
import { keyringFromEnv } from "../vault/vault.ts";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const TICKET_FORMAT = /^[a-z0-9]{1,16}\.[A-Za-z0-9_-]{20,400}$/;
const CAP_ID = "plafond";

const COPY = {
  title: "Contacts",
  lead: "Un contact est une personne avec qui vous échangez des briefs. Il n'existe qu'une fois l'invitation acceptée par la personne invitée, puis confirmée par vous.",
  inviteHeading: "Inviter un contact",
  inviteBody: (days: number) =>
    `Créez un lien et envoyez-le à la personne de votre choix. Si elle n'a pas encore de compte, elle en crée un en ouvrant le lien. Le lien est valable ${days} jours et ne sert qu'une fois.`,
  create: "Créer un lien d'invitation",
  cap: (max: number) =>
    `Vous avez déjà ${max} invitations en attente. Attendez qu'elles soient acceptées ou qu'elles expirent pour en créer une autre.`,
  rate: "Trop de demandes pour le moment. Patientez une minute, puis recommencez.",
  contactsHeading: "Mes contacts",
  emptyHeading: "Aucun contact pour le moment.",
  emptyBody:
    "Invitez une personne de confiance pour pouvoir lui envoyer un brief. Créez un lien d'invitation ci-dessus.",
  linkTitle: "Votre lien d'invitation",
  linkLead: (date: string) =>
    `Envoyez ce lien à la personne que vous invitez. Il est valable jusqu'au ${date} et ne peut servir qu'une fois.`,
  warnLead: "Ce lien n'est affiché qu'une seule fois.",
  warnBody:
    "Si vous quittez cette page sans l'avoir copié ou envoyé, créez-en un autre depuis « Contacts ».",
  blockLabel: "Lien à envoyer",
  blockHint:
    "Touchez le lien ou cliquez dessus pour le sélectionner, puis copiez-le.",
  shareHeading: "Ou l'envoyer directement",
  shareWhatsapp: "Envoyer par WhatsApp",
  shareMail: "Envoyer par e-mail",
  trust:
    "Le lien donne accès à cette invitation : envoyez-le seulement à la personne concernée. Même si quelqu'un d'autre l'ouvre, aucun contact n'est créé sans votre confirmation.",
  next: "Quand la personne aura accepté, vous recevrez un e-mail, puis vous confirmerez depuis « Contacts ».",
  back: "Revenir aux contacts",
  shownTitle: "Lien déjà affiché",
  shownHeading: "Ce lien a déjà été affiché",
  shownBody:
    "Pour votre sécurité, un lien d'invitation ne s'affiche qu'une seule fois, et cette page ne peut plus le montrer. Créez-en un nouveau si vous en avez encore besoin.",
  createAgain: "Créer un nouveau lien",
  namesNote: (product: string) =>
    `Chaque contact choisit son nom : il n'est pas vérifié. L'adresse e-mail, elle, est vérifiée par ${product}.`,
  listsLink: "Listes d'envoi",
  howToSend:
    "Pour envoyer un brief, dites à votre Claude : « Envoie ce brief à [nom du contact] ».",
  contactTag: "Contact",
  contactSince: "Contact depuis le",
  displayedName: "Nom choisi par cette personne, non vérifié :",
  pendingHeading: "Invitations en attente",
  pendingTitle: (date: string) => `Lien d'invitation créé le ${date}`,
  pendingTag: "Pas encore utilisé",
  pendingUntil: "Valable jusqu'au",
  acceptedHeading: "Invitations acceptées",
  acceptedTag: "En attente de confirmation",
  acceptedOn: "Acceptée le",
  manage: "Gérer le contact",
  blockedHeading: "Contacts bloqués",
  blockedTag: "Bloqué",
  blockedOn: "Bloqué le",
  blockedHelper:
    "Une personne bloquée ne peut plus vous envoyer de message, et vous ne pouvez pas accepter ses invitations. Nous ne la prévenons pas. Juste après, elle voit la même chose qu'après une suppression ; ensuite, ses nouvelles invitations restent sans réponse, ce qui peut aussi arriver après une suppression. Si vous la débloquez et acceptez une de ses invitations, elle saura qu'elle n'est plus bloquée.",
  acceptedHelper:
    "Le contact apparaît dans « Mes contacts » dès que la personne l'a confirmé ; un e-mail vous prévient.",
  requestsHeading: "Demandes à confirmer",
  requestTag: "À confirmer",
  requestAcceptedOn: "A accepté le",
  requestExamine: "Examiner la demande",
  requestFromInvitation: (chars: string) =>
    `Avec un brief de ${chars}, retenu jusqu'à votre confirmation`,
  howToInvite: (product: string) =>
    `Pour envoyer un brief à une personne qui n'est pas encore votre contact, dites à votre Claude : « Envoie ce brief à prenom@exemple.fr ». Vous recevrez un lien à lui transmettre ; ${product} ne lui écrit pas. Le brief lui est remis quand vous avez confirmé le contact.`,
  invitationsHeading: "Invitations avec un message",
  invitationsClosedLead: "Les invitations ne sont pas encore ouvertes.",
  invitationsClosedBody:
    "Le lien ne s'ouvre pas pour le moment. Il pourra fonctionner avant sa date d'expiration si elles ouvrent.",
  counter: (window: string, count: string, cap: string) =>
    `Invitations créées ces dernières ${window} : ${count} sur ${cap}.`,
  counterNext: (day: string, time: string) =>
    `Prochaine invitation possible le ${day} à ${time}.`,
  serviceLimit:
    "Les invitations ne sont pas disponibles pour votre compte pour le moment.",
  invitationFallback: "Invitation",
  invitationSent: "Envoyée le",
  invitationValidUntil: "Valable jusqu'au",
  invitationAcceptedOn: "Acceptée le",
  invitationShare: "Transmettre l'invitation",
  invitationView: "Voir l'invitation",
  invitationSentTo: (hint: string) => ` envoyée à ${hint}`,
  limit: "Les 50 plus récents sont affichés.",
  timezone: "Heures de Paris.",
  flash: {
    "invitation-retiree": {
      kind: "success",
      text: "Invitation retirée. Le lien ne fonctionne plus et le texte du brief est effacé.",
    },
    "invitation-confirmee": {
      kind: "success",
      text: "Contact confirmé. Le brief a été remis à cette personne ; un e-mail la prévient.",
    },
    "invitation-non-confirmee": {
      kind: "info",
      text: "Demande refusée. Le brief n'a pas été remis et son texte est effacé.",
    },
    "invitation-acceptee": {
      kind: "success",
      text: "Invitation acceptée. L'autre personne doit maintenant la confirmer de son côté ; un e-mail vous prévient à ce moment-là, et le contact apparaît dans cette liste.",
    },
    "invitation-refusee": {
      kind: "info",
      text: "Invitation refusée. Le lien ne fonctionne plus.",
    },
    "contact-confirme": {
      kind: "success",
      text: "Contact confirmé. Cette personne peut désormais vous envoyer des messages, et vous pouvez lui en envoyer.",
    },
    "demande-refusee": {
      kind: "info",
      text: "Demande refusée. Cette personne n'est pas devenue votre contact.",
    },
    "contact-supprime": {
      kind: "info",
      text: "Contact supprimé. Vous ne pouvez plus vous envoyer de messages l'un à l'autre, et ses messages qui attendaient votre décision sont fermés. Les messages déjà acceptés restent lisibles jusqu'à leur expiration.",
    },
    "contact-bloque": {
      kind: "info",
      text: "Contact bloqué. Cette personne ne peut plus vous envoyer de message, et ses messages qui attendaient votre décision sont fermés. Les messages déjà acceptés restent lisibles jusqu'à leur expiration.",
    },
    "contact-debloque": {
      kind: "info",
      text: "Contact débloqué. Elle ne redevient pas votre contact pour autant : il faudra une invitation acceptée de chaque côté. Une invitation que vous avez déjà reçue d'elle et qui est encore valable peut servir.",
    },
  },
} as const;

type FlashKey = keyof typeof COPY.flash;

function isFlashKey(value: string | undefined): value is FlashKey {
  return value !== undefined && Object.hasOwn(COPY.flash, value);
}

export function redirect(location: string, status: 302 | 303 = 302): Response {
  return new Response(null, {
    status,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

// A visitor without a session signs in and comes back; an account without a display name goes
// through the welcome step first (the name is what the other person sees).
export async function requireUser(
  c: Ctx,
  next: string,
): Promise<SessionUser | Response> {
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return redirect(`/connexion?next=${encodeURIComponent(next)}`);
  }
  if (user.name.trim() === "") {
    return redirect(`/bienvenue?next=${encodeURIComponent(next)}`);
  }
  return user;
}

function baseUrl(env: Env): string {
  return env.PUBLIC_BASE_URL.replace(/\/+$/, "");
}

// A date, or a date and a time, as a <time> element in Paris time.
export function Moment(props: { at: number; withTime?: boolean }) {
  return (
    <time datetime={new Date(props.at).toISOString()}>
      {props.withTime
        ? `${fmtDay(props.at)} à ${fmtTime(props.at)}`
        : fmtDay(props.at)}
    </time>
  );
}

type Notice = { kind: "cap" } | { kind: "rate" };

// The invitations that hold a brief, as the sender sees them, and the counter of the helper (null
// when there is no row to show it for).
interface InvitationsView {
  rows: SenderInvitationRow[];
  more: boolean;
  counter: InvitationCounter | null;
}

interface ContactsPageProps {
  productName: string;
  data: ContactsPageData;
  invitations: InvitationsView;
  // Invitations are open (the flag and the legal values): the how-to line is shown, the warning not.
  invitationsOpen: boolean;
  notice?: Notice;
  flash?: FlashKey;
}

function characters(count: number): string {
  return `${fmtInt(count)} ${plural(count, "caractère", "caractères")}`;
}

// The helper of the section: the count and the cap that applies to this account, the next possible
// time once it is reached; or the one service-limit sentence, whatever the cause (a suspension or
// the breaker, B3). The numbers come from the counter, never from this file.
function counterText(counter: InvitationCounter): string {
  if (counter.serviceLimited) {
    return COPY.serviceLimit;
  }
  const base = COPY.counter(
    fmtDuration(INVITE_LIMITS.rollingWindowMs),
    fmtInt(counter.count24h),
    fmtInt(counter.cap),
  );
  return counter.nextAt === null
    ? base
    : `${base} ${COPY.counterNext(fmtDay(counter.nextAt), fmtTime(counter.nextAt))}`;
}

function InvitationRowItem(props: { row: SenderInvitationRow }) {
  const { row } = props;
  const word = SENDER_WORDS[row.state];
  const title =
    row.email ?? (row.hint === "" ? COPY.invitationFallback : row.hint);
  const accepted = row.state === "claimed" || row.state === "confirmed";
  const examine = row.state === "claimed" && row.requestId !== null;
  const label =
    row.state === "pending"
      ? COPY.invitationShare
      : examine
        ? COPY.requestExamine
        : COPY.invitationView;
  const href = examine
    ? `/contacts/demandes/${row.requestId}`
    : `/partager/${row.id}`;
  return (
    <ListRow
      headingLevel={3}
      title={title}
      tag={
        <Tag variant={word.variant} icon={word.icon}>
          {word.word}
        </Tag>
      }
      meta={
        <>
          <p>
            {COPY.invitationSent} <Moment at={row.createdAt} withTime />
            <MetaTail>{characters(row.sizeChars)}</MetaTail>
          </p>
          {row.state === "pending" ? (
            <p>
              {COPY.invitationValidUntil} <Moment at={row.expiresAt} />
            </p>
          ) : null}
          {accepted ? (
            <p>
              {COPY.invitationAcceptedOn}{" "}
              <Moment at={row.claimedAt ?? row.createdAt} />
            </p>
          ) : null}
        </>
      }
      action={
        <Button variant="secondary" href={href}>
          {label}
          {row.hint === "" ? null : (
            <span class="sr-only">{COPY.invitationSentTo(row.hint)}</span>
          )}
        </Button>
      }
    />
  );
}

function LimitNote(props: { more: boolean }) {
  return props.more ? <p class="caption">{fr(COPY.limit)}</p> : null;
}

function CapReason() {
  return (
    <p class="caption" id={CAP_ID}>
      {fr(COPY.cap(INVITATION_OPEN_MAX))}
    </p>
  );
}

function CreateForm(props: { atCap: boolean; label: string }) {
  return (
    <form method="post" action="/contacts/invitations">
      <Button
        variant="primary"
        disabled={props.atCap}
        describedby={props.atCap ? CAP_ID : undefined}
      >
        {fr(props.label)}
      </Button>
    </form>
  );
}

// « Gérer le contact » on a contact row and on a blocked row: a secondary link to the viewer's own
// contact id, with the address for a screen reader so that every row has its own name (WCAG 2.4.4).
function ManageAction(props: { id: string; email: string }) {
  return (
    <Button variant="secondary" href={`/contacts/${props.id}`}>
      {COPY.manage}
      <span class="sr-only"> {props.email}</span>
    </Button>
  );
}

export function ContactsPage(props: ContactsPageProps) {
  const { data, flash } = props;
  // The links the cap counts: open and not expired (at most 50 are listed, far above the cap).
  const atCap = data.pendingLinks.rows.length >= INVITATION_OPEN_MAX;
  const flashCopy = flash ? COPY.flash[flash] : undefined;
  // Only the requests and the accepted invitations carry a time of day; the other rows show dates.
  const counter = props.invitations.counter;
  const withTimes =
    data.requests.rows.length > 0 ||
    data.acceptedByMe.rows.length > 0 ||
    (counter !== null && !counter.serviceLimited && counter.nextAt !== null);
  return (
    <Page
      title={COPY.title}
      productName={props.productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="contacts"
    >
      <div class="flow-page">
        <h1>{COPY.title}</h1>
        <p>{fr(COPY.lead)}</p>
        <div class="actions">
          <Button variant="link" href="/listes">
            {COPY.listsLink}
          </Button>
        </div>
        {flashCopy ? (
          <Alert kind={flashCopy.kind}>{fr(flashCopy.text)}</Alert>
        ) : null}
        {props.notice?.kind === "cap" ? (
          <Alert kind="error">{fr(COPY.cap(INVITATION_OPEN_MAX))}</Alert>
        ) : null}
        {props.notice?.kind === "rate" ? (
          <Alert kind="error">{fr(COPY.rate)}</Alert>
        ) : null}
        {data.requests.rows.length === 0 ? null : (
          <section class="flow-section">
            <h2>{COPY.requestsHeading}</h2>
            <ul class="rows">
              {data.requests.rows.map((row) => (
                <ListRow
                  headingLevel={3}
                  title={row.inviteeEmail}
                  tag={
                    <Tag variant="attention" icon="user">
                      {COPY.requestTag}
                    </Tag>
                  }
                  meta={
                    <>
                      <p>
                        {COPY.requestAcceptedOn}{" "}
                        <Moment at={row.claimedAt} withTime />
                      </p>
                      {row.inviteeName.trim() === "" ? null : (
                        <p>
                          {fr(COPY.displayedName)}{" "}
                          <UntrustedInline text={row.inviteeName} />
                        </p>
                      )}
                      {row.fromInvitation ? (
                        <p>
                          {fr(
                            COPY.requestFromInvitation(
                              characters(row.fromInvitation.sizeChars),
                            ),
                          )}
                        </p>
                      ) : null}
                    </>
                  }
                  action={
                    <Button
                      variant="secondary"
                      href={`/contacts/demandes/${row.id}`}
                    >
                      {COPY.requestExamine}
                      <span class="sr-only"> de {row.inviteeEmail}</span>
                    </Button>
                  }
                />
              ))}
            </ul>
            <LimitNote more={data.requests.more} />
          </section>
        )}
        <section class="flow-section">
          <h2>{COPY.inviteHeading}</h2>
          <p>{fr(COPY.inviteBody(INVITATION_TTL_DAYS))}</p>
          <CreateForm atCap={atCap} label={COPY.create} />
          {atCap ? <CapReason /> : null}
        </section>
        <section class="flow-section">
          <h2>{COPY.contactsHeading}</h2>
          {data.contacts.rows.length === 0 ? (
            <section class="empty">
              <FigEmpty />
              <h3>{fr(COPY.emptyHeading)}</h3>
              <p>{fr(COPY.emptyBody)}</p>
            </section>
          ) : (
            <>
              <ul class="rows">
                {data.contacts.rows.map((row) => (
                  <ListRow
                    headingLevel={3}
                    title={row.email}
                    tag={
                      <Tag variant="ok" icon="check">
                        {COPY.contactTag}
                      </Tag>
                    }
                    meta={
                      <>
                        <p>
                          {COPY.contactSince} <Moment at={row.since} />
                        </p>
                        {row.name.trim() === "" ? null : (
                          <p>
                            {fr(COPY.displayedName)}{" "}
                            <UntrustedInline text={row.name} />
                          </p>
                        )}
                      </>
                    }
                    action={<ManageAction id={row.id} email={row.email} />}
                  />
                ))}
              </ul>
              <LimitNote more={data.contacts.more} />
              <p class="caption">{fr(COPY.namesNote(props.productName))}</p>
              <p>{fr(COPY.howToSend)}</p>
            </>
          )}
          {props.invitationsOpen ? (
            <p>{fr(COPY.howToInvite(props.productName))}</p>
          ) : null}
        </section>
        {props.invitations.rows.length === 0 ? null : (
          <section class="flow-section">
            <h2>{COPY.invitationsHeading}</h2>
            {props.invitationsOpen ? null : (
              <Alert kind="warn" lead={fr(COPY.invitationsClosedLead)}>
                <p>{fr(COPY.invitationsClosedBody)}</p>
              </Alert>
            )}
            {counter === null ? null : (
              <p class="caption">{fr(counterText(counter))}</p>
            )}
            <ul class="rows">
              {props.invitations.rows.map((row) => (
                <InvitationRowItem row={row} />
              ))}
            </ul>
            <LimitNote more={props.invitations.more} />
          </section>
        )}
        {data.pendingLinks.rows.length === 0 ? null : (
          <section class="flow-section">
            <h2>{COPY.pendingHeading}</h2>
            <ul class="rows">
              {data.pendingLinks.rows.map((row) => (
                <ListRow
                  headingLevel={3}
                  title={fr(COPY.pendingTitle(fmtDay(row.createdAt)))}
                  tag={
                    <Tag variant="neutral" icon="clock">
                      {COPY.pendingTag}
                    </Tag>
                  }
                  meta={
                    <p>
                      {COPY.pendingUntil} <Moment at={row.expiresAt} />
                    </p>
                  }
                />
              ))}
            </ul>
            <LimitNote more={data.pendingLinks.more} />
          </section>
        )}
        {data.acceptedByMe.rows.length === 0 ? null : (
          <section class="flow-section">
            <h2>{COPY.acceptedHeading}</h2>
            <p>{fr(COPY.acceptedHelper)}</p>
            <ul class="rows">
              {data.acceptedByMe.rows.map((row) => (
                <ListRow
                  headingLevel={3}
                  title={row.inviterEmail}
                  tag={
                    <Tag variant="neutral" icon="clock">
                      {COPY.acceptedTag}
                    </Tag>
                  }
                  meta={
                    <p>
                      {COPY.acceptedOn} <Moment at={row.claimedAt} withTime />
                    </p>
                  }
                />
              ))}
            </ul>
            <LimitNote more={data.acceptedByMe.more} />
          </section>
        )}
        {data.blocked.rows.length === 0 ? null : (
          <section class="flow-section">
            <h2>{COPY.blockedHeading}</h2>
            <ul class="rows">
              {data.blocked.rows.map((row) => (
                <ListRow
                  headingLevel={3}
                  title={row.email}
                  tag={
                    <Tag variant="neutral" icon="ban">
                      {COPY.blockedTag}
                    </Tag>
                  }
                  meta={
                    <p>
                      {COPY.blockedOn} <Moment at={row.blockedAt} />
                    </p>
                  }
                  action={<ManageAction id={row.id} email={row.email} />}
                />
              ))}
            </ul>
            <LimitNote more={data.blocked.more} />
            <p>{fr(COPY.blockedHelper)}</p>
          </section>
        )}
        {withTimes ? <p class="caption">{COPY.timezone}</p> : null}
      </div>
    </Page>
  );
}

async function renderContacts(
  c: Ctx,
  user: SessionUser,
  init: {
    status?: number;
    notice?: Notice;
    flash?: FlashKey;
    retryAfter?: number;
  } = {},
): Promise<Response> {
  const now = Date.now();
  const data = await listContactsPage(c.env.DB, user.id, now);
  const listed = await listSenderInvitations(c.env.DB, user.id, now);
  const counter =
    listed.rows.length === 0
      ? null
      : await invitationCounter(c.env.DB, user, now);
  return renderPage(
    <ContactsPage
      productName={c.env.PRODUCT_NAME}
      data={data}
      invitations={{ rows: listed.rows, more: listed.more, counter }}
      invitationsOpen={invitationsOpen(c.env)}
      notice={init.notice}
      flash={init.flash}
    />,
    { status: init.status, retryAfter: init.retryAfter },
  );
}

export async function contactsGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/contacts");
  if (user instanceof Response) {
    return user;
  }
  const msg = c.req.query("msg");
  return renderContacts(c, user, { flash: isFlashKey(msg) ? msg : undefined });
}

export async function invitationCreatePost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const user = await requireUser(c, "/contacts");
  if (user instanceof Response) {
    return user;
  }
  const ring = await keyringFromEnv(c.env);
  const result = await createInvitation(c.env.DB, ring, user.id, Date.now());
  if (result.ok) {
    logEvent({ event: "contact_step", contactStep: "invitation_created" });
    return redirect(`/contacts/invitations/lien/${result.ticket}`, 303);
  }
  if (result.reason === "cap") {
    logEvent({ event: "contact_step", contactStep: "cap_reached" });
    return renderContacts(c, user, { status: 409, notice: { kind: "cap" } });
  }
  logEvent({ event: "contact_step", contactStep: "rate_limited" });
  return renderContacts(c, user, {
    status: 429,
    notice: { kind: "rate" },
    retryAfter: 60,
  });
}

function LinkPage(props: {
  productName: string;
  link: string;
  expiresAt: number;
}) {
  const { productName, link } = props;
  const shareText = fr(
    `Je vous invite à devenir mon contact sur ${productName} : ${link}`,
  );
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const mailto = `mailto:?subject=${encodeURIComponent(
    `Invitation sur ${productName}`,
  )}&body=${encodeURIComponent(shareText)}`;
  return (
    <Page
      title={COPY.linkTitle}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="contacts"
    >
      <div class="flow-page">
        <h1>{COPY.linkTitle}</h1>
        <p>{fr(COPY.linkLead(fmtDay(props.expiresAt)))}</p>
        <Alert kind="warn" lead={fr(COPY.warnLead)}>
          <p>{fr(COPY.warnBody)}</p>
        </Alert>
        <CommandBlock
          label={COPY.blockLabel}
          text={link}
          hint={COPY.blockHint}
          id="lien-invitation"
          copy
          copyWhat="le lien d'invitation"
        />
        <section class="flow-section">
          <h2>{COPY.shareHeading}</h2>
          <div class="actions actions--pair">
            <Button variant="secondary" href={whatsapp} external>
              {COPY.shareWhatsapp}
            </Button>
            <Button variant="secondary" href={mailto} icon="mail">
              {COPY.shareMail}
            </Button>
          </div>
        </section>
        <p>{fr(COPY.trust)}</p>
        <p>{fr(COPY.next)}</p>
        <div class="actions">
          <Button variant="link" href="/contacts">
            {COPY.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

function AlreadyDisplayedPage(props: { productName: string; atCap: boolean }) {
  return (
    <Page
      title={COPY.shownTitle}
      productName={props.productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="contacts"
    >
      <div class="flow-page flow-page--narrow">
        <h1>{COPY.shownHeading}</h1>
        <p>{fr(COPY.shownBody)}</p>
        <CreateForm atCap={props.atCap} label={COPY.createAgain} />
        {props.atCap ? <CapReason /> : null}
        <div class="actions">
          <Button variant="link" href="/contacts">
            {COPY.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// First GET shows the link and consumes the ticket. Every other case (second GET, another
// account, a changed or expired ticket, a malformed value) is the same page: no oracle.
export async function invitationLinkGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/contacts");
  if (user instanceof Response) {
    return user;
  }
  const ticket = c.req.param("ticket") ?? "";
  const ring = await keyringFromEnv(c.env);
  const shown = TICKET_FORMAT.test(ticket)
    ? await consumeDisplay(c.env.DB, ring, user.id, ticket, Date.now())
    : { ok: false as const };
  if (shown.ok) {
    logEvent({ event: "contact_step", contactStep: "invitation_displayed" });
    return renderPage(
      <LinkPage
        productName={c.env.PRODUCT_NAME}
        link={`${baseUrl(c.env)}/invitations/${shown.token}`}
        expiresAt={shown.expiresAt}
      />,
    );
  }
  logEvent({
    event: "contact_step",
    contactStep: "invitation_display_refused",
  });
  const openCount = await openInvitationsCount(c.env.DB, user.id, Date.now());
  return renderPage(
    <AlreadyDisplayedPage
      productName={c.env.PRODUCT_NAME}
      atCap={openCount >= INVITATION_OPEN_MAX}
    />,
  );
}
