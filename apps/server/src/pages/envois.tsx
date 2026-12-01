// The sender's pages (UI-SPEC P22 to P24b, D37 to D39, D50; plan 05-01, minimal: 05-02 completes
// the copy and every variant). Sender only: the recipient, a stranger, an unknown and a malformed
// id are the same 404 page, so no page is an oracle. A row carries the recipient's verified e-mail
// and the state of the message, never a title, an excerpt or any text of the brief (D13). GET never
// writes: link scanners and previews fetch it. The recall is a same-origin POST, then a redirect
// back to the message (the page shows what the server committed).
//
// Vocabulary (D50): « rappeler » for a message, never « supprimer ».
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { MESSAGE_ID_PATTERN, type SentState } from "../core/message-state.ts";
import { countActiveContacts } from "../core/messages.ts";
import {
  getSentView,
  listSent,
  recallMessage,
  type SentRow,
} from "../core/sent.ts";
import { logEvent } from "../log.ts";
import {
  Alert,
  Button,
  Card,
  DefinitionList,
  type IconName,
  ListRow,
  Tag,
  type TagVariant,
} from "../ui/components.tsx";
import {
  fmtDay,
  fmtInt,
  fmtTime,
  fr,
  type NavState,
  Page,
  plural,
  renderPage,
  renderStatus,
} from "../ui/page.tsx";
import { Moment, redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const SIGNED_IN: NavState = { signedIn: true };

const COPY = {
  title: "Messages envoyés",
  lead: "Les briefs envoyés depuis votre Claude, avec leur état. Vous pouvez rappeler un message tant que votre contact ne l'a pas transmis à son Claude.",
  sentOn: "Envoyé le",
  action: "Voir l'envoi",
  limit: "Les 50 messages les plus récents sont affichés.",
  timezone: "Heures de Paris.",
  emptyHeading: "Aucun message envoyé pour le moment.",
  emptyBody:
    "Pour envoyer un brief, dites à votre Claude : « Envoie ce brief à [nom du contact] ». Chaque message envoyé apparaît ici avec son état.",
  emptyStart: "Commencez par inviter une personne de confiance.",
  emptyAction: "Inviter un contact",
  detail: {
    // One title for every variant: nothing about the message reaches <title>.
    title: "Message envoyé",
    sentTo: "Message envoyé à",
    verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
    size: "Taille",
    state: "État",
    text: "Texte",
    erased: "Effacé",
    back: "Retour aux envois",
    readableUntil: "Lisible jusqu'au",
    acceptedOn: "Accepté le",
    handedOn: "Transmis à Claude le",
    refusedOn: "Refusé le",
    recalledOn: "Rappelé le",
    expiredOn: "Expiré le",
    recallHeading: "Rappeler ce message",
    recallDelivered:
      "Votre contact ne l'a pas encore accepté : il n'a pas vu le texte. Si vous le rappelez, il ne pourra jamais l'ouvrir.",
    recallAccepted: (day: string) =>
      `Votre contact l'a accepté le ${day} : le texte s'est affiché sur sa page web, et il a pu le lire, le copier ou le télécharger. Le rappel l'empêche de l'ouvrir à nouveau, sur le web comme dans son Claude, mais ne retire pas ce qu'il a déjà vu ou copié.`,
    recallAction: "Rappeler ce message",
    impossibleHeading: "Rappel impossible",
    impossible: (when: string, until: string) =>
      `Ce message a été transmis au Claude de votre contact le ${when}. Il ne peut plus être rappelé : ce que son Claude a reçu ne peut pas lui être retiré. Votre contact peut encore le lire sur le web jusqu'au ${until}.`,
  },
  flash: {
    rappele: {
      kind: "success",
      text: (product: string) =>
        `Message rappelé. Votre contact ne peut plus l'ouvrir, ni sur le web ni dans son Claude, et le texte a été effacé de ${product}.`,
    },
    "rappel-impossible": {
      kind: "info",
      text: () =>
        "Le message n'a pas pu être rappelé : son état a changé entre-temps. Voici son état actuel.",
    },
  },
  notFound: {
    heading: "Ce message est introuvable",
    body: (email: string) =>
      `Il n'existe pas, ou il n'a pas été envoyé depuis le compte ${email}. Si vous avez plusieurs comptes, connectez-vous avec celui de votre Claude.`,
    bodySignedOut:
      "Connectez-vous avec le compte de votre Claude pour consulter vos messages envoyés.",
    signIn: "Se connecter",
    switchAccount: "Changer de compte",
  },
  confirm: {
    title: "Rappeler un message",
    heading: "Rappeler ce message ?",
    sentTo: "Ce message a été envoyé à",
    consequences: "Ce qui se passe si vous rappelez",
    firstDelivered:
      "Votre contact ne pourra jamais l'ouvrir, ni sur le web ni dans son Claude. Il n'a pas vu le texte.",
    firstAccepted: (day: string) =>
      `Votre contact ne pourra plus l'ouvrir, ni sur le web ni dans son Claude. Il a pu voir le texte sur sa page web depuis le ${day} : ce qu'il a déjà lu, copié ou téléchargé reste chez lui.`,
    common: (product: string) => [
      `Le texte est effacé de ${product} tout de suite : vous ne pourrez plus le revoir ici. L'empreinte reste dans votre historique.`,
      "Votre contact voit « Rappelé » à la place du message. Nous ne lui envoyons pas d'e-mail.",
      "Si son Claude l'ouvre avant que vous confirmiez, le rappel ne sera plus possible.",
      "Le rappel est définitif. Pour envoyer à nouveau ce brief, demandez à votre Claude de le renvoyer : il partira comme un nouveau message.",
    ],
    verify: "Vérifiez le destinataire ci-dessus avant de rappeler.",
    keep: "Garder le message",
    recall: "Rappeler le message",
  },
} as const;

// D38: one word per state, icon + word + colour. undo-2 and ban arrive with 05-02; until then the
// recalled state borrows the clock, already a neutral « no longer open » mark.
const TAGS: Record<
  SentState,
  { variant: TagVariant; icon: IconName; label: string }
> = {
  delivered: { variant: "neutral", icon: "mail", label: "Livré" },
  accepted: { variant: "ok", icon: "check", label: "Accepté" },
  read: { variant: "ok", icon: "check", label: "Transmis à Claude" },
  refused: { variant: "neutral", icon: "x", label: "Refusé" },
  recalled: { variant: "neutral", icon: "clock", label: "Rappelé" },
  expired: { variant: "neutral", icon: "clock", label: "Expiré" },
};

function StateTag(props: { state: SentState }) {
  const tag = TAGS[props.state];
  return (
    <Tag variant={tag.variant} icon={tag.icon}>
      {tag.label}
    </Tag>
  );
}

function characters(count: number): string {
  return `${fmtInt(count)} ${plural(count, "caractère", "caractères")}`;
}

function when(ms: number): string {
  return `${fmtDay(ms)} à ${fmtTime(ms)}`;
}

function isFlashKey(
  value: string | undefined,
): value is keyof typeof COPY.flash {
  return value !== undefined && Object.hasOwn(COPY.flash, value);
}

// The dated fact of a state, by the word of the state.
function dated(row: SentRow): { term: string; at: number; withTime: boolean } {
  switch (row.state) {
    case "delivered":
      return {
        term: COPY.detail.readableUntil,
        at: row.expiresAt,
        withTime: false,
      };
    case "accepted":
      return {
        term: COPY.detail.acceptedOn,
        at: row.acceptedAt ?? row.createdAt,
        withTime: true,
      };
    case "read":
      return {
        term: COPY.detail.handedOn,
        at: row.readAt ?? row.createdAt,
        withTime: true,
      };
    case "refused":
      return {
        term: COPY.detail.refusedOn,
        at: row.refusedAt ?? row.createdAt,
        withTime: true,
      };
    case "recalled":
      return {
        term: COPY.detail.recalledOn,
        at: row.recalledAt ?? row.createdAt,
        withTime: true,
      };
    case "expired":
      return {
        term: COPY.detail.expiredOn,
        at: row.expiresAt,
        withTime: false,
      };
  }
}

// The same page for an unknown id, a malformed id, another account's id and the recipient: one
// answer, no oracle. It names the signed-in address so that someone who opened a link with the
// wrong account sees why.
function notFound(c: Ctx, id: string, email: string | null): Promise<Response> {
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
    nav: SIGNED_IN,
    copy: {
      heading: COPY.notFound.heading,
      body: COPY.notFound.body(email),
      action: COPY.notFound.switchAccount,
      actionPost: {
        path: "/deconnexion",
        next: MESSAGE_ID_PATTERN.test(id) ? `/envois/${id}` : undefined,
      },
    },
  });
}

function ListPage(props: {
  productName: string;
  rows: SentRow[];
  more: boolean;
  hasContact: boolean;
}) {
  const { rows } = props;
  return (
    <Page
      title={COPY.title}
      productName={props.productName}
      shell="app"
      nav={SIGNED_IN}
    >
      <div class="flow-page">
        <h1>{COPY.title}</h1>
        <p>{fr(COPY.lead)}</p>
        {rows.length === 0 ? (
          <section class="empty">
            <h2>{fr(COPY.emptyHeading)}</h2>
            <p>{fr(COPY.emptyBody)}</p>
            {props.hasContact ? null : (
              <>
                <p>{fr(COPY.emptyStart)}</p>
                <Button variant="primary" href="/contacts">
                  {COPY.emptyAction}
                </Button>
              </>
            )}
          </section>
        ) : (
          <>
            <ul class="rows">
              {rows.map((row) => {
                const fact = dated(row);
                return (
                  <ListRow
                    headingLevel={2}
                    title={row.recipientEmail}
                    tag={<StateTag state={row.state} />}
                    meta={
                      <>
                        <p>
                          {COPY.sentOn} <Moment at={row.createdAt} withTime />
                          {` · ${characters(row.sizeChars)}`}
                        </p>
                        <p>
                          {fact.term}{" "}
                          <Moment at={fact.at} withTime={fact.withTime} />
                        </p>
                      </>
                    }
                    action={
                      <Button variant="secondary" href={`/envois/${row.id}`}>
                        {COPY.action}
                        <span class="sr-only"> vers {row.recipientEmail}</span>
                      </Button>
                    }
                  />
                );
              })}
            </ul>
            {props.more ? <p class="caption">{fr(COPY.limit)}</p> : null}
            <p class="caption">{COPY.timezone}</p>
          </>
        )}
      </div>
    </Page>
  );
}

export async function envoisGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/envois");
  if (user instanceof Response) {
    return user;
  }
  const { rows, more } = await listSent(c.env.DB, user.id, Date.now());
  const hasContact =
    rows.length === 0 && (await countActiveContacts(c.env.DB, user.id)) > 0;
  return renderPage(
    <ListPage
      productName={c.env.PRODUCT_NAME}
      rows={rows}
      more={more}
      hasContact={hasContact}
    />,
  );
}

// What the sender may do about the message, by state (D39). A message a Claude has received says
// why it cannot be recalled; one that is closed already says everything in its facts.
function RecallSection(props: { row: SentRow }) {
  const { row } = props;
  const copy = COPY.detail;
  if (row.recallable) {
    return (
      <section class="flow-section">
        <h2 id="rappel">{copy.recallHeading}</h2>
        <p>
          {fr(
            row.state === "accepted"
              ? copy.recallAccepted(fmtDay(row.acceptedAt ?? row.createdAt))
              : copy.recallDelivered,
          )}
        </p>
        <Button variant="secondary" href={`/envois/${row.id}/rappeler`}>
          {copy.recallAction}
        </Button>
      </section>
    );
  }
  if (row.state === "read") {
    return (
      <section class="flow-section">
        <h2 id="rappel">{copy.impossibleHeading}</h2>
        <p>
          {fr(
            copy.impossible(
              when(row.readAt ?? row.createdAt),
              fmtDay(row.expiresAt),
            ),
          )}
        </p>
      </section>
    );
  }
  return null;
}

function DetailPage(props: {
  productName: string;
  row: SentRow;
  flash: string | undefined;
}) {
  const { row, productName } = props;
  const copy = COPY.detail;
  const flash = isFlashKey(props.flash) ? COPY.flash[props.flash] : undefined;
  const fact = dated(row);
  const closed =
    row.state === "refused" ||
    row.state === "recalled" ||
    row.state === "expired";
  return (
    <Page
      title={copy.title}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
    >
      <div class="flow-page">
        <h1>{copy.title}</h1>
        {flash ? (
          <Alert kind={flash.kind}>{fr(flash.text(productName))}</Alert>
        ) : null}
        <Card>
          <p class="caption">{copy.sentTo}</p>
          <p class="account-name">{row.recipientEmail}</p>
          <p class="caption">{fr(copy.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              {
                term: copy.state,
                detail: <StateTag state={row.state} />,
              },
              {
                term: COPY.sentOn,
                detail: <Moment at={row.createdAt} withTime />,
              },
              { term: copy.size, detail: characters(row.sizeChars) },
              {
                term: fact.term,
                detail: <Moment at={fact.at} withTime={fact.withTime} />,
              },
              ...(closed ? [{ term: copy.text, detail: copy.erased }] : []),
            ]}
          />
        </Card>
        <RecallSection row={row} />
        <div class="actions">
          <Button variant="link" href="/envois">
            {copy.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

export async function envoiGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/envois/${id}`);
  if (user instanceof Response) {
    // A malformed id is a 404 for anyone; a valid one sends a visitor to the sign-in page.
    return MESSAGE_ID_PATTERN.test(id) ? user : notFound(c, id, null);
  }
  const row = await getSentView(c.env.DB, id, user.id, Date.now());
  if (row === null) {
    return notFound(c, id, user.email);
  }
  return renderPage(
    <DetailPage
      productName={c.env.PRODUCT_NAME}
      row={row}
      flash={c.req.query("msg")}
    />,
  );
}

function ConfirmPage(props: { productName: string; row: SentRow }) {
  const { row, productName } = props;
  const copy = COPY.confirm;
  const accepted = row.state === "accepted";
  const acceptedDay = fmtDay(row.acceptedAt ?? row.createdAt);
  return (
    <Page title={copy.title} productName={productName} shell="focus">
      <div class="flow-page">
        <h1>{copy.heading}</h1>
        <Card>
          <p class="caption">{copy.sentTo}</p>
          <p class="account-name">{row.recipientEmail}</p>
          <p class="caption">{fr(COPY.detail.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              {
                term: COPY.sentOn,
                detail: <Moment at={row.createdAt} withTime />,
              },
              { term: COPY.detail.size, detail: characters(row.sizeChars) },
              {
                term: COPY.detail.state,
                detail: <StateTag state={row.state} />,
              },
              ...(accepted
                ? [
                    {
                      term: COPY.detail.acceptedOn,
                      detail: (
                        <Moment at={row.acceptedAt ?? row.createdAt} withTime />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Card>
        <section class="consequences">
          <h2>{copy.consequences}</h2>
          <ul class="scope-list">
            <li>
              {fr(
                accepted
                  ? copy.firstAccepted(acceptedDay)
                  : copy.firstDelivered,
              )}
            </li>
            {copy.common(productName).map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </section>
        <p class="verify">{fr(copy.verify)}</p>
        <div class="actions actions--pair">
          <Button variant="secondary" href={`/envois/${row.id}`}>
            {copy.keep}
          </Button>
          <form method="post" action={`/envois/${row.id}/rappeler`}>
            <Button variant="danger">{copy.recall}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

// The confirmation, never a write. Not recallable any more (read, refused, recalled, expired):
// back to the message, whose recall section says why.
export async function rappelerGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/envois/${id}/rappeler`);
  if (user instanceof Response) {
    return MESSAGE_ID_PATTERN.test(id) ? user : notFound(c, id, null);
  }
  const row = await getSentView(c.env.DB, id, user.id, Date.now());
  if (row === null) {
    return notFound(c, id, user.email);
  }
  if (!row.recallable) {
    return redirect(`/envois/${id}`, 303);
  }
  return renderPage(<ConfirmPage productName={c.env.PRODUCT_NAME} row={row} />);
}

// Same origin first (nothing else is read before it), then the session, then the id. The sender is
// part of the recall statement itself; whatever it changes or not, the answer is a redirect to the
// message, which shows what the server committed (decision P15). A malformed id gets the 404 page
// directly: no unvalidated id ever reaches a Location header.
export async function rappelerPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logEvent({ event: "message_recall", recallOutcome: "origin_refused" });
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/envois/${id}/rappeler`);
  if (user instanceof Response) {
    return MESSAGE_ID_PATTERN.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return notFound(c, id, user.email);
  }
  const result = await recallMessage(c.env.DB, id, user.id, Date.now());
  logEvent({ event: "message_recall", recallOutcome: result.outcome });
  return redirect(
    result.changed
      ? `/envois/${id}?msg=rappele`
      : `/envois/${id}?msg=rappel-impossible`,
    303,
  );
}
