// Log hygiene over the whole journey of the notifications phase (plan 04.1-07, threat T-04-1-34):
// a canary placed in a brief title and body, in a display name and in an e-mail local part, and no
// endpoint, push key, subscription id or message id, may appear in any captured log line, and every
// line is an enum-only event with, when it names a route, a route template.
// The journey: A sends a brief to B (arrival push), B's next tool answer carries the count line,
// B switches the reminder off from Claude and on the web, one test push, a second brief whose push
// service answers 410 (the row is deleted), the switch off of one browser and of all of them,
// the sign-out of a bound browser, and the hourly purge from the scheduled handler.
import {
  createExecutionContext,
  SELF,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearVapidCache } from "../src/core/push.ts";
import worker from "../src/index.ts";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { freshIp, post } from "./helpers/signin.ts";
import { newBrowserKeys } from "./helpers/webpush-decrypt.ts";

const BODY_CANARY = "CANARY-NOTIF-BODY";
const TITLE_CANARY = "CANARY-NOTIF-TITLE";
const NAME_CANARY = "KANARINOTIFNOM";
// Lowercase and without separators: it must survive e-mail normalisation to be searchable.
const MAIL_CANARY = "canarynotifmail";

let capture: ReturnType<typeof captureConsole> | null = null;

afterEach(() => {
  capture?.restore();
  capture = null;
  vi.restoreAllMocks();
});

interface PushCall {
  url: string;
}

// Answers 410 for the endpoints in `gone`, 201 for every other https request, and passes the rest
// (the Worker itself) to the original fetch.
function spyPush(gone: ReadonlySet<string>): PushCall[] {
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
      calls.push({ url });
      return new Response(null, { status: gone.has(url) ? 410 : 201 });
    }
    return realFetch(input, init);
  });
  return calls;
}

interface Browser {
  endpoint: string;
  p256dh: string;
  auth: string;
  id: string;
  cookie: string;
}

// A real P-256 point and a 16-byte secret, as PushSubscription.toJSON() gives them, posted as the
// page script does. The binding cookie carries the subscription id.
async function subscribe(
  sessionCookie: string,
  endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID().replaceAll("-", "")}`,
): Promise<Browser> {
  const keys = await newBrowserKeys();
  const response = await SELF.fetch(`${BASE}/notifications/abonnements`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/json",
      Origin: BASE,
      "CF-Connecting-IP": freshIp(),
      Cookie: sessionCookie,
    },
    body: JSON.stringify({
      endpoint,
      expirationTime: null,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
    }),
  });
  expect(response.status).toBe(204);
  const id =
    /^relay_push=([^;]*)/.exec(
      response.headers
        .getSetCookie()
        .find((entry) => entry.startsWith("relay_push=")) ?? "",
    )?.[1] ?? "";
  expect(id).toMatch(/^psh_[A-Za-z0-9_-]{22}$/);
  return {
    endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    id,
    cookie: `${sessionCookie}; relay_push=${id}`,
  };
}

async function rowExists(endpoint: string): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT 1 AS one FROM push_subscription WHERE endpoint = ?1",
  )
    .bind(endpoint)
    .first();
  return row !== null;
}

async function runScheduled(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled(
    {
      scheduledTime: Date.now(),
      cron: "17 * * * *",
      noRetry() {},
    } as ScheduledController,
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
}

const COUNT_LINE =
  /^Messages reçus en attente de décision de l'utilisateur sur .+ : [1-9][0-9]*\.$/;

describe("logs over the notifications journey", () => {
  it("never carry a title, a body, a name, an address, an endpoint, a push key or an identifier, and stay enum-only", async () => {
    capture = captureConsole();
    clearVapidCache();
    const a = await accountWithClaude(
      `${MAIL_CANARY}-a`,
      `${NAME_CANARY} Alice`,
    );
    const b = await accountWithClaude(
      `${MAIL_CANARY}-b`,
      `${NAME_CANARY} Bruno`,
    );
    await insertContactPair(a.id, b.id);

    const gone = new Set<string>();
    const calls = spyPush(gone);
    const browsers: Browser[] = [];
    const messageIds: string[] = [];

    // B enables notifications in a first browser; A sends a brief carrying the canaries.
    const first = await subscribe(b.cookie);
    browsers.push(first);
    const brief = {
      ...sampleBrief(BODY_CANARY),
      title: `Brief ${TITLE_CANARY}`,
    };
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...brief,
    });
    expect(sent.isError, sent.text).toBe(false);
    messageIds.push(String(sent.structured?.messageId));
    await vi.waitFor(
      () => {
        expect(
          calls.filter((call) => call.url === first.endpoint),
        ).toHaveLength(1);
      },
      { timeout: 5000 },
    );

    // B's next tool answer ends with the count line; the one after it does not carry it again.
    const firstAnswer = await callTool(b.token, "ping", {});
    expect(firstAnswer.isError).toBe(false);
    expect(COUNT_LINE.test(firstAnswer.blocks.at(-1) ?? "")).toBe(true);
    const secondAnswer = await callTool(b.token, "ping", {});
    expect(secondAnswer.blocks.some((block) => COUNT_LINE.test(block))).toBe(
      false,
    );

    // The reminder switch: from Claude, then on the web.
    const off = await callTool(b.token, "set_reminders", { enabled: false });
    expect(off.isError, off.text).toBe(false);
    const webOn = await post(
      "/notifications/rappels",
      { rappels: "on" },
      { cookie: b.cookie },
    );
    expect(webOn.status).toBe(303);
    const webOff = await post(
      "/notifications/rappels",
      { rappels: "off" },
      { cookie: b.cookie },
    );
    expect(webOff.status).toBe(303);

    // One test push to the bound browser.
    const test = await post(
      "/notifications/essai",
      {},
      { cookie: first.cookie },
    );
    expect(test.status).toBe(303);
    expect(test.headers.get("location")).toBe(
      "/notifications?msg=essai-envoye",
    );

    // A second browser, switched off on its own.
    const second = await subscribe(b.cookie);
    browsers.push(second);
    const unbound = await post(
      "/notifications/desabonnement",
      {},
      { cookie: second.cookie },
    );
    expect(unbound.status).toBe(303);
    expect(await rowExists(second.endpoint)).toBe(false);

    // A third browser whose push service answers 410: the next arrival deletes its row.
    const third = await subscribe(b.cookie);
    browsers.push(third);
    gone.add(third.endpoint);
    const again = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief(BODY_CANARY),
      title: `Suite ${TITLE_CANARY}`,
    });
    expect(again.isError, again.text).toBe(false);
    messageIds.push(String(again.structured?.messageId));
    await vi.waitFor(
      async () => {
        expect(await rowExists(third.endpoint)).toBe(false);
      },
      { timeout: 5000 },
    );
    expect(await rowExists(first.endpoint)).toBe(true);

    // Every browser switched off at once, then a fourth one bound to the session that ends.
    const all = await post(
      "/notifications/tout-desactiver",
      {},
      { cookie: first.cookie },
    );
    expect(all.status).toBe(303);
    expect(await rowExists(first.endpoint)).toBe(false);
    const fourth = await subscribe(b.cookie);
    browsers.push(fourth);
    const signOut = await post("/deconnexion", {}, { cookie: fourth.cookie });
    expect(signOut.status).toBe(302);
    expect(await rowExists(fourth.endpoint)).toBe(false);

    // The hourly purge: a subscription that failed five times is deleted by the scheduled handler.
    const dead = await subscribe(a.cookie);
    browsers.push(dead);
    await env.DB.prepare(
      "UPDATE push_subscription SET failure_count = 5 WHERE endpoint = ?1",
    )
      .bind(dead.endpoint)
      .run();
    await runScheduled();
    expect(await rowExists(dead.endpoint)).toBe(false);

    const lines = capture.lines;
    const text = capture.text();
    expect(lines.length).toBeGreaterThan(20);

    // No canary, no address, no endpoint, no push key, no identifier, anywhere.
    const forbidden = [
      BODY_CANARY,
      TITLE_CANARY,
      NAME_CANARY,
      MAIL_CANARY,
      a.email,
      b.email,
      ...messageIds,
      ...browsers.flatMap((browser) => [
        browser.endpoint,
        browser.endpoint.split("/").at(-1) ?? "",
        browser.p256dh,
        browser.auth,
        browser.id,
      ]),
    ];
    for (const needle of forbidden) {
      expect(needle.length).toBeGreaterThan(10);
      expect(text, `a log line carries ${needle.slice(0, 12)}`).not.toContain(
        needle,
      );
    }
    // Whatever the shape, no subscription id and no message id of the product's formats.
    expect(text).not.toMatch(/psh_[A-Za-z0-9_-]{22}/);
    expect(text).not.toMatch(/msg_[A-Za-z0-9_-]{22}/);

    // Every line is JSON, an event of the enum, and when it names a route, a template.
    const events = new Set<string>();
    const parsedLines: Record<string, unknown>[] = [];
    for (const line of lines) {
      const raw = JSON.parse(line) as Record<string, unknown>;
      parsedLines.push(raw);
      const parsed = LogEventSchema.safeParse(raw);
      expect(
        parsed.success,
        `line outside the schema: ${line.slice(0, 80)}`,
      ).toBe(true);
      if (parsed.success) {
        events.add(parsed.data.event);
        if (parsed.data.route !== undefined) {
          expect(ROUTE_TEMPLATES).toContain(parsed.data.route);
        }
      }
    }
    // The journey did produce the lines of the phase: the proof is not an empty capture.
    for (const event of [
      "tool_outcome",
      "reminder_pref",
      "push_send",
      "push_subscription",
      "push_cleanup",
      "http_request",
    ]) {
      expect(events, `no ${event} line over the journey`).toContain(event);
    }
    expect(
      parsedLines.some(
        (line) =>
          line.event === "tool_outcome" && line.reminderLine === "shown",
      ),
    ).toBe(true);
    const routes = parsedLines.map((entry) => entry.route);
    expect(routes).toContain("/notifications/:action");
  });
});
