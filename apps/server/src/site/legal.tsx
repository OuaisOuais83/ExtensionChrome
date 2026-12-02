// The legal notice of the public site (plan 07-09; UI-SPEC D107, P57; decision B8).
//
// A French commercial page names its publisher, its publication director, its host and a contact
// (LCEN). The four publisher values come from the environment (LEGAL_PUBLISHER, LEGAL_ADDRESS,
// LEGAL_DIRECTOR, LEGAL_CONTACT_EMAIL) and are owner-only: this file never carries one. A value that
// is empty, still a {placeholder} or already the visible placeholder renders PLACEHOLDER_FR in its
// place, so the page shows exactly what is missing. The apex and www are not routed while one is
// unresolved (scripts/check-site-config.ts) and `check-site.ts --publish` refuses a page that still
// shows the placeholder after the deploy.
import type { Context } from "hono";
import { fr } from "../ui/page.tsx";
import {
  PLACEHOLDER_FR,
  publisherValues,
  unresolvedPublisherFields,
} from "./config.ts";
import { renderSite, SitePage } from "./layout.tsx";

// The host block. Deploy checklist, never page text (decision B8): check this address against
// Cloudflare's current legal notice when the apex is published (07-USER-SETUP.md step 1), and
// correct it here if it changed. The note « à vérifier à la publication » must not be rendered.
const HOST_FR =
  "Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, États-Unis.";

export interface PublisherDisplay {
  publisher: string;
  address: string;
  director: string;
  contactEmail: string;
  // True when the contact is a real address, so that it can be a mailto link.
  contactResolved: boolean;
}

// The values the page shows: each unresolved one replaced by the placeholder.
export function publisherDisplay(env: {
  LEGAL_PUBLISHER?: string;
  LEGAL_ADDRESS?: string;
  LEGAL_DIRECTOR?: string;
  LEGAL_CONTACT_EMAIL?: string;
}): PublisherDisplay {
  const values = publisherValues(env);
  const missing = new Set(unresolvedPublisherFields(env));
  const show = (field: Parameters<typeof missing.has>[0], value: string) =>
    missing.has(field) ? PLACEHOLDER_FR : value;
  return {
    publisher: show("LEGAL_PUBLISHER", values.publisher),
    address: show("LEGAL_ADDRESS", values.address),
    director: show("LEGAL_DIRECTOR", values.director),
    contactEmail: show("LEGAL_CONTACT_EMAIL", values.contactEmail),
    contactResolved: !missing.has("LEGAL_CONTACT_EMAIL"),
  };
}

export function LegalPage(props: {
  productName: string;
  // The application host base (the personal-data link goes to its security page).
  publicBaseUrl: string;
  // The canonical base of the site, no trailing slash.
  siteBaseUrl: string;
  publisher: PublisherDisplay;
}) {
  const { productName, publicBaseUrl, siteBaseUrl, publisher } = props;
  return (
    <SitePage
      title={fr(`Mentions légales : ${productName}`)}
      robots="index, follow"
      kind="legal"
      description={fr(
        `Éditeur, directeur de la publication, hébergeur et contact de ${productName}.`,
      )}
      canonical={`${siteBaseUrl}/mentions-legales`}
      productName={productName}
      publicBaseUrl={publicBaseUrl}
    >
      <h1>{fr("Mentions légales")}</h1>
      <section>
        <h2>{fr("Éditeur")}</h2>
        <p>
          {fr("Ce site est édité par ")}
          {publisher.publisher}, {publisher.address}.
        </p>
      </section>
      <section>
        <h2>{fr("Directeur de la publication")}</h2>
        <p>{publisher.director}</p>
      </section>
      <section>
        <h2>{fr("Hébergement")}</h2>
        <p>{HOST_FR}</p>
      </section>
      <section>
        <h2>{fr("Contact")}</h2>
        <p>
          {publisher.contactResolved ? (
            <a href={`mailto:${publisher.contactEmail}`}>
              {publisher.contactEmail}
            </a>
          ) : (
            publisher.contactEmail
          )}
        </p>
      </section>
      <section>
        <h2>{fr("Données personnelles")}</h2>
        <p>
          {fr(
            `Ce que ${productName} conserve, où et combien de temps : voir la `,
          )}
          <a href={`${publicBaseUrl}/securite`}>
            {fr("page Sécurité et confidentialité")}
          </a>
          .
        </p>
      </section>
      <section>
        <h2>{fr("Marques")}</h2>
        <p>
          {fr(
            `Claude est une marque d'Anthropic. ${productName} fonctionne avec Claude, mais n'est pas affilié à Anthropic.`,
          )}
        </p>
      </section>
    </SitePage>
  );
}

export async function legalGet(c: Context<{ Bindings: Env }>) {
  return renderSite(
    <LegalPage
      productName={c.env.PRODUCT_NAME}
      publicBaseUrl={c.env.PUBLIC_BASE_URL.replace(/\/+$/, "")}
      siteBaseUrl={c.env.SITE_BASE_URL.replace(/\/+$/, "")}
      publisher={publisherDisplay(c.env)}
    />,
    { status: 200 },
  );
}
