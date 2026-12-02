// The theme of the interface (plan 07-02, UI-SPEC D95 and D114; decisions B4, B5 and B6).
//
// The choice is a cookie and a form: three buttons post to /apparence, the answer is a 303 back to
// the same page, and the page renders the chosen theme on the root element. No JavaScript, no
// style attribute, nothing read from the session or the database. A visitor who never chose gets
// the dark theme.
//
// Three seams live here: the strict parse of the cookie, the request-scoped store that the site
// layout and (in 07-03) the application layout read, and the POST handler. Nothing in this file
// logs: the request log line carries the route template and the status.
import { AsyncLocalStorage } from "node:async_hooks";
import type { MiddlewareHandler } from "hono";
import { isSameOriginTo } from "../auth/internal.ts";
import { publisherResolved } from "../site/config.ts";

export type Theme = "sombre" | "clair" | "systeme";

export const THEMES: readonly { value: Theme; label: string }[] = [
  { value: "sombre", label: "Sombre" },
  { value: "clair", label: "Clair" },
  { value: "systeme", label: "Comme l'appareil" },
];

export const THEME_COOKIE = "apparence";

const DEFAULT_THEME: Theme = "sombre";

function isTheme(value: string | null | undefined): value is Theme {
  return THEMES.some((theme) => theme.value === value);
}

// The value of the first cookie named exactly « apparence » when it is one of the three themes,
// else the dark theme. Only the first cookie of that name counts: a later one never overrides it.
export function themeFromCookie(header: string | null | undefined): Theme {
  if (!header) {
    return DEFAULT_THEME;
  }
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at < 0 || part.slice(0, at).trim() !== THEME_COOKIE) {
      continue;
    }
    const value = part.slice(at + 1).trim();
    return isTheme(value) ? value : DEFAULT_THEME;
  }
  return DEFAULT_THEME;
}

export const THEME_COLOR = { sombre: "#070A0A", clair: "#F3F8F8" } as const;

// An absolute path of this site and nothing else: one slash, no second slash right after it, no
// query, no space, no scheme, at most 200 characters. A value that does not match goes to « / ».
export const RETOUR_PATTERN = /^\/(?!\/)[A-Za-z0-9/_-]{0,200}$/;

export function safeRetour(value: unknown): string {
  return typeof value === "string" && RETOUR_PATTERN.test(value) ? value : "/";
}

// The color-scheme meta and the theme-color meta (or two, for « Comme l'appareil »).
export function ThemeMeta(props: { theme: Theme }) {
  if (props.theme === "sombre") {
    return (
      <>
        <meta name="color-scheme" content="dark" />
        <meta name="theme-color" content={THEME_COLOR.sombre} />
      </>
    );
  }
  if (props.theme === "clair") {
    return (
      <>
        <meta name="color-scheme" content="light" />
        <meta name="theme-color" content={THEME_COLOR.clair} />
      </>
    );
  }
  return (
    <>
      <meta name="color-scheme" content="light dark" />
      <meta
        name="theme-color"
        content={THEME_COLOR.clair}
        media="(prefers-color-scheme: light)"
      />
      <meta
        name="theme-color"
        content={THEME_COLOR.sombre}
        media="(prefers-color-scheme: dark)"
      />
    </>
  );
}

interface ThemeContext {
  theme: Theme;
  switchable: boolean;
  retour: string;
  siteBaseUrl: string;
  legalLink: boolean;
}

const store = new AsyncLocalStorage<ThemeContext>();

// Pages whose GET has a one-time effect: the form must not send the person back to them (D114).
// The first is P12a, the display of a one-time invitation link; 07-01 recorded no other.
const ONE_TIME_PATTERNS: readonly RegExp[] = [
  /^\/contacts\/invitations\/lien(?:\/|$)/,
];

export const themeMiddleware: MiddlewareHandler<{ Bindings: Env }> = async (
  c,
  next,
) => {
  const { pathname } = new URL(c.req.url);
  const method = c.req.method;
  const context: ThemeContext = {
    theme: themeFromCookie(c.req.header("cookie")),
    switchable:
      (method === "GET" || method === "HEAD") &&
      !ONE_TIME_PATTERNS.some((pattern) => pattern.test(pathname)),
    retour: safeRetour(pathname),
    siteBaseUrl: c.env.SITE_BASE_URL,
    legalLink: publisherResolved(c.env),
  };
  await store.run(context, next);
};

// The theme of the request in progress; the dark theme outside a request that has a context.
export function currentTheme(): Theme {
  return store.getStore()?.theme ?? DEFAULT_THEME;
}

// What the theme form needs, or null outside a context and on a page that must not carry it.
export function currentThemeSwitch(): { theme: Theme; retour: string } | null {
  const context = store.getStore();
  if (context === undefined || !context.switchable) {
    return null;
  }
  return { theme: context.theme, retour: context.retour };
}

// The base of the public site and whether its legal notice has a resolved publisher (B7); null
// outside a context.
export function currentSiteLinks(): {
  siteBaseUrl: string;
  legalLink: boolean;
} | null {
  const context = store.getStore();
  if (context === undefined) {
    return null;
  }
  return { siteBaseUrl: context.siteBaseUrl, legalLink: context.legalLink };
}

export function ThemeSwitch(props: { theme: Theme; retour: string }) {
  return (
    <form
      method="post"
      action="/apparence"
      class="theme-switch"
      aria-labelledby="apparence-titre"
    >
      <p id="apparence-titre" class="theme-switch-label">
        Apparence
      </p>
      <input type="hidden" name="retour" value={props.retour} />
      <div>
        {THEMES.map((option) => (
          <button
            type="submit"
            name="apparence"
            value={option.value}
            class="theme-option"
            aria-pressed={option.value === props.theme ? "true" : "false"}
          >
            {option.label}
          </button>
        ))}
      </div>
    </form>
  );
}

const MAX_FORM_BYTES = 2048;

// The form body, or an empty form when it is not a small urlencoded body. Nothing else is parsed:
// a multipart or oversized request counts as having sent nothing.
async function readSmallForm(request: Request): Promise<URLSearchParams> {
  const empty = new URLSearchParams();
  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!type.startsWith("application/x-www-form-urlencoded")) {
    return empty;
  }
  const declared = request.headers.get("content-length");
  if (declared !== null && !(Number(declared) <= MAX_FORM_BYTES)) {
    return empty;
  }
  if (request.body === null) {
    return empty;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > MAX_FORM_BYTES) {
      await reader.cancel();
      return empty;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new URLSearchParams(new TextDecoder().decode(bytes));
}

// POST /apparence. A request that does not come from our own pages gets the 403 page and no cookie;
// otherwise a 303 back to a safe path, with the cookie only when the value is one of the themes.
export async function handleApparence(
  request: Request,
  expectedBase: string,
  forbidden: () => Response | Promise<Response>,
): Promise<Response> {
  if (!isSameOriginTo(request, expectedBase)) {
    return forbidden();
  }
  const form = await readSmallForm(request);
  const headers = new Headers({
    Location: safeRetour(form.get("retour")),
    "Cache-Control": "no-store",
  });
  const chosen = form.get("apparence");
  if (isTheme(chosen)) {
    headers.append(
      "Set-Cookie",
      `${THEME_COOKIE}=${chosen}; Path=/; Max-Age=31536000; SameSite=Lax; Secure; HttpOnly`,
    );
  }
  return new Response(null, { status: 303, headers });
}
