// The landing page of the public site (plan 07-02, UI-SPEC P55). The hero (§ 1) and the product in
// situation (§ 2, plan 07-07); the other sections are added to this file by the following plans.
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import type { Context } from "hono";
import { fmtDuration, TAINT_TTL_MS } from "../core/policy/egress.ts";
import { Button, Icon } from "../ui/components.tsx";
import { FigFiable, FigSimple, FigSur } from "../ui/figures.tsx";
import { fr } from "../ui/page.tsx";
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

export function LandingPage(props: {
  productName: string;
  publicBaseUrl: string;
}) {
  const { productName, publicBaseUrl } = props;
  return (
    <SitePage
      title={fr(`${productName} : envoyez un brief d'un Claude à l'autre`)}
      robots="index, follow"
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
    </SitePage>
  );
}

export async function landingGet(c: Context<{ Bindings: Env }>) {
  return renderSite(
    <LandingPage
      productName={c.env.PRODUCT_NAME}
      publicBaseUrl={c.env.PUBLIC_BASE_URL.replace(/\/+$/, "")}
    />,
    { status: 200 },
  );
}
