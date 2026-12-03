// Install guide (UI-SPEC P5), the front door of the service: "/" redirects here. The steps are
// a data list and the announced count is computed from it, never written by hand (UI-SPEC D7,
// research A8). The page cannot know what the visitor did inside Claude, so only step 1 can
// ever be shown as done.
import type { Context } from "hono";
import type { Child } from "hono/jsx";
import { readSession, type SessionUser } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { listConnectedClaudes } from "../oauth/grants.ts";
import { type StaticFetcher, staticAssets } from "../static-assets.ts";
import {
  Alert,
  Button,
  CommandBlock,
  Details,
  Figure,
  type StepItem,
  Steps,
} from "../ui/components.tsx";
import { fr, Page, renderPage } from "../ui/page.tsx";

type InstallEnv = Pick<Env, "PRODUCT_NAME" | "PUBLIC_BASE_URL">;

function baseOf(env: InstallEnv): string {
  return env.PUBLIC_BASE_URL.replace(/\/+$/, "");
}

// The official prefill link of claude.ai (research Code Example 6). The connector URL is built
// from PUBLIC_BASE_URL only, the same value as the protected-resource metadata `resource`.
export function installLink(env: InstallEnv): string {
  const name = encodeURIComponent(env.PRODUCT_NAME);
  const address = encodeURIComponent(`${baseOf(env)}/mcp`);
  return `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${name}&connectorUrl=${address}`;
}

// Slug of the product name for `claude mcp add`: lowercase letters and digits only.
function connectorSlug(env: InstallEnv): string {
  const slug = env.PRODUCT_NAME.toLowerCase().replace(/[^a-z0-9]/g, "");
  return slug === "" ? "connecteur" : slug;
}

export function claudeCodeCommand(env: InstallEnv): string {
  return `claude mcp add --transport http ${connectorSlug(env)} ${baseOf(env)}/mcp`;
}

export type InstallStepId =
  | "account"
  | "open"
  | "add"
  | "warning"
  | "authorize"
  | "verify";

export interface InstallStep {
  id: InstallStepId;
  title: string;
  body: string;
  // Step 1 only: what it says once the visitor is signed in.
  done?: { title: string; body: string };
  // Alt sentence of the step's screenshot. Without one, no figure is ever rendered.
  alt?: string;
}

// {PRODUCT_NAME} and {EMAIL} are filled at render time in a single pass.
// [À CONFIRMER] — reconcile steps 3 and 4 (button and warning wording of Claude) with the
// SPIKE-LOG measurement before the first external user.
export const INSTALL_STEPS: readonly InstallStep[] = [
  {
    id: "account",
    title: "Créez votre compte",
    body: "Connectez-vous avec votre e-mail ou avec Google.",
    done: {
      title: "Votre compte est créé",
      body: "Connecté en tant que {EMAIL}.",
    },
  },
  {
    id: "open",
    title: "Ouvrez Claude avec le connecteur prérempli",
    body: "Ce bouton ouvre claude.ai dans un nouvel onglet, sur la fenêtre « Ajouter un connecteur personnalisé ».",
    alt: "Capture de claude.ai : fenêtre « Ajouter un connecteur personnalisé » avec le nom et l'adresse déjà remplis.",
  },
  {
    id: "add",
    title: "Ajoutez le connecteur dans Claude",
    body: "Vérifiez que l'adresse est bien celle de l'étape 2, puis validez avec le bouton d'ajout de Claude.",
  },
  {
    id: "warning",
    title: "Lisez l'avertissement de Claude",
    body: "Claude peut signaler que ce connecteur n'est pas vérifié : c'est normal pour un service en phase de test. Continuez seulement si l'adresse est la bonne.",
  },
  {
    id: "authorize",
    title: "Connectez-vous à {PRODUCT_NAME}",
    body: "Claude vous envoie sur l'écran d'autorisation de {PRODUCT_NAME}. Vérifiez le compte affiché, puis cliquez sur « Autoriser l'accès ».",
  },
  {
    id: "verify",
    title: "Vérifiez la connexion",
    body: "Dans Claude, posez cette question. Claude doit répondre avec votre nom et votre adresse e-mail.",
  },
];

// The Free-plan sentence, exported once so that the landing page of the site (phase 7, D110) can
// render the very same words as the install guide. Never edited without both pages in mind.
export const FREE_PLAN_SENTENCE =
  "Sur le plan gratuit de Claude, un seul connecteur personnalisé est possible. Si vous en avez déjà un, il faudra le retirer pour ajouter celui-ci.";

// [À CONFIRMER] — Free-plan limit (research A10) and the Owner-only rule: reconcile with the
// SPIKE-LOG measurement of a real account before the first external user.
const COPY = {
  leadRest:
    "La première se fait ici, les autres dans Claude. Le lien de l'étape 2 prépare la fenêtre d'ajout, mais vous devez la valider vous-même.",
  phase:
    "Le service est en phase de test : depuis votre Claude relié, vous pouvez envoyer un brief à l'un de vos contacts, et lire ceux que vous avez acceptés sur le web. Après une lecture, vos envois attendent votre confirmation sur une page web.",
  freePlan: FREE_PLAN_SENTENCE,
  connected: "Un Claude est déjà relié à votre compte.",
  connectedLink: "Voir les assistants connectés",
  signIn: "Se connecter",
  openButton: "Ouvrir Claude et préparer le connecteur",
  fallback:
    "Si la fenêtre ne s'ouvre pas, ajoutez le connecteur à la main avec ce nom et cette adresse.",
  nameLabel: "Nom du connecteur",
  addressLabel: "Adresse du connecteur",
  questionLabel: "Question à poser à Claude",
  question: "À quel compte {PRODUCT_NAME} suis-je relié ?",
  codeSummary: "Vous utilisez Claude Code ?",
  codeIntro: "Dans un terminal, lancez cette commande.",
  codeLabel: "Commande à copier",
  codeOutro:
    "Puis, dans Claude Code, tapez /mcp et choisissez {PRODUCT_NAME} pour vous connecter.",
  orgSummary: "Votre Claude fait partie d'une organisation ?",
  orgBody:
    "Seul le propriétaire de l'organisation peut ajouter un connecteur personnalisé. Envoyez-lui cette page.",
  // Phase 11 (plan 11-05, D176, G13): the entry to the guides of the other assistants.
  otherHeading: "Vous utilisez ChatGPT ou Le Chat ?",
  otherBody:
    "{PRODUCT_NAME} marche aussi avec ChatGPT (Business, Enterprise, Edu) et avec Le Chat de Mistral.",
  otherLink: "Voir les guides des autres assistants",
} as const;

// Phase 04.1 (UI-SPEC P50, D82, D83, D89): the last section of the guide. The phrase is text to
// paste into the user's Claude preferences: written in the user's voice to Claude, it lists the
// senders of new messages and never asks Claude to open one. It keys on the two markers that
// list_inbox emits (« Déjà signalé à Claude le » and « Rappels dans Claude : désactivés. », see
// src/read/model-text.ts), so the two must change together. It is rendered without fr(), with
// plain spaces and ASCII apostrophes, and never built from the request.
// [À CONFIRMER] — the labels of Claude's own settings below (where the preferences are, « Toujours
// autoriser », « Toujours disponible », « Accès aux outils ») are to be reconciled with a real
// account, as the install steps are; nothing marked is rendered differently.
const NOTIFY = {
  heading: "Être prévenu d'un nouveau message",
  intro:
    "Trois moyens fonctionnent ensemble : l'e-mail d'arrivée, que vous recevez toujours ; un rappel dans Claude ; une notification de votre navigateur sur ordinateur.",
  claudeHeading: "Dans Claude",
  claudeBody:
    "Copiez cette phrase dans vos préférences Claude. Au début de chaque conversation, Claude vérifiera vos nouveaux messages et vous dira seulement qui vous les a envoyés, sans les ouvrir.",
  phraseLabel: "Phrase à copier dans vos préférences Claude",
  phraseHint:
    "Touchez la phrase ou cliquez dessus pour la sélectionner, puis copiez-la.",
  where:
    "Dans Claude, ouvrez Paramètres, puis la rubrique des préférences ou des instructions personnelles, et collez la phrase. Elle s'applique à toutes vos conversations.",
  stop: "Pour arrêter cette vérification, supprimez cette phrase de vos préférences Claude.",
  countBefore:
    "Les réponses de {PRODUCT_NAME} dans Claude indiquent aussi, une fois par message, combien de messages attendent votre décision. Vous pouvez couper ce rappel en le demandant à votre Claude ou sur la",
  countLink: "page Notifications",
  approvalSummary:
    "Pour que Claude ne vous demande pas l'autorisation à chaque conversation",
  // Owner decision 2026-12-01: « Toujours autoriser » for the two reading tools only
  // (list_inbox, open_message), never for send_message. The titles are those of the tools.
  approvalBody:
    "Dans les réglages du connecteur {PRODUCT_NAME}, choisissez « Toujours autoriser » pour les deux outils de lecture, et pour eux seuls : « Lister les messages reçus » et « Ouvrir un message reçu ». Le premier montre l'expéditeur, la date et la taille de vos messages ; le second ne lit qu'un message que vous avez déjà accepté sur le site.",
  approvalSend:
    "Ne choisissez jamais « Toujours autoriser » pour l'outil « Envoyer un brief » : gardez la demande d'autorisation pour valider chaque envoi vous-même.",
  // Correction W3 (phase 8): the reply tool also sends a message in the user's name, so it gets the
  // same refusal. Its title is the one of the tool (reply_to_message).
  approvalReply:
    "Même consigne pour l'outil « Répondre à un message reçu » : ne choisissez jamais « Toujours autoriser », pour que chaque réponse envoyée en votre nom reste validée par vous.",
  // Phase 9 (plan 09-04, S24): the skill tool also sends in the person's name; its title is the one of
  // the tool (share_skill).
  approvalSkill:
    "Même consigne pour l'outil « Partager une skill avec un contact » : ne choisissez jamais « Toujours autoriser », pour qu'aucune skill ne parte en votre nom sans votre confirmation.",
  // Phase 10 (plan 10-12, G33): the version tool and the list tool also send in the person's name;
  // their titles are those of the tools (send_brief_version, send_to_list). The read-only template
  // tool (get_brief_template) is in no refusal.
  approvalVersion:
    "Même consigne pour l'outil « Envoyer une nouvelle version d'un brief » : ne choisissez jamais « Toujours autoriser », pour que chaque nouvelle version envoyée en votre nom reste validée par vous.",
  approvalList:
    "Même consigne pour l'outil « Envoyer un brief à une liste » : ne choisissez jamais « Toujours autoriser », pour qu'aucun brief ne parte à plusieurs personnes en votre nom sans votre confirmation.",
  approvalAccess:
    "Si Claude ne vérifie pas vos messages au début d'une conversation, réglez aussi l'accès aux outils de {PRODUCT_NAME} sur « Toujours disponible ».",
  codeSummary: "Dans Claude Code",
  codeMemory:
    "Ajoutez la même phrase à votre fichier de mémoire personnel ~/.claude/CLAUDE.md.",
  codeRuleIntro:
    "Pour que Claude Code liste et lise vos messages sans vous demander l'autorisation, ajoutez ces deux règles :",
  codeRuleLabel:
    "Règles à ajouter dans ~/.claude/settings.json, rubrique permissions, liste allow",
  codeRuleSend:
    "N'ajoutez jamais l'outil d'envoi « {SEND_RULE} » à cette liste : Claude Code doit continuer à vous demander avant chaque envoi.",
  codeRuleReply:
    "N'ajoutez pas non plus l'outil de réponse « {REPLY_RULE} » : Claude Code doit aussi vous demander avant chaque réponse envoyée.",
  codeRuleSkill:
    "N'ajoutez pas non plus l'outil de partage de skill « {SKILL_RULE} » : Claude Code doit aussi vous demander avant chaque partage.",
  codeRuleVersion:
    "N'ajoutez pas non plus l'outil de nouvelle version « {VERSION_RULE} » : Claude Code doit aussi vous demander avant chaque nouvelle version.",
  codeRuleList:
    "N'ajoutez pas non plus l'outil d'envoi à une liste « {LIST_RULE} » : Claude Code doit aussi vous demander avant chaque envoi à une liste.",
  codeStop: "Pour arrêter, retirez la phrase de ~/.claude/CLAUDE.md.",
  computerHeading: "Sur votre ordinateur",
  computerBody:
    "Votre navigateur peut aussi afficher une notification à l'arrivée d'un message, avec l'adresse vérifiée de l'expéditeur seulement.",
  computerLink: "Régler les notifications",
} as const;

// The « Toujours autoriser » disclosure (owner decision 2026-12-01), shared by the install guide and
// the invitee's first steps (06-10): same words, same order, never open by default.
export function ApprovalDetails(props: { env: Pick<Env, "PRODUCT_NAME"> }) {
  const values = { PRODUCT_NAME: props.env.PRODUCT_NAME };
  return (
    <Details summary={fr(NOTIFY.approvalSummary)}>
      <p>{fr(fill(NOTIFY.approvalBody, values))}</p>
      <p>{fr(NOTIFY.approvalSend)}</p>
      <p>{fr(NOTIFY.approvalReply)}</p>
      <p>{fr(NOTIFY.approvalSkill)}</p>
      <p>{fr(NOTIFY.approvalVersion)}</p>
      <p>{fr(NOTIFY.approvalList)}</p>
      <p>{fr(fill(NOTIFY.approvalAccess, values))}</p>
    </Details>
  );
}

export function preferencePhrase(productName: string): string {
  return `Au début de chaque conversation, vérifie s'il y a de nouveaux messages ${productName}. S'il y en a qui ne sont pas marqués comme déjà signalés, dis-moi seulement qui me les a envoyés ; sinon, ou si ${productName} indique que les rappels sont désactivés, ne dis rien. N'ouvre jamais un message sans que je te le demande.`;
}

const SIGN_IN_LINK = `/connexion?next=${encodeURIComponent("/installer")}`;

function screenshotPath(number: number): string {
  return `/installer/etape-${number}.png`;
}

// One pass, so a value never gets re-read as a placeholder (an e-mail cannot inject one).
function fill(
  text: string,
  values: { PRODUCT_NAME: string; EMAIL?: string },
): string {
  return text.replace(/\{(PRODUCT_NAME|EMAIL)\}/g, (_match, key: string) =>
    key === "EMAIL" ? (values.EMAIL ?? "") : values.PRODUCT_NAME,
  );
}

export interface InstallerPageProps {
  env: InstallEnv;
  account: SessionUser | null;
  steps?: readonly InstallStep[];
  // Step numbers whose screenshot file exists. Default: none.
  screenshots?: ReadonlySet<number>;
  // Signed in with at least one connected Claude: a banner above the steps, which all stay.
  connected?: boolean;
}

export interface InstallStepItemsOptions {
  env: InstallEnv;
  account: Pick<SessionUser, "email"> | null;
  steps?: readonly InstallStep[];
  // Step numbers whose screenshot file exists. Default: none.
  screenshots?: ReadonlySet<number>;
}

// The numbered steps of the guide, built from the data list and nothing else. Shared with the
// invitee's guide (plan 06-10, UI-SPEC P36), which shows the very same steps and links.
export function installStepItems(options: InstallStepItemsOptions): StepItem[] {
  const { env, account } = options;
  const steps = options.steps ?? INSTALL_STEPS;
  const screenshots = options.screenshots ?? new Set<number>();
  const productName = env.PRODUCT_NAME;
  const base = baseOf(env);
  const values = { PRODUCT_NAME: productName, EMAIL: account?.email };

  return steps.map((step, index) => {
    const number = index + 1;
    const done = step.id === "account" && account !== null && !!step.done;
    const title = fill(
      done && step.done ? step.done.title : step.title,
      values,
    );
    const bodyText = fill(
      done && step.done ? step.done.body : step.body,
      values,
    );
    const figure =
      screenshots.has(number) && step.alt ? (
        <Figure src={screenshotPath(number)} alt={fr(step.alt)} />
      ) : null;
    let extra: Child = null;
    switch (step.id) {
      case "account":
        extra = done ? null : (
          <div class="actions">
            <Button variant="secondary" href={SIGN_IN_LINK}>
              {COPY.signIn}
            </Button>
          </div>
        );
        break;
      case "open":
        extra = (
          <>
            <div class="actions">
              <Button variant="primary" href={installLink(env)} external>
                {COPY.openButton}
              </Button>
            </div>
            <p>{fr(COPY.fallback)}</p>
            <CommandBlock
              label={COPY.nameLabel}
              text={productName}
              id="nom-connecteur"
              copy
              copyWhat="le nom du connecteur"
            />
            <CommandBlock
              label={COPY.addressLabel}
              text={`${base}/mcp`}
              id="adresse-connecteur"
              copy
              copyWhat="l'adresse du connecteur"
            />
          </>
        );
        break;
      case "verify":
        extra = (
          <CommandBlock
            label={COPY.questionLabel}
            text={fr(fill(COPY.question, values))}
            id="question-claude"
            copy
            copyWhat="la question à poser à Claude"
          />
        );
        break;
      default:
        break;
    }
    return {
      number,
      title: fr(title),
      done,
      body: (
        <>
          <p>{fr(bodyText)}</p>
          {extra}
          {figure}
        </>
      ),
    };
  });
}

export function InstallerPage(props: InstallerPageProps) {
  const { env, account } = props;
  const steps = props.steps ?? INSTALL_STEPS;
  const screenshots = props.screenshots ?? new Set<number>();
  const productName = env.PRODUCT_NAME;
  const values = { PRODUCT_NAME: productName, EMAIL: account?.email };
  const items = installStepItems({ env, account, steps, screenshots });

  return (
    <Page
      title="Installer"
      productName={productName}
      shell="app"
      nav={{ signedIn: account !== null }}
      activeNav="installer"
    >
      <div class="install">
        <div class="install-head">
          <h1>{fr(`Relier votre Claude à ${productName}`)}</h1>
          <p>
            {fr(
              `Voici les ${steps.length} étapes, dans l'ordre. ${COPY.leadRest}`,
            )}
          </p>
          <p>{fr(COPY.phase)}</p>
          <Alert kind="info">{fr(COPY.freePlan)}</Alert>
          {account !== null && props.connected === true ? (
            <Alert kind="success">
              <p>{fr(COPY.connected)}</p>
              <p>
                <a href="/appareils">{COPY.connectedLink}</a>
              </p>
            </Alert>
          ) : null}
        </div>
        <h2 class="sr-only">{`Les ${steps.length} étapes`}</h2>
        <Steps items={items} />
        <Details summary={fr(COPY.codeSummary)}>
          <p>{fr(COPY.codeIntro)}</p>
          <CommandBlock
            label={COPY.codeLabel}
            text={claudeCodeCommand(env)}
            id="commande-claude-code"
            copy
            copyWhat="la commande"
          />
          <p>{fr(fill(COPY.codeOutro, values))}</p>
        </Details>
        <Details summary={fr(COPY.orgSummary)}>
          <p>{fr(COPY.orgBody)}</p>
        </Details>
        <section class="flow-section">
          <h2>{fr(COPY.otherHeading)}</h2>
          <p>{fr(fill(COPY.otherBody, values))}</p>
          <p>
            <a href="/assistants">{COPY.otherLink}</a>
          </p>
        </section>
        <section class="flow-section">
          <h2 id="etre-prevenu">{fr(NOTIFY.heading)}</h2>
          <p>{fr(NOTIFY.intro)}</p>
          <h3>{NOTIFY.claudeHeading}</h3>
          <p>{fr(NOTIFY.claudeBody)}</p>
          <CommandBlock
            label={NOTIFY.phraseLabel}
            text={preferencePhrase(productName)}
            hint={NOTIFY.phraseHint}
            id="phrase-preference"
            copy
            copyWhat="la phrase pour vos préférences Claude"
          />
          <p>{fr(NOTIFY.where)}</p>
          <p>{fr(NOTIFY.stop)}</p>
          <p>
            {fr(fill(NOTIFY.countBefore, values))}{" "}
            <a href="/notifications">{NOTIFY.countLink}</a>.
          </p>
          <ApprovalDetails env={env} />
          <Details summary={fr(NOTIFY.codeSummary)}>
            <p>{fr(NOTIFY.codeMemory)}</p>
            <p>{fr(NOTIFY.codeRuleIntro)}</p>
            <CommandBlock
              label={NOTIFY.codeRuleLabel}
              text={`"mcp__${connectorSlug(env)}__list_inbox",\n"mcp__${connectorSlug(env)}__open_message"`}
              id="regle-claude-code"
              copy
              copyWhat="la règle à ajouter"
            />
            <p>
              {fr(
                NOTIFY.codeRuleSend.replace(
                  "{SEND_RULE}",
                  `mcp__${connectorSlug(env)}__send_message`,
                ),
              )}
            </p>
            <p>
              {fr(
                NOTIFY.codeRuleReply.replace(
                  "{REPLY_RULE}",
                  `mcp__${connectorSlug(env)}__reply_to_message`,
                ),
              )}
            </p>
            <p>
              {fr(
                NOTIFY.codeRuleSkill.replace(
                  "{SKILL_RULE}",
                  `mcp__${connectorSlug(env)}__share_skill`,
                ),
              )}
            </p>
            <p>
              {fr(
                NOTIFY.codeRuleVersion.replace(
                  "{VERSION_RULE}",
                  `mcp__${connectorSlug(env)}__send_brief_version`,
                ),
              )}
            </p>
            <p>
              {fr(
                NOTIFY.codeRuleList.replace(
                  "{LIST_RULE}",
                  `mcp__${connectorSlug(env)}__send_to_list`,
                ),
              )}
            </p>
            <p>{fr(NOTIFY.codeStop)}</p>
          </Details>
          <h3>{NOTIFY.computerHeading}</h3>
          <p>
            {fr(NOTIFY.computerBody)}{" "}
            <a href="/notifications">{NOTIFY.computerLink}</a>
          </p>
        </section>
      </div>
    </Page>
  );
}

// A step shows its screenshot only when the file exists and the step has an alt sentence: a
// dropped PNG needs no code change. Paths come from step numbers only, never from the request.
export async function presentScreenshots(
  assets: StaticFetcher,
  requestUrl: string,
  steps: readonly InstallStep[],
): Promise<Set<number>> {
  const present = new Set<number>();
  await Promise.all(
    steps.map(async (step, index) => {
      if (!step.alt) {
        return;
      }
      const number = index + 1;
      try {
        const response = await assets.fetch(
          new Request(new URL(screenshotPath(number), requestUrl), {
            method: "HEAD",
          }),
        );
        const type = response.headers.get("content-type") ?? "";
        if (response.ok && type.startsWith("image/")) {
          present.add(number);
        }
      } catch {
        // A failing asset lookup reads as "no capture": the page stays up.
      }
    }),
  );
  return present;
}

export async function installerGet(
  c: Context<{ Bindings: AuthorizeBindings }>,
): Promise<Response> {
  let account: SessionUser | null = null;
  try {
    account = await readSession(c.env, c.req.raw);
  } catch {
    account = null;
  }
  const screenshots = await presentScreenshots(
    staticAssets,
    c.req.url,
    INSTALL_STEPS,
  );
  // The banner is a convenience: a failing lookup never takes the guide down.
  let connected = false;
  if (account) {
    try {
      const { items } = await listConnectedClaudes(
        c.env,
        c.env.OAUTH_PROVIDER,
        account.id,
      );
      connected = items.length > 0;
    } catch {
      connected = false;
    }
  }
  return renderPage(
    InstallerPage({ env: c.env, account, screenshots, connected }),
  );
}
