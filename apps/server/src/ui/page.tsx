// One shared page implementation for every HTML page of the service: the head contract, the
// shell (app or focus), the header set, and later the status pages. Pages run under a CSP that
// allows same-origin stylesheet, fonts and images only, so nothing here may emit a style
// attribute, a style element or a script element.
import type { Child } from "hono/jsx";

export const CSP_PAGE =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

// No form-action directive on purpose: Chrome applies it to the redirect that follows the
// submit of the consent form, and that redirect goes to the client callback.
export const CSP_AUTHORIZE =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'";

export interface HeaderOptions {
  base?: Headers;
  csp?: "page" | "authorize";
  retryAfter?: number;
}

// Merged over `base`: the OAuth library's consent cookie headers arrive that way.
export function pageHeaders(options: HeaderOptions = {}): Headers {
  const headers = new Headers(options.base);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set(
    "Content-Security-Policy",
    options.csp === "authorize" ? CSP_AUTHORIZE : CSP_PAGE,
  );
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Frame-Options", "DENY");
  if (options.retryAfter !== undefined) {
    headers.set("Retry-After", String(options.retryAfter));
  }
  return headers;
}

export interface RenderInit {
  status?: number;
  headers?: Headers;
  csp?: "page" | "authorize";
  retryAfter?: number;
}

export async function renderPage(
  node: { toString(): string | Promise<string> },
  init: RenderInit = {},
): Promise<Response> {
  const html = await Promise.resolve(node.toString());
  return new Response(`<!doctype html>${html}`, {
    status: init.status ?? 200,
    headers: pageHeaders({
      base: init.headers,
      csp: init.csp,
      retryAfter: init.retryAfter,
    }),
  });
}

// French typography for new strings: a no-break space (U+00A0, never U+202F which the font
// lacks) before : ; ! ? » and after «. Not applied to the locked Phase 1 strings (UI-SPEC D11).
export function fr(text: string): string {
  return text.replace(/ (?=[:;!?»])/g, " ").replace(/(?<=«) /g, " ");
}

export type NavKey = "installer" | "appareils" | "securite";

export interface NavState {
  signedIn: boolean;
}

interface NavItem {
  key: NavKey;
  href: string;
  label: string;
  when: "always" | "signedIn" | "signedOut";
}

// Data list in the UI-SPEC order; later plans insert their items. Sign-in and sign-out
// controls are not plain links and are added by the plans that own those routes.
export const NAV_ITEMS: readonly NavItem[] = [
  { key: "securite", href: "/securite", label: "Sécurité", when: "always" },
];

const THEME_COLOR_LIGHT = "#F1F6F6";
const THEME_COLOR_DARK = "#070C0C";

export interface PageProps {
  title: string;
  productName: string;
  shell: "app" | "focus";
  nav?: NavState;
  activeNav?: NavKey;
  children?: Child;
}

function visibleNavItems(nav: NavState | undefined): NavItem[] {
  const signedIn = nav?.signedIn ?? false;
  return NAV_ITEMS.filter(
    (item) =>
      item.when === "always" ||
      (item.when === "signedIn" ? signedIn : !signedIn),
  );
}

export function Page(props: PageProps) {
  const { productName } = props;
  return (
    <html lang="fr">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta
          name="theme-color"
          content={THEME_COLOR_LIGHT}
          media="(prefers-color-scheme: light)"
        />
        <meta
          name="theme-color"
          content={THEME_COLOR_DARK}
          media="(prefers-color-scheme: dark)"
        />
        <meta name="robots" content="noindex" />
        <title>{`${props.title} — ${productName}`}</title>
        <link rel="stylesheet" href="/assets/relay.css" />
        <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
      </head>
      <body>
        <a class="skip-link" href="#contenu">
          Aller au contenu
        </a>
        <header class="site-header">
          <div class="wrap">
            <a class="wordmark" href="/">
              {productName}
            </a>
            {props.shell === "app" ? (
              <nav class="nav" aria-label="Navigation principale">
                <ul>
                  {visibleNavItems(props.nav).map((item) => (
                    <li>
                      <a
                        href={item.href}
                        aria-current={
                          item.key === props.activeNav ? "page" : undefined
                        }
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            ) : null}
          </div>
        </header>
        <main id="contenu" tabindex={-1}>
          <div class="wrap">{props.children}</div>
        </main>
        <footer class="site-footer">
          <div class="wrap">
            <p>
              {fr(
                `${productName} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
              )}
            </p>
            <a href="/securite">Sécurité et confidentialité</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
