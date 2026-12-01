// The notifications settings page, section « Dans Claude » (plan 04.1-03, UI-SPEC P45, P46, D78,
// D79, D88): the state of the in-Claude reminder, its no-JavaScript switch and every way the
// switch can be refused. GET never writes; the POST is same-origin, signed in, and reads the
// value from the button.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fmtDuration } from "../src/core/policy/egress.ts";
import { REMIND_INTERVAL_MS } from "../src/core/reminders.ts";
import { CSP_PAGE, fmtDay, fmtTime } from "../src/ui/page.tsx";
import {
  BASE,
  type ConsoleCapture,
  captureConsole,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import { decode, freshEmail, h1Of, post } from "./helpers/signin.ts";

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
      CSP_PAGE,
    );
    expect(shown.response.headers.get("Cache-Control")).toBe("no-store");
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
    expect(shown.html).not.toContain('type="hidden"');
    expect(strip(shown.html)).toContain(SCOPE_NOTE);
    expect(strip(shown.html)).toContain(
      `${PHRASE_LEAD} voir la phrase à copier`,
    );
    expect(shown.html).toContain('href="/installer#etre-prevenu"');
    expect(shown.html).not.toContain("<script");
    expect(shown.html).not.toContain("btn--primary");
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
    expect(shown.html).not.toContain("btn--primary");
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
      expect(none.html, msg).not.toContain('class="alert');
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
