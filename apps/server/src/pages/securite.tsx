// Public confidentiality page, served at /securite and /security (same handler, no redirect).
// Tense rule for every sentence: either it describes a mechanism the phase-1 deployment
// delivers, in the present tense, or it is written in the future tense. Phase 1 stores no
// message and encrypts no message content, so nothing about messages is stated in the present.
import { CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import { Card } from "../ui/components.tsx";
import { type NavState, Page, renderPage } from "../ui/page.tsx";

interface Section {
  title: string;
  paragraphs: string[];
  quote?: true;
}

function sections(productName: string): Section[] {
  return [
    {
      title: "Où en est le service",
      paragraphs: [
        "Le service est en phase de test : il ne stocke encore aucun message. Il sert seulement à vérifier la connexion avec Claude.",
      ],
    },
    {
      title: "Notre promesse",
      paragraphs: [CONFIDENTIALITY_STATEMENT_FR],
      quote: true,
    },
    {
      title: "Ce que le service verra",
      paragraphs: [
        "Quand l'envoi de messages ouvrira, notre serveur traitera le texte en mémoire au moment où votre Claude l'envoie ou le lit. Anthropic le verra aussi, puisque Claude le lit. Nous n'annoncerons jamais plus que cela.",
      ],
    },
    {
      title: "Ce que nous ne faisons pas",
      paragraphs: [
        "Nous ne journalisons que des métadonnées techniques, jamais de contenu. La conservation des journaux proposée par notre hébergeur (Workers Logs) est désactivée et le service n'exporte ses journaux vers aucun stockage.",
        "Aucune publicité n'apparaît dans les résultats de nos outils. Aucun outil du service ne lit l'historique de vos conversations.",
        "Aucune action ne sera jamais déclenchée automatiquement à l'arrivée d'un message.",
      ],
    },
    {
      title: "Où sont vos données",
      paragraphs: [
        "Base de données et stockage de fichiers : créés dans la juridiction Union européenne de l'hébergeur.",
        "Journaux : Workers Logs désactivés, aucun export ; le flux wrangler tail n'est pas stocké par le service.",
        "Le registre des connexions, un stockage clé-valeur mondial chez l'hébergeur, ne contient que des jetons hachés, l'enregistrement des applications Claude connectées et un identifiant de compte opaque : aucune adresse e-mail, aucun nom, aucun contenu.",
      ],
    },
    {
      title: "Qui sommes-nous",
      paragraphs: [
        `${productName} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
        "Contact : le porteur du projet, dont l'adresse est communiquée aux testeurs invités.",
      ],
    },
  ];
}

// hono/jsx escapes every interpolated string.
function SecuritePage(props: { productName: string; nav?: NavState }) {
  const { productName } = props;
  return (
    <Page
      title="Sécurité et confidentialité"
      productName={productName}
      shell="app"
      nav={props.nav}
      activeNav="securite"
    >
      <article class="prose">
        <header>
          <h1>{`Sécurité et confidentialité — ${productName}`}</h1>
        </header>
        {sections(productName).map((section) => (
          <section>
            <h2>{section.title}</h2>
            {section.quote ? (
              <Card>
                <blockquote>{section.paragraphs[0]}</blockquote>
              </Card>
            ) : (
              section.paragraphs.map((paragraph) => <p>{paragraph}</p>)
            )}
          </section>
        ))}
      </article>
    </Page>
  );
}

export function renderSecuritePage(
  productName: string,
  nav?: NavState,
): Promise<Response> {
  return renderPage(SecuritePage({ productName, nav }));
}
