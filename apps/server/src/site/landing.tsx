// The landing page of the public site (plan 07-02, UI-SPEC P55). The hero (§ 1) and the product in
// situation (§ 2, plan 07-07); the other sections are added to this file by the following plans.
import type { Context } from "hono";
import { Button } from "../ui/components.tsx";
import { fr } from "../ui/page.tsx";
import { DemoStage } from "./demo.tsx";
import { renderSite, SitePage } from "./layout.tsx";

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
