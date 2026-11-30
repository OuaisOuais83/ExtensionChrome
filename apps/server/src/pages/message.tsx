// The message page of the recipient (UI-SPEC P15). Recipient only: the sender, a stranger and an
// unknown id are the same 404 page, so the page is no oracle (D12). Before the decision it shows
// metadata only and no text (O2, D13). GET never writes: link scanners and previews fetch it.
// The decision is a same-origin POST, then a redirect back to the page. After the acceptance the
// page shows the canonical Markdown, but only once its SHA-256, recomputed here, equals the one
// of the sender's receipt.
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  decideMessage,
  getRecipientView,
  type MessageMeta,
  readAccepted,
} from "../core/messages.ts";
import { logEvent } from "../log.ts";
import {
  Alert,
  Button,
  Card,
  CommandBlock,
  DefinitionList,
  UntrustedInline,
} from "../ui/components.tsx";
import {
  fmtInt,
  fr,
  type NavState,
  Page,
  plural,
  renderPage,
  renderStatus,
} from "../ui/page.tsx";
import { keyringFromEnv } from "../vault/vault.ts";
import { Moment, redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const MESSAGE_ID = /^msg_[A-Za-z0-9_-]{22}$/;

// One title for every variant: nothing written by the sender ever reaches <title> (D13).
const PAGE_TITLE = "Message reçu";
const SIGNED_IN: NavState = { signedIn: true };

const COPY = {
  decisionHeading: "Vous avez reçu un message",
  sentBy: "Message envoyé par",
  verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
  nameLabel: "Nom choisi par l'expéditeur, non vérifié",
  contactSince: "Dans vos contacts depuis le",
  receivedOn: "Reçu le",
  size: "Taille",
  readableUntil: "Lisible jusqu'au",
  noPreview: "Le texte du message ne s'affiche pas avant votre décision.",
  consequences: "Ce qui se passe ensuite",
  consequenceItems: [
    "Si vous acceptez : le message s'affiche en entier sur cette page. Vous pouvez le lire, le copier et le télécharger.",
    "Si vous refusez : le message reste fermé et ne pourra plus être accepté.",
  ],
  verify: "Acceptez seulement si vous attendiez un message de cette adresse.",
  accept: "Accepter ce message",
  refuse: "Refuser ce message",
  readingHeading: "Message reçu",
  from: "De",
  acceptedOn: "Accepté le",
  copyLabel: "Texte complet, au format Markdown",
  hashLabel: "Empreinte SHA-256",
  back: "Retour aux messages",
  refusedHeading: "Message refusé",
  refusedBody:
    "Vous avez refusé ce message. Il reste fermé : il ne peut plus être accepté.",
  refusedOn: "Refusé le",
  flash: {
    accepte: {
      kind: "success",
      text: "Message accepté. Il s'affiche ci-dessous.",
    },
    "deja-traite": {
      kind: "info",
      text: "Ce message avait déjà été traité depuis un autre onglet ou un autre appareil.",
    },
  },
  notFound: {
    heading: "Ce message est introuvable",
    body: (email: string) =>
      `Il n'existe pas, ou il n'est pas destiné au compte ${email}. Si vous avez plusieurs comptes, connectez-vous avec l'adresse qui a reçu l'e-mail.`,
    bodySignedOut:
      "Il n'existe pas, ou il n'est pas destiné à ce compte. Si vous avez plusieurs comptes, connectez-vous avec l'adresse qui a reçu l'e-mail.",
    switchAccount: "Changer de compte",
    signIn: "Se connecter",
  },
  unavailable: {
    heading: "Ce message n'est plus disponible",
    body: "Sa durée de validité est dépassée, ou son expéditeur l'a retiré. Demandez-lui de vous le renvoyer si besoin.",
    action: "Retour aux messages",
  },
  corrupted: {
    heading: "Ce message ne peut pas être affiché",
    body: "Son contenu ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché. Demandez à l'expéditeur de vous le renvoyer.",
    action: "Retour aux messages",
  },
} as const;

type FlashKey = keyof typeof COPY.flash;

function flashOf(c: Ctx): FlashKey | undefined {
  const value = c.req.query("msg");
  return value !== undefined && Object.hasOwn(COPY.flash, value)
    ? (value as FlashKey)
    : undefined;
}

function characters(count: number): string {
  return `${fmtInt(count)} ${plural(count, "caractère", "caractères")}`;
}

function Flash(props: { flash: FlashKey | undefined; only?: FlashKey }) {
  if (props.flash === undefined) {
    return null;
  }
  if (props.only !== undefined && props.flash !== props.only) {
    return null;
  }
  const copy = COPY.flash[props.flash];
  return <Alert kind={copy.kind}>{fr(copy.text)}</Alert>;
}

function DecisionPage(props: {
  productName: string;
  meta: MessageMeta;
  action: string;
}) {
  const { productName, meta, action } = props;
  return (
    <Page title={PAGE_TITLE} productName={productName} shell="focus">
      <div class="form-page">
        <h1>{COPY.decisionHeading}</h1>
        <Card>
          <p class="caption">{COPY.sentBy}</p>
          <p class="account-name">{meta.senderEmail}</p>
          <p class="caption">{fr(COPY.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              ...(meta.senderName.trim() === ""
                ? []
                : [
                    {
                      term: COPY.nameLabel,
                      detail: <UntrustedInline text={meta.senderName} />,
                    },
                  ]),
              ...(meta.contactSince === null
                ? []
                : [
                    {
                      term: COPY.contactSince,
                      detail: <Moment at={meta.contactSince} />,
                    },
                  ]),
              {
                term: COPY.receivedOn,
                detail: <Moment at={meta.createdAt} withTime />,
              },
              { term: COPY.size, detail: characters(meta.sizeChars) },
              {
                term: COPY.readableUntil,
                detail: <Moment at={meta.expiresAt} />,
              },
            ]}
          />
        </Card>
        <p>{fr(COPY.noPreview)}</p>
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
      </div>
    </Page>
  );
}

function ReadingPage(props: {
  productName: string;
  meta: MessageMeta;
  canonical: string;
  flash: FlashKey | undefined;
}) {
  const { productName, meta, canonical } = props;
  return (
    <Page
      title={PAGE_TITLE}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="form-page">
        <h1>{COPY.readingHeading}</h1>
        <Flash flash={props.flash} />
        <DefinitionList
          items={[
            { term: COPY.from, detail: meta.senderEmail },
            {
              term: COPY.receivedOn,
              detail: <Moment at={meta.createdAt} withTime />,
            },
          ]}
        />
        <div class="field">
          <label for="copie">{COPY.copyLabel}</label>
          <textarea
            id="copie"
            readonly
            rows={12}
            spellcheck={false}
            dir="auto"
            class="input"
          >
            {canonical}
          </textarea>
        </div>
        <CommandBlock label={COPY.hashLabel} text={meta.contentSha256} />
      </div>
    </Page>
  );
}

function RefusedPage(props: {
  productName: string;
  meta: MessageMeta;
  flash: FlashKey | undefined;
}) {
  const { productName, meta } = props;
  return (
    <Page
      title={PAGE_TITLE}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="form-page">
        <h1>{COPY.refusedHeading}</h1>
        <Flash flash={props.flash} only="deja-traite" />
        <p>{fr(COPY.refusedBody)}</p>
        <DefinitionList
          items={[
            { term: COPY.from, detail: meta.senderEmail },
            {
              term: COPY.receivedOn,
              detail: <Moment at={meta.createdAt} withTime />,
            },
            ...(meta.refusedAt === null
              ? []
              : [
                  {
                    term: COPY.refusedOn,
                    detail: <Moment at={meta.refusedAt} withTime />,
                  },
                ]),
          ]}
        />
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

// The same page for an unknown id, a stranger and the sender: one answer, no oracle. It names the
// signed-in address so that someone who opened an e-mail link with the wrong account sees why.
function notFound(c: Ctx, id: string, email: string | null): Promise<Response> {
  const next = MESSAGE_ID.test(id) ? `/messages/${id}` : undefined;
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
    activeNav: "messages",
    copy: {
      heading,
      body: COPY.notFound.body(email),
      action: COPY.notFound.switchAccount,
      actionPost: { path: "/deconnexion", next },
    },
  });
}

function unavailable(c: Ctx): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    activeNav: "messages",
    copy: { ...COPY.unavailable, actionHref: "/messages" },
  });
}

function corrupted(c: Ctx): Promise<Response> {
  return renderStatus(500, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    activeNav: "messages",
    copy: { ...COPY.corrupted, actionHref: "/messages" },
  });
}

export async function messageGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const path = `/messages/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    // A malformed id is a 404 for anyone; a valid one sends a visitor to the sign-in page.
    return MESSAGE_ID.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, id, user.email);
  }
  const view = await getRecipientView(c.env.DB, id, user.id, Date.now());
  if (view.kind === "not_found") {
    return notFound(c, id, user.email);
  }
  if (view.kind === "unavailable") {
    return unavailable(c);
  }
  const productName = c.env.PRODUCT_NAME;
  const { meta } = view;
  if (view.kind === "delivered") {
    return renderPage(
      <DecisionPage productName={productName} meta={meta} action={path} />,
    );
  }
  if (view.kind === "refused") {
    return renderPage(
      <RefusedPage productName={productName} meta={meta} flash={flashOf(c)} />,
    );
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  if (ring === null) {
    return corrupted(c);
  }
  const opened = await readAccepted(c.env.DB, ring, id);
  // Nothing from the message is shown when it cannot be proven intact.
  if (!opened.ok || opened.recomputedSha256 !== meta.contentSha256) {
    return corrupted(c);
  }
  return renderPage(
    <ReadingPage
      productName={productName}
      meta={meta}
      canonical={opened.canonical}
      flash={flashOf(c)}
    />,
  );
}

async function decide(
  c: Ctx,
  decision: "accepted" | "refused",
): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const path = `/messages/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    return MESSAGE_ID.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, id, user.email);
  }
  const result = await decideMessage(
    c.env.DB,
    id,
    user.id,
    decision,
    Date.now(),
  );
  if (result.changed) {
    logEvent({ event: "message_decision", messageDecision: decision });
    return redirect(
      decision === "accepted" ? `${path}?msg=accepte` : path,
      303,
    );
  }
  if (result.alreadyDecided) {
    logEvent({ event: "message_decision", messageDecision: "already_decided" });
    return redirect(`${path}?msg=deja-traite`, 303);
  }
  // A stranger, the sender, an unknown or a closed message: the same redirect, the page answers.
  return redirect(path, 303);
}

export function messageAcceptPost(c: Ctx): Promise<Response> {
  return decide(c, "accepted");
}

export function messageRefusePost(c: Ctx): Promise<Response> {
  return decide(c, "refused");
}
