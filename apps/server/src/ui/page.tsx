// One shared page implementation for every HTML page of the service: the head contract, the
// shell (app or focus), the header set, and later the status pages. Pages run under a CSP that
// allows same-origin stylesheet, fonts and images only, so nothing here may emit a style
// attribute, a style element or an inline script.
//
// One documented exception (plan 04.1-06, UI-SPEC D81, research Pattern 4): /notifications loads
// the single same-origin file /assets/push/activer.js through the Page `script` prop, deferred,
// under CSP_NOTIFICATIONS. The prop's type is that one literal, there is no inline code and no
// nonce, and every other page keeps CSP_PAGE and carries no script element.
//
// The second exception (plan 08-06, UI-SPEC D127-D131, decision C12): the copy script
// /assets/copier.js. No route asks for it. renderPage looks at the rendered markup: when it holds a
// copy button (the marker the CopyButton component writes) the response gets CSP_COPY and exactly
// one deferred script element before </body>; any other page keeps its policy and has no script.
// A page that holds a copy button and also asks for another policy is a programming error and
// throws. Third-party text cannot spell the marker: hono escapes < and " in text and attributes.
// Plan 08-07 proves the policy route by route.
import type { Child } from "hono/jsx";
import { BrandMark } from "./brand.tsx";
import { Button } from "./components.tsx";
import { currentConnectedCount, currentPendingCount } from "./nav-context.ts";
import {
  currentSiteLinks,
  currentTheme,
  currentThemeSwitch,
  ThemeMeta,
  ThemeSwitch,
} from "./theme.tsx";

export const CSP_PAGE =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

// No form-action directive on purpose: Chrome applies it to the redirect that follows the
// submit of the consent form, and that redirect goes to the client callback.
export const CSP_AUTHORIZE =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'";

// The page policy plus what the opt-in script of /notifications needs and nothing else: itself
// (script-src), the subscription POST (connect-src) and the service worker file (worker-src). No
// Trusted Types directive: registering a worker takes a plain URL (research A6). Used by one route.
export const CSP_NOTIFICATIONS = `${CSP_PAGE}; script-src 'self'; connect-src 'self'; worker-src 'self'`;

// The page policy plus the one same-origin copy script, nothing else (no connect-src: the script
// makes no request). worker-src 'none' (quick task M1 hardening): without it worker-src falls back
// to script-src 'self', so a same-origin script (activer.js, the push sw.js) could register a
// service worker from a copy page. Never asked for by a route: renderPage picks it from the content.
export const CSP_COPY = `${CSP_PAGE}; script-src 'self'; worker-src 'none'`;

export const COPY_SCRIPT_TAG =
  '<script src="/assets/copier.js" defer=""></script>';

// The opening tag of a copy button, as CopyButton renders it.
const COPY_BUTTON = /<button\b[^>]*\sdata-copier="/;

export type CspKind = "page" | "authorize" | "notifications";

function policyOf(kind: CspKind | undefined): string {
  if (kind === "authorize") {
    return CSP_AUTHORIZE;
  }
  return kind === "notifications" ? CSP_NOTIFICATIONS : CSP_PAGE;
}

export interface HeaderOptions {
  base?: Headers;
  csp?: CspKind;
  retryAfter?: number;
}

// Merged over `base`: the OAuth library's consent cookie headers arrive that way.
export function pageHeaders(options: HeaderOptions = {}): Headers {
  const headers = new Headers(options.base);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Content-Security-Policy", policyOf(options.csp));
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
  csp?: CspKind;
  retryAfter?: number;
}

export async function renderPage(
  node: { toString(): string | Promise<string> },
  init: RenderInit = {},
): Promise<Response> {
  let html = await Promise.resolve(node.toString());
  const copy = COPY_BUTTON.test(html);
  if (copy && init.csp !== undefined && init.csp !== "page") {
    throw new Error("copy_with_other_csp");
  }
  if (copy) {
    const end = html.lastIndexOf("</body>");
    if (end < 0) {
      throw new Error("copy_without_body");
    }
    html = `${html.slice(0, end)}${COPY_SCRIPT_TAG}${html.slice(end)}`;
  }
  const headers = pageHeaders({
    base: init.headers,
    csp: init.csp,
    retryAfter: init.retryAfter,
  });
  if (copy) {
    headers.set("Content-Security-Policy", CSP_COPY);
  }
  return new Response(`<!doctype html>${html}`, {
    status: init.status ?? 200,
    headers,
  });
}

// French typography for new strings: a no-break space (U+00A0, never U+202F which the font
// lacks) before : ; ! ? » and after «. Not applied to the locked Phase 1 strings (UI-SPEC D11).
export function fr(text: string): string {
  return text.replace(/ (?=[:;!?»])/g, " ").replace(/(?<=«) /g, " ");
}

// The non-affiliation sentence of the app footer (locked phase-2 wording). The public site keeps the
// brief's short sentence per D108 (review pass 2, 2026-12-02, reverses pass 1's unification).
export function affiliationSentence(productName: string): string {
  return fr(
    `${productName} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
  );
}

export type NavKey =
  | "messages"
  | "envoyes"
  | "envois"
  | "contacts"
  | "installer"
  | "appareils"
  | "securite"
  | "connexion";

// Dates and times of the phase-3 pages, in Paris time. Geist has no U+202F (UI-SPEC D21), which
// Intl may emit before an am/pm marker or as a thousands separator: it becomes U+00A0.
const PARIS = "Europe/Paris";
const DAY_FORMAT = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeZone: PARIS,
});
const TIME_FORMAT = new Intl.DateTimeFormat("fr-FR", {
  timeStyle: "short",
  timeZone: PARIS,
});

function noNarrowSpace(text: string): string {
  return text.replaceAll("\u202f", "\u00a0");
}

// The one day formatter of every page (review fix 5): French writes the first day of a month as
// an ordinal, « 1er décembre 2026 », which Intl does not do.
export function fmtDay(ms: number): string {
  return noNarrowSpace(
    DAY_FORMAT.formatToParts(new Date(ms))
      .map((part) =>
        part.type === "day" && part.value === "1" ? "1er" : part.value,
      )
      .join(""),
  );
}

export function fmtTime(ms: number): string {
  return noNarrowSpace(TIME_FORMAT.format(new Date(ms)));
}

// Integers with U+00A0 between the thousands (UI-SPEC D21): Intl would emit U+202F, which Geist
// does not contain.
export function fmtInt(value: number): string {
  const digits = String(Math.abs(Math.trunc(value)));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  return value < 0 ? `-${grouped}` : grouped;
}

// French agreement: zero and one take the singular.
export function plural(
  count: number,
  singular: string,
  pluralForm: string,
): string {
  return Math.abs(count) < 2 ? singular : pluralForm;
}

export interface NavState {
  signedIn: boolean;
}

interface NavItem {
  key: NavKey | "deconnexion";
  href: string;
  label: string;
  when: "always" | "signedIn" | "signedOut";
  // A state-changing item is a POST form with a link-style button, never a plain link.
  method?: "post";
}

// Data list in the UI-SPEC order. The sign-in link and the sign-out form come last.
export const NAV_ITEMS: readonly NavItem[] = [
  { key: "messages", href: "/messages", label: "Messages", when: "signedIn" },
  {
    key: "envoyes",
    href: "/envois",
    label: "Messages envoyés",
    when: "signedIn",
  },
  { key: "contacts", href: "/contacts", label: "Contacts", when: "signedIn" },
  { key: "installer", href: "/installer", label: "Installer", when: "always" },
  {
    key: "appareils",
    href: "/appareils",
    label: "Claudes connectés",
    when: "signedIn",
  },
  { key: "securite", href: "/securite", label: "Sécurité", when: "always" },
  {
    key: "connexion",
    href: "/connexion",
    label: "Se connecter",
    when: "signedOut",
  },
  {
    key: "deconnexion",
    href: "/deconnexion",
    label: "Se déconnecter",
    when: "signedIn",
    method: "post",
  },
];

export interface PageProps {
  title: string;
  productName: string;
  shell: "app" | "focus";
  nav?: NavState;
  activeNav?: NavKey;
  // The one script of the site: set by /notifications only, under CSP_NOTIFICATIONS.
  script?: "/assets/push/activer.js";
  // Where the theme form of the footer sends the person back to; the page's own path when absent.
  // A page that must not echo the requested path (the status pages) sets « / ».
  themeRetour?: string;
  children?: Child;
}

// The conditional item of UI-SPEC D26: present only while at least one held send waits, so the
// nav carries no empty-state clutter. The count comes from the request-scoped context (null when
// the lookup failed or there is none), never from the page that renders.
function pendingNavItem(count: number | null): NavItem | null {
  if (count === null || count < 1) {
    return null;
  }
  return {
    key: "envois",
    href: "/envois-en-attente",
    label: `Envois en attente (${count})`,
    when: "signedIn",
  };
}

function visibleNavItems(nav: NavState | undefined): NavItem[] {
  const signedIn = nav?.signedIn ?? false;
  // « Installer » leaves the signed-in nav once a Claude is connected (UI-SPEC D47, decision P9).
  // A count that is unknown (null) keeps it: fail visible.
  const connected = signedIn && (currentConnectedCount() ?? 0) > 0;
  const items = NAV_ITEMS.filter(
    (item) =>
      !(connected && item.key === "installer") &&
      (item.when === "always" ||
        (item.when === "signedIn" ? signedIn : !signedIn)),
  );
  const pending = signedIn ? pendingNavItem(currentPendingCount()) : null;
  if (pending === null) {
    return items;
  }
  // Right after the sent-messages item (UI-SPEC D47).
  const at = items.findIndex((item) => item.key === "envoyes");
  items.splice(at + 1, 0, pending);
  return items;
}

export function Page(props: PageProps) {
  const { productName } = props;
  const theme = currentTheme();
  // The theme form (D114): the app shell only, and only where the request context allows it (a GET
  // that is not a one-time page). The focus shell and any page answering a POST never carry it.
  const themeSwitch = props.shell === "app" ? currentThemeSwitch() : null;
  // The legal notice link (D108, B7): only while the four publisher values are filled, the same
  // condition that lets the public site be routed, so the footer never points at a page that does
  // not answer yet. The base comes from the SITE_BASE_URL variable and nowhere else.
  const site = currentSiteLinks();
  return (
    <html lang="fr" data-theme={theme}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <ThemeMeta theme={theme} />
        <meta name="robots" content="noindex" />
        <title>{`${props.title} — ${productName}`}</title>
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
        <header class="site-header">
          <div class="wrap wrap--wide">
            <a class="wordmark" href="/">
              <BrandMark />
              <span>{productName}</span>
            </a>
            {props.shell === "app" ? (
              <nav class="nav" aria-label="Navigation principale">
                <ul>
                  {visibleNavItems(props.nav).map((item) => (
                    <li>
                      {item.method === "post" ? (
                        <>
                          <span class="nav-sep" aria-hidden="true" />
                          <form method="post" action={item.href}>
                            <Button variant="link">{item.label}</Button>
                          </form>
                        </>
                      ) : (
                        <a
                          href={item.href}
                          class={
                            item.key === "connexion" ? "nav-cta" : undefined
                          }
                          aria-current={
                            item.key === props.activeNav ? "page" : undefined
                          }
                        >
                          {item.label}
                        </a>
                      )}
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
        {/* The footer closes the 40 rem content column, so it shares its edge (review pass 2); the
            header keeps the wide frame. */}
        <footer class="site-footer">
          <div class="wrap">
            <p>{affiliationSentence(productName)}</p>
            <div class="footer-links">
              <a href="/securite">Sécurité et confidentialité</a>
              {site?.legalLink ? (
                <a
                  href={`${site.siteBaseUrl.replace(/\/+$/, "")}/mentions-legales`}
                >
                  Mentions légales
                </a>
              ) : null}
            </div>
            {themeSwitch === null ? null : (
              <ThemeSwitch
                theme={themeSwitch.theme}
                retour={props.themeRetour ?? themeSwitch.retour}
              />
            )}
          </div>
        </footer>
        {props.script ? <script src={props.script} defer /> : null}
      </body>
    </html>
  );
}

export type StatusCode = 400 | 403 | 404 | 429 | 500 | 503;

interface StatusCopy {
  heading: string;
  body: string;
  action: string;
}

// A phase-3 page may carry its own copy. With `actionPost` the action is a POST form button
// (sign out and come back to `next`, which the caller took from an allow-list), otherwise a link.
export interface StatusCustomCopy {
  heading: string;
  body: string;
  action?: string;
  actionHref?: string;
  actionPost?: { path: string; next?: string };
}

// Fixed copy only (UI-SPEC "Error pages"): nothing from the request or from a library error
// ever reaches these pages.
const STATUS_COPY: Record<StatusCode, StatusCopy> = {
  400: {
    heading: "Cette demande n'est pas valide",
    body: "Vérifiez l'adresse de la page, ou recommencez depuis le début.",
    action: "Retour à l'installation",
  },
  403: {
    heading: "Cette action a été bloquée",
    body: "Par mesure de sécurité, elle doit être lancée depuis nos pages. Rechargez la page, puis recommencez.",
    action: "Retour à l'installation",
  },
  404: {
    heading: "Cette page n'existe pas",
    body: "L'adresse est peut-être incomplète.",
    action: "Aller à l'installation",
  },
  429: {
    heading: "Trop de tentatives",
    body: "Patientez quelques minutes avant de réessayer.",
    action: "Revenir à la page précédente",
  },
  500: {
    heading: "Une erreur est survenue de notre côté",
    body: "Réessayez dans un instant. Si elle continue, prévenez la personne qui vous a invité(e).",
    action: "Réessayer la page",
  },
  // Only the default copy of a closed feature: the invitation pages render their own body (P41).
  503: {
    heading: "Ce service n'est pas disponible pour le moment",
    body: "Réessayez plus tard.",
    action: "Aller à l'accueil",
  },
};

export interface StatusPageProps {
  status: StatusCode;
  productName: string;
  shell?: "app" | "focus";
  nav?: NavState;
  activeNav?: NavKey;
  // 429: the previous step of the flow; 500: omitted, an empty href reloads the same URL.
  actionHref?: string;
  // Fixed copy of a specific flow (the consent page): never request data or library text.
  copy?: StatusCustomCopy;
}

function defaultActionHref(status: StatusCode): string {
  if (status === 503) {
    return "/";
  }
  return status === 500 ? "" : "/installer";
}

export function StatusPage(props: StatusPageProps) {
  const { actionPost, actionHref, ...custom } = props.copy ?? {};
  const copy = { ...STATUS_COPY[props.status], ...custom };
  const href =
    actionHref ?? props.actionHref ?? defaultActionHref(props.status);
  return (
    <Page
      title={fr(copy.heading)}
      productName={props.productName}
      shell={props.shell ?? "app"}
      nav={props.nav}
      activeNav={props.activeNav}
      themeRetour="/"
    >
      <div class="status">
        <h1>{fr(copy.heading)}</h1>
        <p>{fr(copy.body)}</p>
        <div class="actions">
          {actionPost ? (
            <form method="post" action={actionPost.path}>
              {actionPost.next ? (
                <input type="hidden" name="next" value={actionPost.next} />
              ) : null}
              <Button variant="primary">{fr(copy.action)}</Button>
            </form>
          ) : (
            <Button variant="primary" href={href}>
              {fr(copy.action)}
            </Button>
          )}
        </div>
      </div>
    </Page>
  );
}

export interface StatusInit extends StatusPageProps {
  retryAfter?: number;
  csp?: "page" | "authorize";
  // The HTTP status of the answer when it is not the one of the copy: a phase-3 status page
  // (« C'est votre propre invitation ») is a normal 200 page that reuses the status layout.
  httpStatus?: number;
}

export async function renderStatus(
  status: StatusCode,
  productName: string,
  init: Omit<StatusInit, "status" | "productName"> = {},
): Promise<Response> {
  const retryAfter = status === 429 ? (init.retryAfter ?? 60) : undefined;
  return renderPage(
    StatusPage({
      status,
      productName,
      shell: init.shell,
      nav: init.nav,
      activeNav: init.activeNav,
      actionHref: init.actionHref,
      copy: init.copy,
    }),
    { status: init.httpStatus ?? status, retryAfter, csp: init.csp },
  );
}
