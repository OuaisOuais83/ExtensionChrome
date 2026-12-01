// The only settings page of phase 04.1 (UI-SPEC P45, P46, D78, D79, D88; plan 04.1-03): where the
// user sees whether the in-Claude reminder is on and switches it off or on, without JavaScript.
// The browser section of the same page arrives with plans 04.1-05 and 04.1-06.
//
// GET never writes. The POST checks the same origin first, then the session, then the value that
// the button carries; the user is taken from the session only, never from the form. Until 04.1-06
// the page is served under the common page policy and holds no script (decision N21). Every
// string goes through fr(), except the interval, which fmtDuration writes with plain spaces.
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { fmtDuration } from "../core/policy/egress.ts";
import {
  getReminderPref,
  REMIND_INTERVAL_MS,
  type ReminderPref,
  setReminderPref,
} from "../core/reminders.ts";
import { logEvent } from "../log.ts";
import { Alert, Button, DefinitionList, Tag } from "../ui/components.tsx";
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
  flash: {
    "rappels-desactives": {
      kind: "success",
      text: "Rappels dans Claude désactivés. Les e-mails et les notifications du navigateur ne changent pas.",
    },
    "rappels-actives": {
      kind: "success",
      text: "Rappels dans Claude réactivés.",
    },
  },
} as const;

type FlashKey = keyof typeof COPY.flash;

// A fixed enum: anything else shows nothing, and the value itself is never echoed. 04.1-05
// extends the map with the browser flashes.
function isFlashKey(value: string | undefined): value is FlashKey {
  return value !== undefined && Object.hasOwn(COPY.flash, value);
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
        {flash ? <Alert kind={flash.kind}>{fr(flash.text)}</Alert> : null}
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
  const msg = c.req.query("msg");
  return renderPage(
    <NotificationsPage
      productName={c.env.PRODUCT_NAME}
      pref={pref}
      flash={isFlashKey(msg) ? msg : undefined}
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
