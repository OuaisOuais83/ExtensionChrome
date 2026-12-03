// The guides to use the service with an assistant other than Claude (plan 11-05, 11-CONTEXT G10 to
// G12, 11-UI-SPEC D173 to D175, P102 and P103). Three public pages in the app shell, like
// /installer (a signed-in visitor sees the same page; no sign-in `next` is involved): the hub, the
// ChatGPT guide and the Le Chat guide. No nav item points here: the entry is a link of /installer,
// of the invited person's first steps and of the invitation landing (D176, D177).
//
// What each sentence rests on (MULTI-RESEARCH.md, read 2026-12-03):
//   - ChatGPT plans, who adds a connector, Pro read-only: section 2.1; the steps: section 2.2; the
//     per-call confirmation, the advice not to remember an approval and the « before making
//     changes » setting: section 2.5; the unverified size of a long answer: section 2.4.
//   - Le Chat plans, administrator, steps: sections 3.1 and 3.2; per-function approval and the
//     « Toujours autoriser » choice: section 3.5; the unverified size of a long answer: section 3.4.
//   - Copilot and Gemini, not supported and why in one sentence each: sections 4.4 and 5.4.
//   - « Dépend de OpenAI / de Mistral AI », the 40 000-character pages and the skills being a Claude
//     format: 11-CONTEXT G11 and G24.
// Every interface label the research could not verify on a real account carries the literal
// « [À CONFIRMER] » (WINDOWS owner checks O1 and O5); nothing is invented. The product names are
// used nominatively: no logo, no brand colour, no affiliation claim (D169). The connector address is
// built from PUBLIC_BASE_URL, never written by hand (T-11-17). The guides hold one copy field, so
// renderPage gives them the copy policy and the one same-origin copier; the hub holds none.
import type { Context } from "hono";
import type { Child } from "hono/jsx";
import { readSession, type SessionUser } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  Button,
  Card,
  CopyField,
  DefinitionList,
  type StepItem,
  Steps,
} from "../ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";

type AssistantsEnv = Pick<Env, "PRODUCT_NAME" | "PUBLIC_BASE_URL">;

export type GuideKey = "chatgpt" | "le-chat";

// One pass, so a value never gets re-read as a placeholder.
function fill(text: string, productName: string): string {
  return text.replaceAll("{PRODUCT_NAME}", productName);
}

// The same words on the three pages (G12).
const VOCABULARY_NOTE =
  "Sur ce site, « votre Claude » désigne aussi ChatGPT ou Le Chat quand c'est l'assistant que vous avez relié.";

const HUB = {
  title: "Autres assistants",
  heading: "Utiliser {PRODUCT_NAME} avec un autre assistant",
  lead: "{PRODUCT_NAME} marche aussi avec ChatGPT et avec Le Chat de Mistral. Les protections sont les mêmes : elles sont sur le serveur de {PRODUCT_NAME}, pas dans l'assistant.",
  chatgpt: {
    heading: "ChatGPT",
    body: "Plans Business, Enterprise et Edu, sur le web.",
    link: "Guide ChatGPT",
  },
  lechat: {
    heading: "Le Chat",
    body: "Ajouté par l'administrateur du compte : vous-même sur les plans Free, Pro et Student.",
    link: "Guide Le Chat",
  },
  unsupportedHeading: "Pas encore pris en charge",
  unsupported: [
    "Microsoft Copilot : l'ajout d'un connecteur passe par l'administrateur d'une organisation Microsoft 365 et des licences Copilot ; pas d'installation possible par une personne seule.",
    "Google Gemini : les applications personnalisées de Gemini sont réservées aux États-Unis et à l'anglais.",
  ],
  claudeLink: "Vous utilisez Claude ? Voir l'installation",
} as const;

// The skeleton shared by the two guides (D174, D175): a copy object per assistant, strings only.
export interface AssistantGuideCopy {
  title: string;
  heading: string;
  lead: string;
  // « Avant de commencer »: the term and detail rows, in order.
  before: readonly { term: string; detail: string }[];
  // Exactly five steps; the one with `address` holds the connector address copy field.
  steps: readonly { title: string; address?: true }[];
  confirmHeading: string;
  confirmBody: string;
  confirmHold: string;
  same: readonly string[];
  limits: readonly string[];
}

const SHARED = {
  beforeHeading: "Avant de commencer",
  stepsHeading: "Ajouter le connecteur",
  addressLabel: "Adresse du connecteur",
  addressHint:
    "Touchez le texte ou cliquez dessus pour le sélectionner, puis copiez-le.",
  addressWhat: "l'adresse du connecteur",
  sameHeading: "Ce qui est pareil qu'avec Claude",
  limitsHeading: "Les limites",
  skillsLimit:
    "Les skills sont un format de Claude : vous pouvez en examiner une sur ce site, mais le guide d'import ne concerne que Claude.",
  connectedLink: "Voir les assistants connectés",
  // The tools that send in the person's name, by their titles in the connector.
  sendTools:
    "(Envoyer un brief, Répondre, Envoyer une nouvelle version, Envoyer à une liste, Partager une skill)",
} as const;

export const GUIDES: Readonly<Record<GuideKey, AssistantGuideCopy>> = {
  chatgpt: {
    title: "ChatGPT",
    heading: "Utiliser {PRODUCT_NAME} avec ChatGPT",
    lead: "Ajoutez {PRODUCT_NAME} comme connecteur dans ChatGPT : votre ChatGPT pourra lire les briefs que vous acceptez et en envoyer à vos contacts.",
    before: [
      {
        term: "Plans",
        detail: "ChatGPT Business, Enterprise ou Edu, sur le web.",
      },
      {
        term: "Qui l'ajoute",
        detail:
          "Sur Business, un administrateur ou le propriétaire de l'espace de travail. Sur Enterprise et Edu, un administrateur ou une personne qu'il autorise.",
      },
      {
        term: "Pas pris en charge",
        detail:
          "ChatGPT Pro : ses connecteurs sont en lecture seule, et la lecture d'un brief enregistre sa transmission, ce qui compte comme une écriture. ChatGPT Plus et Free : non documenté par OpenAI. L'application mobile : non vérifiée.",
      },
    ],
    steps: [
      {
        title:
          "Dans ChatGPT sur le web, ouvrez la page des plugins (ou des connecteurs) et choisissez « Add custom MCP server ». [À CONFIRMER]",
      },
      {
        title:
          "Donnez-lui le nom {PRODUCT_NAME} et collez l'adresse du serveur :",
        address: true,
      },
      {
        title:
          "Choisissez l'authentification OAuth, lisez l'avertissement de ChatGPT, puis créez et installez le plugin. [À CONFIRMER]",
      },
      {
        title:
          "ChatGPT ouvre la page {PRODUCT_NAME} « Relier ChatGPT à votre compte » : vérifiez l'adresse e-mail affichée, puis « Autoriser l'accès ».",
      },
      {
        title:
          "Dans une conversation, dites : « Lis mes messages {PRODUCT_NAME}. »",
      },
    ],
    confirmHeading: "Les confirmations de ChatGPT",
    confirmBody: `ChatGPT demande votre accord avant chaque lecture d'un brief et avant chaque envoi. Gardez le réglage qui demande avant les modifications, et ne mémorisez pas votre accord pour les outils qui envoient ${SHARED.sendTools}.`,
    confirmHold:
      "Même si vous le faites, {PRODUCT_NAME} retient tout envoi demandé après la lecture d'un message reçu jusqu'à votre confirmation sur ce site.",
    same: [
      "Vous acceptez chaque brief sur ce site avant que ChatGPT puisse le lire.",
      "ChatGPT reçoit le texte encadré et étiqueté comme contenu non vérifié.",
      "Après une lecture, tout envoi attend votre confirmation sur ce site.",
    ],
    limits: [
      "Ce que ChatGPT fait du texte après l'avoir lu (mémoire, autres connecteurs) dépend d'OpenAI, pas de {PRODUCT_NAME}.",
      "Un long brief se lit en plusieurs pages de 40 000 caractères au plus ; la façon dont ChatGPT traite une longue réponse n'est pas documentée.",
      SHARED.skillsLimit,
    ],
  },
  "le-chat": {
    title: "Le Chat",
    heading: "Utiliser {PRODUCT_NAME} avec Le Chat",
    lead: "Ajoutez {PRODUCT_NAME} comme connecteur dans Le Chat de Mistral (mode Work de Mistral Vibe) : votre Le Chat pourra lire les briefs que vous acceptez et en envoyer à vos contacts.",
    before: [
      {
        term: "Plans",
        detail:
          "Tous les plans qui proposent les connecteurs personnalisés, y compris Free. [À CONFIRMER]",
      },
      {
        term: "Qui l'ajoute",
        detail:
          "L'administrateur du compte : vous-même sur les plans Free, Pro et Student ; l'administrateur de l'organisation sur Team et Enterprise.",
      },
    ],
    steps: [
      {
        title:
          "Ouvrez la page Connecteurs, puis « + Add Connector » et l'onglet « Custom MCP Connector ». [À CONFIRMER]",
      },
      {
        title: "Nom {PRODUCT_NAME}, adresse du serveur :",
        address: true,
      },
      {
        title:
          "Choisissez « Connect » : Le Chat détecte la connexion OAuth. [À CONFIRMER]",
      },
      {
        title:
          "Le Chat ouvre la page {PRODUCT_NAME} « Relier Le Chat à votre compte » : vérifiez l'adresse e-mail affichée, puis « Autoriser l'accès ».",
      },
      {
        title: "Dites : « Lis mes messages {PRODUCT_NAME}. »",
      },
    ],
    confirmHeading: "Les confirmations de Le Chat",
    confirmBody: `Le Chat vous laisse choisir, fonction par fonction, entre une demande à chaque appel et « Toujours autoriser ». Gardez la demande à chaque appel pour les fonctions qui envoient ${SHARED.sendTools}.`,
    confirmHold:
      "Même si vous les autorisez toujours, {PRODUCT_NAME} retient tout envoi demandé après la lecture d'un message reçu jusqu'à votre confirmation sur ce site.",
    same: [
      "Vous acceptez chaque brief sur ce site avant que Le Chat puisse le lire.",
      "Le Chat reçoit le texte encadré et étiqueté comme contenu non vérifié.",
      "Après une lecture, tout envoi attend votre confirmation sur ce site.",
    ],
    limits: [
      "Ce que Le Chat fait du texte après l'avoir lu dépend de Mistral AI, pas de {PRODUCT_NAME}.",
      "Un long brief se lit en plusieurs pages de 40 000 caractères au plus ; la façon dont Le Chat traite une longue réponse n'est pas documentée.",
      SHARED.skillsLimit,
    ],
  },
};

// The connector address, built from the configured base and nothing else (T-11-17).
export function connectorAddress(env: Pick<Env, "PUBLIC_BASE_URL">): string {
  return `${env.PUBLIC_BASE_URL.replace(/\/+$/, "")}/mcp`;
}

function TextList(props: { items: readonly string[]; productName: string }) {
  return (
    <ul class="scope-list">
      {props.items.map((item) => (
        <li>{fr(fill(item, props.productName))}</li>
      ))}
    </ul>
  );
}

export interface AssistantsPageProps {
  env: AssistantsEnv;
  account: Pick<SessionUser, "id"> | null;
}

export function AssistantsHubPage(props: AssistantsPageProps) {
  const productName = props.env.PRODUCT_NAME;
  return (
    <Page
      title={HUB.title}
      productName={productName}
      shell="app"
      nav={{ signedIn: props.account !== null }}
      activeNav="installer"
    >
      <div class="flow-page">
        <h1>{fr(fill(HUB.heading, productName))}</h1>
        <p>{fr(fill(HUB.lead, productName))}</p>
        <Card heading={HUB.chatgpt.heading}>
          <p>{fr(HUB.chatgpt.body)}</p>
          <div class="actions">
            <Button variant="link" href="/assistants/chatgpt">
              {HUB.chatgpt.link}
            </Button>
          </div>
        </Card>
        <Card heading={HUB.lechat.heading}>
          <p>{fr(HUB.lechat.body)}</p>
          <div class="actions">
            <Button variant="link" href="/assistants/le-chat">
              {HUB.lechat.link}
            </Button>
          </div>
        </Card>
        <section class="flow-section">
          <h2>{HUB.unsupportedHeading}</h2>
          <TextList items={HUB.unsupported} productName={productName} />
        </section>
        <p class="caption">{fr(VOCABULARY_NOTE)}</p>
        <div class="actions">
          <Button variant="link" href="/installer">
            {fr(HUB.claudeLink)}
          </Button>
        </div>
      </div>
    </Page>
  );
}

export interface AssistantGuideProps extends AssistantsPageProps {
  kind: GuideKey;
}

function guideSteps(
  copy: AssistantGuideCopy,
  env: AssistantsEnv,
): readonly StepItem[] {
  const productName = env.PRODUCT_NAME;
  return copy.steps.map((step, index) => {
    let body: Child = null;
    if (step.address) {
      body = (
        <CopyField
          id="adresse-connecteur"
          label={SHARED.addressLabel}
          value={connectorAddress(env)}
          hint={SHARED.addressHint}
          rows={2}
          copy
          copyWhat={SHARED.addressWhat}
        />
      );
    }
    return {
      number: index + 1,
      title: fr(fill(step.title, productName)),
      done: false,
      body,
    };
  });
}

// The D174 / D175 skeleton fed by a per-assistant copy object: composition of the existing
// components only (D180), one h1, an h2 per section, the steps as an ordered list.
export function AssistantGuidePage(props: AssistantGuideProps) {
  const { env, kind } = props;
  const copy = GUIDES[kind];
  const productName = env.PRODUCT_NAME;
  return (
    <Page
      title={copy.title}
      productName={productName}
      shell="app"
      nav={{ signedIn: props.account !== null }}
      activeNav="installer"
    >
      <div class="flow-page">
        <h1>{fr(fill(copy.heading, productName))}</h1>
        <p>{fr(fill(copy.lead, productName))}</p>
        <section class="flow-section">
          <h2>{SHARED.beforeHeading}</h2>
          <DefinitionList
            items={copy.before.map((row) => ({
              term: fr(row.term),
              detail: fr(fill(row.detail, productName)),
            }))}
          />
        </section>
        <section class="flow-section">
          <h2>{SHARED.stepsHeading}</h2>
          <Steps items={guideSteps(copy, env)} />
        </section>
        <section class="flow-section">
          <h2>{copy.confirmHeading}</h2>
          <p>{fr(fill(copy.confirmBody, productName))}</p>
          <p>{fr(fill(copy.confirmHold, productName))}</p>
        </section>
        <section class="flow-section">
          <h2>{SHARED.sameHeading}</h2>
          <TextList items={copy.same} productName={productName} />
        </section>
        <section class="flow-section">
          <h2>{SHARED.limitsHeading}</h2>
          <TextList items={copy.limits} productName={productName} />
        </section>
        <p class="caption">{fr(VOCABULARY_NOTE)}</p>
        <div class="actions">
          <Button variant="link" href="/appareils">
            {SHARED.connectedLink}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// The entry paragraph of the invited person's first steps and of the invitation landing (D177), the
// same words on both pages: one sentence and one link, placed after the existing guidance. Each page
// renders its own paragraph with the link to /assistants; the words live here, once.
const OTHER_ASSISTANTS_ENTRY = {
  text: "Votre assistant n'est pas Claude ? {PRODUCT_NAME} marche aussi avec ChatGPT et Le Chat.",
  link: "Voir les autres assistants",
} as const;

export function otherAssistantsEntryText(productName: string): string {
  return fr(fill(OTHER_ASSISTANTS_ENTRY.text, productName));
}

export const OTHER_ASSISTANTS_LINK = OTHER_ASSISTANTS_ENTRY.link;

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

// A broken session lookup reads as signed out: these pages are public and never fail on it.
async function sessionOf(c: Ctx): Promise<SessionUser | null> {
  try {
    return await readSession(c.env, c.req.raw);
  } catch {
    return null;
  }
}

export async function assistantsHubGet(c: Ctx): Promise<Response> {
  const account = await sessionOf(c);
  return renderPage(AssistantsHubPage({ env: c.env, account }));
}

// An unknown key is the existing 404 page (the routes are fixed, so only a caller bug reaches it).
export async function assistantGuideGet(
  c: Ctx,
  key: string,
): Promise<Response> {
  const account = await sessionOf(c);
  if (key !== "chatgpt" && key !== "le-chat") {
    return renderStatus(404, c.env.PRODUCT_NAME, {
      shell: "app",
      nav: { signedIn: account !== null },
    });
  }
  return renderPage(AssistantGuidePage({ env: c.env, account, kind: key }));
}
