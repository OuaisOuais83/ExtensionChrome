// The layout of the public site (plan 07-02, UI-SPEC « Landing shell »; decisions B3, B9): head,
// header with the brand and the main links, main, footer with the theme form. It reads nothing
// private: the theme comes from the request-scoped store, everything else from its props.
import type { Child } from "hono/jsx";
import { BrandMark } from "../ui/brand.tsx";
import { Button } from "../ui/components.tsx";
import { fr, renderPage } from "../ui/page.tsx";
import {
  currentSiteLinks,
  currentTheme,
  currentThemeSwitch,
  ThemeMeta,
  ThemeSwitch,
} from "../ui/theme.tsx";

export interface SitePageProps {
  // The whole document title.
  title: string;
  robots: "index, follow" | "noindex";
  // What the page is, which decides the class of its main element: the landing and the legal notice
  // have their own rules, a status page has none.
  kind?: "landing" | "legal" | "status";
  // The indexing head (D102), given together on the two public pages only: the description, the
  // canonical URL and the Open Graph set that derives from them and from the title. Never an image.
  description?: string;
  canonical?: string;
  // The path the theme form sends the person back to, when it must not be the current path.
  retour?: string;
  productName: string;
  publicBaseUrl: string;
  children?: Child;
}

// The five Open Graph tags of the public pages (D102). No preview image until a same-origin PNG exists.
function OpenGraph(props: {
  title: string;
  description: string;
  canonical: string;
}) {
  return (
    <>
      <meta property="og:title" content={props.title} />
      <meta property="og:description" content={props.description} />
      <meta property="og:url" content={props.canonical} />
      <meta property="og:type" content="website" />
      <meta property="og:locale" content="fr_FR" />
    </>
  );
}

export function SitePage(props: SitePageProps) {
  const { productName, publicBaseUrl } = props;
  const mainClass =
    props.kind === "landing" || props.kind === "legal" ? props.kind : undefined;
  const switcher = currentThemeSwitch();
  return (
    <html lang="fr" data-theme={currentTheme()}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <ThemeMeta theme={currentTheme()} />
        <meta name="robots" content={props.robots} />
        <title>{props.title}</title>
        {props.description === undefined ||
        props.canonical === undefined ? null : (
          <>
            <meta name="description" content={props.description} />
            <link rel="canonical" href={props.canonical} />
            <OpenGraph
              title={props.title}
              description={props.description}
              canonical={props.canonical}
            />
          </>
        )}
        <link
          rel="preload"
          href="/assets/fonts/geist-sans-1.9.2.woff2"
          as="font"
          type="font/woff2"
          crossorigin=""
        />
        <link rel="stylesheet" href="/assets/relay.css" />
        <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
      </head>
      <body>
        <a class="skip-link" href="#contenu">
          Aller au contenu
        </a>
        <header class="site-header site-header--landing">
          <div class="wrap wrap--wide">
            <a class="wordmark" href="/">
              <BrandMark />
              <span>{productName}</span>
            </a>
            <nav class="nav" aria-label="Navigation principale">
              <ul>
                <li>
                  <a href="/#comment-ca-marche">Comment ça marche</a>
                </li>
                <li>
                  <a href={`${publicBaseUrl}/securite`}>Sécurité</a>
                </li>
                <li>
                  <a href={`${publicBaseUrl}/connexion`}>Se connecter</a>
                </li>
                <li>
                  <a
                    href={`${publicBaseUrl}/connexion?next=/installer`}
                    class="nav-cta"
                  >
                    Créer un compte
                  </a>
                </li>
              </ul>
            </nav>
          </div>
        </header>
        <main id="contenu" class={mainClass} tabindex={-1}>
          <div class="wrap wrap--wide">{props.children}</div>
        </main>
        <footer class="site-footer">
          <div class="wrap wrap--wide">
            {/* Ft2 row 1 (D108): the logo and the brief's short sentence, side by side. The app
                footer keeps its locked phase-2 sentence (affiliationSentence). */}
            <div class="footer-brand">
              <a class="wordmark" href="/">
                <BrandMark />
                <span>{productName}</span>
              </a>
              <p>{fr("Fonctionne avec Claude. Non affilié à Anthropic.")}</p>
            </div>
            <div class="footer-links">
              <a href={`${publicBaseUrl}/securite`}>
                Sécurité et confidentialité
              </a>
              {(currentSiteLinks()?.legalLink ?? true) ? (
                <a href="/mentions-legales">Mentions légales</a>
              ) : null}
              <a href={`${publicBaseUrl}/connexion`}>Se connecter</a>
            </div>
            {switcher === null ? null : (
              <ThemeSwitch
                theme={switcher.theme}
                retour={props.retour ?? switcher.retour}
              />
            )}
          </div>
        </footer>
      </body>
    </html>
  );
}

const STATUS_COPY = {
  404: {
    heading: "Cette page n'existe pas",
    body: "L'adresse est peut-être incomplète.",
  },
  403: {
    heading: "Cette action a été bloquée",
    body: "Par mesure de sécurité, elle doit être lancée depuis nos pages. Rechargez la page, puis recommencez.",
  },
} as const;

// The 403 and 404 of the apex. Fixed copy: nothing from the request is ever rendered.
export function SiteStatusPage(props: {
  status: 403 | 404;
  productName: string;
  publicBaseUrl: string;
}) {
  const copy = STATUS_COPY[props.status];
  return (
    <SitePage
      title={fr(`${copy.heading} — ${props.productName}`)}
      robots="noindex"
      kind="status"
      retour="/"
      productName={props.productName}
      publicBaseUrl={props.publicBaseUrl}
    >
      <div class="status">
        <h1>{fr(copy.heading)}</h1>
        <p>{fr(copy.body)}</p>
        <div class="actions">
          <Button variant="primary" href="/">
            Retour à l'accueil
          </Button>
        </div>
      </div>
    </SitePage>
  );
}

// The page headers of every page, then what the public site changes: the answer depends on the
// theme cookie, so it is revalidated and varies on Cookie.
export async function renderSite(
  node: { toString(): string | Promise<string> },
  init: { status: number },
): Promise<Response> {
  const response = await renderPage(node, { status: init.status, csp: "page" });
  response.headers.set("Cache-Control", "no-cache");
  response.headers.set("Vary", "Cookie");
  return response;
}
