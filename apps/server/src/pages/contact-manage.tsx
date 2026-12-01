// Managing one contact: its page, the two confirmation pages for deleting and blocking, and the
// unblock POST (UI-SPEC P25 to P28, D44 to D46, D51; plan 05-05, CONT-02). GET never writes.
// Every write is a same-origin POST whose target sits in the path and in the statement's WHERE
// (the owner): a removed, unknown, foreign or malformed id is one 404 page, so the page is no
// oracle on contact ids. Delete and block run the same use case on the other person's data and
// differ only in a status nobody else can read, so no copy or log line here says more.
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  CONTACT_ID_PATTERN,
  type ContactView,
  endContact,
  getContactForOwner,
  unblockContact,
} from "../core/contacts.ts";
import { logEvent } from "../log.ts";
import {
  Button,
  Card,
  DefinitionList,
  UntrustedInline,
} from "../ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import { Moment, redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const COPY = {
  manage: {
    title: "Gérer un contact",
    contactLabel: "Contact",
    verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
    nameLabel: "Nom choisi par ce contact, non vérifié",
    since: "Contact depuis le",
    differenceHeading: "Supprimer ou bloquer",
    differences: [
      "Supprimer : vous ne pourrez plus vous envoyer de messages. Chacun de vous pourra inviter l'autre à nouveau plus tard.",
      "Bloquer : cette personne ne pourra plus vous envoyer de message, ni vous faire accepter une nouvelle invitation, tant que vous ne l'aurez pas débloquée.",
    ],
    delete: "Supprimer ce contact",
    block: "Bloquer ce contact",
    exchangedHeading: "Messages échangés",
    back: "Revenir aux contacts",
  },
  blocked: {
    title: "Contact bloqué",
    blockedOn: "Bloqué le",
    heading: "Débloquer",
    body: "Si vous débloquez cette personne, vous pourrez de nouveau accepter ses invitations. Elle ne redevient pas votre contact pour autant : il faudra une invitation acceptée de chaque côté. Une invitation que vous avez déjà reçue d'elle et qui est encore valable peut servir.",
    action: "Débloquer ce contact",
  },
  gone: {
    heading: "Ce contact n'existe plus",
    body: "Il a déjà été supprimé, ou il n'est pas lié à votre compte.",
    action: "Voir mes contacts",
  },
  delete: {
    title: "Supprimer un contact",
    heading: "Supprimer ce contact ?",
    consequences: "Ce qui se passe si vous supprimez",
    items: [
      "Cette personne disparaît de vos contacts, et vous des siens.",
      "Aucun de vous deux ne peut plus envoyer de message à l'autre.",
      "Ses messages qui attendent encore votre décision sont fermés : ils ne pourront plus être ouverts et leur texte est effacé. De son côté, ils apparaissent comme expirés.",
      "Les messages que vous avez déjà acceptés restent lisibles jusqu'à leur expiration. Ceux que vous lui avez envoyés ne changent pas : depuis « Messages envoyés », vous pouvez rappeler ceux qu'elle n'a pas encore transmis à son Claude.",
      "Une demande de contact en cours entre vous est fermée.",
      "Nous ne la prévenons pas, mais elle verra que vous ne figurez plus dans ses contacts : juste après, elle voit la même chose que si vous l'aviez bloquée.",
      "Chacun de vous pourra inviter l'autre à nouveau. Si vous acceptez une de ses invitations, elle saura que vous ne l'aviez pas bloquée ; si vous n'y répondez pas, elle ne pourra pas savoir pourquoi.",
    ],
    verify: "Vérifiez l'adresse ci-dessus avant de supprimer.",
    keep: "Garder ce contact",
    confirm: "Supprimer le contact",
  },
  block: {
    title: "Bloquer un contact",
    heading: "Bloquer ce contact ?",
    consequences: "Ce qui se passe si vous bloquez",
    items: [
      "Cette personne disparaît de vos contacts, et vous des siens.",
      "Elle ne peut plus vous envoyer de message. Si elle vous envoie un nouveau lien d'invitation, vous ne pourrez pas l'accepter tant qu'elle reste bloquée ; de son côté, l'invitation reste simplement sans réponse.",
      "Ses messages qui attendent encore votre décision sont fermés : ils ne pourront plus être ouverts et leur texte est effacé. De son côté, ils apparaissent comme expirés.",
      "Les messages que vous avez déjà acceptés restent lisibles jusqu'à leur expiration. Ceux que vous lui avez envoyés ne changent pas : depuis « Messages envoyés », vous pouvez rappeler ceux qu'elle n'a pas encore transmis à son Claude.",
      "Une demande de contact en cours entre vous est fermée.",
      "Nous ne la prévenons pas. Juste après, elle voit la même chose qu'après une suppression. Ensuite, ses nouvelles invitations restent sans réponse ; comme une invitation peut aussi rester sans réponse après une suppression, ce silence ne lui apprend pas que vous l'avez bloquée.",
      "Vous pourrez la débloquer depuis « Contacts ».",
      "Les messages que vous lui avez envoyés avant le blocage restent chez elle : elle peut encore les accepter ou les refuser, et vous voyez sa décision. Pour les retirer, rappelez-les depuis « Messages envoyés », avant ou après le blocage, tant qu'ils ne sont pas transmis à son Claude.",
    ],
    verify: "Vérifiez l'adresse ci-dessus avant de bloquer.",
    keep: "Garder ce contact",
    confirm: "Bloquer le contact",
  },
} as const;

type Action = "supprimer" | "bloquer";

const CONFIRM_COPY = { supprimer: COPY.delete, bloquer: COPY.block } as const;

function gonePage(c: Ctx): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: { signedIn: true },
    activeNav: "contacts",
    copy: COPY.gone,
    actionHref: "/contacts",
  });
}

// Where a visitor without a session comes back to: the page itself, or the list when the id is
// not even shaped like one (so that no unvalidated text is carried into the sign-in link).
function returnPath(id: string, suffix = ""): string {
  return CONTACT_ID_PATTERN.test(id) ? `/contacts/${id}${suffix}` : "/contacts";
}

// The identity of the person, as every page of this task restates it: the verified address first,
// then who verified it, then the name they chose (only inside the unverified box).
function IdentityCard(props: { productName: string; contact: ContactView }) {
  const { productName, contact } = props;
  const hasName = contact.name.trim() !== "";
  return (
    <Card>
      <p class="caption">{COPY.manage.contactLabel}</p>
      <p class="account-name">{contact.email}</p>
      <p class="caption">{fr(COPY.manage.verifiedBy(productName))}</p>
      <DefinitionList
        items={[
          ...(hasName
            ? [
                {
                  term: COPY.manage.nameLabel,
                  detail: <UntrustedInline text={contact.name} />,
                },
              ]
            : []),
          {
            term: COPY.manage.since,
            detail: <Moment at={contact.since} />,
          },
        ]}
      />
    </Card>
  );
}

function ActivePage(props: { productName: string; contact: ContactView }) {
  const { productName, contact } = props;
  return (
    <Page
      title={COPY.manage.title}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="contacts"
    >
      <div class="flow-page">
        <h1>{COPY.manage.title}</h1>
        <IdentityCard productName={productName} contact={contact} />
        <section class="flow-section">
          <h2>{COPY.manage.differenceHeading}</h2>
          <ul class="scope-list">
            {COPY.manage.differences.map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
          <div class="actions actions--pair">
            <Button
              variant="secondary"
              href={`/contacts/${contact.id}/supprimer`}
            >
              {COPY.manage.delete}
            </Button>
            <Button
              variant="secondary"
              href={`/contacts/${contact.id}/bloquer`}
            >
              {COPY.manage.block}
            </Button>
          </div>
        </section>
        <section class="flow-section">
          <h2>{COPY.manage.exchangedHeading}</h2>
          <p>
            {fr("Vos envois sont dans « ")}
            <a href="/envois">Messages envoyés</a>
            {fr(" », les messages reçus dans « ")}
            <a href="/messages">Messages</a>
            {fr(" ».")}
          </p>
        </section>
        <div class="actions">
          <Button variant="link" href="/contacts">
            {COPY.manage.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

function BlockedPage(props: { productName: string; contact: ContactView }) {
  const { productName, contact } = props;
  return (
    <Page
      title={COPY.blocked.title}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="contacts"
    >
      <div class="flow-page">
        <h1>{COPY.blocked.title}</h1>
        <Card>
          <p class="account-name">{contact.email}</p>
          <p class="caption">{fr(COPY.manage.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              {
                term: COPY.blocked.blockedOn,
                detail: <Moment at={contact.statusAt} />,
              },
            ]}
          />
        </Card>
        <section class="flow-section">
          <h2>{COPY.blocked.heading}</h2>
          <p>{fr(COPY.blocked.body)}</p>
          <form method="post" action={`/contacts/${contact.id}/debloquer`}>
            <Button variant="secondary">{COPY.blocked.action}</Button>
          </form>
        </section>
        <div class="actions">
          <Button variant="link" href="/contacts">
            {COPY.manage.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// The page of one contact: active (delete or block) or blocked (unblock). Anything else is the 404.
export async function contactGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, returnPath(id));
  if (user instanceof Response) {
    return user;
  }
  const contact = await getContactForOwner(c.env.DB, id, user.id);
  if (contact === null) {
    return gonePage(c);
  }
  return renderPage(
    contact.status === "blocked" ? (
      <BlockedPage productName={c.env.PRODUCT_NAME} contact={contact} />
    ) : (
      <ActivePage productName={c.env.PRODUCT_NAME} contact={contact} />
    ),
  );
}

// The trust-critical pattern of the phase: the person restated first, every consequence, the
// verification line, then the safe choice before the one red button, same size, no autofocus.
function ConfirmPage(props: {
  productName: string;
  contact: ContactView;
  action: Action;
}) {
  const { productName, contact, action } = props;
  const copy = CONFIRM_COPY[action];
  return (
    <Page title={copy.title} productName={productName} shell="focus">
      <div class="flow-page">
        <h1>{copy.heading}</h1>
        <IdentityCard productName={productName} contact={contact} />
        <section class="consequences">
          <h2>{copy.consequences}</h2>
          <ul class="scope-list">
            {copy.items.map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </section>
        <p class="verify">{fr(copy.verify)}</p>
        <div class="actions actions--pair">
          <Button variant="secondary" href={`/contacts/${contact.id}`}>
            {copy.keep}
          </Button>
          <form method="post" action={`/contacts/${contact.id}/${action}`}>
            <Button variant="danger">{copy.confirm}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

// The confirmation, never a write. A blocked row goes back to its page; any other id is the 404.
async function confirmGet(c: Ctx, action: Action): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, returnPath(id, `/${action}`));
  if (user instanceof Response) {
    return user;
  }
  const contact = await getContactForOwner(c.env.DB, id, user.id);
  if (contact === null) {
    return gonePage(c);
  }
  if (contact.status !== "active") {
    return redirect(`/contacts/${contact.id}`, 303);
  }
  return renderPage(
    <ConfirmPage
      productName={c.env.PRODUCT_NAME}
      contact={contact}
      action={action}
    />,
  );
}

export function contactDeleteGet(c: Ctx): Promise<Response> {
  return confirmGet(c, "supprimer");
}

export function contactBlockGet(c: Ctx): Promise<Response> {
  return confirmGet(c, "bloquer");
}

type Change = "removed" | "blocked" | "unblocked";

const FLASH: Record<Change, string> = {
  removed: "contact-supprime",
  blocked: "contact-bloque",
  unblocked: "contact-debloque",
};

// Same origin first (nothing else is read before it), then the session. The viewer owns the row
// by the statement's own WHERE; whatever it changes or not, the answer is a redirect to the list,
// with a flash only when something changed (a second tab or a double submit shows none).
async function changePost(c: Ctx, change: Change): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logEvent({
      event: "contact_change",
      contactChange: change,
      changeOutcome: "origin_refused",
    });
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const suffix =
    change === "removed"
      ? "/supprimer"
      : change === "blocked"
        ? "/bloquer"
        : "";
  const user = await requireUser(c, returnPath(id, suffix));
  if (user instanceof Response) {
    return user;
  }
  const now = Date.now();
  const { changed } =
    change === "unblocked"
      ? await unblockContact(c.env.DB, user.id, id, now)
      : await endContact(c.env.DB, user.id, id, change, now);
  logEvent({
    event: "contact_change",
    contactChange: change,
    changeOutcome: changed ? "changed" : "unchanged",
  });
  return redirect(
    changed ? `/contacts?msg=${FLASH[change]}` : "/contacts",
    303,
  );
}

export function contactDeletePost(c: Ctx): Promise<Response> {
  return changePost(c, "removed");
}

export function contactBlockPost(c: Ctx): Promise<Response> {
  return changePost(c, "blocked");
}

export function contactUnblockPost(c: Ctx): Promise<Response> {
  return changePost(c, "unblocked");
}
