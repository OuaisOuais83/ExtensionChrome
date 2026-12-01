// The invitee's side of an invitation link (UI-SPEC P12b, trust-critical pattern; plan 03-06).
// GET never writes: mail scanners and link previews fetch links. Accepting or refusing is a
// same-origin POST that ends on /contacts. Acceptance creates no contact: the inviter still has
// to confirm (owner decision O1, 03-07). The inviter's verified e-mail is the heaviest text of
// the page; the name they chose sits in a labelled, boxed, body-weight element (D13, D17).
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  acceptInvitation,
  declineInvitation,
  getInvitationForViewer,
  hashToken,
  type InvitationView,
  TOKEN_PATTERN,
} from "../core/contacts.ts";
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

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const COPY = {
  title: "Invitation",
  heading: "Invitation à devenir contact",
  sentBy: "Invitation envoyée par",
  verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
  nameLabel: "Nom choisi par l'expéditeur, non vérifié",
  createdOn: "Invitation créée le",
  validUntil: "Valable jusqu'au",
  consequences: "Ce qui se passe si vous acceptez",
  consequenceItems: [
    "Cette personne devra confirmer de son côté : tant qu'elle ne l'a pas fait, aucun contact n'est créé.",
    "Une fois le contact confirmé, chacun de vous peut envoyer des briefs à l'autre.",
    "Vous déciderez d'accepter ou de refuser chaque message reçu de cette personne avant de pouvoir le lire.",
  ],
  refuseNote:
    "Si vous refusez, l'invitation est fermée et le lien ne fonctionne plus.",
  verify: "Vérifiez que vous connaissez cette personne avant d'accepter.",
  accept: "Accepter l'invitation",
  refuse: "Refuser l'invitation",
  account: (email: string) => `Vous êtes connecté(e) avec ${email}.`,
  switchAccount: "Ce n'est pas vous ? Changer de compte",
  gone: {
    heading: "Cette invitation n'est plus valable",
    body: "Elle a peut-être expiré, déjà été utilisée ou été refusée. Demandez un nouveau lien à la personne qui vous l'a envoyé.",
    action: "Aller aux messages",
  },
  own: {
    heading: "C'est votre propre invitation",
    body: "Ce lien est destiné à une autre personne. Envoyez-le-lui ; vous ne pouvez pas l'accepter vous-même.",
    action: "Revenir aux contacts",
  },
  known: {
    heading: "Vous êtes déjà en contact",
    body: "Cette personne figure déjà dans vos contacts.",
    action: "Voir mes contacts",
  },
  blocked: {
    heading: "Vous avez bloqué cette personne",
    body: (email: string) =>
      `${email} fait partie de vos contacts bloqués, donc vous ne pouvez pas accepter son invitation. Pour l'accepter, débloquez d'abord cette personne depuis « Contacts », puis rouvrez ce lien.`,
    action: "Voir mes contacts",
  },
  accepted: {
    heading: "Vous avez déjà accepté cette invitation",
    body: "Elle attend maintenant la confirmation de la personne qui vous a invité(e).",
    action: "Voir mes contacts",
  },
} as const;

function LandingPage(props: {
  productName: string;
  token: string;
  invitation: InvitationView;
  viewerEmail: string;
}) {
  const { productName, token, invitation } = props;
  const action = `/invitations/${token}`;
  const hasName = invitation.inviterName.trim() !== "";
  return (
    <Page title={COPY.title} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.heading}</h1>
        <Card>
          <p class="caption">{COPY.sentBy}</p>
          <p class="account-name">{invitation.inviterEmail}</p>
          <p class="caption">{fr(COPY.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              ...(hasName
                ? [
                    {
                      term: COPY.nameLabel,
                      detail: <UntrustedInline text={invitation.inviterName} />,
                    },
                  ]
                : []),
              {
                term: COPY.createdOn,
                detail: <Moment at={invitation.createdAt} />,
              },
              {
                term: COPY.validUntil,
                detail: <Moment at={invitation.expiresAt} />,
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
          <form method="post" action={`${action}/accepter`}>
            <Button variant="primary">{COPY.accept}</Button>
          </form>
          <form method="post" action={`${action}/refuser`}>
            <Button variant="secondary">{COPY.refuse}</Button>
          </form>
        </div>
        <p class="caption">{fr(COPY.refuseNote)}</p>
        <div class="account-line">
          <p class="caption">{fr(COPY.account(props.viewerEmail))}</p>
          <form method="post" action="/deconnexion">
            <input type="hidden" name="next" value={action} />
            <Button variant="link">{fr(COPY.switchAccount)}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

// The pages of the copy table: same layout as the status pages, focus shell, no request data.
function gonePage(c: Ctx): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "focus",
    copy: COPY.gone,
    actionHref: "/messages",
  });
}

function notePage(
  c: Ctx,
  copy: { heading: string; body: string; action: string },
  href: string,
): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "focus",
    copy,
    actionHref: href,
    httpStatus: 200,
  });
}

// The viewer blocked the inviter (UI-SPEC P12b): a normal page, the e-mail as data, no button that
// accepts. Shown on the GET and on both POSTs, which write nothing: the link stays open, so its
// creator keeps seeing an unanswered link.
function blockedPage(c: Ctx, inviterEmail: string): Promise<Response> {
  return notePage(
    c,
    { ...COPY.blocked, body: COPY.blocked.body(inviterEmail) },
    "/contacts",
  );
}

export async function invitationGet(c: Ctx): Promise<Response> {
  const token = c.req.param("token") ?? "";
  const user = await requireUser(c, `/invitations/${token}`);
  if (user instanceof Response) {
    return user;
  }
  const view = await getInvitationForViewer(
    c.env.DB,
    token,
    user.id,
    Date.now(),
  );
  switch (view.kind) {
    case "invalid":
      return gonePage(c);
    case "own":
      return notePage(c, COPY.own, "/contacts");
    case "already_contacts":
      return notePage(c, COPY.known, "/contacts");
    case "already_accepted":
      return notePage(c, COPY.accepted, "/contacts");
    case "blocked_by_viewer":
      return blockedPage(c, view.inviterEmail);
    case "open":
      return renderPage(
        <LandingPage
          productName={c.env.PRODUCT_NAME}
          token={token}
          invitation={view.invitation}
          viewerEmail={user.email}
        />,
      );
  }
}

async function decide(
  c: Ctx,
  decision: "accept" | "decline",
): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const token = c.req.param("token") ?? "";
  const user = await requireUser(c, `/invitations/${token}`);
  if (user instanceof Response) {
    return user;
  }
  if (!TOKEN_PATTERN.test(token)) {
    return gonePage(c);
  }
  const hash = await hashToken(token);
  const now = Date.now();
  // A person the viewer blocked cannot be accepted or refused: the page says so and nothing is
  // written (the writers guard the same rule, for a block that lands between this read and them).
  const view = await getInvitationForViewer(c.env.DB, token, user.id, now);
  if (view.kind === "blocked_by_viewer") {
    return blockedPage(c, view.inviterEmail);
  }
  let changed: boolean;
  if (decision === "accept") {
    const accepted = await acceptInvitation(c.env.DB, hash, user.id, now);
    changed = accepted.changed;
    if (accepted.notificationId !== null) {
      // The redirect never waits for the e-mail: the page is the source of truth.
      c.executionCtx.waitUntil(
        dispatchNotification(c.env, accepted.notificationId),
      );
    }
  } else {
    changed = (await declineInvitation(c.env.DB, hash, user.id, now)).changed;
  }
  if (!changed) {
    // A second tab, an expired or dead link, the inviter's own link: nothing changed, no flash.
    return redirect("/contacts", 303);
  }
  logEvent({
    event: "contact_step",
    contactStep:
      decision === "accept" ? "invitation_accepted" : "invitation_declined",
  });
  return redirect(
    decision === "accept"
      ? "/contacts?msg=invitation-acceptee"
      : "/contacts?msg=invitation-refusee",
    303,
  );
}

export function invitationAcceptPost(c: Ctx): Promise<Response> {
  return decide(c, "accept");
}

export function invitationRefusePost(c: Ctx): Promise<Response> {
  return decide(c, "decline");
}
