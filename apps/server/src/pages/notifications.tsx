// The only settings page of phase 04.1 (UI-SPEC P45 to P49, D78, D79, D85 to D88; plans 04.1-03
// and 04.1-05): where the user sees whether the in-Claude reminder is on and switches it off or on,
// and where the browser section lists the browsers that receive a notification, sends a test and
// switches them off, all without JavaScript. The browser scripts arrive with plan 04.1-06.
//
// GET never writes. Every POST checks the same origin first, then the session; the user is taken
// from the session only, never from a form or a cookie. The browser binding cookie relay_push
// holds a subscription id and nothing else: it is looked up scoped by the session user, so a
// forged or stale value names no row. Until 04.1-06 the page is served under the common page
// policy and holds no script (decision N21). Every string goes through fr(), except the interval,
// which fmtDuration writes with plain spaces.
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { isSameOriginPost, readSession } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { fmtDuration } from "../core/policy/egress.ts";
import { admitBucket, LIMITS, windowStart } from "../core/policy/limits.ts";
import { pushConfig, sendTestPush } from "../core/push.ts";
import {
  type BrowserRow,
  deleteAllSubscriptions,
  deleteSubscription,
  getSubscriptionForUser,
  listBrowsers,
  type PushService,
  parseSubscription,
  upsertSubscription,
} from "../core/push-subscriptions.ts";
import {
  getReminderPref,
  REMIND_INTERVAL_MS,
  type ReminderPref,
  setReminderPref,
} from "../core/reminders.ts";
import { type LogEvent, logEvent } from "../log.ts";
import {
  Alert,
  Button,
  DefinitionList,
  Details,
  ListRow,
  Tag,
} from "../ui/components.tsx";
import { fr, Page, renderPage, renderStatus } from "../ui/page.tsx";
import { Moment, redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const NEXT = "/notifications";

const COPY = {
  title: "Notifications",
  lead: "Choisissez comment être prévenu(e) quand un message vous attend. L'e-mail d'arrivée continue d'être envoyé dans tous les cas.",
  claudeHeading: "Dans Claude",
  explanation: (product: string, interval: string) =>
    `Quand un message attend votre décision, les réponses de ${product} dans Claude se terminent par une ligne qui indique combien de messages attendent. Un même message n'est signalé qu'une fois toutes les ${interval}, et un message accepté ou refusé n'est plus compté.`,
  stateTerm: "Rappels dans Claude",
  lastChangeTerm: "Dernier changement",
  on: "Activés",
  off: "Désactivés",
  lastChangeOn: "le",
  fromClaude: ", depuis Claude",
  fromWeb: ", depuis ce site",
  notYou:
    "Si ce n'est pas vous qui l'avez demandé à votre Claude, réactivez-les : un texte reçu a pu le lui demander.",
  switchOff: "Désactiver les rappels dans Claude",
  switchOn: "Réactiver les rappels dans Claude",
  scope:
    "Ce réglage ne concerne que cette ligne dans Claude. Les e-mails et les notifications du navigateur ne changent pas. Vous pouvez aussi le changer en le demandant à votre Claude.",
  phraseLead:
    "Pour que Claude vous signale aussi vos nouveaux messages au début de chaque conversation,",
  phraseLink: "voir la phrase à copier",
  timezone: "Heures de Paris.",
  computerHeading: "Sur cet ordinateur",
  computerScope:
    "Ce navigateur peut afficher une notification quand un message vous est envoyé. Elle indique seulement l'adresse vérifiée de l'expéditeur, jamais le texte, et un clic ouvre la page où vous l'acceptez ou le refusez. Elle s'affiche tant que votre navigateur est ouvert, même en arrière-plan. Comme toute notification, elle peut apparaître sur l'écran verrouillé et dans le centre de notifications, où toute personne devant l'ordinateur peut lire l'adresse de l'expéditeur. Sur iPhone et iPad, ces notifications ne sont pas encore disponibles.",
  noScript:
    "Le bouton d'activation apparaît ici quand votre navigateur le permet. S'il n'apparaît pas, JavaScript est peut-être désactivé sur cette page ; l'e-mail d'arrivée reste envoyé.",
  active: "Activées sur ce navigateur",
  sendTest: "Envoyer une notification d'essai",
  switchOffHere: "Désactiver sur ce navigateur",
  browsersHeading: "Vos navigateurs",
  thisBrowser: "Ce navigateur",
  enabledOn: "Activées le",
  lastReceived: "Dernière notification reçue par le service le",
  noneYet: "Aucune notification envoyée pour l'instant",
  lastFailed: "Dernier envoi en échec le",
  switchOffAll: "Désactiver sur tous les navigateurs",
  switchOffAllNote:
    "À utiliser si vous n'avez plus accès à un ordinateur où vous les aviez activées.",
  nothingShows: "Rien n'apparaît ?",
  troubleshooting: (host: string) => [
    "Votre navigateur doit rester ouvert, au moins en arrière-plan. S'il est complètement fermé, la notification peut s'afficher à sa prochaine ouverture, ou pas du tout ; l'e-mail, lui, arrive toujours.",
    "Sur Mac : Réglages Système, puis Notifications, puis votre navigateur : autorisez les notifications. Le mode Concentration peut les masquer.",
    "Sur Windows : Paramètres, puis Système, puis Notifications : autorisez votre navigateur. L'assistant de concentration peut les masquer.",
    `Dans votre navigateur, les notifications doivent être autorisées pour ${host}.`,
    "Sur iPhone et iPad, ces notifications ne sont pas encore disponibles.",
  ],
  // UI-SPEC D86: the stored service is the only descriptor of a browser.
  family: {
    google: "Chrome ou navigateur similaire",
    mozilla: "Firefox",
    apple: "Safari",
    microsoft: "Edge",
  } satisfies Record<PushService, string>,
  flash: {
    "rappels-desactives": {
      kind: "success",
      text: "Rappels dans Claude désactivés. Les e-mails et les notifications du navigateur ne changent pas.",
    },
    "rappels-actives": {
      kind: "success",
      text: "Rappels dans Claude réactivés.",
    },
    activees: {
      kind: "success",
      text: "Notifications activées sur ce navigateur. Envoyez-vous une notification d'essai pour vérifier qu'elle s'affiche.",
    },
    desactivees: {
      kind: "success",
      text: "Notifications désactivées sur ce navigateur.",
    },
    "tout-desactive": {
      kind: "success",
      text: "Notifications désactivées sur tous vos navigateurs.",
    },
    "essai-envoye": {
      kind: "success",
      text: "Notification d'essai envoyée. Si elle ne s'affiche pas, ouvrez « Rien n'apparaît ? » plus bas.",
    },
    "essai-echec": {
      kind: "error",
      lead: "La notification d'essai n'a pas pu partir.",
      text: "Le service de notification de votre navigateur ne l'a pas acceptée. Réessayez dans un instant ; si cela continue, désactivez puis réactivez les notifications.",
    },
    "essai-expire": {
      kind: "error",
      lead: "Ce navigateur n'est plus abonné.",
      text: "Son abonnement a expiré ou a été retiré par le navigateur. Activez à nouveau les notifications.",
    },
    "essai-limite": {
      kind: "error",
      lead: "Trop de notifications d'essai en peu de temps.",
      text: "Réessayez un peu plus tard.",
    },
  },
} as const;

type FlashKey = keyof typeof COPY.flash;

// A fixed enum: anything else shows nothing, and the value itself is never echoed.
function isFlashKey(value: string | undefined): value is FlashKey {
  return value !== undefined && Object.hasOwn(COPY.flash, value);
}

// The binding cookie of this browser (decision N11): a subscription id, nothing else. HttpOnly so
// that no script reads it, Secure and Lax so that it is never sent over plain HTTP or by a
// cross-site POST, 400 days (the longest a browser keeps a cookie).
export const PUSH_COOKIE = "relay_push";
const PUSH_ID_SHAPE = /^psh_[A-Za-z0-9_-]{22}$/;
const PUSH_COOKIE_MAX_AGE = 400 * 24 * 3600;

export function boundCookieHeader(id: string): string {
  return `${PUSH_COOKIE}=${id}; Max-Age=${PUSH_COOKIE_MAX_AGE}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

export function clearedCookieHeader(): string {
  return `${PUSH_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

// The id the request's cookie names, when it has the shape of one. Never trusted beyond that: every
// use is a lookup scoped by the session user.
export function boundSubscriptionId(c: Ctx): string | null {
  const value = getCookie(c, PUSH_COOKIE);
  return value !== undefined && PUSH_ID_SHAPE.test(value) ? value : null;
}

function LastChange(props: { pref: ReminderPref }) {
  const { pref } = props;
  if (pref.updatedAt === null) {
    return null;
  }
  return (
    <>
      {COPY.lastChangeOn} <Moment at={pref.updatedAt} withTime />
      {pref.via === "claude" ? COPY.fromClaude : COPY.fromWeb}
    </>
  );
}

export interface NotificationsPageProps {
  productName: string;
  pref: ReminderPref;
  flash?: FlashKey;
  host: string;
  publicKey: string;
  browsers: readonly BrowserRow[];
  // The browser row this request's cookie names, when it is one of the user's.
  boundId: string | null;
}

function BrowserMeta(props: { browser: BrowserRow }) {
  const { browser } = props;
  const failedLast =
    browser.lastFailureAt !== null &&
    (browser.lastSuccessAt === null ||
      browser.lastFailureAt > browser.lastSuccessAt);
  return (
    <>
      <p>
        {COPY.enabledOn} <Moment at={browser.createdAt} />
      </p>
      {failedLast && browser.lastFailureAt !== null ? (
        <p>
          {COPY.lastFailed} <Moment at={browser.lastFailureAt} withTime />
        </p>
      ) : browser.lastSuccessAt !== null ? (
        <p>
          {fr(COPY.lastReceived)} <Moment at={browser.lastSuccessAt} withTime />
        </p>
      ) : (
        <p>{COPY.noneYet}</p>
      )}
    </>
  );
}

// Only the block this request can show without JavaScript: the script of plan 04.1-06 renders the
// others itself. data-abonne says whether the cookie names a row of this user.
function ComputerState(props: { subscribed: boolean; publicKey: string }) {
  return (
    <div
      id="notifications"
      data-cle={props.publicKey}
      data-abonne={props.subscribed ? "oui" : "non"}
      aria-live="polite"
    >
      {props.subscribed ? (
        <div data-etat="actif">
          <p>
            <Tag variant="ok" icon="check">
              {COPY.active}
            </Tag>
          </p>
          <div class="actions actions--pair">
            <form method="post" action="/notifications/essai">
              <Button variant="secondary">{COPY.sendTest}</Button>
            </form>
            <form method="post" action="/notifications/desabonnement">
              <Button variant="secondary">{COPY.switchOffHere}</Button>
            </form>
          </div>
        </div>
      ) : (
        <p class="caption" data-etat="sans-script">
          {fr(COPY.noScript)}
        </p>
      )}
    </div>
  );
}

function ComputerSection(props: {
  host: string;
  publicKey: string;
  browsers: readonly BrowserRow[];
  boundId: string | null;
}) {
  const { browsers, boundId } = props;
  const subscribed =
    boundId !== null && browsers.some((browser) => browser.id === boundId);
  return (
    <section class="flow-section">
      <h2>{COPY.computerHeading}</h2>
      <p>{fr(COPY.computerScope)}</p>
      <ComputerState subscribed={subscribed} publicKey={props.publicKey} />
      {browsers.length > 0 ? (
        <>
          <h3>{COPY.browsersHeading}</h3>
          <ul class="rows">
            {browsers.map((browser) => (
              <ListRow
                headingLevel={3}
                title={COPY.family[browser.service]}
                tag={
                  subscribed && browser.id === boundId ? (
                    <Tag variant="ok">{COPY.thisBrowser}</Tag>
                  ) : undefined
                }
                meta={<BrowserMeta browser={browser} />}
              />
            ))}
          </ul>
          <p class="caption">{COPY.timezone}</p>
          <form method="post" action="/notifications/tout-desactiver">
            <Button variant="secondary">{COPY.switchOffAll}</Button>
          </form>
          <p class="caption">{fr(COPY.switchOffAllNote)}</p>
        </>
      ) : null}
      <Details summary={fr(COPY.nothingShows)}>
        <ul>
          {COPY.troubleshooting(props.host).map((item) => (
            <li>{fr(item)}</li>
          ))}
        </ul>
      </Details>
    </section>
  );
}

export function NotificationsPage(props: NotificationsPageProps) {
  const { pref, productName } = props;
  const flash = props.flash ? COPY.flash[props.flash] : undefined;
  const items = [
    {
      term: COPY.stateTerm,
      detail: pref.enabled ? (
        <Tag variant="ok" icon="check">
          {COPY.on}
        </Tag>
      ) : (
        <Tag variant="neutral" icon="x">
          {COPY.off}
        </Tag>
      ),
    },
    ...(pref.updatedAt === null
      ? []
      : [{ term: COPY.lastChangeTerm, detail: <LastChange pref={pref} /> }]),
  ];
  return (
    <Page
      title={COPY.title}
      productName={productName}
      shell="app"
      nav={{ signedIn: true }}
    >
      <div class="flow-page">
        <h1>{COPY.title}</h1>
        <p>{fr(COPY.lead)}</p>
        {flash ? (
          <Alert
            kind={flash.kind}
            lead={"lead" in flash ? fr(flash.lead) : undefined}
          >
            {fr(flash.text)}
          </Alert>
        ) : null}
        <section class="flow-section">
          <h2>{COPY.claudeHeading}</h2>
          <p>
            {fr(COPY.explanation(productName, fmtDuration(REMIND_INTERVAL_MS)))}
          </p>
          <DefinitionList items={items} />
          {pref.updatedAt !== null ? (
            <p class="caption">{COPY.timezone}</p>
          ) : null}
          {!pref.enabled && pref.via === "claude" ? (
            <p>{fr(COPY.notYou)}</p>
          ) : null}
          <form method="post" action="/notifications/rappels">
            <Button
              variant="secondary"
              name="rappels"
              value={pref.enabled ? "off" : "on"}
            >
              {pref.enabled ? COPY.switchOff : COPY.switchOn}
            </Button>
          </form>
          <p class="caption">{fr(COPY.scope)}</p>
          <p>
            {fr(COPY.phraseLead)}{" "}
            <a href="/installer#etre-prevenu">{COPY.phraseLink}</a>.
          </p>
        </section>
        <ComputerSection
          host={props.host}
          publicKey={props.publicKey}
          browsers={props.browsers}
          boundId={props.boundId}
        />
      </div>
    </Page>
  );
}

export async function notificationsGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, NEXT);
  if (user instanceof Response) {
    return user;
  }
  const pref = await getReminderPref(c.env.DB, user.id);
  const browsers = await listBrowsers(c.env.DB, user.id);
  const msg = c.req.query("msg");
  return renderPage(
    <NotificationsPage
      productName={c.env.PRODUCT_NAME}
      pref={pref}
      flash={isFlashKey(msg) ? msg : undefined}
      host={new URL(c.env.PUBLIC_BASE_URL).hostname}
      publicKey={pushConfig(c.env)?.publicKey ?? ""}
      browsers={browsers}
      boundId={boundSubscriptionId(c)}
    />,
  );
}

// The value is carried by the button itself: exactly « off » or « on », nothing else.
async function requestedState(c: Ctx): Promise<boolean | null> {
  try {
    const body = await c.req.parseBody();
    const value = body.rappels;
    if (value === "off") {
      return false;
    }
    return value === "on" ? true : null;
  } catch {
    return null;
  }
}

export async function rappelsPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const user = await requireUser(c, NEXT);
  if (user instanceof Response) {
    return user;
  }
  const enabled = await requestedState(c);
  if (enabled === null) {
    return renderStatus(400, c.env.PRODUCT_NAME);
  }
  const { changed } = await setReminderPref(
    c.env.DB,
    user.id,
    enabled,
    "web",
    Date.now(),
  );
  logEvent({
    event: "reminder_pref",
    reminderChange: changed ? (enabled ? "on" : "off") : "unchanged",
    reminderVia: "web",
  });
  return redirect(
    `${NEXT}?msg=${enabled ? "rappels-actives" : "rappels-desactives"}`,
    303,
  );
}

// ---------------------------------------------------------------------------------------------
// Browser notifications (plan 04.1-05, UI-SPEC P47 to P49, decisions N11, N12)
// ---------------------------------------------------------------------------------------------

function logChange(change: NonNullable<LogEvent["subscriptionChange"]>): void {
  logEvent({ event: "push_subscription", subscriptionChange: change });
}

// The script route answers with a status and nothing else: no body ever echoes the request.
function status(code: number, extra?: Headers): Response {
  const headers = extra ?? new Headers();
  headers.set("Cache-Control", "no-store");
  return new Response(null, { status: code, headers });
}

const MAX_SUBSCRIPTION_BODY = 4096;

// The body as text, or null when it is above the cap or not UTF-8. Reading stops at the cap, so a
// large body is never held in memory.
async function readCapped(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_SUBSCRIPTION_BODY) {
    return null;
  }
  const reader = request.body?.getReader();
  if (!reader) {
    return "";
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > MAX_SUBSCRIPTION_BODY) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(
      bytes,
    );
  } catch {
    return null;
  }
}

// POST /notifications/abonnements (P47): the script posts what PushSubscription.toJSON() gave.
// Order: same origin, session, content type, size, shape, hourly cap, write.
export async function abonnementsPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logChange("origin_refused");
    return status(403);
  }
  const user = await readSession(c.env, c.req.raw);
  if (!user) {
    return status(401);
  }
  const contentType = c.req.header("content-type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(contentType)) {
    return status(415);
  }
  const text = await readCapped(c.req.raw);
  if (text === null) {
    return status(400);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    logChange("refused_invalid");
    return status(400);
  }
  const parsed = await parseSubscription(json);
  if (!parsed.ok) {
    if (parsed.reason === "endpoint") {
      logChange("refused_endpoint");
      return status(422);
    }
    logChange("refused_invalid");
    return status(400);
  }
  const now = Date.now();
  const slot = await admitBucket(
    c.env.DB,
    `u:${user.id}:push_subscribe`,
    windowStart(now, "hour"),
    LIMITS.pushSubscribesPerHour,
  );
  if (slot === null) {
    logChange("refused_rate");
    return status(429);
  }
  const stored = await upsertSubscription(c.env.DB, user.id, parsed, now);
  logChange(stored.change);
  const headers = new Headers();
  headers.append("Set-Cookie", boundCookieHeader(stored.id));
  return status(204, headers);
}

// The three form routes share one gate: same origin first, then the session (a visitor goes to
// sign-in and comes back to this page).
async function formUser(c: Ctx): Promise<{ id: string } | Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logChange("origin_refused");
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  return requireUser(c, NEXT);
}

function back(msg: FlashKey, clearCookie = false): Response {
  const response = redirect(`${NEXT}?msg=${msg}`, 303);
  if (clearCookie) {
    response.headers.append("Set-Cookie", clearedCookieHeader());
  }
  return response;
}

// POST /notifications/essai (P48, D85): one awaited push to the browser this request's cookie
// names, within the hourly cap. A cookie that names no row of the user costs no slot.
export async function essaiPost(c: Ctx): Promise<Response> {
  const user = await formUser(c);
  if (user instanceof Response) {
    return user;
  }
  const id = boundSubscriptionId(c);
  const row =
    id === null ? null : await getSubscriptionForUser(c.env.DB, user.id, id);
  if (row === null) {
    return back("essai-expire");
  }
  const now = Date.now();
  const slot = await admitBucket(
    c.env.DB,
    `u:${user.id}:push_test`,
    windowStart(now, "hour"),
    LIMITS.pushTestsPerHour,
  );
  if (slot === null) {
    return back("essai-limite");
  }
  const outcome = await sendTestPush(c.env, user.id, row.id, now);
  if (outcome === "sent") {
    return back("essai-envoye");
  }
  return back(
    outcome === "gone" || outcome === "not_found"
      ? "essai-expire"
      : "essai-echec",
  );
}

// POST /notifications/desabonnement (P47b, N12): this browser only, the row its cookie names.
export async function desabonnementPost(c: Ctx): Promise<Response> {
  const user = await formUser(c);
  if (user instanceof Response) {
    return user;
  }
  const id = boundSubscriptionId(c);
  if (id !== null && (await deleteSubscription(c.env.DB, user.id, id))) {
    logChange("deleted");
  }
  return back("desactivees", true);
}

// POST /notifications/tout-desactiver (P49): every row of the user, whatever the cookie says.
export async function toutDesactiverPost(c: Ctx): Promise<Response> {
  const user = await formUser(c);
  if (user instanceof Response) {
    return user;
  }
  if ((await deleteAllSubscriptions(c.env.DB, user.id)) > 0) {
    logChange("deleted_all");
  }
  return back("tout-desactive", true);
}
