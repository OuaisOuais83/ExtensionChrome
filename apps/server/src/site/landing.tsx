// The landing page of the public site (plan 07-02, UI-SPEC P55). The hero (§ 1) and the product in
// situation (§ 2, plan 07-07); the other sections are added to this file by the following plans.
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import type { Context } from "hono";
import type { Child } from "hono/jsx";
import { invitationsOpen } from "../core/invite/config.ts";
import { fmtDuration, TAINT_TTL_MS } from "../core/policy/egress.ts";
import { MESSAGE_TTL_MS } from "../core/send-message.ts";
import { FREE_PLAN_SENTENCE } from "../pages/installer.tsx";
import { Button, Icon } from "../ui/components.tsx";
import { FigFiable, FigSimple, FigSur } from "../ui/figures.tsx";
import { fmtInt, fr } from "../ui/page.tsx";
import { DemoStage } from "./demo.tsx";
import { renderSite, SitePage } from "./layout.tsx";

// The pillars of § 3: a figure, a title and one sentence each. « Sûr » names the product, so it is
// built from the name given by the environment, like every other sentence of the page.
function Pillars(props: { productName: string }) {
  const { productName } = props;
  return (
    <section class="section pillars" aria-labelledby="piliers-titre">
      <div class="section-head">
        <h2 id="piliers-titre">
          {fr("Simple à envoyer, fiable à l'arrivée, sûr à ouvrir")}
        </h2>
      </div>
      <div>
        <article class="pillar">
          <FigSimple />
          <h3>Simple</h3>
          <p>
            {fr(
              "Dites « envoie ce brief à Paul » à votre Claude. Pas de fichier à exporter, pas de lien à copier.",
            )}
          </p>
        </article>
        <article class="pillar">
          <FigFiable />
          <h3>Fiable</h3>
          <p>
            {fr(
              "Paul reçoit exactement le texte envoyé, avec une empreinte pour le vérifier. Vous voyez s'il est livré, accepté, puis transmis à son Claude.",
            )}
          </p>
        </article>
        <article class="pillar">
          <FigSur />
          <h3>Sûr</h3>
          <p>
            {fr(
              `Paul voit qui l'envoie avant de l'ouvrir. ${productName} remet le brief à son Claude étiqueté « contenu non vérifié », et retient tout envoi demandé depuis son compte après cette lecture jusqu'à sa confirmation.`,
            )}
          </p>
        </article>
      </div>
    </section>
  );
}

const STEPS: readonly { title: string; body: string }[] = [
  {
    title: "Créez votre compte et reliez votre Claude",
    body: "Un compte sans mot de passe, puis le connecteur à ajouter dans Claude. Le guide d'installation montre chaque étape.",
  },
  {
    title: "Ajoutez vos contacts",
    body: "Vous envoyez un lien d'invitation, la personne l'accepte, vous confirmez. Seuls les contacts confirmés des deux côtés échangent des briefs.",
  },
  {
    title: "Demandez à votre Claude d'envoyer",
    body: "« Envoie ce brief à Paul. » Paul voit le message arriver, l'accepte, puis demande à son Claude de le lire.",
  },
];

// § 4: the anchor of the hero button. The steps are titled by their verb and numbered in the DOM.
function HowItWorks(props: { publicBaseUrl: string }) {
  return (
    <section
      class="section"
      id="comment-ca-marche"
      aria-labelledby="comment-titre"
    >
      <div class="section-head">
        <h2 id="comment-titre">Comment ça marche</h2>
      </div>
      <ol class="how-steps">
        {STEPS.map((step, index) => (
          <li class="how-step">
            <span class="how-num">{index + 1}</span>
            <h3>{fr(step.title)}</h3>
            <p>{fr(step.body)}</p>
          </li>
        ))}
      </ol>
      <p>
        <a href={`${props.publicBaseUrl}/installer`}>
          Lire le guide d'installation
        </a>
      </p>
    </section>
  );
}

// § 5: what protects the recipient. Every number and the statement come from the code that
// enforces them (D110): the window from TAINT_TTL_MS, the last sentence from the shared statement.
function Trust(props: { productName: string; publicBaseUrl: string }) {
  const { productName } = props;
  const items: string[] = [
    "Seuls les contacts confirmés des deux côtés peuvent vous écrire.",
    "Avant d'accepter, vous voyez l'adresse vérifiée de l'expéditeur et la taille du message, jamais le texte.",
    `${productName} remet chaque brief à votre Claude encadré et étiqueté comme contenu non vérifié, séparé de vos propres demandes.`,
    `Pendant ${fmtDuration(TAINT_TTL_MS)} après la lecture d'un brief, ${productName} retient tout envoi demandé depuis votre compte jusqu'à votre confirmation sur une page de ${productName}.`,
  ].map(fr);
  // The statement is quoted as it is written in the shared package, spaces included.
  items.push(CONFIDENTIALITY_STATEMENT_FR);
  return (
    <section
      class="section trust"
      id="securite"
      aria-labelledby="securite-titre"
    >
      <div class="section-head">
        <h2 id="securite-titre">Ce qui protège le Claude de Paul</h2>
        <p>
          {fr(
            `Un brief vient de quelqu'un d'autre. ${productName} le traite comme tel, de l'envoi à la lecture.`,
          )}
        </p>
      </div>
      <ul class="trust-list">
        {items.map((text) => (
          <li>
            <Icon name="check" />
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <p>
        <a href={`${props.publicBaseUrl}/securite`}>
          Tout lire sur la page Sécurité
        </a>
      </p>
    </section>
  );
}

// Whether the Free-plan sentence may be shown in the first answer of the questions (D110, decision
// B10). False until the PLAT-01 measurement of a real Free account is recorded in the SPIKE-LOG;
// that entry is what flips this constant, in the same commit. While it is false the sentence is
// absent from the page, never shown with a placeholder.
export const FREE_PLAN_CONFIRMED = false;

const DAY_MS = 24 * 3600 * 1000;

// A hyphenated word (« reste-t-il », « doit-elle ») never breaks at its hyphen: Geist has no
// non-breaking hyphen (U+2011), so the word sits in a no-wrap span (review fix 8).
function keepHyphenated(text: string): Child[] {
  return text.split(/(\p{L}+(?:-\p{L}+)+)/u).flatMap((part, index): Child[] => {
    if (part === "") return [];
    return index % 2 === 1 ? [<span class="nobr">{part}</span>] : [part];
  });
}

// One question of the list: the disclosure markup of the app (details.details), with the question
// as an h3 inside the summary so that it sits in the outline of the page.
function FaqItem(props: { question: string; children?: Child }) {
  return (
    <details class="details">
      <summary>
        <h3>{keepHyphenated(fr(props.question))}</h3>
        <Icon name="chevron-down" />
      </summary>
      <div class="details-body">{props.children}</div>
    </details>
  );
}

// § 6. The answers say what HopBrief does on its server and nothing about how Claude behaves; the
// variable ones follow the real flags and constants (D110, D116).
function Questions(props: {
  productName: string;
  publicBaseUrl: string;
  invitationsOpen: boolean;
  freePlanConfirmed: boolean;
}) {
  const { productName } = props;
  return (
    <section
      class="section faq"
      id="questions"
      aria-labelledby="questions-titre"
    >
      <div class="section-head">
        <h2 id="questions-titre">Questions fréquentes</h2>
      </div>
      <div>
        <FaqItem question="Quel abonnement Claude faut-il ?">
          <p>
            {fr(
              `${productName} s'ajoute à Claude comme connecteur personnalisé.`,
            )}
            {props.freePlanConfirmed ? ` ${FREE_PLAN_SENTENCE}` : ""}
            {" Le "}
            <a href={`${props.publicBaseUrl}/installer`}>
              guide d'installation
            </a>
            {" indique comment l'ajouter selon votre situation."}
          </p>
        </FaqItem>
        <FaqItem question="Mon contact utilise ChatGPT ou Le Chat : ça marche ?">
          <p>
            {fr(
              `Oui, avec ChatGPT Business, Enterprise ou Edu sur le web, et avec Le Chat de Mistral. Les protections sont les mêmes, car elles sont sur le serveur de ${productName}. Copilot et Gemini ne sont pas encore pris en charge.`,
            )}{" "}
            <a href={`${props.publicBaseUrl}/assistants`}>Voir les guides</a>
          </p>
        </FaqItem>
        <FaqItem question="La personne doit-elle avoir un compte ?">
          <p>
            {fr(
              props.invitationsOpen
                ? "Non. Si elle n'a pas de compte, vous recevez un lien à lui transmettre. Elle prouve son adresse, accepte, et lit le brief dans son Claude ou sur le web."
                : "Oui, pour l'instant : vous échangez avec vos contacts confirmés. L'envoi à une personne sans compte, par lien d'invitation, ouvrira plus tard.",
            )}
          </p>
        </FaqItem>
        <FaqItem question={`${productName} peut-il lire mes conversations ?`}>
          <p>
            {fr(
              `Non. ${productName} ne reçoit que ce que vous demandez à votre Claude d'envoyer, et ce que vos contacts vous envoient. Il n'a pas accès à vos autres conversations.`,
            )}
          </p>
        </FaqItem>
        <FaqItem question="Et si un brief contient des instructions piégées ?">
          <p>
            {fr(
              `${productName} remet le brief au Claude du destinataire étiqueté comme contenu non vérifié, et retient tout envoi demandé depuis son compte après cette lecture jusqu'à sa confirmation. Aucune protection n'est parfaite : la page Sécurité détaille ce qui est couvert et ce qui ne l'est pas.`,
            )}
          </p>
        </FaqItem>
        <FaqItem question="Combien de temps un brief reste-t-il disponible ?">
          <p>
            {fr(
              `${fmtInt(MESSAGE_TTL_MS / DAY_MS)} jours après l'envoi, puis il expire. Tant que le destinataire ne l'a pas transmis à son Claude, vous pouvez aussi le rappeler.`,
            )}
          </p>
        </FaqItem>
        <FaqItem question="Combien ça coûte ?">
          <p>{fr("Pendant la phase de test, l'envoi n'est pas facturé.")}</p>
        </FaqItem>
        <FaqItem question={`${productName} est-il un produit d'Anthropic ?`}>
          <p>
            {fr(
              `Non. ${productName} fonctionne avec Claude, mais n'est pas affilié à Anthropic.`,
            )}
          </p>
        </FaqItem>
      </div>
    </section>
  );
}

// § 7: the page closes on one secondary call; the hero keeps the only accent-filled button.
function Closing(props: { publicBaseUrl: string }) {
  return (
    <section class="section closing" aria-labelledby="closing-titre">
      <h2 id="closing-titre">Le prochain brief part de votre Claude.</h2>
      <Button
        variant="secondary"
        href={`${props.publicBaseUrl}/connexion?next=/installer`}
      >
        Créer un compte
      </Button>
    </section>
  );
}

// The meta description of the landing (UI-SPEC « Landing (P55) »); the same words feed og:description.
export const LANDING_DESCRIPTION_FR =
  "Dites à votre Claude d'envoyer un brief à un contact. Il arrive dans le Claude de cette personne, tel quel, après son accord. Fonctionne avec Claude, non affilié à Anthropic.";

export function LandingPage(props: {
  productName: string;
  publicBaseUrl: string;
  // The canonical URL of the landing: the configured site base and « / » (landingGet always gives it).
  canonical?: string;
  // Whether invitation by link is open (invitationsOpen(env)): the second answer follows it.
  invitationsOpen: boolean;
  freePlanConfirmed?: boolean;
}) {
  const { productName, publicBaseUrl } = props;
  const freePlanConfirmed = props.freePlanConfirmed ?? FREE_PLAN_CONFIRMED;
  return (
    <SitePage
      title={fr(`${productName} : envoyez un brief d'un Claude à l'autre`)}
      robots="index, follow"
      kind="landing"
      description={fr(LANDING_DESCRIPTION_FR)}
      canonical={props.canonical}
      productName={productName}
      publicBaseUrl={publicBaseUrl}
    >
      <section class="hero" aria-labelledby="hero-titre">
        <h1 id="hero-titre" class="hero-title">
          {fr("Envoyez un brief de votre Claude à celui de Paul.")}
        </h1>
        <p class="hero-lead">
          {fr(
            "Sans fichier .md copié-collé, sans mail, sans Drive : vous le demandez à votre Claude, et Paul le retrouve dans le sien après l'avoir accepté.",
          )}
        </p>
        <div class="hero-actions">
          <Button
            variant="primary"
            href={`${publicBaseUrl}/connexion?next=/installer`}
          >
            Créer un compte
          </Button>
          <Button variant="secondary" href="#comment-ca-marche">
            Voir comment ça marche
          </Button>
        </div>
        <p class="hero-note">
          {fr(
            "Se branche sur Claude comme un connecteur : ni extension, ni terminal.",
          )}
        </p>
      </section>
      <section class="section" aria-labelledby="demo-legende">
        <DemoStage productName={productName} />
      </section>
      <Pillars productName={productName} />
      <HowItWorks publicBaseUrl={publicBaseUrl} />
      <Trust productName={productName} publicBaseUrl={publicBaseUrl} />
      <Questions
        productName={productName}
        publicBaseUrl={publicBaseUrl}
        invitationsOpen={props.invitationsOpen}
        freePlanConfirmed={freePlanConfirmed}
      />
      <Closing publicBaseUrl={publicBaseUrl} />
    </SitePage>
  );
}

export async function landingGet(c: Context<{ Bindings: Env }>) {
  return renderSite(
    <LandingPage
      productName={c.env.PRODUCT_NAME}
      publicBaseUrl={c.env.PUBLIC_BASE_URL.replace(/\/+$/, "")}
      canonical={`${c.env.SITE_BASE_URL.replace(/\/+$/, "")}/`}
      invitationsOpen={invitationsOpen(c.env)}
    />,
    { status: 200 },
  );
}
