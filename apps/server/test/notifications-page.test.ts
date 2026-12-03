// The notifications settings page, section « Dans Claude » (plan 04.1-03, UI-SPEC P45, P46, D78,
// D79, D88): the state of the in-Claude reminder, its no-JavaScript switch and every way the
// switch can be refused. GET never writes; the POST is same-origin, signed in, and reads the
// value from the button. Plan 04.1-05 adds the server-rendered section « Sur cet ordinateur »:
// scope paragraph, state region, list of browsers, flashes of the browser channel.
import { createExecutionContext, SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.ts";
import { fmtDuration } from "../src/core/policy/egress.ts";
import { REMIND_INTERVAL_MS } from "../src/core/reminders.ts";
import {
  CSP_NOTIFICATIONS,
  CSP_PAGE,
  fmtDay,
  fmtTime,
} from "../src/ui/page.tsx";
import {
  BASE,
  type ConsoleCapture,
  captureConsole,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import { decode, freshEmail, h1Of, post } from "./helpers/signin.ts";
import { newBrowserKeys } from "./helpers/webpush-decrypt.ts";

const PRODUCT = env.PRODUCT_NAME;
const BROWSER = { Accept: "text/html,application/xhtml+xml" };

interface Person {
  id: string;
  email: string;
  cookie: string;
}

async function user(prefix: string): Promise<Person> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, "Personne Notifiée");
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, cookie };
}

interface PrefRow {
  enabled: number;
  updated_at: number;
  updated_via: string;
}

function prefRow(userId: string): Promise<PrefRow | null> {
  return env.DB.prepare(
    "SELECT enabled, updated_at, updated_via FROM reminder_pref WHERE user_id = ?1",
  )
    .bind(userId)
    .first<PrefRow>();
}

function seedPref(
  userId: string,
  enabled: 0 | 1,
  updatedAt: number,
  via: "claude" | "web",
): Promise<unknown> {
  return env.DB.prepare(
    `INSERT INTO reminder_pref (user_id, enabled, updated_at, updated_via)
     VALUES (?1, ?2, ?3, ?4)`,
  )
    .bind(userId, enabled, updatedAt, via)
    .run();
}

async function show(path: string, cookie?: string) {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { ...BROWSER, ...(cookie ? { Cookie: cookie } : {}) },
  });
  const html = await response.text();
  return { response, html, text: decode(html) };
}

// The text of a fragment: tags replaced by a space, white space collapsed.
function strip(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .replace(/ ,/g, ",")
    .replace(/ \./g, ".")
    .trim();
}

let capture: ConsoleCapture;

beforeEach(() => {
  capture = captureConsole();
});

afterEach(() => {
  capture.restore();
  vi.useRealTimers();
});

function prefLogs(): Array<Record<string, unknown>> {
  return capture.lines
    .filter((entry) => entry.startsWith("{"))
    .map((entry) => JSON.parse(entry) as Record<string, unknown>)
    .filter((entry) => entry.event === "reminder_pref");
}

const LEAD =
  "Choisissez comment être prévenu(e) quand un message vous attend. L'e-mail d'arrivée continue d'être envoyé dans tous les cas.";
const EXPLANATION = `Quand un message attend votre décision, les réponses de ${PRODUCT} dans Claude se terminent par une ligne qui indique combien de messages attendent. Un même message n'est signalé qu'une fois toutes les ${fmtDuration(REMIND_INTERVAL_MS)}, et un message accepté ou refusé n'est plus compté.`;
const SCOPE_NOTE =
  "Ce réglage ne concerne que cette ligne dans Claude. Les e-mails et les notifications du navigateur ne changent pas. Vous pouvez aussi le changer en le demandant à votre Claude.";
const PHRASE_LEAD =
  "Pour que Claude vous signale aussi vos nouveaux messages au début de chaque conversation,";
const NOT_YOU =
  "Si ce n'est pas vous qui l'avez demandé à votre Claude, réactivez-les : un texte reçu a pu le lui demander.";
const FLASH_OFF =
  "Rappels dans Claude désactivés. Les e-mails et les notifications du navigateur ne changent pas.";
const FLASH_ON = "Rappels dans Claude réactivés.";

describe("GET /notifications", () => {
  it("sends a visitor without a session to the sign-in page and back", async () => {
    const shown = await show("/notifications");
    expect(shown.response.status).toBe(302);
    expect(shown.response.headers.get("location")).toBe(
      "/connexion?next=%2Fnotifications",
    );
  });

  it("shows the default state: reminders on, no last change, the switch off", async () => {
    const me = await user("p41-np-default");
    const shown = await show("/notifications", me.cookie);
    expect(shown.response.status).toBe(200);
    expect(shown.response.headers.get("Content-Security-Policy")).toBe(
      CSP_NOTIFICATIONS,
    );
    expect(shown.response.headers.get("Cache-Control")).toBe(
      "no-store, no-transform",
    );
    expect(shown.response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(shown.response.headers.get("X-Frame-Options")).toBe("DENY");
    expect(shown.html).toContain(`<title>Notifications — ${PRODUCT}</title>`);
    expect(h1Of(shown.html)).toBe("Notifications");
    expect((shown.html.match(/<h1[ >]/g) ?? []).length).toBe(1);
    expect(shown.text).toContain(LEAD);
    expect(shown.text).toContain("Dans Claude</h2>");
    expect(shown.text).toContain(EXPLANATION);
    expect(shown.text).toContain("Rappels dans Claude");
    expect(strip(shown.html)).toContain("Rappels dans Claude Activés");
    expect(shown.html).toContain("tag tag--ok");
    expect(shown.html).not.toContain("Dernier changement");
    expect(shown.html).not.toContain("Heures de Paris.");
    expect(shown.html).not.toContain("Si ce n'est pas vous");
    expect(shown.html).toMatch(
      /<form method="post" action="\/notifications\/rappels">/,
    );
    expect(shown.html).toMatch(
      /<button class="btn btn--secondary" type="submit" name="rappels" value="off">Désactiver les rappels dans Claude<\/button>/,
    );
    // The page content holds no hidden field (the theme form of the footer, outside main, has one).
    expect(shown.html.slice(0, shown.html.indexOf("</main>"))).not.toContain(
      'type="hidden"',
    );
    expect(strip(shown.html)).toContain(SCOPE_NOTE);
    expect(strip(shown.html)).toContain(
      `${PHRASE_LEAD} voir la phrase à copier`,
    );
    expect(shown.html).toContain('href="/installer#etre-prevenu"');
    expect((shown.html.match(/<script/g) ?? []).length).toBe(1);
    expect((shown.html.match(/btn--primary/g) ?? []).length).toBe(1);
    expect(shown.html).not.toContain("btn--danger");
    expect(shown.html).not.toContain("<style");
    expect(shown.html).not.toContain("style=");
  });

  it("has no nav item and no current page for itself", async () => {
    const me = await user("p41-np-nav");
    const shown = await show("/notifications", me.cookie);
    const nav = /<nav [\s\S]*?<\/nav>/.exec(shown.html)?.[0] ?? "";
    expect(nav).toContain("Messages");
    expect(nav).not.toContain("Notifications");
    expect(nav).not.toContain('href="/notifications"');
    expect(shown.html).not.toContain("aria-current");
    const other = await show("/contacts", me.cookie);
    expect(other.html).not.toContain('href="/notifications"');
  });

  it("shows « Désactivés » with the absolute Paris time and « depuis Claude » for a switch made from Claude", async () => {
    const me = await user("p41-np-claude");
    const at = Date.parse("2026-11-20T08:07:00Z");
    await seedPref(me.id, 0, at, "claude");
    const shown = await show("/notifications", me.cookie);
    const text = strip(shown.html);
    expect(text).toContain("Rappels dans Claude Désactivés");
    expect(text).toContain(
      `Dernier changement le ${fmtDay(at)} à ${fmtTime(at)}, depuis Claude`.replaceAll(
        " ",
        " ",
      ),
    );
    expect(shown.html).toContain(`datetime="${new Date(at).toISOString()}"`);
    expect(shown.html).toContain("tag tag--neutral");
    expect(text).toContain("Heures de Paris.");
    expect(shown.text).toContain(NOT_YOU);
    expect(shown.html).toMatch(
      /<button class="btn btn--secondary" type="submit" name="rappels" value="on">Réactiver les rappels dans Claude<\/button>/,
    );
    expect(shown.html).not.toContain('value="off"');
    expect((shown.html.match(/btn--primary/g) ?? []).length).toBe(1);
  });

  it("says « depuis ce site » without the warning when the switch was made on the web", async () => {
    const me = await user("p41-np-web");
    const at = Date.parse("2026-11-21T15:30:00Z");
    await seedPref(me.id, 0, at, "web");
    const shown = await show("/notifications", me.cookie);
    const text = strip(shown.html);
    expect(text).toContain(
      `Dernier changement le ${fmtDay(at)} à ${fmtTime(at)}, depuis ce site`.replaceAll(
        " ",
        " ",
      ),
    );
    expect(shown.text).not.toContain("Si ce n'est pas vous");
    expect(shown.html).toContain('value="on"');
  });

  it("shows « Activés » with the last change when the reminder was switched back on from Claude", async () => {
    const me = await user("p41-np-backon");
    const at = Date.parse("2026-11-22T10:00:00Z");
    await seedPref(me.id, 1, at, "claude");
    const shown = await show("/notifications", me.cookie);
    const text = strip(shown.html);
    expect(text).toContain("Rappels dans Claude Activés");
    expect(text).toContain("depuis Claude");
    expect(shown.text).not.toContain("Si ce n'est pas vous");
    expect(shown.html).toContain('value="off"');
  });

  it("shows a flash only for the two known values and never echoes the others", async () => {
    const me = await user("p41-np-flash");
    const off = await show("/notifications?msg=rappels-desactives", me.cookie);
    expect(off.html).toMatch(/<div class="alert alert--success" role="status"/);
    expect(strip(off.html)).toContain(FLASH_OFF);
    const on = await show("/notifications?msg=rappels-actives", me.cookie);
    expect(on.html).toMatch(/<div class="alert alert--success" role="status"/);
    expect(strip(on.html)).toContain(FLASH_ON);
    for (const msg of ["unknown", "__proto__", "constructor", "x%3Cb%3E"]) {
      const none = await show(`/notifications?msg=${msg}`, me.cookie);
      expect(none.response.status, msg).toBe(200);
      expect(outsideRegion(none.html), msg).not.toContain('class="alert');
      expect(none.html, msg).not.toContain(msg);
    }
  });

  it("never writes: ten GETs change neither reminder_pref nor message", async () => {
    const me = await user("p41-np-readonly");
    await seedPref(me.id, 0, Date.parse("2026-11-20T08:07:00Z"), "claude");
    const before = await tableSnapshot(["reminder_pref", "message"]);
    for (let index = 0; index < 10; index += 1) {
      const shown = await show("/notifications", me.cookie);
      expect(shown.response.status).toBe(200);
    }
    expect(await tableSnapshot(["reminder_pref", "message"])).toBe(before);
  });
});

describe("POST /notifications/rappels", () => {
  it("switches the reminder off from the web, then shows it as off with the flash", async () => {
    const me = await user("p41-np-off");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date());
    const frozen = Date.now();
    const response = await post(
      "/notifications/rappels",
      { rappels: "off" },
      { cookie: me.cookie },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "/notifications?msg=rappels-desactives",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await prefRow(me.id)).toEqual({
      enabled: 0,
      updated_at: frozen,
      updated_via: "web",
    });
    const logs = prefLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      reminderChange: "off",
      reminderVia: "web",
    });
    expect(Object.keys(logs[0] ?? {}).sort()).toEqual([
      "event",
      "reminderChange",
      "reminderVia",
    ]);
    const shown = await show(
      "/notifications?msg=rappels-desactives",
      me.cookie,
    );
    const text = strip(shown.html);
    expect(text).toContain("Rappels dans Claude Désactivés");
    expect(text).toContain(
      `Dernier changement le ${fmtDay(frozen)} à ${fmtTime(frozen)}, depuis ce site`.replaceAll(
        " ",
        " ",
      ),
    );
    expect(text).toContain("Heures de Paris.");
    expect(text).toContain(FLASH_OFF);
    expect(shown.html).toMatch(
      /<div class="alert alert--success" role="status"/,
    );
    expect(shown.html).toContain("Réactiver les rappels dans Claude");
    expect(shown.html).toContain('value="on"');
    expect(shown.text).not.toContain("Si ce n'est pas vous");
  });

  it("switches it back on, and a repeat changes nothing but still answers the same way", async () => {
    const me = await user("p41-np-on");
    const first = await post(
      "/notifications/rappels",
      { rappels: "off" },
      { cookie: me.cookie },
    );
    expect(first.status).toBe(303);
    const repeatOff = await post(
      "/notifications/rappels",
      { rappels: "off" },
      { cookie: me.cookie },
    );
    expect(repeatOff.status).toBe(303);
    expect(repeatOff.headers.get("location")).toBe(
      "/notifications?msg=rappels-desactives",
    );
    expect(prefLogs().map((line) => line.reminderChange)).toEqual([
      "off",
      "unchanged",
    ]);
    const stored = await prefRow(me.id);

    const back = await post(
      "/notifications/rappels",
      { rappels: "on" },
      { cookie: me.cookie },
    );
    expect(back.status).toBe(303);
    expect(back.headers.get("location")).toBe(
      "/notifications?msg=rappels-actives",
    );
    expect((await prefRow(me.id))?.enabled).toBe(1);
    expect((await prefRow(me.id))?.updated_via).toBe("web");
    expect((await prefRow(me.id))?.updated_at).toBeGreaterThanOrEqual(
      stored?.updated_at ?? 0,
    );
    const repeatOn = await post(
      "/notifications/rappels",
      { rappels: "on" },
      { cookie: me.cookie },
    );
    expect(repeatOn.status).toBe(303);
    expect(repeatOn.headers.get("location")).toBe(
      "/notifications?msg=rappels-actives",
    );
    expect(prefLogs().map((line) => line.reminderChange)).toEqual([
      "off",
      "unchanged",
      "on",
      "unchanged",
    ]);
    const shown = await show("/notifications?msg=rappels-actives", me.cookie);
    expect(strip(shown.html)).toContain("Rappels dans Claude Activés");
    expect(strip(shown.html)).toContain(FLASH_ON);
  });

  it("writes only the row of the signed-in user", async () => {
    const me = await user("p41-np-mine");
    const other = await user("p41-np-other");
    await post(
      "/notifications/rappels",
      { rappels: "off", user_id: other.id, userId: other.id },
      { cookie: me.cookie },
    );
    expect((await prefRow(me.id))?.enabled).toBe(0);
    expect(await prefRow(other.id)).toBeNull();
  });

  it("refuses a request that is not same-origin with the 403 page and changes nothing", async () => {
    const me = await user("p41-np-403");
    const before = await tableSnapshot(["reminder_pref"]);
    const noOrigin = await post(
      "/notifications/rappels",
      { rappels: "off" },
      { cookie: me.cookie, withOrigin: false },
    );
    expect(noOrigin.status).toBe(403);
    expect(h1Of(await noOrigin.text())).toBe("Cette action a été bloquée");
    const foreign = await post(
      "/notifications/rappels",
      { rappels: "off" },
      { cookie: me.cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    const crossSite = await post(
      "/notifications/rappels",
      { rappels: "off" },
      {
        cookie: me.cookie,
        headers: { Origin: BASE, "Sec-Fetch-Site": "cross-site" },
      },
    );
    expect(crossSite.status).toBe(403);
    expect(await prefRow(me.id)).toBeNull();
    expect(await tableSnapshot(["reminder_pref"])).toBe(before);
    expect(prefLogs()).toHaveLength(0);
  });

  it("sends a request without a session to the sign-in page and changes nothing", async () => {
    const before = await tableSnapshot(["reminder_pref"]);
    const response = await post("/notifications/rappels", { rappels: "off" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/connexion?next=%2Fnotifications",
    );
    expect(await tableSnapshot(["reminder_pref"])).toBe(before);
    expect(prefLogs()).toHaveLength(0);
  });

  it("answers the 400 page for an unknown or missing value and changes nothing", async () => {
    const me = await user("p41-np-400");
    await seedPref(me.id, 0, Date.parse("2026-11-20T08:07:00Z"), "claude");
    const before = await tableSnapshot(["reminder_pref"]);
    const bad: Array<Record<string, string>> = [
      { rappels: "maybe" },
      { rappels: "" },
      { rappels: "OFF" },
      { rappels: "off,on" },
      {},
      { enabled: "on" },
    ];
    for (const fields of bad) {
      const response = await post("/notifications/rappels", fields, {
        cookie: me.cookie,
      });
      expect(response.status, JSON.stringify(fields)).toBe(400);
      expect(h1Of(await response.text())).toBe(
        "Cette demande n'est pas valide",
      );
    }
    expect(await tableSnapshot(["reminder_pref"])).toBe(before);
    expect(prefLogs()).toHaveLength(0);
  });

  it("is not reachable with GET", async () => {
    const me = await user("p41-np-get");
    const shown = await show("/notifications/rappels", me.cookie);
    expect(shown.response.status).toBe(404);
    expect(await prefRow(me.id)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Plan 04.1-05: section « Sur cet ordinateur » (UI-SPEC P45, D86, D87)
// ---------------------------------------------------------------------------------------------

const SCOPE_PARAGRAPH =
  "Ce navigateur peut afficher une notification quand un message vous est envoyé. Elle indique seulement l'adresse vérifiée de l'expéditeur, jamais le texte, et un clic ouvre la page où vous l'acceptez ou le refusez. Elle s'affiche tant que votre navigateur est ouvert, même en arrière-plan. Comme toute notification, elle peut apparaître sur l'écran verrouillé et dans le centre de notifications, où toute personne devant l'ordinateur peut lire l'adresse de l'expéditeur. Sur iPhone et iPad, ces notifications ne sont pas encore disponibles.";
const SANS_SCRIPT =
  "Le bouton d'activation apparaît ici quand votre navigateur le permet. S'il n'apparaît pas, JavaScript est peut-être désactivé sur cette page ; l'e-mail d'arrivée reste envoyé.";
const GLOBAL_NOTE =
  "À utiliser si vous n'avez plus accès à un ordinateur où vous les aviez activées.";
const TROUBLESHOOTING = [
  "Votre navigateur doit rester ouvert, au moins en arrière-plan. S'il est complètement fermé, la notification peut s'afficher à sa prochaine ouverture, ou pas du tout ; l'e-mail, lui, arrive toujours.",
  "Sur Mac : Réglages Système, puis Notifications, puis votre navigateur : autorisez les notifications. Le mode Concentration peut les masquer.",
  "Sur Windows : Paramètres, puis Système, puis Notifications : autorisez votre navigateur. L'assistant de concentration peut les masquer.",
  `Dans votre navigateur, les notifications doivent être autorisées pour ${new URL(env.PUBLIC_BASE_URL).hostname}.`,
  "Sur iPhone et iPad, ces notifications ne sont pas encore disponibles.",
];

interface SeededSub {
  id: string;
  endpoint: string;
}

async function seedSub(
  userId: string,
  options: {
    service?: "google" | "mozilla" | "apple" | "microsoft";
    createdAt?: number;
    lastSuccessAt?: number | null;
    lastFailureAt?: number | null;
  } = {},
): Promise<SeededSub> {
  const keys = await newBrowserKeys();
  const id = `psh_${crypto.randomUUID().replaceAll("-", "").slice(0, 22)}`;
  const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID().replaceAll("-", "")}`;
  await env.DB.prepare(
    `INSERT INTO push_subscription
       (id, user_id, endpoint, p256dh, auth, service, created_at, last_success_at, last_failure_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
  )
    .bind(
      id,
      userId,
      endpoint,
      keys.p256dh,
      keys.auth,
      options.service ?? "google",
      options.createdAt ?? Date.now(),
      options.lastSuccessAt ?? null,
      options.lastFailureAt ?? null,
    )
    .run();
  return { id, endpoint };
}

// The data-etat names of the region whose element has no hidden attribute, sorted.
function visibleEtats(html: string): string[] {
  return [...html.matchAll(/<[a-z0-9]+\s[^>]*data-etat="([^"]+)"[^>]*>/g)]
    .filter((match) => !/\shidden(?:=""|[\s>/])/.test(match[0]))
    .map((match) => match[1] ?? "")
    .sort();
}

// The page without the state region, whose hidden blocks hold alerts of their own.
function outsideRegion(html: string): string {
  const region = regionOf(html);
  return region === "" ? html : html.replace(region, "");
}

function regionOf(html: string): string {
  return (
    /<div id="notifications"[\s\S]*?<\/div>\s*(?=<h3|<details|<\/section>)/.exec(
      html,
    )?.[0] ?? ""
  );
}

describe("GET /notifications, section « Sur cet ordinateur »", () => {
  it("follows « Dans Claude » with the scope paragraph before any activation control", async () => {
    const me = await user("p41-pc-scope");
    const shown = await show("/notifications", me.cookie);
    const claude = shown.html.indexOf("Dans Claude</h2>");
    const computer = shown.html.indexOf("Sur cet ordinateur</h2>");
    expect(claude).toBeGreaterThan(-1);
    expect(computer).toBeGreaterThan(claude);
    expect((shown.html.match(/<h2[ >]/g) ?? []).length).toBe(2);
    const scope = strip(shown.html).indexOf(SCOPE_PARAGRAPH);
    expect(scope).toBeGreaterThan(-1);
    expect(shown.html.indexOf('<div id="notifications"')).toBeGreaterThan(
      shown.html.indexOf("jamais le texte"),
    );
    const text = strip(shown.html);
    for (const forbidden of [
      /instantan/i,
      /temps réel/i,
      /immédiatement/i,
      /dans la minute/i,
      /\b\d+ (secondes?|minutes?|heures?)\b(?!.*24 heures)/i,
    ]) {
      const section = text.slice(text.indexOf("Sur cet ordinateur"));
      expect(section, String(forbidden)).not.toMatch(forbidden);
    }
    expect(shown.response.headers.get("Content-Security-Policy")).toBe(
      CSP_NOTIFICATIONS,
    );
  });

  it("renders the state region with the VAPID key and data-abonne non, showing only the no-script line", async () => {
    const me = await user("p41-pc-non");
    const shown = await show("/notifications", me.cookie);
    expect(shown.html).toMatch(
      new RegExp(
        `<div id="notifications" data-cle="${env.VAPID_PUBLIC_KEY}" data-abonne="non" aria-live="polite">`,
      ),
    );
    expect(visibleEtats(shown.html)).toEqual(["sans-script"]);
    expect(strip(regionOf(shown.html))).toContain(SANS_SCRIPT);
    // No list, no global switch, no caption with no subscription.
    expect(shown.html).not.toContain("Vos navigateurs");
    expect(shown.html).not.toContain("tout-desactiver");
    expect(shown.html).not.toContain("Heures de Paris.");
    expect(strip(shown.html)).toContain("Rien n'apparaît ?");
    const details =
      /<details class="details">[\s\S]*?Rien n'apparaît \?[\s\S]*?<\/details>/.exec(
        decode(shown.html),
      )?.[0] ?? "";
    expect(details).not.toContain(" open");
    const items = strip(details);
    for (const item of TROUBLESHOOTING) {
      expect(items).toContain(item);
    }
  });

  it("leaves data-cle empty when the VAPID key is not configured", async () => {
    const me = await user("p41-pc-nokey");
    const request = new Request(`${BASE}/notifications`, {
      headers: { ...BROWSER, Cookie: me.cookie },
    });
    const response = await app.fetch(
      request,
      { ...env, VAPID_PUBLIC_KEY: undefined } as unknown as Env,
      createExecutionContext(),
    );
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('data-cle=""');
    expect(html).not.toContain(env.VAPID_PUBLIC_KEY);
  });

  it("shows the active block, and only it, when the cookie names a row of this user", async () => {
    const me = await user("p41-pc-oui");
    const mine = await seedSub(me.id);
    const shown = await show(
      "/notifications",
      `${me.cookie}; relay_push=${mine.id}`,
    );
    expect(shown.html).toContain('data-abonne="oui"');
    expect(visibleEtats(shown.html)).toEqual(["actif"]);
    const region = decode(regionOf(shown.html));
    expect(strip(region)).toContain("Activées sur ce navigateur");
    expect(region).toContain("tag tag--ok");
    expect(region).toMatch(
      /<form method="post" action="\/notifications\/essai">\s*<button class="btn btn--secondary" type="submit">Envoyer une notification d'essai<\/button>/,
    );
    expect(region).toMatch(
      /<form method="post" action="\/notifications\/desabonnement">\s*<button class="btn btn--secondary" type="submit">Désactiver sur ce navigateur<\/button>/,
    );
  });

  it("treats a cookie naming another user's row, or garbage, as not subscribed", async () => {
    const me = await user("p41-pc-foreign");
    const other = await user("p41-pc-foreign-other");
    const theirs = await seedSub(other.id);
    for (const value of [theirs.id, "psh_nonexistent", "not-an-id", ""]) {
      const shown = await show(
        "/notifications",
        `${me.cookie}; relay_push=${value}`,
      );
      expect(shown.html, value).toContain('data-abonne="non"');
      expect(visibleEtats(shown.html), value).toEqual(["sans-script"]);
    }
  });

  it("lists two browsers titled by their family, tags the cookie-bound one, and offers the global switch", async () => {
    const me = await user("p41-pc-list");
    const created = Date.parse("2026-11-20T09:15:00Z");
    const google = await seedSub(me.id, {
      service: "google",
      createdAt: created,
      lastSuccessAt: Date.parse("2026-11-25T10:30:00Z"),
    });
    await seedSub(me.id, { service: "mozilla", createdAt: created + 1000 });
    await seedPref(me.id, 0, Date.parse("2026-11-20T08:07:00Z"), "claude");
    const shown = await show(
      "/notifications",
      `${me.cookie}; relay_push=${google.id}`,
    );
    const text = strip(shown.html);
    // Both sections render together with the reminders off from Claude.
    expect(text).toContain("Rappels dans Claude Désactivés");
    expect(text).toContain("Sur cet ordinateur");
    expect(shown.html).toContain("<h3>Vos navigateurs</h3>");
    const rows = shown.html.match(/<li class="row card">[\s\S]*?<\/li>/g) ?? [];
    expect(rows).toHaveLength(2);
    const titles = rows.map(
      (row) => /<h3 class="row-title">(.*?)<\/h3>/.exec(row)?.[1],
    );
    expect(titles.sort()).toEqual([
      "Chrome ou navigateur similaire",
      "Firefox",
    ]);
    const chrome = rows.find((row) => row.includes("Chrome ou navigateur"));
    const firefox = rows.find((row) => row.includes("Firefox"));
    expect(chrome).toContain("tag tag--ok");
    expect(strip(chrome ?? "")).toContain("Ce navigateur");
    expect(strip(firefox ?? "")).not.toContain("Ce navigateur");
    expect((shown.html.match(/Ce navigateur<\/span>/g) ?? []).length).toBe(1);
    expect(strip(chrome ?? "")).toContain(`Activées le ${fmtDay(created)}`);
    expect(strip(chrome ?? "")).toContain(
      `Dernière notification reçue par le service le ${fmtDay(Date.parse("2026-11-25T10:30:00Z"))} à ${fmtTime(Date.parse("2026-11-25T10:30:00Z"))}`,
    );
    expect(strip(firefox ?? "")).toContain(
      "Aucune notification envoyée pour l'instant",
    );
    expect(text).toContain("Heures de Paris.");
    expect(shown.html).toMatch(
      /<form method="post" action="\/notifications\/tout-desactiver">\s*<button class="btn btn--secondary" type="submit">Désactiver sur tous les navigateurs<\/button>/,
    );
    expect(text).toContain(GLOBAL_NOTE);
    // Order: the list comes before the troubleshooting disclosure.
    expect(shown.text.indexOf("Vos navigateurs")).toBeLessThan(
      shown.text.indexOf("Rien n'apparaît ?"),
    );
  });

  it("names Safari and Edge and tells a failing browser from a working one", async () => {
    const me = await user("p41-pc-meta");
    const ok = Date.parse("2026-11-25T10:30:00Z");
    const failed = Date.parse("2026-11-26T11:45:00Z");
    await seedSub(me.id, {
      service: "apple",
      createdAt: 1000,
      lastSuccessAt: ok,
      lastFailureAt: failed,
    });
    await seedSub(me.id, {
      service: "microsoft",
      createdAt: 2000,
      lastSuccessAt: failed,
      lastFailureAt: ok,
    });
    const shown = await show("/notifications", me.cookie);
    const rows = shown.html.match(/<li class="row card">[\s\S]*?<\/li>/g) ?? [];
    const safari = rows.find((row) => row.includes("Safari")) ?? "";
    const edge = rows.find((row) => row.includes("Edge")) ?? "";
    expect(strip(safari)).toContain(
      `Dernier envoi en échec le ${fmtDay(failed)} à ${fmtTime(failed)}`,
    );
    expect(strip(safari)).not.toContain("Dernière notification reçue");
    expect(strip(edge)).toContain(
      `Dernière notification reçue par le service le ${fmtDay(failed)} à ${fmtTime(failed)}`,
    );
    expect(strip(edge)).not.toContain("Dernier envoi en échec");
    expect(shown.html).not.toContain("Ce navigateur</span>");
  });

  it("shows only the rows of the signed-in user", async () => {
    const me = await user("p41-pc-mine");
    const other = await user("p41-pc-theirs");
    await seedSub(other.id, { service: "apple" });
    const shown = await show("/notifications", me.cookie);
    expect(shown.html).not.toContain('<h3 class="row-title">Safari');
    expect(shown.html).not.toContain("Vos navigateurs");
  });

  it("never writes and never echoes an endpoint or a key", async () => {
    const me = await user("p41-pc-ro");
    const mine = await seedSub(me.id);
    const row = await env.DB.prepare(
      "SELECT p256dh, auth FROM push_subscription WHERE id = ?1",
    )
      .bind(mine.id)
      .first<{ p256dh: string; auth: string }>();
    const before = await tableSnapshot(["push_subscription", "reminder_pref"]);
    const shown = await show(
      "/notifications",
      `${me.cookie}; relay_push=${mine.id}`,
    );
    expect(shown.html).not.toContain(mine.endpoint);
    expect(shown.html).not.toContain(row?.p256dh ?? "x");
    expect(shown.html).not.toContain(row?.auth ?? "x");
    expect(shown.html).not.toContain(mine.id);
    expect(await tableSnapshot(["push_subscription", "reminder_pref"])).toBe(
      before,
    );
  });
});

describe("flashes of the browser channel", () => {
  const FLASHES: Array<{
    msg: string;
    role: "status" | "alert";
    kind: string;
    lead?: string;
    text: string;
  }> = [
    {
      msg: "activees",
      role: "status",
      kind: "success",
      text: "Notifications activées sur ce navigateur. Envoyez-vous une notification d'essai pour vérifier qu'elle s'affiche.",
    },
    {
      msg: "desactivees",
      role: "status",
      kind: "success",
      text: "Notifications désactivées sur ce navigateur.",
    },
    {
      msg: "tout-desactive",
      role: "status",
      kind: "success",
      text: "Notifications désactivées sur tous vos navigateurs.",
    },
    {
      msg: "essai-envoye",
      role: "status",
      kind: "success",
      text: "Notification d'essai envoyée. Si elle ne s'affiche pas, ouvrez « Rien n'apparaît ? » plus bas.",
    },
    {
      msg: "essai-echec",
      role: "alert",
      kind: "error",
      lead: "La notification d'essai n'a pas pu partir.",
      text: "Le service de notification de votre navigateur ne l'a pas acceptée. Réessayez dans un instant ; si cela continue, désactivez puis réactivez les notifications.",
    },
    {
      msg: "essai-expire",
      role: "alert",
      kind: "error",
      lead: "Ce navigateur n'est plus abonné.",
      text: "Son abonnement a expiré ou a été retiré par le navigateur. Activez à nouveau les notifications.",
    },
    {
      msg: "essai-limite",
      role: "alert",
      kind: "error",
      lead: "Trop de notifications d'essai en peu de temps.",
      text: "Réessayez un peu plus tard.",
    },
  ];

  it.each(FLASHES)(
    "renders $msg with its exact copy and role",
    async (flash) => {
      const me = await user(`p41-fl-${flash.msg}`);
      const shown = await show(`/notifications?msg=${flash.msg}`, me.cookie);
      expect(shown.response.status).toBe(200);
      expect(shown.html).toMatch(
        new RegExp(
          `<div class="alert alert--${flash.kind}" role="${flash.role}"`,
        ),
      );
      const alert =
        /<div class="alert alert--[\s\S]*?<\/p><\/div>|<div class="alert alert--[\s\S]*?<\/div><\/div>/.exec(
          shown.html,
        )?.[0] ?? "";
      const text = strip(alert);
      if (flash.lead) {
        expect(text).toContain(flash.lead);
      }
      expect(text).toContain(flash.text);
      expect(
        (outsideRegion(shown.html).match(/class="alert alert--/g) ?? []).length,
      ).toBe(1);
    },
  );

  it("shows the test result next to the list: after a 410 the page has no « Ce navigateur »", async () => {
    const me = await user("p41-fl-after-410");
    const kept = await seedSub(me.id, { service: "mozilla" });
    const shown = await show(
      "/notifications?msg=essai-expire",
      `${me.cookie}; relay_push=psh_gone000000000000000000`,
    );
    expect(shown.html).toContain('data-abonne="non"');
    expect(shown.html).toContain("Firefox");
    expect(visibleEtats(shown.html)).toEqual(["sans-script"]);
    expect(shown.html).not.toContain(kept.endpoint);
    const rows = shown.html.match(/<li class="row card">[\s\S]*?<\/li>/g) ?? [];
    for (const row of rows) {
      expect(strip(row)).not.toContain("Ce navigateur");
    }
  });

  it("renders no alert for an unknown value", async () => {
    const me = await user("p41-fl-unknown");
    for (const msg of ["essai", "essai-envoye2", "ACTIVEES"]) {
      const shown = await show(`/notifications?msg=${msg}`, me.cookie);
      expect(outsideRegion(shown.html), msg).not.toContain('class="alert');
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Plan 04.1-06: the one page script, its policy and every state block (UI-SPEC P45, D80 to D82)
// ---------------------------------------------------------------------------------------------

// Copied from HEAD before this plan: the policies of every other page are pinned by value.
const CSP_PAGE_HEAD =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const CSP_AUTHORIZE_HEAD =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'";
const CSP_NOTIFICATIONS_HEAD = `${CSP_PAGE_HEAD}; script-src 'self'; connect-src 'self'; worker-src 'self'`;

const ETATS = [
  "sans-script",
  "actif",
  "non-pris-en-charge",
  "a-activer",
  "en-cours",
  "bloque",
  "echec-navigateur",
  "echec-service",
  "echec-session",
  "echec-limite",
  "echec-autre",
] as const;

const HOST = new URL(env.PUBLIC_BASE_URL).hostname;
const CLOSING = "L'e-mail d'arrivée reste envoyé.";

// The markup of one state block: from its opening tag to the opening tag of the next block (or the
// end of the region).
function blockOf(html: string, etat: string): string {
  const region = regionOf(html);
  const starts = [...region.matchAll(/<[a-z0-9]+\s[^>]*data-etat="([^"]+)"/g)];
  const at = starts.findIndex((match) => match[1] === etat);
  if (at < 0) {
    return "";
  }
  const from = starts[at]?.index ?? 0;
  const to = starts[at + 1]?.index ?? region.length;
  return region.slice(from, to);
}

const BLOCK_COPY: Array<{
  etat: (typeof ETATS)[number];
  lead?: string;
  text: string;
  alert?: "alert--warn" | "alert--error";
}> = [
  {
    etat: "non-pris-en-charge",
    alert: "alert--warn",
    lead: `Ce navigateur ne peut pas recevoir les notifications de ${PRODUCT}.`,
    text: "C'est le cas sur iPhone et iPad pour l'instant, et dans certains navigateurs. Sur ordinateur, Chrome, Edge, Firefox et Safari les prennent en charge. L'e-mail d'arrivée reste envoyé.",
  },
  {
    etat: "a-activer",
    text: `Votre navigateur va vous demander l'autorisation d'afficher des notifications pour ${HOST}.`,
  },
  {
    etat: "en-cours",
    text: "Votre navigateur vous demande l'autorisation…",
  },
  {
    etat: "bloque",
    alert: "alert--warn",
    lead: "Les notifications sont bloquées pour ce site dans ce navigateur.",
    text: `Pour les débloquer, ouvrez les réglages du site depuis l'icône placée à gauche de l'adresse ${HOST}, autorisez les notifications, puis rechargez cette page. ${CLOSING}`,
  },
  {
    etat: "echec-navigateur",
    alert: "alert--error",
    lead: "L'activation n'a pas abouti.",
    text: `Votre navigateur n'a pas pu créer l'abonnement, ce qui arrive en navigation privée ou quand les notifications sont coupées dans ses réglages. Réessayez depuis une fenêtre normale. ${CLOSING}`,
  },
  {
    etat: "echec-service",
    alert: "alert--error",
    lead: "L'activation n'a pas abouti.",
    text: `Ce navigateur utilise un service de notification que ${PRODUCT} ne prend pas en charge. Essayez avec Chrome, Edge, Firefox ou Safari. ${CLOSING}`,
  },
  {
    etat: "echec-session",
    alert: "alert--error",
    lead: "L'activation n'a pas abouti.",
    text: `Votre session a expiré. Rechargez la page et reconnectez-vous, puis réessayez. ${CLOSING}`,
  },
  {
    etat: "echec-limite",
    alert: "alert--error",
    lead: "L'activation n'a pas abouti.",
    text: `Trop de tentatives en peu de temps. Réessayez un peu plus tard. ${CLOSING}`,
  },
  {
    etat: "echec-autre",
    alert: "alert--error",
    lead: "L'activation n'a pas abouti.",
    text: `Le service n'a pas pu enregistrer ce navigateur. Réessayez dans un instant. ${CLOSING}`,
  },
];

describe("GET /notifications, the page script and its policy", () => {
  it("pins the three policies by value", () => {
    expect(CSP_PAGE).toBe(CSP_PAGE_HEAD);
    expect(CSP_NOTIFICATIONS).toBe(CSP_NOTIFICATIONS_HEAD);
  });

  it("sends the page policy plus script, connect and worker for itself only", async () => {
    const me = await user("p41-sc-csp");
    const shown = await show("/notifications", me.cookie);
    expect(shown.response.headers.get("Content-Security-Policy")).toBe(
      CSP_NOTIFICATIONS_HEAD,
    );
    expect(shown.response.headers.get("Cache-Control")).toBe(
      "no-store, no-transform",
    );
    const other = await SELF.fetch(`${BASE}/securite`);
    await other.text();
    expect(other.headers.get("Content-Security-Policy")).toBe(CSP_PAGE_HEAD);
    expect(other.headers.get("Content-Security-Policy")).not.toBe(
      CSP_AUTHORIZE_HEAD,
    );
  });

  it("holds exactly one script element: the file, deferred, no inline code, no nonce", async () => {
    const me = await user("p41-sc-tag");
    const shown = await show("/notifications", me.cookie);
    const scripts = shown.html.match(/<script[\s\S]*?<\/script>/g) ?? [];
    expect(scripts).toEqual([
      '<script src="/assets/push/activer.js" defer=""></script>',
    ]);
    expect(shown.html).not.toMatch(
      /nonce|integrity|onclick|onsubmit|javascript:/i,
    );
    expect(shown.html.indexOf("<script")).toBeGreaterThan(
      shown.html.indexOf("</footer>"),
    );
  });

  it("carries no script and keeps the page policy when Web Push is not configured", async () => {
    const me = await user("p41-sc-nokey");
    const response = await app.fetch(
      new Request(`${BASE}/notifications`, {
        headers: { ...BROWSER, Cookie: me.cookie },
      }),
      { ...env, VAPID_PUBLIC_KEY: undefined } as unknown as Env,
      createExecutionContext(),
    );
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).not.toContain("<script");
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_PAGE_HEAD);
  });

  it("renders the eleven blocks in order, hidden except the one this request shows without script", async () => {
    const me = await user("p41-sc-blocks");
    const mine = await seedSub(me.id);
    const anonymousBrowser = await show("/notifications", me.cookie);
    const knownBrowser = await show(
      "/notifications",
      `${me.cookie}; relay_push=${mine.id}`,
    );
    for (const [shown, visible] of [
      [anonymousBrowser, "sans-script"],
      [knownBrowser, "actif"],
    ] as const) {
      const names = [
        ...regionOf(shown.html).matchAll(/data-etat="([^"]+)"/g),
      ].map((match) => match[1]);
      expect(names).toEqual([...ETATS]);
      expect(visibleEtats(shown.html)).toEqual([visible]);
    }
  });

  it.each(BLOCK_COPY)(
    "renders the block $etat with its exact copy",
    async (copy) => {
      const me = await user(`p41-sc-${copy.etat}`);
      const shown = await show("/notifications", me.cookie);
      const block = blockOf(shown.html, copy.etat);
      expect(block, copy.etat).not.toBe("");
      const text = strip(block);
      if (copy.lead) {
        expect(text).toContain(copy.lead);
      }
      expect(text).toContain(copy.text);
      if (copy.alert) {
        expect(block).toContain(`class="alert ${copy.alert}"`);
        // Errors interrupt the reader when the script shows them; warnings are static text.
        expect(block.includes('role="alert"')).toBe(
          copy.alert === "alert--error",
        );
      }
    },
  );

  it("puts the one primary button in a-activer: a real button, no submit, no colour of danger", async () => {
    const me = await user("p41-sc-primary");
    const shown = await show("/notifications", me.cookie);
    expect((shown.html.match(/btn--primary/g) ?? []).length).toBe(1);
    expect(blockOf(shown.html, "a-activer")).toContain(
      '<button class="btn btn--primary" type="button" data-action="activer">Activer les notifications</button>',
    );
    expect(shown.html).not.toContain("btn--danger");
    expect(blockOf(shown.html, "en-cours")).not.toContain("<button");
    for (const copy of BLOCK_COPY.filter((item) => item.alert)) {
      expect(blockOf(shown.html, copy.etat)).not.toContain("<button");
    }
  });

  it("leaves nothing for the script to write: every sentence it can show is already in the page", async () => {
    const me = await user("p41-sc-nowrite");
    const shown = await show("/notifications", me.cookie);
    const text = strip(regionOf(shown.html));
    for (const copy of BLOCK_COPY) {
      if (copy.lead) {
        expect(text).toContain(copy.lead);
      }
      expect(text).toContain(copy.text);
    }
    expect(text).toContain("Activer les notifications");
  });

  it("renders the same state names as the script uses", async () => {
    const me = await user("p41-sc-names");
    const shown = await show("/notifications", me.cookie);
    const rendered = [
      ...new Set(
        [...shown.html.matchAll(/data-etat="([^"]+)"/g)].map((m) => m[1] ?? ""),
      ),
    ].sort();
    const script = await SELF.fetch(`${BASE}/assets/push/activer.js`);
    const source = await script.text();
    const table = /ETAT\s*=\s*\{([^}]*)\}/.exec(source)?.[1] ?? "";
    const used = [...table.matchAll(/"([^"]+)"/g)]
      .map((match) => match[1] ?? "")
      .sort();
    expect(used).toEqual(rendered);
    expect(rendered).toEqual([...ETATS].sort());
  });

  it("shows a flash and every block together, with the script still loaded", async () => {
    const me = await user("p41-sc-flash");
    const shown = await show("/notifications?msg=activees", me.cookie);
    expect(shown.response.headers.get("Content-Security-Policy")).toBe(
      CSP_NOTIFICATIONS_HEAD,
    );
    expect((shown.html.match(/<script/g) ?? []).length).toBe(1);
    expect(visibleEtats(shown.html)).toEqual(["sans-script"]);
  });
});

describe("every other page", () => {
  it("keeps the page policy, no script and no hidden attribute", async () => {
    const me = await user("p41-sc-other");
    for (const path of ["/messages", "/securite", "/appareils", "/contacts"]) {
      const shown = await show(path, me.cookie);
      expect(shown.response.status, path).toBe(200);
      expect(shown.response.headers.get("Content-Security-Policy"), path).toBe(
        CSP_PAGE_HEAD,
      );
      expect(shown.html, path).not.toContain("<script");
      expect(shown.html, path).not.toMatch(/\shidden[\s=>/]/);
    }
    const signIn = await show("/connexion");
    expect(signIn.response.headers.get("Content-Security-Policy")).toBe(
      CSP_PAGE_HEAD,
    );
    expect(signIn.html).not.toContain("<script");
  });

  it("gives /installer, which holds copy buttons, the page policy plus script-src 'self', worker-src 'none' and the one copier script (plan 08-07, quick task M1)", async () => {
    const me = await user("p41-sc-copy");
    const shown = await show("/installer", me.cookie);
    expect(shown.response.status).toBe(200);
    expect(shown.response.headers.get("Content-Security-Policy")).toBe(
      `${CSP_PAGE_HEAD}; script-src 'self'; worker-src 'none'`,
    );
    expect(
      (shown.html.match(/<script[\s\S]*?<\/script>/g) ?? []).join(""),
    ).toBe('<script src="/assets/copier.js" defer=""></script>');
  });
});

describe("the stylesheet of the page script", () => {
  it("gains the hidden attribute rule and the phase stamp, nothing else", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    const css = await response.text();
    expect(css).toMatch(
      /^\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/m,
    );
    expect(css).toContain(
      "/* phase 04.1: no new token · no new class · one attribute rule [hidden] · one page script (/notifications only) · pre-emit critique: P4 H4 E4 S4 R5 V4 */",
    );
  });

  it("lets a long button label wrap inside the button: nothing widens the page at 320 px (plan 04.1-07)", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    const css = await response.text();
    const rule = /\n\.btn \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).not.toBe("");
    expect(rule).toContain("white-space: normal");
    expect(rule).toContain("max-width: 100%");
    expect(rule).toContain("min-width: 0");
    expect(rule).not.toContain("nowrap");
  });
});
