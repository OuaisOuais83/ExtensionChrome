// Connected Claudes (UI-SPEC P6) and the revoke confirmation (P7), plan 02-07, AUTH-05.
//
// The list is read from the provider (grants) joined with the D1 mirror (activity, revocation),
// always for the user of the session: the user id is never read from a form or a URL, so another
// account's grant cannot be reached (research Security V4). GET changes nothing; the revoke is a
// same-origin POST behind a confirmation page, then a redirect back to the list.
import type { Context } from "hono";
import type { SessionUser } from "../auth/internal.ts";
import { isSameOriginPost, readSession } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  type ConnectedClaude,
  findConnectedClaude,
  listConnectedClaudes,
  revokeConnectedClaude,
} from "../oauth/grants.ts";
import {
  Alert,
  Button,
  DefinitionList,
  ListRow,
  Tag,
} from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import {
  fmtDay,
  fmtTime,
  fr,
  Page,
  renderPage,
  renderStatus,
} from "../ui/page.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

// Same destination as the allow-listed `next` of the sign-in pages.
const SIGN_IN = `/connexion?next=${encodeURIComponent("/appareils")}`;

const COPY = {
  heading: "Assistants connectés",
  lead: "Ces assistants peuvent utiliser {PRODUCT_NAME} avec votre compte. Retirez l'accès de ceux que vous n'utilisez plus.",
  notificationsLead:
    "Pour être prévenu(e) d'un nouveau message dans Claude ou par votre navigateur,",
  notificationsLink: "régler les notifications",
  signOut: "Se déconnecter",
  retired:
    "L'accès a été retiré. Cet assistant devra se reconnecter pour utiliser {PRODUCT_NAME}.",
  // The surface line of each kind (D172). « legacyLocal » is today's line of a grant written
  // before phase 11 that stored no kind and came from a loopback address.
  kindLines: {
    claude: "Claude — claude.ai, Desktop ou mobile",
    local: "Claude Code ou une autre application de votre ordinateur",
    chatgpt: "ChatGPT, sur le web",
    lechat: "Le Chat (Mistral)",
    other: "Autre assistant",
  },
  legacyLocal: "Claude Code, sur un ordinateur",
  // A hosted grant written before phase 11 whose destination cannot be proved to be Claude
  // (phase-11 review F3): neutral, and it says the destination is not verified.
  legacyUnverified: "Accès antérieur, destination non vérifiée",
  // The name an application declares is never verified (same wording as the consent page): shown
  // on every DCR row whatever its kind, and on every « other » row (phase-11 review F1).
  declaredName: "Nom déclaré par l'application, non vérifié",
  connectedOn: "Connecté le",
  lastActivity: "Dernière activité :",
  noActivity: "Aucune activité depuis la connexion",
  timezone: "Heures de Paris.",
  limit: "Les 50 accès les plus récents sont affichés.",
  another:
    "Pour relier un autre assistant (Claude sur un autre appareil, Claude Code, ChatGPT ou Le Chat), suivez à nouveau l'installation.",
  anotherLink: "Voir l'installation",
  othersLink: "Autres assistants",
  remove: "Retirer l'accès",
  emptyHeading: "Aucun assistant n'est relié à votre compte.",
  emptyBody:
    "Reliez votre assistant pour qu'il puisse utiliser {PRODUCT_NAME} en votre nom.",
  emptyAction: "Relier mon assistant",
  keep: "Garder l'accès",
  consequence:
    "Après cela, cette application ne pourra plus utiliser {PRODUCT_NAME} avec votre compte. L'accès est coupé en quelques instants. Pour la reconnecter, il faudra autoriser à nouveau depuis cet assistant.",
  application: "Application",
  missingHeading: "Cet accès n'existe plus",
  missingBody:
    "Il a déjà été retiré, ou il n'a jamais été relié à votre compte.",
  missingAction: "Retour aux assistants connectés",
} as const;

function withProduct(text: string, productName: string): string {
  return text.replaceAll("{PRODUCT_NAME}", productName);
}

function Moment(props: { at: number; withTime: boolean }) {
  const date = new Date(props.at);
  return (
    <time datetime={date.toISOString()}>
      {props.withTime
        ? `${fmtDay(props.at)} à ${fmtTime(props.at)}`
        : fmtDay(props.at)}
    </time>
  );
}

// The surface line of a row: from the stored kind, else the line of a grant written before
// phase 11 (a local one without a kind keeps today's line; a hosted one reads as Claude only from
// a Claude domain, else the neutral « non vérifiée » line, see grants.ts).
function surfaceLine(claude: ConnectedClaude): string {
  if (claude.assistant === null) {
    return COPY.legacyLocal;
  }
  if (claude.assistant === "legacy-unverified") {
    return COPY.legacyUnverified;
  }
  return COPY.kindLines[claude.assistant];
}

function connectedLine(claude: ConnectedClaude) {
  return (
    <p>
      {COPY.connectedOn} <Moment at={claude.createdAt} withTime={false} />
    </p>
  );
}

function activityLine(claude: ConnectedClaude) {
  return claude.lastSeenAt === null ? (
    <p>{COPY.noActivity}</p>
  ) : (
    <p>
      {fr(COPY.lastActivity)} <Moment at={claude.lastSeenAt} withTime />
    </p>
  );
}

export interface AppareilsPageProps {
  productName: string;
  account: SessionUser;
  claudes: readonly ConnectedClaude[];
  truncated: boolean;
  retired: boolean;
}

export function AppareilsPage(props: AppareilsPageProps) {
  const { productName, account, claudes } = props;
  const who =
    account.name.trim() === ""
      ? account.email
      : `${account.name} · ${account.email}`;
  return (
    <Page
      title={COPY.heading}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="appareils"
    >
      <div class="devices">
        <div class="devices-head">
          <h1>{COPY.heading}</h1>
          <p>{fr(withProduct(COPY.lead, productName))}</p>
          <p>
            {fr(COPY.notificationsLead)}{" "}
            <a href="/notifications">{COPY.notificationsLink}</a>.
          </p>
          <div class="account-line">
            <p>{fr(`Compte : ${who}`)}</p>
            <form method="post" action="/deconnexion">
              <Button variant="link">{COPY.signOut}</Button>
            </form>
          </div>
        </div>
        {props.retired ? (
          <Alert kind="success">
            {fr(withProduct(COPY.retired, productName))}
          </Alert>
        ) : null}
        {claudes.length === 0 ? (
          <section class="empty">
            <FigEmpty />
            <h2>{COPY.emptyHeading}</h2>
            <p>{fr(withProduct(COPY.emptyBody, productName))}</p>
            <div class="actions">
              <Button variant="primary" href="/installer">
                {COPY.emptyAction}
              </Button>
            </div>
          </section>
        ) : (
          <>
            <ul class="rows">
              {claudes.map((claude) => (
                <ListRow
                  title={claude.client}
                  tag={<Tag>{surfaceLine(claude)}</Tag>}
                  meta={
                    <>
                      {claude.declaredName || claude.assistant === "other" ? (
                        <p>{COPY.declaredName}</p>
                      ) : null}
                      {connectedLine(claude)}
                      {activityLine(claude)}
                    </>
                  }
                  action={
                    <Button
                      variant="danger-outline"
                      href={`/appareils/${claude.grantId}/retirer`}
                    >
                      {COPY.remove}
                      <span class="sr-only"> de {claude.client}</span>
                    </Button>
                  }
                />
              ))}
            </ul>
            <p class="caption">{COPY.timezone}</p>
            {props.truncated ? <p class="caption">{COPY.limit}</p> : null}
            <p>
              {fr(COPY.another)} <a href="/installer">{COPY.anotherLink}</a>{" "}
              <a href="/assistants">{COPY.othersLink}</a>
            </p>
          </>
        )}
      </div>
    </Page>
  );
}

export interface RetirerPageProps {
  productName: string;
  claude: ConnectedClaude;
}

// Focus shell: the user is in the middle of a decision, nothing else competes with it.
export function RetirerPage(props: RetirerPageProps) {
  const { productName, claude } = props;
  return (
    <Page title="Retirer l'accès" productName={productName} shell="focus">
      <div class="form-page">
        <h1>{fr(`Retirer l'accès de ${claude.client} ?`)}</h1>
        <p>{fr(withProduct(COPY.consequence, productName))}</p>
        <DefinitionList
          items={[
            { term: COPY.application, detail: claude.client },
            {
              term: COPY.connectedOn,
              detail: <Moment at={claude.createdAt} withTime={false} />,
            },
            {
              term: "Dernière activité",
              detail:
                claude.lastSeenAt === null ? (
                  COPY.noActivity
                ) : (
                  <Moment at={claude.lastSeenAt} withTime />
                ),
            },
          ]}
        />
        <div class="actions">
          <Button variant="secondary" href="/appareils">
            {COPY.keep}
          </Button>
          <form method="post" action={`/appareils/${claude.grantId}/retirer`}>
            <Button variant="danger">{COPY.remove}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

function missing(c: Ctx): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "focus",
    actionHref: "/appareils",
    copy: {
      heading: COPY.missingHeading,
      body: COPY.missingBody,
      action: COPY.missingAction,
    },
  });
}

export async function appareilsGet(c: Ctx): Promise<Response> {
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return c.redirect(SIGN_IN, 302);
  }
  const { items, truncated } = await listConnectedClaudes(
    c.env,
    c.env.OAUTH_PROVIDER,
    user.id,
  );
  return renderPage(
    <AppareilsPage
      productName={c.env.PRODUCT_NAME}
      account={user}
      claudes={items}
      truncated={truncated}
      retired={c.req.query("retire") === "1"}
    />,
  );
}

export async function retirerGet(c: Ctx): Promise<Response> {
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return c.redirect(SIGN_IN, 302);
  }
  const claude = await findConnectedClaude(
    c.env,
    c.env.OAUTH_PROVIDER,
    user.id,
    c.req.param("grantId") ?? "",
  );
  if (!claude) {
    return missing(c);
  }
  return renderPage(
    <RetirerPage productName={c.env.PRODUCT_NAME} claude={claude} />,
  );
}

export async function retirerPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return c.redirect(SIGN_IN, 302);
  }
  const outcome = await revokeConnectedClaude(
    c.env,
    c.env.OAUTH_PROVIDER,
    user.id,
    c.req.param("grantId") ?? "",
  );
  if (outcome === "not_found") {
    return missing(c);
  }
  return c.redirect("/appareils?retire=1", 302);
}
