// The inviter's side of a request (UI-SPEC P13a, trust-critical pattern; plan 03-07). Once the
// invitee has accepted, only the inviter can turn the request into a contact, here, with a
// same-origin POST. GET never writes (mail scanners and link previews fetch links). Every query
// carries the signed-in user as inviter, and an unknown, foreign or already handled request is
// one 404 page: the page is no oracle on invitation ids. The name the invitee chose sits in a
// labelled, boxed, body-weight element so it can never out-rank the verified address (D13, D17).
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  confirmRequest,
  getRequestForInviter,
  type RequestRow,
  rejectRequest,
} from "../core/contacts.ts";
import {
  confirmInvitationRequest,
  getInvitationRequestView,
  type InvitationRequestView,
  invitationForRequest,
  rejectInvitationRequest,
} from "../core/invite/sender.ts";
import { dispatchNotification } from "../core/notify.ts";
import { logEvent } from "../log.ts";
import {
  Button,
  Card,
  DefinitionList,
  UntrustedInline,
} from "../ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import { Moment, redirect, requireUser } from "./contacts.tsx";
import { sizeText } from "./invite.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const COPY = {
  title: "Confirmer un contact",
  heading: "Confirmer ce contact ?",
  accepted: "Cette personne a accepté votre invitation",
  verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
  nameLabel: "Nom choisi par cette personne, non vérifié",
  acceptedOn: "A accepté le",
  consequences: "Ce qui se passe si vous confirmez",
  consequenceItems: [
    "Cette personne apparaît dans vos contacts, et vous dans les siens.",
    "Vous pourrez vous envoyer des briefs l'un à l'autre.",
    "Vous déciderez d'accepter ou de refuser chaque message reçu de cette personne avant de pouvoir le lire.",
  ],
  refuseNote:
    "Si vous refusez, la demande est fermée et cette personne ne devient pas votre contact.",
  verify:
    "Vérifiez que cette adresse est bien celle de la personne que vous avez invitée.",
  confirm: "Confirmer ce contact",
  refuse: "Refuser cette demande",
  gone: {
    heading: "Cette demande n'existe plus",
    body: "Elle a déjà été traitée, ou elle n'est pas liée à votre compte.",
    action: "Voir mes contacts",
  },
} as const;

// The invitation variant (plan 06-10, UI-SPEC P44, D56): the request was born from an invitation that
// holds a brief. The sender checks the verified address, then releases the brief or refuses.
const INVITATION_COPY = {
  sentOn: "Invitation envoyée le",
  kept: "Brief retenu",
  confirmBefore: "À confirmer avant le",
  timezone: "Heures de Paris.",
  confirmItems: [
    "Cette personne apparaît dans vos contacts, et vous dans les siens.",
    "Le brief retenu lui est remis : elle peut le lire sur le web ou dans son Claude. Cela ne peut pas être annulé.",
    "Vous déciderez d'accepter ou de refuser chaque message reçu de cette personne avant de pouvoir le lire.",
  ],
  refuses: "Ce qui se passe si vous refusez",
  refuseItem:
    "L'invitation prend fin, le texte du brief est effacé et cette personne ne devient pas votre contact. Elle n'est pas prévenue de votre refus.",
  verify:
    "Vérifiez que cette adresse est bien celle de la personne que vous vouliez inviter : c'est elle qui lira le brief. En cas d'erreur d'adresse, refusez la demande, puis envoyez le brief à la bonne adresse.",
  account: (email: string) => `Vous êtes connecté(e) avec ${email}.`,
} as const;

function InvitationRequestPage(props: {
  productName: string;
  requestId: string;
  view: InvitationRequestView;
  viewerEmail: string;
}) {
  const { productName, view } = props;
  const action = `/contacts/demandes/${props.requestId}`;
  const hasName = view.inviteeName.trim() !== "";
  return (
    <Page title={COPY.title} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.heading}</h1>
        <Card>
          <p class="caption">{COPY.accepted}</p>
          <p class="account-name">{view.inviteeEmail}</p>
          <p class="caption">{fr(COPY.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              ...(hasName
                ? [
                    {
                      term: COPY.nameLabel,
                      detail: <UntrustedInline text={view.inviteeName} />,
                    },
                  ]
                : []),
              {
                term: COPY.acceptedOn,
                detail: <Moment at={view.claimedAt} withTime />,
              },
              {
                term: INVITATION_COPY.sentOn,
                detail: <Moment at={view.sentAt} withTime />,
              },
              {
                term: INVITATION_COPY.kept,
                detail: sizeText(view.sizeChars),
              },
              {
                term: INVITATION_COPY.confirmBefore,
                detail: <Moment at={view.expiresAt} withTime />,
              },
            ]}
          />
          <p class="caption">{INVITATION_COPY.timezone}</p>
        </Card>
        <section class="consequences">
          <h2>{COPY.consequences}</h2>
          <ul class="scope-list">
            {INVITATION_COPY.confirmItems.map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </section>
        <section class="consequences">
          <h2>{INVITATION_COPY.refuses}</h2>
          <ul class="scope-list">
            <li>{fr(INVITATION_COPY.refuseItem)}</li>
          </ul>
        </section>
        <p class="verify">{fr(INVITATION_COPY.verify)}</p>
        <div class="actions actions--pair">
          <form method="post" action={`${action}/refuser`}>
            <Button variant="secondary">{COPY.refuse}</Button>
          </form>
          <form method="post" action={`${action}/confirmer`}>
            <Button variant="primary">{COPY.confirm}</Button>
          </form>
        </div>
        <p class="caption">{fr(INVITATION_COPY.account(props.viewerEmail))}</p>
      </div>
    </Page>
  );
}

function RequestPage(props: { productName: string; request: RequestRow }) {
  const { productName, request } = props;
  const action = `/contacts/demandes/${request.id}`;
  const hasName = request.inviteeName.trim() !== "";
  return (
    <Page title={COPY.title} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.heading}</h1>
        <Card>
          <p class="caption">{COPY.accepted}</p>
          <p class="account-name">{request.inviteeEmail}</p>
          <p class="caption">{fr(COPY.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              ...(hasName
                ? [
                    {
                      term: COPY.nameLabel,
                      detail: <UntrustedInline text={request.inviteeName} />,
                    },
                  ]
                : []),
              {
                term: COPY.acceptedOn,
                detail: <Moment at={request.claimedAt} withTime />,
              },
            ]}
          />
        </Card>
        <section class="consequences">
          <h2>{COPY.consequences}</h2>
          <ul class="scope-list">
            {COPY.consequenceItems.map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </section>
        <p class="verify">{fr(COPY.verify)}</p>
        <div class="actions actions--pair">
          <form method="post" action={`${action}/confirmer`}>
            <Button variant="primary">{COPY.confirm}</Button>
          </form>
          <form method="post" action={`${action}/refuser`}>
            <Button variant="secondary">{COPY.refuse}</Button>
          </form>
        </div>
        <p class="caption">{fr(COPY.refuseNote)}</p>
      </div>
    </Page>
  );
}

// Unknown, malformed, foreign, not yet accepted, confirmed or refused: the same page.
function gonePage(c: Ctx): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: { signedIn: true },
    copy: COPY.gone,
    actionHref: "/contacts",
  });
}

export async function contactRequestGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/contacts/demandes/${id}`);
  if (user instanceof Response) {
    return user;
  }
  const now = Date.now();
  // A request born from an invitation that holds a brief has its own page, and never falls back to
  // the phase-3 one: a silenced, handled, foreign or unknown request is the phase-3 404, and one
  // whose time ran out goes to the expired share page (read-time expiry, D77).
  if (await invitationForRequest(c.env.DB, id)) {
    const view = await getInvitationRequestView(c.env.DB, id, user.id, now);
    if (view === null) {
      return gonePage(c);
    }
    if (view.expired) {
      return redirect(`/partager/${view.invitationId}`, 303);
    }
    return renderPage(
      <InvitationRequestPage
        productName={c.env.PRODUCT_NAME}
        requestId={id}
        view={view}
        viewerEmail={user.email}
      />,
    );
  }
  const request = await getRequestForInviter(c.env.DB, id, user.id, now);
  if (!request) {
    return gonePage(c);
  }
  return renderPage(
    <RequestPage productName={c.env.PRODUCT_NAME} request={request} />,
  );
}

async function decide(
  c: Ctx,
  decision: "confirm" | "reject",
): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/contacts/demandes/${id}`);
  if (user instanceof Response) {
    return user;
  }
  const now = Date.now();
  const fromInvitation = (await invitationForRequest(c.env.DB, id)) !== null;
  if (fromInvitation) {
    // The time ran out while the stored state still reads claimed: nothing is decided, the share
    // page says what became of the invitation (D77).
    const view = await getInvitationRequestView(c.env.DB, id, user.id, now);
    if (view?.expired) {
      return redirect(`/partager/${view.invitationId}`, 303);
    }
  }
  let changed: boolean;
  if (decision === "confirm") {
    // A request born from an invitation that holds a brief releases the brief in the same batch
    // (plan 06-03); a plain phase-3 request keeps its own confirmation unchanged.
    const confirmed = fromInvitation
      ? await confirmInvitationRequest(c.env.DB, id, user.id, now)
      : await confirmRequest(c.env.DB, id, user.id, now);
    changed = confirmed.changed;
    if (confirmed.notificationId !== null) {
      // The redirect never waits for the e-mail: the page is the source of truth.
      c.executionCtx.waitUntil(
        dispatchNotification(c.env, confirmed.notificationId),
      );
    }
  } else {
    changed = (
      fromInvitation
        ? await rejectInvitationRequest(c.env.DB, id, user.id, now)
        : await rejectRequest(c.env.DB, id, user.id, now)
    ).changed;
  }
  if (fromInvitation) {
    logEvent({
      event: "invitation_step",
      inviteStep: decision === "confirm" ? "confirm" : "sender_decline",
      stepOutcome: changed ? "changed" : "unchanged",
    });
  }
  if (!changed) {
    // A second tab, a request already handled, someone else's id: nothing changed, no flash.
    return redirect("/contacts", 303);
  }
  logEvent({
    event: "contact_step",
    contactStep:
      decision === "confirm" ? "request_confirmed" : "request_rejected",
  });
  if (fromInvitation) {
    return redirect(
      decision === "confirm"
        ? "/contacts?msg=invitation-confirmee"
        : "/contacts?msg=invitation-non-confirmee",
      303,
    );
  }
  return redirect(
    decision === "confirm"
      ? "/contacts?msg=contact-confirme"
      : "/contacts?msg=demande-refusee",
    303,
  );
}

export function contactRequestConfirmPost(c: Ctx): Promise<Response> {
  return decide(c, "confirm");
}

export function contactRequestRefusePost(c: Ctx): Promise<Response> {
  return decide(c, "reject");
}
