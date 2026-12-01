// The outbound confirmation page (UI-SPEC P18, plan 04-01 essentials; plan 04-07 completes every
// state). After a read of third-party content, the user's Claude asked to send something and the
// server held it: nothing leaves until a human, signed in on the web, sees to whom and exactly
// what, and decides. The owner of the held request only: another account, an unknown id and a
// malformed id are the same 404 (T-04-08). GET never writes (link scanners and previews fetch it);
// both decisions are same-origin POSTs and the stored payload is the only thing ever sent.
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { dispatchNotification } from "../core/notify.ts";
import {
  cancelPending,
  getPendingForOwner,
  isPendingId,
  openPending,
  type PendingRow,
} from "../core/policy/egress.ts";
import { commitSend, prepareSend } from "../core/send-message.ts";
import {
  Button,
  Card,
  countInvisible,
  UntrustedBlock,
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
import { keyringFromEnv } from "../vault/vault.ts";
import { redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

// One static title for every variant: neither the recipient nor any text reaches <title>.
const PAGE_TITLE = "Confirmer un envoi";
const SIGNED_IN: NavState = { signedIn: true };

const COPY = {
  heading: "Confirmer cet envoi ?",
  lead: (product: string) =>
    `Votre Claude a lu un message reçu, puis a demandé cet envoi. Après chaque lecture, ${product} attend votre accord : rien ne part tant que vous n'avez pas confirmé.`,
  destinedTo: "Cet envoi est destiné à",
  verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
  textHeading: "Texte qui serait envoyé",
  textLine:
    "Voici le texte exact, tel qu'il partirait. Votre Claude l'a rédigé après une lecture : il peut reprendre des éléments d'un message reçu. Les liens ne sont pas cliquables et les images ne sont pas chargées.",
  // Stop-gap label of the phase-3 block: plan 04-07 replaces it by the self-written one.
  author: "votre Claude",
  partLabels: {
    title: "Titre",
    objective: "Objectif",
    context: "Contexte",
    decisions: "Décisions",
    constraints: "Contraintes",
    openQuestions: "Questions ouvertes",
  },
  invisible: (count: number) =>
    `Ce texte contient ${fmtInt(count)} ${plural(count, "caractère invisible", "caractères invisibles")}. Certains peuvent changer le sens de lecture du texte. Ils sont signalés par des repères dans le texte ci-dessous. Le texte envoyé sera identique à l'original, sans ces repères.`,
  consequencesHeading: "Ce qui se passe ensuite",
  ifConfirm: (email: string) =>
    `Si vous confirmez : le message part vers ${email}, exactement comme il est affiché. Il ne peut plus être modifié, et votre contact doit l'accepter avant de pouvoir le lire.`,
  ifCancel: "Si vous annulez : rien n'est envoyé et cette demande est fermée.",
  ifNothing: (when: string) =>
    `Si vous ne faites rien : la demande expire le ${when} et rien n'est envoyé.`,
  decision: (size: string, email: string) =>
    `Vous confirmez l'envoi de ce texte (${size}) à ${email}.`,
  cancel: "Annuler l'envoi",
  confirm: "Confirmer l'envoi",
  notFound: {
    heading: "Cet envoi est introuvable",
    body: (email: string) =>
      `Il n'existe pas, ou il n'est pas lié au compte ${email}. Si vous avez plusieurs comptes, connectez-vous avec celui de votre Claude.`,
    bodySignedOut:
      "Il n'existe pas, ou il n'est pas lié à ce compte. Si vous avez plusieurs comptes, connectez-vous avec celui de votre Claude.",
    switchAccount: "Changer de compte",
    signIn: "Se connecter",
  },
  decided: {
    confirmed: {
      heading: "Cet envoi a déjà été confirmé",
      body: (when: string) =>
        `Il est parti le ${when}. Il n'y a plus rien à faire.`,
    },
    refused: {
      heading: "Cet envoi a été annulé",
      body: "Rien n'est parti. Si vous en avez encore besoin, demandez à votre Claude de le préparer à nouveau.",
    },
    expired: {
      heading: "Cette demande a expiré",
      body: (when: string) =>
        `Elle n'était valable que jusqu'au ${when}. Rien n'est parti. Demandez à votre Claude de préparer l'envoi à nouveau.`,
    },
    back: "Retour aux messages",
  },
  cannotLeave: {
    heading: "Cet envoi ne peut plus partir",
    body: "Ce destinataire n'est plus l'un de vos contacts. Rien n'est parti.",
    action: "Voir mes contacts",
  },
  unreadable: {
    heading: "Ce texte ne peut pas être affiché",
    body: "Il ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché et rien n'est envoyé. Demandez à votre Claude de préparer l'envoi à nouveau.",
    action: "Retour aux messages",
  },
} as const;

function when(ms: number): string {
  return `${fmtDay(ms)} à ${fmtTime(ms)}`;
}

// The same page for an unknown id, a malformed id and another account's id: no oracle.
function notFound(c: Ctx, email: string | null): Promise<Response> {
  const heading = COPY.notFound.heading;
  if (email === null) {
    return renderStatus(404, c.env.PRODUCT_NAME, {
      shell: "app",
      nav: { signedIn: false },
      copy: {
        heading,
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
      heading,
      body: COPY.notFound.body(email),
      action: COPY.notFound.switchAccount,
      actionPost: { path: "/deconnexion" },
    },
  });
}

// A decided or expired request: a normal page carrying no text of the request.
function decidedPage(
  c: Ctx,
  pending: PendingRow,
  now: number,
): Promise<Response> {
  const state =
    pending.status === "pending" || pending.status === "expired"
      ? "expired"
      : pending.status;
  const copy =
    state === "confirmed"
      ? {
          heading: COPY.decided.confirmed.heading,
          body: COPY.decided.confirmed.body(when(pending.decidedAt ?? now)),
        }
      : state === "refused"
        ? COPY.decided.refused
        : {
            heading: COPY.decided.expired.heading,
            body: COPY.decided.expired.body(when(pending.expiresAt)),
          };
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    httpStatus: 200,
    copy: { ...copy, action: COPY.decided.back, actionHref: "/messages" },
  });
}

function unreadable(c: Ctx): Promise<Response> {
  return renderStatus(500, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    copy: { ...COPY.unreadable, actionHref: "/messages" },
  });
}

function cannotLeave(c: Ctx): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    httpStatus: 409,
    copy: { ...COPY.cannotLeave, actionHref: "/contacts" },
  });
}

function PendingPage(props: {
  productName: string;
  pending: PendingRow;
  parts: readonly { label: string; text: string }[];
  action: string;
}) {
  const { productName, pending, parts, action } = props;
  const invisible = parts.reduce(
    (total, part) => total + countInvisible(part.text),
    0,
  );
  const size = `${fmtInt(pending.sizeChars)} ${plural(pending.sizeChars, "caractère", "caractères")}`;
  return (
    <Page title={PAGE_TITLE} productName={productName} shell="focus">
      <div class="flow-page">
        <h1>{COPY.heading}</h1>
        <p>{fr(COPY.lead(productName))}</p>
        <Card>
          <p class="caption">{COPY.destinedTo}</p>
          <p class="account-name">{pending.recipientEmail}</p>
          <p class="caption">{fr(COPY.verifiedBy(productName))}</p>
        </Card>
        <section class="flow-section">
          <h2>{COPY.textHeading}</h2>
          <p>{fr(COPY.textLine)}</p>
          {invisible === 0 ? null : <p>{fr(COPY.invisible(invisible))}</p>}
          <UntrustedBlock who={COPY.author} parts={parts} />
        </section>
        <section class="consequences">
          <h2>{COPY.consequencesHeading}</h2>
          <ul class="scope-list">
            <li>{fr(COPY.ifConfirm(pending.recipientEmail))}</li>
            <li>{fr(COPY.ifCancel)}</li>
            <li>{fr(COPY.ifNothing(when(pending.expiresAt)))}</li>
          </ul>
        </section>
        <p class="verify">{fr(COPY.decision(size, pending.recipientEmail))}</p>
        <div class="actions actions--pair">
          <form method="post" action={`${action}/annuler`}>
            <Button variant="secondary">{COPY.cancel}</Button>
          </form>
          <form method="post" action={`${action}/envoyer`}>
            <Button variant="primary">{COPY.confirm}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

export async function confirmerGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const path = `/confirmer/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    // A malformed id is a 404 for anyone; a valid one sends a visitor to the sign-in page.
    return isPendingId(id) ? user : notFound(c, null);
  }
  const pending = isPendingId(id)
    ? await getPendingForOwner(c.env.DB, id, user.id)
    : null;
  if (!pending) {
    return notFound(c, user.email);
  }
  const now = Date.now();
  if (pending.status !== "pending" || pending.expiresAt <= now) {
    return decidedPage(c, pending, now);
  }
  // Nothing is shown unless the stored payload opens and proves its hash.
  const ring = await keyringFromEnv(c.env).catch(() => null);
  const opened = ring === null ? null : await openPending(ring, pending);
  if (
    opened === null ||
    !opened.ok ||
    opened.sha256 !== pending.contentSha256
  ) {
    return unreadable(c);
  }
  const { brief } = opened;
  return renderPage(
    <PendingPage
      productName={c.env.PRODUCT_NAME}
      pending={pending}
      action={path}
      parts={[
        { label: COPY.partLabels.title, text: brief.title },
        { label: COPY.partLabels.objective, text: brief.objective },
        { label: COPY.partLabels.context, text: brief.context },
        { label: COPY.partLabels.decisions, text: brief.decisions },
        { label: COPY.partLabels.constraints, text: brief.constraints },
        { label: COPY.partLabels.openQuestions, text: brief.openQuestions },
      ]}
    />,
  );
}

// The same gate for both decisions: same origin first (nothing else is read before it), then the
// session, then the owner.
async function ownedPending(
  c: Ctx,
): Promise<{ response: Response } | { pending: PendingRow; userId: string }> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return { response: await renderStatus(403, c.env.PRODUCT_NAME) };
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/confirmer/${id}`);
  if (user instanceof Response) {
    return { response: isPendingId(id) ? user : await notFound(c, null) };
  }
  const pending = isPendingId(id)
    ? await getPendingForOwner(c.env.DB, id, user.id)
    : null;
  if (!pending) {
    return { response: await notFound(c, user.email) };
  }
  return { pending, userId: user.id };
}

export async function confirmerCancelPost(c: Ctx): Promise<Response> {
  const owned = await ownedPending(c);
  if ("response" in owned) {
    return owned.response;
  }
  await cancelPending(c.env.DB, owned.pending.id, owned.userId, Date.now());
  return redirect(`/confirmer/${owned.pending.id}`, 303);
}

export async function confirmerSendPost(c: Ctx): Promise<Response> {
  const owned = await ownedPending(c);
  if ("response" in owned) {
    return owned.response;
  }
  const { pending, userId } = owned;
  const target = `/confirmer/${pending.id}`;
  const now = Date.now();
  // Decided or expired in the meantime: the page shows it, nothing is sent.
  if (pending.status !== "pending" || pending.expiresAt <= now) {
    return redirect(target, 303);
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  const opened = ring === null ? null : await openPending(ring, pending);
  if (
    ring === null ||
    opened === null ||
    !opened.ok ||
    opened.sha256 !== pending.contentSha256
  ) {
    return unreadable(c);
  }
  const deps = { db: c.env.DB, ring, senderId: userId };
  const prepared = await prepareSend(deps, {
    to: pending.recipientContactId,
    brief: opened.brief,
    idempotencyKey: pending.idemKey ?? undefined,
  });
  if (!prepared.ok) {
    // The recipient is no longer one of the user's contacts, or the send can no longer be made:
    // the request is closed and nothing leaves.
    await cancelPending(c.env.DB, pending.id, userId, now);
    return cannotLeave(c);
  }
  // The text that is sent is the text that was hashed and shown.
  if (prepared.prepared.digest.sha256 !== pending.contentSha256) {
    return unreadable(c);
  }
  const result = await commitSend(deps, prepared.prepared, {
    heldSend: { pendingId: pending.id },
  });
  if (result.ok) {
    const { notification } = result;
    if (result.status === "sent" && notification?.state === "pending") {
      c.executionCtx.waitUntil(dispatchNotification(c.env, notification.id));
    }
    return redirect(target, 303);
  }
  if (result.reason === "held_send_closed") {
    return redirect(target, 303);
  }
  await cancelPending(c.env.DB, pending.id, userId, now);
  return cannotLeave(c);
}
