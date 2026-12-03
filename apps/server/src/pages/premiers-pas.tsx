// The invited person's first steps (plan 06-10, UI-SPEC P36, D58, D64, D71, D72, D77). Where the
// acceptance of an invitation lands: what happens next at every stage, the install path and the
// read-on-the-web path side by side. The claimer only: another account, the sender and an unknown id
// are one 404 (T-06-49). GET never writes.
//
// Four variants of one page. Waiting: the sender has not confirmed yet, the time is used to connect
// a Claude. Released: the brief is a message of theirs, readable here without installing anything.
// Ended: one neutral text for a refusal, a lapse and a silenced claim alike, so the page never says
// why. « Connected » is the predicate of /appareils: at least one active Claude grant.

import type { Context } from "hono";
import type { Child } from "hono/jsx";
import type { AuthorizeBindings } from "../authorize.tsx";
import { openInClaudePhrase } from "../core/claude-link.ts";
import { INVITE_ID_PATTERN } from "../core/invite/crypto.ts";
import { type GuideView, getGuideView } from "../core/invite/sender.ts";
import { listConnectedClaudes } from "../oauth/grants.ts";
import {
  Alert,
  Button,
  CommandBlock,
  Details,
  Steps,
} from "../ui/components.tsx";
import { fmtDay, fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import {
  OTHER_ASSISTANTS_LINK,
  otherAssistantsEntryText,
} from "./assistants.tsx";
import { requireUser } from "./contacts.tsx";
import {
  ApprovalDetails,
  INSTALL_STEPS,
  installStepItems,
} from "./installer.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const COPY = {
  title: "Premiers pas",
  waitStatus: (email: string, product: string) =>
    `Invitation acceptée. Elle attend maintenant la confirmation de ${email}. Votre compte ${product} est créé.`,
  waitHeading: "Encore une étape, côté expéditeur",
  waitLead: (email: string, date: string) =>
    `Quand ${email} aura confirmé, vous deviendrez contacts, un e-mail vous préviendra et le message s'ouvrira. Si rien ne se passe avant le ${date}, l'invitation prendra fin.`,
  waitLeadInstall: (product: string, steps: number) =>
    `En attendant, vous pouvez relier votre Claude à ${product} : voici les ${steps} étapes.`,
  waitInstallHeading: "En attendant, reliez votre Claude",
  claudeHeading: "Le lire dans votre Claude",
  waitPromptInstall: "Quand le message sera là, demandez à votre Claude :",
  waitPromptConnected:
    "Un Claude est déjà relié à votre compte. Quand le message sera là, demandez-lui :",
  releasedFlash: (email: string) =>
    `Contact confirmé. ${email} fait maintenant partie de vos contacts, et vous des siens.`,
  releasedFlashAlready: (email: string) =>
    `Contact confirmé. Vous étiez déjà en contact avec ${email}.`,
  releasedHeading: "Votre message est prêt",
  releasedLeadInstall: (product: string, steps: number) =>
    `Vous pouvez le lire ici tout de suite, sans rien installer. Pour le retrouver dans votre Claude, reliez-le à ${product} : voici les ${steps} étapes.`,
  releasedLeadConnected:
    "Vous pouvez le lire ici, ou directement dans votre Claude.",
  readHeading: "Le lire ici, sans rien installer",
  readSentence:
    "Le texte s'affiche sur une page de ce site. Vous pouvez le copier ou le télécharger.",
  readButton: "Lire le message ici",
  releasedPromptInstall: "Ensuite, demandez à votre Claude :",
  releasedPromptConnected:
    "Un Claude est déjà relié à votre compte. Demandez-lui :",
  relink: "Relier un autre Claude",
  prompt: (product: string) => openInClaudePhrase(product),
  cannotInstallSummary: "Vous ne pouvez pas installer le connecteur ?",
  cannotInstallBody:
    "C'est le cas si votre plan gratuit de Claude a déjà un connecteur personnalisé, ou si votre Claude dépend d'une organisation dont vous n'êtes pas propriétaire. Vous n'avez rien à installer pour lire ce message : lisez-le, copiez-le ou téléchargez-le ici, puis collez-le dans Claude si vous le souhaitez.",
  inAppSummary:
    "Vous avez ouvert ce lien depuis WhatsApp ou une autre application ?",
  inAppBody:
    "Ces applications ouvrent les liens dans leur propre navigateur. Pour relier Claude, ouvrez plutôt claude.ai dans votre navigateur habituel, puis reprenez les étapes ci-dessus. Votre compte vous y attend : connectez-vous avec la même adresse e-mail.",
  endedHeading: "Cette invitation a pris fin",
  endedBody:
    "Le message ne s'ouvrira pas et aucun contact n'a été créé. Si vous l'attendiez encore, demandez à la personne qui vous l'a envoyé de vous le renvoyer.",
  toMessages: "Aller aux messages",
  notFound: {
    heading: "Cette page est introuvable",
    body: (email: string) =>
      `Elle n'existe pas, ou elle ne concerne pas le compte ${email}.`,
    bodySignedOut:
      "Connectez-vous avec le compte qui a reçu cette invitation pour la retrouver.",
    signIn: "Se connecter",
  },
} as const;

// One answer for another account's id, the sender's, an unknown id and a malformed one.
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
    activeNav: "messages",
    copy: {
      heading: COPY.notFound.heading,
      body: COPY.notFound.body(email),
      action: COPY.toMessages,
      actionHref: "/messages",
    },
  });
}

interface GuideProps {
  env: Pick<Env, "PRODUCT_NAME" | "PUBLIC_BASE_URL">;
  viewerEmail: string;
  view: GuideView;
}

function GuideShell(props: GuideProps & { children?: Child }) {
  return (
    <Page
      title={COPY.title}
      productName={props.env.PRODUCT_NAME}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="messages"
    >
      <div class="flow-page">{props.children}</div>
    </Page>
  );
}

// The phase-2 steps, unchanged: step 1 done with the account address, the page's only primary in
// step 2, then the prompt to give Claude once the message is there.
function InstallPath(props: GuideProps & { label: string }) {
  const { env } = props;
  return (
    <>
      <Steps
        items={installStepItems({
          env,
          account: { email: props.viewerEmail },
        })}
      />
      <CommandBlock
        label={fr(props.label)}
        text={COPY.prompt(env.PRODUCT_NAME)}
        id="texte-pour-claude"
        copy
        copyWhat="le texte à donner à Claude"
      />
      <ApprovalDetails env={env} />
    </>
  );
}

function InAppDetails() {
  return (
    <Details summary={fr(COPY.inAppSummary)}>
      <p>{fr(COPY.inAppBody)}</p>
    </Details>
  );
}

function WaitingPage(props: GuideProps) {
  const { env, view } = props;
  const steps = INSTALL_STEPS.length;
  const lead = COPY.waitLead(view.senderEmail, fmtDay(view.expiresAt));
  return (
    <GuideShell {...props}>
      <Alert kind="info">
        {fr(COPY.waitStatus(view.senderEmail, env.PRODUCT_NAME))}
      </Alert>
      <h1>{COPY.waitHeading}</h1>
      {view.connected ? (
        <>
          <p>{fr(lead)}</p>
          <section class="flow-section">
            <h2>{COPY.claudeHeading}</h2>
            <CommandBlock
              label={fr(COPY.waitPromptConnected)}
              text={COPY.prompt(env.PRODUCT_NAME)}
              id="texte-pour-claude"
              copy
              copyWhat="le texte à donner à Claude"
            />
          </section>
        </>
      ) : (
        <>
          <p>
            {fr(`${lead} ${COPY.waitLeadInstall(env.PRODUCT_NAME, steps)}`)}
          </p>
          <section class="flow-section">
            <h2>{COPY.waitInstallHeading}</h2>
            <InstallPath {...props} label={COPY.waitPromptInstall} />
          </section>
          <InAppDetails />
        </>
      )}
      <p>
        {otherAssistantsEntryText(env.PRODUCT_NAME)}{" "}
        <a href="/assistants">{OTHER_ASSISTANTS_LINK}</a>
      </p>
    </GuideShell>
  );
}

function ReadHere(props: { messageId: string }) {
  return (
    <section class="flow-section">
      <h2>{COPY.readHeading}</h2>
      <p>{fr(COPY.readSentence)}</p>
      <div class="actions">
        <Button variant="secondary" href={`/messages/${props.messageId}`}>
          {COPY.readButton}
        </Button>
      </div>
    </section>
  );
}

function ReleasedPage(props: GuideProps) {
  const { env, view } = props;
  const steps = INSTALL_STEPS.length;
  const flash = view.alreadyContacts
    ? COPY.releasedFlashAlready(view.senderEmail)
    : COPY.releasedFlash(view.senderEmail);
  return (
    <GuideShell {...props}>
      <Alert kind="success">{fr(flash)}</Alert>
      <h1>{COPY.releasedHeading}</h1>
      <p>
        {fr(
          view.connected
            ? COPY.releasedLeadConnected
            : COPY.releasedLeadInstall(env.PRODUCT_NAME, steps),
        )}
      </p>
      <ReadHere messageId={view.messageId} />
      {view.connected ? (
        <section class="flow-section">
          <h2>{COPY.claudeHeading}</h2>
          <CommandBlock
            label={fr(COPY.releasedPromptConnected)}
            text={COPY.prompt(env.PRODUCT_NAME)}
            id="texte-pour-claude"
            copy
            copyWhat="le texte à donner à Claude"
          />
          <div class="actions">
            <Button variant="link" href="/installer">
              {COPY.relink}
            </Button>
          </div>
        </section>
      ) : (
        <>
          <section class="flow-section">
            <h2>{COPY.claudeHeading}</h2>
            <InstallPath {...props} label={COPY.releasedPromptInstall} />
          </section>
          <Details summary={fr(COPY.cannotInstallSummary)}>
            <p>{fr(COPY.cannotInstallBody)}</p>
            <p>
              <Button variant="link" href={`/messages/${view.messageId}`}>
                {COPY.readButton}
              </Button>
            </p>
          </Details>
          <InAppDetails />
        </>
      )}
      <p>
        {otherAssistantsEntryText(env.PRODUCT_NAME)}{" "}
        <a href="/assistants">{OTHER_ASSISTANTS_LINK}</a>
      </p>
    </GuideShell>
  );
}

function EndedPage(props: GuideProps) {
  return (
    <GuideShell {...props}>
      <h1>{COPY.endedHeading}</h1>
      <p>{fr(COPY.endedBody)}</p>
      <div class="actions">
        <Button variant="secondary" href="/messages">
          {COPY.toMessages}
        </Button>
      </div>
    </GuideShell>
  );
}

// The predicate of /appareils and of the nav: an active grant, as the OAuth store lists it. A
// failing lookup reads as not connected: the page then offers both paths, which is never wrong.
async function claudeConnected(c: Ctx, userId: string): Promise<boolean> {
  try {
    const { items } = await listConnectedClaudes(
      c.env,
      c.env.OAUTH_PROVIDER,
      userId,
    );
    return items.length > 0;
  } catch {
    return false;
  }
}

export async function premiersPasGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/premiers-pas/${id}`);
  if (user instanceof Response) {
    // A malformed id never travels in a `next`: it is the 404, signed in or not.
    return INVITE_ID_PATTERN.test(id) ? user : notFound(c, null);
  }
  const view = await getGuideView(c.env.DB, id, user.id, Date.now(), (userId) =>
    claudeConnected(c, userId),
  );
  if (view === null) {
    return notFound(c, user.email);
  }
  const props: GuideProps = { env: c.env, viewerEmail: user.email, view };
  if (view.variant === "waiting") {
    return renderPage(<WaitingPage {...props} />);
  }
  if (view.variant === "released") {
    return renderPage(<ReleasedPage {...props} />);
  }
  return renderPage(<EndedPage {...props} />);
}
