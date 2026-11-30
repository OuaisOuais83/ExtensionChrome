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
  consumeDisplay,
  createInvitation,
  INVITATION_OPEN_MAX,
  INVITATION_TTL_DAYS,
  openInvitationsCount,
} from "../core/contacts.ts";
import { logEvent } from "../log.ts";
import { Alert, Button, CommandBlock } from "../ui/components.tsx";
import { fmtDay, fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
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
  blockHint: "Touchez ou cliquez le lien pour le sélectionner, puis copiez-le.",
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
} as const;

function redirect(location: string, status: 302 | 303 = 302): Response {
  return new Response(null, {
    status,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

// A visitor without a session signs in and comes back; an account without a display name goes
// through the welcome step first (the name is what the other person sees).
async function requireUser(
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

type Notice = { kind: "cap" } | { kind: "rate" };

interface ContactsPageProps {
  productName: string;
  openCount: number;
  notice?: Notice;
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

export function ContactsPage(props: ContactsPageProps) {
  const atCap = props.openCount >= INVITATION_OPEN_MAX;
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
        {props.notice?.kind === "cap" ? (
          <Alert kind="error">{fr(COPY.cap(INVITATION_OPEN_MAX))}</Alert>
        ) : null}
        {props.notice?.kind === "rate" ? (
          <Alert kind="error">{fr(COPY.rate)}</Alert>
        ) : null}
        <section class="flow-section">
          <h2>{COPY.inviteHeading}</h2>
          <p>{fr(COPY.inviteBody(INVITATION_TTL_DAYS))}</p>
          <CreateForm atCap={atCap} label={COPY.create} />
          {atCap ? <CapReason /> : null}
        </section>
        <section class="flow-section">
          <h2>{COPY.contactsHeading}</h2>
          <section class="empty">
            <h3>{fr(COPY.emptyHeading)}</h3>
            <p>{fr(COPY.emptyBody)}</p>
          </section>
        </section>
      </div>
    </Page>
  );
}

async function renderContacts(
  c: Ctx,
  user: SessionUser,
  init: { status?: number; notice?: Notice; retryAfter?: number } = {},
): Promise<Response> {
  const openCount = await openInvitationsCount(c.env.DB, user.id, Date.now());
  return renderPage(
    <ContactsPage
      productName={c.env.PRODUCT_NAME}
      openCount={openCount}
      notice={init.notice}
    />,
    { status: init.status, retryAfter: init.retryAfter },
  );
}

export async function contactsGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/contacts");
  if (user instanceof Response) {
    return user;
  }
  return renderContacts(c, user);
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
