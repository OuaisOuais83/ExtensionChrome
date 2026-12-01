// NOTIF-02 server side (plan 04.1-05): the routes a browser uses to subscribe, test and unsubscribe,
// the binding cookie relay_push, and the unbinding at sign-out. Every refusal is proven to change
// nothing in push_subscription. The push services are replaced by a fetch spy (https URLs only);
// the Worker itself is reached through SELF.fetch.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { LIMITS } from "../src/core/policy/limits.ts";
import { clearVapidCache } from "../src/core/push.ts";
import {
  BASE,
  type ConsoleCapture,
  captureConsole,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import { countRows } from "./helpers/phase3.ts";
import { freshEmail, freshIp, post } from "./helpers/signin.ts";
import { b64uEncode, newBrowserKeys } from "./helpers/webpush-decrypt.ts";

interface Person {
  id: string;
  email: string;
  cookie: string;
}

async function person(prefix: string): Promise<Person> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, "Personne Abonnée");
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, cookie };
}

function randomPath(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

interface BrowserSub {
  json: {
    endpoint: string;
    expirationTime: null;
    keys: { p256dh: string; auth: string };
  };
  endpoint: string;
}

// What PushSubscription.toJSON() gives, on a real P-256 point.
async function browserSub(
  endpoint = `https://fcm.googleapis.com/fcm/send/${randomPath()}`,
): Promise<BrowserSub> {
  const keys = await newBrowserKeys();
  return {
    json: {
      endpoint,
      expirationTime: null,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
    },
    endpoint,
  };
}

interface JsonOptions {
  cookie?: string;
  origin?: string | null;
  secFetchSite?: string;
  contentType?: string | null;
  raw?: string;
}

function postJson(body: unknown, options: JsonOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { "CF-Connecting-IP": freshIp() };
  if (options.contentType !== null) {
    headers["Content-Type"] = options.contentType ?? "application/json";
  }
  if (options.origin !== null) {
    headers.Origin = options.origin ?? BASE;
  }
  if (options.secFetchSite) {
    headers["Sec-Fetch-Site"] = options.secFetchSite;
  }
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  return SELF.fetch(`${BASE}/notifications/abonnements`, {
    method: "POST",
    redirect: "manual",
    headers,
    body: options.raw ?? JSON.stringify(body),
  });
}

function boundId(response: Response): string {
  const line = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("relay_push="));
  return /^relay_push=([^;]*)/.exec(line ?? "")?.[1] ?? "";
}

function withBinding(person: Person, id: string): string {
  return `${person.cookie}; relay_push=${id}`;
}

interface Row {
  id: string;
  user_id: string;
  endpoint: string;
  last_success_at: number | null;
  failure_count: number;
}

function rowsOf(userId: string): Promise<Row[]> {
  return env.DB.prepare(
    `SELECT id, user_id, endpoint, last_success_at, failure_count
       FROM push_subscription WHERE user_id = ?1 ORDER BY created_at, id`,
  )
    .bind(userId)
    .all<Row>()
    .then((result) => result.results);
}

function snapshot(): Promise<string> {
  return env.DB.prepare(
    "SELECT id, user_id, endpoint, p256dh, auth, service, expires_at, failure_count FROM push_subscription ORDER BY id",
  )
    .all()
    .then((result) => JSON.stringify(result.results));
}

async function subscribeAs(
  who: Person,
  sub?: BrowserSub,
): Promise<{ id: string; sub: BrowserSub }> {
  const chosen = sub ?? (await browserSub());
  const response = await postJson(chosen.json, { cookie: who.cookie });
  expect(response.status).toBe(204);
  return { id: boundId(response), sub: chosen };
}

function subscriptionLines(capture: ConsoleCapture) {
  return capture.lines.flatMap((line) => {
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      return parsed.event === "push_subscription"
        ? [parsed.subscriptionChange]
        : [];
    } catch {
      return [];
    }
  });
}

function pushLines(capture: ConsoleCapture) {
  return capture.lines.flatMap((line) => {
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      return parsed.event === "push_send" ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

interface PushCall {
  url: string;
  topic: string | null;
}

function spyPush(status = 201): PushCall[] {
  const realFetch = globalThis.fetch;
  const calls: PushCall[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;
    if (url.startsWith("https://")) {
      calls.push({ url, topic: new Headers(init?.headers).get("topic") });
      return new Response(null, { status });
    }
    return realFetch(input, init);
  });
  return calls;
}

let capture: ConsoleCapture;

beforeEach(() => {
  capture = captureConsole();
  clearVapidCache();
});

afterEach(() => {
  capture.restore();
  vi.restoreAllMocks();
});

describe("POST /notifications/abonnements", () => {
  let a: Person;
  let c: Person;

  beforeAll(async () => {
    a = await person("p41-sub-a");
    c = await person("p41-sub-c");
  });

  it("stores the subscription, binds this browser with a cookie and answers 204", async () => {
    const sub = await browserSub();
    const response = await postJson(sub.json, { cookie: a.cookie });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    const cookie = response.headers
      .getSetCookie()
      .find((entry) => entry.startsWith("relay_push="));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/^relay_push=psh_[A-Za-z0-9_-]{22};/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toMatch(/Max-Age=34560000/);

    const rows = (await rowsOf(a.id)).filter(
      (row) => row.endpoint === sub.endpoint,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(boundId(response));
    expect(subscriptionLines(capture)).toContain("created");
    expect(capture.text()).not.toContain(sub.endpoint);
    expect(capture.text()).not.toContain(sub.json.keys.p256dh);
  });

  it("keeps the same row when the same browser posts again", async () => {
    const sub = await browserSub();
    const first = await postJson(sub.json, { cookie: a.cookie });
    const second = await postJson(sub.json, { cookie: a.cookie });
    expect(first.status).toBe(204);
    expect(second.status).toBe(204);
    expect(boundId(second)).toBe(boundId(first));
    expect(
      (await rowsOf(a.id)).filter((row) => row.endpoint === sub.endpoint),
    ).toHaveLength(1);
    expect(subscriptionLines(capture)).toEqual(["created", "updated"]);
  });

  it("answers 401 without a session and writes nothing", async () => {
    const before = await snapshot();
    const response = await postJson((await browserSub()).json);
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("");
    expect(await snapshot()).toBe(before);
  });

  it("answers 403 without Origin and Sec-Fetch-Site, or from another site, and writes nothing", async () => {
    const before = await snapshot();
    const body = (await browserSub()).json;
    const none = await postJson(body, { cookie: a.cookie, origin: null });
    const foreign = await postJson(body, {
      cookie: a.cookie,
      origin: "https://evil.example",
    });
    const crossSite = await postJson(body, {
      cookie: a.cookie,
      secFetchSite: "cross-site",
    });
    expect([none.status, foreign.status, crossSite.status]).toEqual([
      403, 403, 403,
    ]);
    expect(await none.text()).toBe("");
    expect(subscriptionLines(capture)).toEqual([
      "origin_refused",
      "origin_refused",
      "origin_refused",
    ]);
    expect(await snapshot()).toBe(before);
  });

  it("answers 403 before 401: a forged request without a session learns nothing", async () => {
    const response = await postJson((await browserSub()).json, {
      origin: "https://evil.example",
    });
    expect(response.status).toBe(403);
  });

  it("answers 415 for another content type and writes nothing", async () => {
    const before = await snapshot();
    const sub = await browserSub();
    const plain = await postJson(sub.json, {
      cookie: a.cookie,
      contentType: "text/plain",
    });
    const form = await postJson(sub.json, {
      cookie: a.cookie,
      contentType: "application/x-www-form-urlencoded",
    });
    const missing = await postJson(sub.json, {
      cookie: a.cookie,
      contentType: null,
    });
    expect(plain.status).toBe(415);
    expect(form.status).toBe(415);
    expect(missing.status).toBe(415);
    expect(await snapshot()).toBe(before);
  });

  it("answers 400 for a body above 4 096 bytes", async () => {
    const before = await snapshot();
    const sub = await browserSub();
    const exact = JSON.stringify(sub.json);
    const padded = `${exact}${" ".repeat(4097 - exact.length)}`;
    expect(new TextEncoder().encode(padded).length).toBe(4097);
    const response = await postJson(null, { cookie: a.cookie, raw: padded });
    expect(response.status).toBe(400);
    expect(await response.text()).toBe("");
    expect(await snapshot()).toBe(before);
  });

  it("answers 400 for a body that is not JSON or whose keys are invalid", async () => {
    const before = await snapshot();
    const sub = await browserSub();
    const notJson = await postJson(null, { cookie: a.cookie, raw: "{nope" });
    const noKeys = await postJson(
      { endpoint: sub.endpoint, expirationTime: null },
      { cookie: a.cookie },
    );
    const badPoint = await postJson(
      {
        ...sub.json,
        keys: {
          p256dh: b64uEncode(new Uint8Array(65).fill(4)),
          auth: sub.json.keys.auth,
        },
      },
      { cookie: a.cookie },
    );
    const extra = await postJson(
      { ...sub.json, extra: "x" },
      { cookie: a.cookie },
    );
    expect(notJson.status).toBe(400);
    expect(noKeys.status).toBe(400);
    expect(badPoint.status).toBe(400);
    expect(extra.status).toBe(400);
    expect(subscriptionLines(capture)).toEqual([
      "refused_invalid",
      "refused_invalid",
      "refused_invalid",
      "refused_invalid",
    ]);
    expect(await notJson.text()).toBe("");
    expect(await snapshot()).toBe(before);
  });

  it("answers 422 for an endpoint outside the allow-list", async () => {
    const before = await snapshot();
    const sub = await browserSub(
      "https://fcm.googleapis.com.evil.test/fcm/send/abc",
    );
    const response = await postJson(sub.json, { cookie: a.cookie });
    expect(response.status).toBe(422);
    expect(await response.text()).toBe("");
    expect(subscriptionLines(capture)).toEqual(["refused_endpoint"]);
    expect(capture.text()).not.toContain("evil.test");
    expect(await snapshot()).toBe(before);
  });

  it("answers 429 above the hourly cap and stores nothing more", async () => {
    const limited = await person("p41-sub-rate");
    const sub = await browserSub();
    for (let index = 0; index < LIMITS.pushSubscribesPerHour; index += 1) {
      const ok = await postJson(sub.json, { cookie: limited.cookie });
      expect(ok.status).toBe(204);
    }
    const before = await snapshot();
    const refused = await postJson(sub.json, { cookie: limited.cookie });
    expect(refused.status).toBe(429);
    expect(await refused.text()).toBe("");
    expect(subscriptionLines(capture).at(-1)).toBe("refused_rate");
    expect(await snapshot()).toBe(before);
    const other = await postJson((await browserSub()).json, {
      cookie: a.cookie,
    });
    expect(other.status).toBe(204);
  });

  it("moves an endpoint to the account that enables it last", async () => {
    const sub = await browserSub();
    const first = await subscribeAs(a, sub);
    const second = await postJson(sub.json, { cookie: c.cookie });
    expect(second.status).toBe(204);
    const owner = await env.DB.prepare(
      "SELECT user_id FROM push_subscription WHERE endpoint = ?1",
    )
      .bind(sub.endpoint)
      .first<{ user_id: string }>();
    expect(owner?.user_id).toBe(c.id);
    expect((await rowsOf(a.id)).some((row) => row.id === first.id)).toBe(false);
    expect(subscriptionLines(capture).at(-1)).toBe("moved");
  });
});

describe("POST /notifications/essai", () => {
  let who: Person;
  const FORM = (path: string, cookie: string) => post(path, {}, { cookie });

  beforeAll(async () => {
    who = await person("p41-essai");
  });

  it("sends one awaited test push to the bound browser and flashes success", async () => {
    const { id, sub } = await subscribeAs(who);
    const calls = spyPush(201);
    const response = await FORM("/notifications/essai", withBinding(who, id));
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/notifications?msg=essai-envoye",
    );
    expect(calls).toEqual([{ url: sub.endpoint, topic: "essai" }]);
    expect(pushLines(capture)).toEqual([
      {
        event: "push_send",
        pushKind: "essai",
        pushService: "google",
        pushOutcome: "sent",
      },
    ]);
  });

  it("deletes the row and flashes expired when the push service answers 410", async () => {
    const { id } = await subscribeAs(who);
    spyPush(410);
    const response = await FORM("/notifications/essai", withBinding(who, id));
    expect(response.headers.get("Location")).toBe(
      "/notifications?msg=essai-expire",
    );
    expect((await rowsOf(who.id)).some((row) => row.id === id)).toBe(false);
  });

  it("flashes failed on a 500 and keeps the row", async () => {
    const { id } = await subscribeAs(who);
    spyPush(500);
    const response = await FORM("/notifications/essai", withBinding(who, id));
    expect(response.headers.get("Location")).toBe(
      "/notifications?msg=essai-echec",
    );
    expect((await rowsOf(who.id)).some((row) => row.id === id)).toBe(true);
  });

  it("flashes expired without any request when no cookie names a row of the user", async () => {
    const calls = spyPush();
    const noCookie = await FORM("/notifications/essai", who.cookie);
    const stale = await FORM(
      "/notifications/essai",
      withBinding(who, `psh_${"Z".repeat(22)}`),
    );
    const garbage = await FORM(
      "/notifications/essai",
      withBinding(who, "not-an-id"),
    );
    for (const response of [noCookie, stale, garbage]) {
      expect(response.status).toBe(303);
      expect(response.headers.get("Location")).toBe(
        "/notifications?msg=essai-expire",
      );
    }
    expect(calls).toHaveLength(0);
  });

  it("does not send to the subscription of another user named by the cookie", async () => {
    const other = await person("p41-essai-other");
    const theirs = await subscribeAs(other);
    const calls = spyPush();
    const response = await FORM(
      "/notifications/essai",
      withBinding(who, theirs.id),
    );
    expect(response.headers.get("Location")).toBe(
      "/notifications?msg=essai-expire",
    );
    expect(calls).toHaveLength(0);
    expect(await rowsOf(other.id)).toHaveLength(1);
  });

  it("flashes rate-limited from the sixth test of the hour, without a request", async () => {
    const limited = await person("p41-essai-rate");
    const { id } = await subscribeAs(limited);
    const calls = spyPush(201);
    const cookie = withBinding(limited, id);
    for (let index = 0; index < LIMITS.pushTestsPerHour; index += 1) {
      const ok = await FORM("/notifications/essai", cookie);
      expect(ok.headers.get("Location")).toBe(
        "/notifications?msg=essai-envoye",
      );
    }
    expect(calls).toHaveLength(LIMITS.pushTestsPerHour);
    const sixth = await FORM("/notifications/essai", cookie);
    expect(sixth.headers.get("Location")).toBe(
      "/notifications?msg=essai-limite",
    );
    expect(calls).toHaveLength(LIMITS.pushTestsPerHour);
  });

  it("refuses without a session (302 to sign-in) and without a same-origin header (403), sending nothing", async () => {
    const { id } = await subscribeAs(who);
    const calls = spyPush();
    const anonymous = await post(
      "/notifications/essai",
      {},
      { cookie: `relay_push=${id}` },
    );
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get("Location")).toBe(
      "/connexion?next=%2Fnotifications",
    );
    const forged = await post(
      "/notifications/essai",
      {},
      { cookie: withBinding(who, id), withOrigin: false },
    );
    expect(forged.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});

describe("POST /notifications/desabonnement", () => {
  it("deletes this browser's row, clears the cookie and flashes", async () => {
    const who = await person("p41-off");
    const mine = await subscribeAs(who);
    const kept = await subscribeAs(who);
    const response = await post(
      "/notifications/desabonnement",
      {},
      { cookie: withBinding(who, mine.id) },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/notifications?msg=desactivees",
    );
    const cleared = response.headers
      .getSetCookie()
      .find((entry) => entry.startsWith("relay_push="));
    expect(cleared).toMatch(/Max-Age=0/);
    expect(cleared).toContain("Path=/");
    const ids = (await rowsOf(who.id)).map((row) => row.id);
    expect(ids).not.toContain(mine.id);
    expect(ids).toContain(kept.id);
    expect(subscriptionLines(capture)).toContain("deleted");
  });

  it("deletes nothing when the cookie names another user's subscription", async () => {
    const who = await person("p41-off-x");
    const other = await person("p41-off-y");
    const theirs = await subscribeAs(other);
    const before = await snapshot();
    const response = await post(
      "/notifications/desabonnement",
      {},
      { cookie: withBinding(who, theirs.id) },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/notifications?msg=desactivees",
    );
    expect(await snapshot()).toBe(before);
  });

  it("refuses without a session (302) and without a same-origin header (403) and changes nothing", async () => {
    const who = await person("p41-off-z");
    const mine = await subscribeAs(who);
    const before = await snapshot();
    const anonymous = await post(
      "/notifications/desabonnement",
      {},
      { cookie: `relay_push=${mine.id}` },
    );
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get("Location")).toBe(
      "/connexion?next=%2Fnotifications",
    );
    const forged = await post(
      "/notifications/desabonnement",
      {},
      { cookie: withBinding(who, mine.id), withOrigin: false },
    );
    expect(forged.status).toBe(403);
    expect(await snapshot()).toBe(before);
  });
});

describe("POST /notifications/tout-desactiver", () => {
  it("deletes every row of the user and only theirs, then clears the cookie", async () => {
    const who = await person("p41-all");
    const other = await person("p41-all-other");
    const first = await subscribeAs(who);
    await subscribeAs(who);
    await subscribeAs(other);
    const response = await post(
      "/notifications/tout-desactiver",
      {},
      { cookie: withBinding(who, first.id) },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/notifications?msg=tout-desactive",
    );
    expect(await rowsOf(who.id)).toHaveLength(0);
    expect(await rowsOf(other.id)).toHaveLength(1);
    expect(
      response.headers
        .getSetCookie()
        .find((entry) => entry.startsWith("relay_push=")),
    ).toMatch(/Max-Age=0/);
    expect(subscriptionLines(capture)).toContain("deleted_all");
  });

  it("refuses without a session (302) and without a same-origin header (403) and changes nothing", async () => {
    const who = await person("p41-all-z");
    await subscribeAs(who);
    const before = await snapshot();
    const anonymous = await post("/notifications/tout-desactiver", {});
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get("Location")).toBe(
      "/connexion?next=%2Fnotifications",
    );
    const forged = await post(
      "/notifications/tout-desactiver",
      {},
      { cookie: who.cookie, withOrigin: false },
    );
    expect(forged.status).toBe(403);
    expect(await snapshot()).toBe(before);
  });
});

describe("POST /deconnexion unbinds this browser", () => {
  it("deletes the subscription bound to the signed-out session and clears the cookie", async () => {
    const who = await person("p41-out");
    const mine = await subscribeAs(who);
    const kept = await subscribeAs(who);
    const response = await post(
      "/deconnexion",
      {},
      { cookie: withBinding(who, mine.id) },
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/connexion?msg=deconnecte");
    expect(
      response.headers
        .getSetCookie()
        .find((entry) => entry.startsWith("relay_push=")),
    ).toMatch(/Max-Age=0/);
    const ids = (await rowsOf(who.id)).map((row) => row.id);
    expect(ids).not.toContain(mine.id);
    expect(ids).toContain(kept.id);
    expect(subscriptionLines(capture)).toContain("unbound_signout");
    // The session really ended: the sign-out forwards its own cookies as before.
    expect(response.headers.getSetCookie().length).toBeGreaterThan(1);
  });

  it("leaves another user's subscription named by the cookie untouched", async () => {
    const who = await person("p41-out-x");
    const other = await person("p41-out-y");
    const theirs = await subscribeAs(other);
    const response = await post(
      "/deconnexion",
      {},
      { cookie: withBinding(who, theirs.id) },
    );
    expect(response.status).toBe(302);
    expect(await rowsOf(other.id)).toHaveLength(1);
    expect(subscriptionLines(capture)).not.toContain("unbound_signout");
  });

  it("does nothing to subscriptions when there is no session, and keeps its behaviour", async () => {
    const who = await person("p41-out-z");
    const mine = await subscribeAs(who);
    const response = await post(
      "/deconnexion",
      {},
      { cookie: `relay_push=${mine.id}` },
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/connexion?msg=deconnecte");
    expect(await rowsOf(who.id)).toHaveLength(1);
  });

  it("still refuses a foreign origin with the 403 page and changes nothing", async () => {
    const who = await person("p41-out-w");
    const mine = await subscribeAs(who);
    const response = await post(
      "/deconnexion",
      {},
      { cookie: withBinding(who, mine.id), withOrigin: false },
    );
    expect(response.status).toBe(403);
    expect(await rowsOf(who.id)).toHaveLength(1);
  });
});

describe("no state change without a valid request", () => {
  it("a GET to every push route changes nothing", async () => {
    const who = await person("p41-get");
    await subscribeAs(who);
    const before = await snapshot();
    for (const path of [
      "/notifications/abonnements",
      "/notifications/desabonnement",
      "/notifications/essai",
      "/notifications/tout-desactiver",
    ]) {
      const response = await SELF.fetch(`${BASE}${path}`, {
        redirect: "manual",
        headers: { Cookie: who.cookie },
      });
      expect(response.status).toBe(404);
    }
    expect(await snapshot()).toBe(before);
    expect(await countRows("push_subscription", "user_id = ?1", [who.id])).toBe(
      1,
    );
  });
});
