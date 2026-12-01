// NOTIF-02 server side (plan 04.1-04): a brief sent from Claude produces one encrypted Web Push
// request on the recipient's browser subscription, carrying the verified sender e-mail and the
// message id only. The request body is decrypted by the independent RFC 8291 oracle of
// test/helpers/webpush-decrypt.ts, never by the library; fetch is tested by spying on
// globalThis.fetch (the push endpoint is answered, every other URL goes to the original fetch).
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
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
import { markTainted } from "../src/core/policy/egress.ts";
import { LIMITS } from "../src/core/policy/limits.ts";
import {
  arrivalPayload,
  clearVapidCache,
  dispatchArrivalPush,
  runPushMaintenance,
  sendTestPush,
  testPayload,
} from "../src/core/push.ts";
import {
  listSubscriptions,
  parseSubscription,
  purgeSubscriptions,
  upsertSubscription,
} from "../src/core/push-subscriptions.ts";
import { testOutbox } from "../src/email/sender.ts";
import worker from "../src/index.ts";
import { callInProcess } from "./helpers/in-process.ts";
import { type ConsoleCapture, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { acceptedMessage, openMessage, readerPair } from "./helpers/phase4.ts";
import { freshEmail, page, post } from "./helpers/signin.ts";
import {
  type BrowserKeys,
  b64uEncode,
  decryptWebPush,
  newBrowserKeys,
  verifyVapidAuthorization,
} from "./helpers/webpush-decrypt.ts";

const BRIEF_CANARY = "CANARY-PUSH-BRIEF-0414";
const NAME_CANARY = "Canarynom0414";

interface PushCall {
  url: string;
  headers: Headers;
  body: Uint8Array;
  redirect: string | undefined;
  signal: AbortSignal | undefined;
}

// Records every https request (the push services, and anything the code should never contact),
// answers it with the given response, and passes every other URL to the original fetch.
function spyPush(
  answer: (call: PushCall) => Response | Promise<Response> = () =>
    new Response(null, { status: 201 }),
): PushCall[] {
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
      const call: PushCall = {
        url,
        headers: new Headers(init?.headers),
        body: new Uint8Array(init?.body as Uint8Array),
        redirect: init?.redirect,
        signal: init?.signal ?? undefined,
      };
      calls.push(call);
      return answer(call);
    }
    return realFetch(input, init);
  });
  return calls;
}

function randomPath(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

interface Subscribed {
  keys: BrowserKeys;
  endpoint: string;
}

async function subscribe(
  userId: string,
  endpoint = `https://fcm.googleapis.com/fcm/send/${randomPath()}`,
): Promise<Subscribed> {
  const keys = await newBrowserKeys();
  const parsed = await parseSubscription({
    endpoint,
    expirationTime: null,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  });
  if (!parsed.ok) {
    throw new Error(`subscription refused: ${parsed.reason}`);
  }
  await upsertSubscription(env.DB, userId, parsed, Date.now());
  return { keys, endpoint };
}

async function sendBrief(
  from: ClaudeAccount,
  to: ClaudeAccount,
  canary: string,
): Promise<{ status: string; messageId: string }> {
  const sent = await callTool(from.token, "send_message", {
    to: to.email,
    ...sampleBrief(canary),
  });
  expect(sent.isError, sent.text).toBe(false);
  return {
    status: String(sent.structured?.status),
    messageId: String(sent.structured?.messageId),
  };
}

function pushLines(capture: ConsoleCapture): Record<string, unknown>[] {
  return capture.lines.flatMap((line) => {
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      return parsed.event === "push_send" ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

function arrivalMails(address: string) {
  return testOutbox().filter(
    (mail) =>
      mail.to === address &&
      mail.subject === `Nouveau message sur ${env.PRODUCT_NAME}`,
  );
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 150));
}

describe("tracer", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let capture: ConsoleCapture;

  beforeAll(async () => {
    a = await accountWithClaude("alice-push", NAME_CANARY);
    b = await accountWithClaude("bruno-push");
    await insertContactPair(a.id, b.id);
  });

  beforeEach(() => {
    capture = captureConsole();
  });

  afterEach(() => {
    capture.restore();
    vi.restoreAllMocks();
  });

  it("sends one encrypted push with the verified sender e-mail and the message id only", async () => {
    const sub = await subscribe(b.id);
    const calls = spyPush();

    const sent = await sendBrief(a, b, BRIEF_CANARY);
    expect(sent.status).toBe("sent");
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    await vi.waitFor(() => {
      expect(pushLines(capture)).toHaveLength(1);
    });

    const call = calls[0];
    if (!call) {
      throw new Error("no push call");
    }
    expect(call.url).toBe(sub.endpoint);
    expect(call.redirect).toBe("manual");
    expect(call.headers.get("content-encoding")).toBe("aes128gcm");
    expect(call.headers.get("content-type")).toBe("application/octet-stream");
    expect(call.headers.get("ttl")).toBe("86400");
    expect(call.headers.get("urgency")).toBe("high");
    expect(call.headers.get("topic")).toBe("arrivee");

    const claims = await verifyVapidAuthorization(
      call.headers.get("authorization") ?? "",
      env.VAPID_PUBLIC_KEY,
    );
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.sub).toBe(env.VAPID_SUBJECT);
    expect(claims.exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(
      24 * 3600,
    );

    const plaintext = new TextDecoder().decode(
      await decryptWebPush({
        body: call.body,
        privateKey: sub.keys.privateKey,
        publicRaw: sub.keys.publicRaw,
        authRaw: sub.keys.authRaw,
      }),
    );
    const payload = JSON.parse(plaintext) as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(
      ["ask", "body", "id", "title", "type", "v"].sort(),
    );
    expect(payload).toEqual({
      v: 1,
      type: "arrivee",
      ask: `Ouvre mes briefs ${env.PRODUCT_NAME} en attente`,
      id: sent.messageId,
      title: `Nouveau message sur ${env.PRODUCT_NAME}`,
      body: `De ${a.email} (adresse vérifiée par ${env.PRODUCT_NAME}).`,
    });
    expect(plaintext).not.toContain(BRIEF_CANARY);
    expect(plaintext).not.toContain(NAME_CANARY);

    const row = await env.DB.prepare(
      "SELECT last_success_at, failure_count FROM push_subscription WHERE endpoint = ?1",
    )
      .bind(sub.endpoint)
      .first<{ last_success_at: number | null; failure_count: number }>();
    expect(row?.last_success_at).not.toBeNull();
    expect(row?.failure_count).toBe(0);

    expect(pushLines(capture)).toEqual([
      {
        event: "push_send",
        pushKind: "arrivee",
        pushService: "google",
        pushOutcome: "sent",
      },
    ]);
    const logged = capture.text();
    expect(logged).not.toContain(sub.endpoint);
    expect(logged).not.toContain(sub.keys.p256dh);
    expect(logged).not.toContain(sub.keys.auth);
    expect(logged).not.toContain(a.email);
    expect(logged).not.toContain(b.email);

    // The arrival e-mail is the safety net: dispatched exactly as before.
    await vi.waitFor(() => {
      expect(arrivalMails(b.email)).toHaveLength(1);
    });
  });

  it("sends nothing more for a resend of the same brief, and nothing for a recipient without subscription", async () => {
    const lonely = await accountWithClaude("carole-push");
    await insertContactPair(a.id, lonely.id);
    const dora = await accountWithClaude("dora-push");
    await insertContactPair(a.id, dora.id);
    const calls = spyPush();
    await subscribe(dora.id);

    const first = await sendBrief(a, dora, "CANARY-PUSH-DUP");
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    const again = await sendBrief(a, dora, "CANARY-PUSH-DUP");
    expect(again.status).toBe("duplicate");
    expect(again.messageId).toBe(first.messageId);
    const toLonely = await sendBrief(a, lonely, "CANARY-PUSH-LONELY");
    expect(toLonely.status).toBe("sent");
    await settle();
    expect(calls).toHaveLength(1);
    expect(
      await countRows("push_subscription", "user_id = ?1", [lonely.id]),
    ).toBe(0);
  });
  it("pads the ciphertext to one constant length whatever the length of the sender e-mail", async () => {
    const longSender = await accountWithClaude(`${"long".repeat(12)}-push`);
    const erin = await accountWithClaude("erin-push");
    await insertContactPair(a.id, erin.id);
    await insertContactPair(longSender.id, erin.id);
    const sub = await subscribe(erin.id);
    const calls = spyPush();

    await sendBrief(a, erin, "CANARY-PUSH-SHORT");
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    await sendBrief(longSender, erin, "CANARY-PUSH-LONG");
    await vi.waitFor(() => {
      expect(calls).toHaveLength(2);
    });
    expect(longSender.email.length).toBeGreaterThan(a.email.length + 20);
    const lengths = calls.map((call) => call.body.length);
    expect(lengths[0]).toBe(lengths[1]);
    const second = calls[1];
    if (!second) {
      throw new Error("no second push call");
    }
    const payload = JSON.parse(
      new TextDecoder().decode(
        await decryptWebPush({
          body: second.body,
          privateKey: sub.keys.privateKey,
          publicRaw: sub.keys.publicRaw,
          authRaw: sub.keys.authRaw,
        }),
      ),
    ) as { body: string };
    expect(payload.body).toContain(longSender.email);
  });
});

// ---------------------------------------------------------------------------------------------
// Delivery hardening (task 3)
// ---------------------------------------------------------------------------------------------

interface Delivery {
  sender: ClaudeAccount;
  recipient: ClaudeAccount;
  messageId: string;
}

// A sender, a recipient (no subscription yet) and one delivered message between them.
async function delivery(tag: string): Promise<Delivery> {
  const sender = await accountWithClaude(`${tag}-s`);
  const recipient = await accountWithClaude(`${tag}-r`);
  await insertContactPair(sender.id, recipient.id);
  const sent = await sendBrief(sender, recipient, `CANARY-PUSH-${tag}`);
  expect(sent.status).toBe("sent");
  await settle();
  return { sender, recipient, messageId: sent.messageId };
}

interface InsertedSub extends Subscribed {
  id: string;
}

// A row written directly, for the states the public path forbids.
async function insertSub(
  userId: string,
  options: {
    endpoint?: string;
    service?: string;
    lastSuccessAt?: number | null;
    failureCount?: number;
    createdAt?: number;
  } = {},
): Promise<InsertedSub> {
  const keys = await newBrowserKeys();
  const endpoint =
    options.endpoint ?? `https://fcm.googleapis.com/fcm/send/${randomPath()}`;
  const id = `psh_${randomPath().slice(0, 22)}`;
  await env.DB.prepare(
    `INSERT INTO push_subscription
       (id, user_id, endpoint, p256dh, auth, service, created_at, last_success_at, failure_count)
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
      options.failureCount ?? 0,
    )
    .run();
  return { id, keys, endpoint };
}

interface SubState {
  last_success_at: number | null;
  last_failure_at: number | null;
  failure_count: number;
}

function subState(endpoint: string): Promise<SubState | null> {
  return env.DB.prepare(
    "SELECT last_success_at, last_failure_at, failure_count FROM push_subscription WHERE endpoint = ?1",
  )
    .bind(endpoint)
    .first<SubState>();
}

async function resetSubs(userId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM push_subscription WHERE user_id = ?1")
    .bind(userId)
    .run();
}

const SAMPLE_KEYS = async () => {
  const keys = await newBrowserKeys();
  return { p256dh: keys.p256dh, auth: keys.auth };
};

describe("allow-list", () => {
  const ACCEPTED: [string, string][] = [
    ["https://fcm.googleapis.com/fcm/send/abc", "google"],
    ["https://updates.push.services.mozilla.com/wpush/v2/abc", "mozilla"],
    ["https://web.push.apple.com/QGxyz", "apple"],
    ["https://api.push.apple.com/3/device/abc", "apple"],
    ["https://wns2-par02p.notify.windows.com/?token=abc", "microsoft"],
  ];

  it.each(ACCEPTED)("accepts %s as %s", async (endpoint, service) => {
    const parsed = await parseSubscription({
      endpoint,
      expirationTime: null,
      keys: await SAMPLE_KEYS(),
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.service).toBe(service);
    }
  });

  const REFUSED_ENDPOINTS = [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.evil.test/fcm/send/abc",
    "https://evilfcm.googleapis.com/fcm/send/abc",
    "https://user:pw@fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com@evil.test/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://127.0.0.1/fcm/send/abc",
    "https://[::1]/fcm/send/abc",
    "https://evilpush.apple.com/x",
    "https://push.apple.com.evil.test/x",
    "https://evil.notify.windows.com.evil.test/x",
    "ftp://updates.push.services.mozilla.com/x",
    `https://fcm.googleapis.com/${"a".repeat(1025)}`,
  ];

  it.each(REFUSED_ENDPOINTS)("refuses the endpoint %s", async (endpoint) => {
    const parsed = await parseSubscription({
      endpoint,
      expirationTime: null,
      keys: await SAMPLE_KEYS(),
    });
    expect(parsed).toEqual({ ok: false, reason: "endpoint" });
  });

  it("refuses keys that are not what a browser holds", async () => {
    const good = await SAMPLE_KEYS();
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
    const offCurve = new Uint8Array(65).fill(1);
    offCurve[0] = 0x04;
    const compressedPrefix = new Uint8Array(65).fill(1);
    compressedPrefix[0] = 0x02;
    const cases: Record<string, unknown> = {
      "p256dh of 86 characters": {
        endpoint,
        keys: { ...good, p256dh: good.p256dh.slice(0, 86) },
      },
      "65 bytes that are not a P-256 point": {
        endpoint,
        keys: { ...good, p256dh: b64uEncode(offCurve) },
      },
      "65 bytes without the uncompressed prefix": {
        endpoint,
        keys: { ...good, p256dh: b64uEncode(compressedPrefix) },
      },
      "auth of 21 characters": {
        endpoint,
        keys: { ...good, auth: good.auth.slice(0, 21) },
      },
      "an extra key in keys": { endpoint, keys: { ...good, extra: "x" } },
      "an extra top-level field": { endpoint, keys: good, extra: 1 },
      "a missing auth": { endpoint, keys: { p256dh: good.p256dh } },
      "a missing endpoint": { keys: good },
    };
    for (const [name, json] of Object.entries(cases)) {
      const parsed = await parseSubscription(json);
      expect(parsed, name).toEqual({ ok: false, reason: "invalid" });
    }
  });
});

describe("responses", () => {
  let d: Delivery;
  let capture: ConsoleCapture;

  beforeAll(async () => {
    d = await delivery("resp");
  });

  beforeEach(async () => {
    capture = captureConsole();
    clearVapidCache();
    await resetSubs(d.recipient.id);
  });

  afterEach(() => {
    capture.restore();
    vi.restoreAllMocks();
  });

  function expectOneLine(outcome: string) {
    expect(pushLines(capture)).toEqual([
      {
        event: "push_send",
        pushKind: "arrivee",
        pushService: "google",
        pushOutcome: outcome,
      },
    ]);
  }

  it.each([
    [404, "gone"],
    [410, "gone"],
  ])("answer %i deletes the subscription", async (status, outcome) => {
    const sub = await insertSub(d.recipient.id);
    spyPush(() => new Response(null, { status }));
    await dispatchArrivalPush(env, d.messageId);
    expect(await subState(sub.endpoint)).toBeNull();
    expectOneLine(outcome);
  });

  it.each([
    [413, "too_large"],
    [429, "rate_limited"],
    [400, "rejected"],
    [403, "rejected"],
    [500, "failed"],
    [503, "failed"],
  ])(
    "answer %i counts a failure and keeps the subscription",
    async (status, outcome) => {
      const sub = await insertSub(d.recipient.id);
      spyPush(() => new Response(null, { status }));
      await dispatchArrivalPush(env, d.messageId);
      const state = await subState(sub.endpoint);
      expect(state?.failure_count).toBe(1);
      expect(state?.last_failure_at).not.toBeNull();
      expect(state?.last_success_at).toBeNull();
      expectOneLine(outcome);
    },
  );

  it("counts a network error as a failure", async () => {
    const sub = await insertSub(d.recipient.id);
    spyPush(() => {
      throw new TypeError("network down");
    });
    await dispatchArrivalPush(env, d.messageId);
    expect((await subState(sub.endpoint))?.failure_count).toBe(1);
    expectOneLine("failed");
  });

  it("gives up on a push service that never answers within 5 seconds", async () => {
    const sub = await insertSub(d.recipient.id);
    spyPush(
      (call) =>
        new Promise<Response>((_resolve, reject) => {
          call.signal?.addEventListener("abort", () => {
            reject(call.signal?.reason);
          });
        }),
    );
    const started = Date.now();
    await dispatchArrivalPush(env, d.messageId);
    expect(Date.now() - started).toBeGreaterThanOrEqual(4500);
    expect((await subState(sub.endpoint))?.failure_count).toBe(1);
    expectOneLine("timeout");
  }, 15000);

  it("never reads the response body", async () => {
    const sub = await insertSub(d.recipient.id);
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error("the body was read");
      },
    });
    spyPush(() => new Response(stream, { status: 500 }));
    await dispatchArrivalPush(env, d.messageId);
    expect((await subState(sub.endpoint))?.failure_count).toBe(1);
    expectOneLine("failed");
    expect(capture.text()).not.toContain("the body was read");
  });

  it("resets the failure count on a later 201", async () => {
    const sub = await insertSub(d.recipient.id, { failureCount: 3 });
    spyPush();
    await dispatchArrivalPush(env, d.messageId);
    const state = await subState(sub.endpoint);
    expect(state?.failure_count).toBe(0);
    expect(state?.last_success_at).not.toBeNull();
    expectOneLine("sent");
  });
});

describe("fan-out", () => {
  let d: Delivery;
  let capture: ConsoleCapture;

  beforeAll(async () => {
    d = await delivery("fan");
  });

  beforeEach(async () => {
    capture = captureConsole();
    clearVapidCache();
    await resetSubs(d.recipient.id);
  });

  afterEach(() => {
    capture.restore();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("contacts at most ten subscriptions, the most recently successful first, and writes the outcomes in one batch", async () => {
    const base = Date.now() - 100_000;
    const inserted: InsertedSub[] = [];
    for (let index = 0; index < LIMITS.pushSubscriptionsPerUser; index += 1) {
      inserted.push(
        await insertSub(d.recipient.id, { lastSuccessAt: base + index }),
      );
    }
    const never = [
      await insertSub(d.recipient.id),
      await insertSub(d.recipient.id),
    ];
    expect(LIMITS.pushSubscriptionsPerUser).toBe(10);

    const listed = await listSubscriptions(
      env.DB,
      d.recipient.id,
      LIMITS.pushSubscriptionsPerUser,
    );
    expect(listed.map((row) => row.endpoint)).toEqual(
      [...inserted].reverse().map((row) => row.endpoint),
    );

    let batches = 0;
    const db = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === "batch") {
          return (statements: D1PreparedStatement[]) => {
            batches += 1;
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const calls = spyPush();
    await dispatchArrivalPush({ ...env, DB: db } as Env, d.messageId);

    expect(calls).toHaveLength(10);
    expect(new Set(calls.map((call) => call.url))).toEqual(
      new Set(inserted.map((row) => row.endpoint)),
    );
    for (const row of never) {
      expect(calls.some((call) => call.url === row.endpoint)).toBe(false);
    }
    expect(batches).toBe(1);
    for (const row of inserted) {
      expect((await subState(row.endpoint))?.failure_count).toBe(0);
    }
  });

  it("reuses the VAPID authorization per push-service origin for up to 11 hours", async () => {
    const hour = 3600 * 1000;
    const google = await insertSub(d.recipient.id);
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    vi.setSystemTime(t0);
    const calls = spyPush();

    await dispatchArrivalPush(env, d.messageId);
    expect(calls).toHaveLength(1);
    const first = calls[0]?.headers.get("authorization") ?? "";
    expect(first).toMatch(/^vapid t=/);

    vi.setSystemTime(t0 + 10 * hour);
    await dispatchArrivalPush(env, d.messageId);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.headers.get("authorization")).toBe(first);

    const mozilla = await insertSub(d.recipient.id, {
      endpoint: `https://updates.push.services.mozilla.com/wpush/v2/${randomPath()}`,
      service: "mozilla",
    });
    await dispatchArrivalPush(env, d.messageId);
    const forMozilla = calls.find((call) => call.url === mozilla.endpoint);
    const mozillaAuth = forMozilla?.headers.get("authorization") ?? "";
    expect(mozillaAuth).not.toBe(first);
    const mozillaClaims = await verifyVapidAuthorization(
      mozillaAuth,
      env.VAPID_PUBLIC_KEY,
    );
    expect(mozillaClaims.aud).toBe("https://updates.push.services.mozilla.com");
    const googleCalls = calls.filter((call) => call.url === google.endpoint);
    expect(googleCalls.at(-1)?.headers.get("authorization")).toBe(first);

    vi.setSystemTime(t0 + 11 * hour + 60_000);
    const before = calls.length;
    await dispatchArrivalPush(env, d.messageId);
    const renewed = calls
      .slice(before)
      .find((call) => call.url === google.endpoint)
      ?.headers.get("authorization");
    expect(renewed).toMatch(/^vapid t=/);
    expect(renewed).not.toBe(first);
    const claims = await verifyVapidAuthorization(
      renewed ?? "",
      env.VAPID_PUBLIC_KEY,
    );
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(
      24 * 3600,
    );
  });
});

describe("config", () => {
  let capture: ConsoleCapture;

  beforeEach(() => {
    capture = captureConsole();
    clearVapidCache();
  });

  afterEach(() => {
    capture.restore();
    vi.restoreAllMocks();
  });

  const BROKEN: [string, Partial<Record<string, string | undefined>>][] = [
    ["a missing private key", { VAPID_PRIVATE_KEY: undefined }],
    ["a private key of 42 characters", { VAPID_PRIVATE_KEY: "a".repeat(42) }],
    ["a public key of 86 characters", { VAPID_PUBLIC_KEY: "a".repeat(86) }],
    ["a missing subject", { VAPID_SUBJECT: undefined }],
  ];

  it.each(BROKEN)("attempts nothing with %s", async (_name, override) => {
    const d = await delivery("cfgdirect");
    await insertSub(d.recipient.id);
    const calls = spyPush();
    await dispatchArrivalPush({ ...env, ...override } as Env, d.messageId);
    expect(calls).toHaveLength(0);
    expect(pushLines(capture)).toEqual([
      {
        event: "push_send",
        pushKind: "arrivee",
        pushOutcome: "not_configured",
      },
    ]);
  });

  it("still sends the arrival e-mail when the push is not configured", async () => {
    const sender = await accountWithClaude("cfgmail-s");
    const recipient = await accountWithClaude("cfgmail-r");
    await insertContactPair(sender.id, recipient.id);
    await insertSub(recipient.id);
    const calls = spyPush();
    const answer = await callInProcess(
      { ...env, VAPID_PRIVATE_KEY: "a".repeat(42) } as Env,
      sender.id,
      "send_message",
      { to: recipient.email, ...sampleBrief("CANARY-PUSH-CFGMAIL") },
    );
    expect(answer.isError).toBe(false);
    await vi.waitFor(() => {
      expect(arrivalMails(recipient.email)).toHaveLength(1);
    });
    await vi.waitFor(() => {
      expect(pushLines(capture)).toHaveLength(1);
    });
    expect(calls).toHaveLength(0);
    expect(pushLines(capture)[0]?.pushOutcome).toBe("not_configured");
  });
});

describe("no push", () => {
  let d: Delivery;
  let capture: ConsoleCapture;

  beforeAll(async () => {
    d = await delivery("nopush");
  });

  beforeEach(async () => {
    capture = captureConsole();
    clearVapidCache();
    await resetSubs(d.recipient.id);
    await insertSub(d.recipient.id);
  });

  afterEach(async () => {
    capture.restore();
    vi.restoreAllMocks();
    await env.DB.prepare(
      "UPDATE message SET state = 'delivered', expires_at = ?2 WHERE id = ?1",
    )
      .bind(d.messageId, Date.now() + 7 * 24 * 3600 * 1000)
      .run();
  });

  it.each(["refused", "recalled", "accepted"])(
    "announces nothing for a message that became %s",
    async (state) => {
      await env.DB.prepare("UPDATE message SET state = ?2 WHERE id = ?1")
        .bind(d.messageId, state)
        .run();
      const calls = spyPush();
      await dispatchArrivalPush(env, d.messageId);
      expect(calls).toHaveLength(0);
      expect(pushLines(capture)).toHaveLength(0);
    },
  );

  it("announces nothing for a message past its expiry", async () => {
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(d.messageId, Date.now() - 1000)
      .run();
    const calls = spyPush();
    await dispatchArrivalPush(env, d.messageId);
    expect(calls).toHaveLength(0);
  });

  it("announces nothing for an unknown message", async () => {
    const calls = spyPush();
    await dispatchArrivalPush(env, `msg_${"A".repeat(22)}`);
    expect(calls).toHaveLength(0);
  });

  it("never contacts a stored endpoint that fails the allow-list", async () => {
    await resetSubs(d.recipient.id);
    const evil = await insertSub(d.recipient.id, {
      endpoint: "https://evil.example.test/push/abc",
    });
    const calls = spyPush();
    await dispatchArrivalPush(env, d.messageId);
    expect(calls).toHaveLength(0);
    expect(pushLines(capture)).toEqual([
      {
        event: "push_send",
        pushKind: "arrivee",
        pushOutcome: "endpoint_refused",
      },
    ]);
    expect((await subState(evil.endpoint))?.failure_count).toBe(1);
  });

  it("sends no push for a send held for the human", async () => {
    const holder = await accountWithClaude("held-s");
    const recipient = await accountWithClaude("held-r");
    await insertContactPair(holder.id, recipient.id);
    await insertSub(recipient.id);
    await markTainted(env.DB, holder.id, null, Date.now());
    const calls = spyPush();
    const held = await callTool(holder.token, "send_message", {
      to: recipient.email,
      ...sampleBrief("CANARY-PUSH-HELD"),
    });
    expect(held.structured?.status).toBe("pending");
    await settle();
    expect(calls).toHaveLength(0);
  });

  it("announces nothing once the ciphertext is purged", async () => {
    await env.DB.prepare("UPDATE message SET ciphertext = NULL WHERE id = ?1")
      .bind(d.messageId)
      .run();
    const calls = spyPush();
    await dispatchArrivalPush(env, d.messageId);
    expect(calls).toHaveLength(0);
  });
});

describe("notification text", () => {
  const id = `msg_${"B".repeat(22)}`;

  it("keeps the long form up to 300 characters and falls back above", () => {
    const overhead = arrivalPayload(env.PRODUCT_NAME, "", id).body.length;
    const exact = "e".repeat(300 - overhead);
    const long = arrivalPayload(env.PRODUCT_NAME, exact, id);
    expect(long.body.length).toBe(300);
    expect(long.body).toBe(
      `De ${exact} (adresse vérifiée par ${env.PRODUCT_NAME}).`,
    );
    const over = `${exact}e`;
    const short = arrivalPayload(env.PRODUCT_NAME, over, id);
    expect(short.body).toBe(`De ${over}.`);
    expect(short.body).not.toContain("adresse vérifiée");
  });

  it("keeps the title within 80 characters", () => {
    expect(arrivalPayload(env.PRODUCT_NAME, "a@b.test", id).title).toBe(
      `Nouveau message sur ${env.PRODUCT_NAME}`,
    );
    expect(
      arrivalPayload("P".repeat(200), "a@b.test", id).title.length,
    ).toBeLessThanOrEqual(80);
  });
});

describe("upsert", () => {
  async function plainUser(prefix: string): Promise<string> {
    const id = `u_${crypto.randomUUID().replaceAll("-", "")}`;
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
       VALUES (?1, ?2, ?3, 1, ?4, ?4)`,
    )
      .bind(id, "Personne Test", freshEmail(prefix), now)
      .run();
    return id;
  }

  async function parsedFor(endpoint: string) {
    const keys = await newBrowserKeys();
    const parsed = await parseSubscription({
      endpoint,
      expirationTime: null,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
    });
    if (!parsed.ok) {
      throw new Error(`refused: ${parsed.reason}`);
    }
    return { parsed, keys };
  }

  const endpointFor = () =>
    `https://fcm.googleapis.com/fcm/send/${randomPath()}`;

  it("updates the keys of an endpoint the same user already holds, keeping its id", async () => {
    const user = await plainUser("upsert-same");
    const endpoint = endpointFor();
    const first = await parsedFor(endpoint);
    const created = await upsertSubscription(env.DB, user, first.parsed, 1000);
    expect(created.change).toBe("created");
    const second = await parsedFor(endpoint);
    const updated = await upsertSubscription(env.DB, user, second.parsed, 2000);
    expect(updated).toEqual({ id: created.id, change: "updated" });
    const row = await env.DB.prepare(
      "SELECT p256dh, auth FROM push_subscription WHERE endpoint = ?1",
    )
      .bind(endpoint)
      .first<{ p256dh: string; auth: string }>();
    expect(row).toEqual({ p256dh: second.keys.p256dh, auth: second.keys.auth });
  });

  it("moves an endpoint to the user who enables it last", async () => {
    const one = await plainUser("upsert-one");
    const two = await plainUser("upsert-two");
    const endpoint = endpointFor();
    await upsertSubscription(
      env.DB,
      one,
      (await parsedFor(endpoint)).parsed,
      1000,
    );
    const moved = await upsertSubscription(
      env.DB,
      two,
      (await parsedFor(endpoint)).parsed,
      2000,
    );
    expect(moved.change).toBe("moved");
    const owner = await env.DB.prepare(
      "SELECT user_id FROM push_subscription WHERE endpoint = ?1",
    )
      .bind(endpoint)
      .first<{ user_id: string }>();
    expect(owner?.user_id).toBe(two);
    expect(await countRows("push_subscription", "user_id = ?1", [one])).toBe(0);
  });

  it("replaces the least recently successful row with an eleventh distinct endpoint", async () => {
    const user = await plainUser("upsert-cap");
    const limit = LIMITS.pushSubscriptionsPerUser;
    const rows: InsertedSub[] = [];
    for (let index = 0; index < limit; index += 1) {
      rows.push(
        await insertSub(user, {
          lastSuccessAt: index === 0 ? null : 1000 + index,
          createdAt: 500 + index,
        }),
      );
    }
    const fresh = await parsedFor(endpointFor());
    const result = await upsertSubscription(env.DB, user, fresh.parsed, 9000);
    expect(result.change).toBe("replaced");
    expect(await countRows("push_subscription", "user_id = ?1", [user])).toBe(
      limit,
    );
    expect(await subState(rows[0]?.endpoint ?? "")).toBeNull();
    expect(await subState(rows[1]?.endpoint ?? "")).not.toBeNull();
    expect(await subState(fresh.parsed.sub.endpoint)).not.toBeNull();

    // A repeat of an endpoint the user holds never evicts another row.
    const again = await upsertSubscription(env.DB, user, fresh.parsed, 9500);
    expect(again.change).toBe("updated");
    expect(await countRows("push_subscription", "user_id = ?1", [user])).toBe(
      limit,
    );
  });

  it("never lets a moved endpoint push a full account over the cap", async () => {
    const full = await plainUser("upsert-full");
    const other = await plainUser("upsert-other");
    for (let index = 0; index < LIMITS.pushSubscriptionsPerUser; index += 1) {
      await insertSub(full, { lastSuccessAt: 1000 + index });
    }
    const endpoint = endpointFor();
    await upsertSubscription(
      env.DB,
      other,
      (await parsedFor(endpoint)).parsed,
      1000,
    );
    const moved = await upsertSubscription(
      env.DB,
      full,
      (await parsedFor(endpoint)).parsed,
      2000,
    );
    expect(moved.change).toBe("replaced");
    expect(await countRows("push_subscription", "user_id = ?1", [full])).toBe(
      LIMITS.pushSubscriptionsPerUser,
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Plan 04.1-05: the confirmation site, the hourly purge and the test notification
// ---------------------------------------------------------------------------------------------

async function plainUserId(prefix: string): Promise<string> {
  const id = `u_${crypto.randomUUID().replaceAll("-", "")}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
     VALUES (?1, ?2, ?3, 1, ?4, ?4)`,
  )
    .bind(id, "Personne Test", freshEmail(prefix), now)
    .run();
  return id;
}

describe("confirmation site", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let capture: ConsoleCapture;

  // A reader (b) who read a message of a and whose Claude asks to send to a: the send is held.
  async function held(tag: string): Promise<string> {
    const reply = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief(`CANARY-PUSH-CONFIRM-${tag}`),
    });
    expect(reply.isError, reply.text).toBe(false);
    const id = /\/confirmer\/([0-9a-f]{32})/.exec(reply.text)?.[1];
    expect(id).toBeDefined();
    return id ?? "";
  }

  beforeAll(async () => {
    ({ a, b } = await readerPair("push-confirm"));
    const message = await acceptedMessage(a, b);
    const read = await openMessage(b.token, message.id);
    expect(read.isError).toBe(false);
    await settle();
  });

  beforeEach(() => {
    capture = captureConsole();
    clearVapidCache();
  });

  afterEach(() => {
    capture.restore();
    vi.restoreAllMocks();
  });

  it("pushes once to the recipient when the user confirms the held send", async () => {
    const sub = await subscribe(a.id);
    const calls = spyPush();
    const id = await held("ok");
    await settle();
    expect(calls).toHaveLength(0);

    const confirmed = await post(
      `/confirmer/${id}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(confirmed.status).toBe(303);
    expect(confirmed.headers.get("Location")).toBe(
      "/envois-en-attente?msg=envoye",
    );
    await vi.waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    const call = calls[0];
    if (!call) {
      throw new Error("no push call");
    }
    expect(call.url).toBe(sub.endpoint);
    expect(call.headers.get("topic")).toBe("arrivee");
    const sent = await env.DB.prepare(
      "SELECT id FROM message WHERE sender_id = ?1 AND recipient_id = ?2",
    )
      .bind(b.id, a.id)
      .first<{ id: string }>();
    const payload = JSON.parse(
      new TextDecoder().decode(
        await decryptWebPush({
          body: call.body,
          privateKey: sub.keys.privateKey,
          publicRaw: sub.keys.publicRaw,
          authRaw: sub.keys.authRaw,
        }),
      ),
    ) as Record<string, unknown>;
    expect(payload).toEqual({
      v: 1,
      type: "arrivee",
      ask: `Ouvre mes briefs ${env.PRODUCT_NAME} en attente`,
      id: sent?.id,
      title: `Nouveau message sur ${env.PRODUCT_NAME}`,
      body: `De ${b.email} (adresse vérifiée par ${env.PRODUCT_NAME}).`,
    });
    // The arrival e-mail path is unchanged.
    await vi.waitFor(() => {
      expect(
        testOutbox().filter(
          (mail) =>
            mail.to === a.email &&
            mail.subject === `Nouveau message sur ${env.PRODUCT_NAME}`,
        ),
      ).toHaveLength(1);
    });

    // A second confirmation of the same request answers already-decided and pushes nothing.
    const again = await post(
      `/confirmer/${id}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(again.status).toBe(303);
    await settle();
    expect(calls).toHaveLength(1);
    await resetSubs(a.id);
  });

  it("pushes nothing when the request is cancelled", async () => {
    await subscribe(a.id);
    const calls = spyPush();
    const id = await held("cancel");
    const cancelled = await post(
      `/confirmer/${id}/annuler`,
      {},
      { cookie: b.cookie },
    );
    expect(cancelled.status).toBe(303);
    // A confirmation after the cancellation sends nothing either.
    await post(`/confirmer/${id}/envoyer`, {}, { cookie: b.cookie });
    await settle();
    expect(calls).toHaveLength(0);
    await resetSubs(a.id);
  });

  it("pushes nothing when the request has expired", async () => {
    await subscribe(a.id);
    const calls = spyPush();
    const id = await held("expired");
    await env.DB.prepare(
      "UPDATE pending_send SET expires_at = ?1 WHERE id = ?2",
    )
      .bind(Date.now() - 1000, id)
      .run();
    await post(`/confirmer/${id}/envoyer`, {}, { cookie: b.cookie });
    await settle();
    expect(calls).toHaveLength(0);
    const shown = await page(`/confirmer/${id}`, b.cookie);
    expect(shown.response.status).toBe(200);
    await resetSubs(a.id);
  });
});

describe("purge", () => {
  let capture: ConsoleCapture;

  beforeEach(() => {
    capture = captureConsole();
  });

  afterEach(() => {
    capture.restore();
    vi.restoreAllMocks();
  });

  function cleanupLines(): Record<string, unknown>[] {
    return capture.lines.flatMap((line) => {
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        return parsed.event === "push_cleanup" ? [parsed] : [];
      } catch {
        return [];
      }
    });
  }

  it("deletes expired and long-failing subscriptions, keeps the others, logs the count only", async () => {
    await purgeSubscriptions(env.DB, Date.now());
    const user = await plainUserId("purge");
    const now = Date.now();
    const expired = await insertSub(user);
    await env.DB.prepare(
      "UPDATE push_subscription SET expires_at = ?1 WHERE endpoint = ?2",
    )
      .bind(now - 1000, expired.endpoint)
      .run();
    const failing = await insertSub(user, { failureCount: 5 });
    const almost = await insertSub(user, { failureCount: 4 });
    const healthy = await insertSub(user);
    const future = await insertSub(user);
    await env.DB.prepare(
      "UPDATE push_subscription SET expires_at = ?1 WHERE endpoint = ?2",
    )
      .bind(now + 3600 * 1000, future.endpoint)
      .run();

    await runPushMaintenance(env.DB, now);

    expect(await subState(expired.endpoint)).toBeNull();
    expect(await subState(failing.endpoint)).toBeNull();
    expect(await subState(almost.endpoint)).not.toBeNull();
    expect(await subState(healthy.endpoint)).not.toBeNull();
    expect(await subState(future.endpoint)).not.toBeNull();
    expect(cleanupLines()).toEqual([
      { event: "push_cleanup", purgedSubscriptions: 2 },
    ]);
    const logged = capture.text();
    expect(logged).not.toContain(expired.endpoint);
    expect(logged).not.toContain(failing.endpoint);
  });

  it("deletes at most 500 rows per run", async () => {
    await purgeSubscriptions(env.DB, Date.now());
    const user = await plainUserId("purge-cap");
    const keys = await newBrowserKeys();
    const statements = [];
    for (let index = 0; index < 501; index += 1) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO push_subscription
             (id, user_id, endpoint, p256dh, auth, service, created_at, failure_count)
           VALUES (?1, ?2, ?3, ?4, ?5, 'google', ?6, 5)`,
        ).bind(
          `psh_${index.toString().padStart(22, "0")}`,
          user,
          `https://fcm.googleapis.com/fcm/send/${randomPath()}`,
          keys.p256dh,
          keys.auth,
          1000,
        ),
      );
    }
    await env.DB.batch(statements);
    expect(await purgeSubscriptions(env.DB, Date.now())).toBe(500);
    expect(await countRows("push_subscription", "user_id = ?1", [user])).toBe(
      1,
    );
    expect(await purgeSubscriptions(env.DB, Date.now())).toBe(1);
    expect(await countRows("push_subscription", "user_id = ?1", [user])).toBe(
      0,
    );
  });

  function dbFailingOn(fragments: string[]): D1Database {
    return new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") {
          return (sql: string) => {
            if (fragments.some((fragment) => sql.includes(fragment))) {
              throw new Error("injected failure");
            }
            return target.prepare(sql);
          };
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }

  async function runScheduled(over: Partial<Env>): Promise<void> {
    const ctx = createExecutionContext();
    await worker.scheduled(
      {
        scheduledTime: Date.now(),
        cron: "17 * * * *",
        noRetry() {},
      } as ScheduledController,
      { ...env, ...over } as Env,
      ctx,
    );
    await waitOnExecutionContext(ctx);
  }

  it("runs from the scheduled handler, even when the Vault and the egress maintenance cannot run", async () => {
    const user = await plainUserId("purge-cron");
    const dead = await insertSub(user, { failureCount: 5 });
    await runScheduled({
      VAULT_KEYRING: "not a keyring",
      DB: dbFailingOn(["pending_send", "rate_bucket", "send_fanout"]),
    });
    expect(await subState(dead.endpoint)).toBeNull();
  });

  it("does not stop the egress purge when the push purge fails", async () => {
    const user = await plainUserId("purge-egress");
    const old = 1000;
    const key = `test:purge:${crypto.randomUUID()}`;
    await env.DB.prepare(
      "INSERT INTO rate_bucket (key, window_start, count) VALUES (?1, ?2, 1)",
    )
      .bind(key, old)
      .run();
    const dead = await insertSub(user, { failureCount: 5 });
    await runScheduled({ DB: dbFailingOn(["push_subscription"]) });
    expect(await subState(dead.endpoint)).not.toBeNull();
    expect(await countRows("rate_bucket", "key = ?1", [key])).toBe(0);
  });
});

describe("test push", () => {
  let capture: ConsoleCapture;
  let owner: ClaudeAccount;
  let stranger: ClaudeAccount;

  beforeAll(async () => {
    owner = await accountWithClaude("push-test-o");
    stranger = await accountWithClaude("push-test-x");
  });

  beforeEach(() => {
    capture = captureConsole();
    clearVapidCache();
  });

  afterEach(() => {
    capture.restore();
    vi.restoreAllMocks();
  });

  function essaiLines(): Record<string, unknown>[] {
    return pushLines(capture).filter((line) => line.pushKind === "essai");
  }

  it("sends one push of type essai with the exact copy and no id", async () => {
    const sub = await subscribe(owner.id);
    const row = await env.DB.prepare(
      "SELECT id FROM push_subscription WHERE endpoint = ?1",
    )
      .bind(sub.endpoint)
      .first<{ id: string }>();
    const calls = spyPush();

    const outcome = await sendTestPush(
      env,
      owner.id,
      row?.id ?? "",
      Date.now(),
    );
    expect(outcome).toBe("sent");
    expect(calls).toHaveLength(1);
    const call = calls[0];
    if (!call) {
      throw new Error("no push call");
    }
    expect(call.url).toBe(sub.endpoint);
    expect(call.headers.get("topic")).toBe("essai");
    const payload = JSON.parse(
      new TextDecoder().decode(
        await decryptWebPush({
          body: call.body,
          privateKey: sub.keys.privateKey,
          publicRaw: sub.keys.publicRaw,
          authRaw: sub.keys.authRaw,
        }),
      ),
    ) as Record<string, unknown>;
    expect(payload).toEqual({
      v: 1,
      type: "essai",
      title: `Essai des notifications ${env.PRODUCT_NAME}`,
      body: "Les notifications fonctionnent sur ce navigateur. Elles indiquent seulement l'adresse vérifiée de l'expéditeur, jamais le texte.",
    });
    expect(payload).toEqual(testPayload(env.PRODUCT_NAME));
    expect(Object.keys(payload)).not.toContain("id");
    expect(essaiLines()).toEqual([
      {
        event: "push_send",
        pushKind: "essai",
        pushService: "google",
        pushOutcome: "sent",
      },
    ]);
    expect(capture.text()).not.toContain(sub.endpoint);
    const state = await subState(sub.endpoint);
    expect(state?.last_success_at).not.toBeNull();
    await resetSubs(owner.id);
  });

  it("deletes the subscription on a 410 and answers gone", async () => {
    const sub = await insertSub(owner.id);
    const calls = spyPush(() => new Response(null, { status: 410 }));
    expect(await sendTestPush(env, owner.id, sub.id, Date.now())).toBe("gone");
    expect(calls).toHaveLength(1);
    expect(await subState(sub.endpoint)).toBeNull();
  });

  it("answers failed on a 500 and counts the failure", async () => {
    const sub = await insertSub(owner.id);
    spyPush(() => new Response(null, { status: 500 }));
    expect(await sendTestPush(env, owner.id, sub.id, Date.now())).toBe(
      "failed",
    );
    expect((await subState(sub.endpoint))?.failure_count).toBe(1);
    await resetSubs(owner.id);
  });

  it("answers not_found, without any request, for another user's subscription or an unknown id", async () => {
    const sub = await insertSub(stranger.id);
    const calls = spyPush();
    expect(await sendTestPush(env, owner.id, sub.id, Date.now())).toBe(
      "not_found",
    );
    expect(
      await sendTestPush(env, owner.id, `psh_${"Z".repeat(22)}`, Date.now()),
    ).toBe("not_found");
    expect(calls).toHaveLength(0);
    expect(await subState(sub.endpoint)).not.toBeNull();
    await resetSubs(stranger.id);
  });

  it("answers not_configured, without any request, when the VAPID key is missing", async () => {
    const sub = await insertSub(owner.id);
    const calls = spyPush();
    expect(
      await sendTestPush(
        { ...env, VAPID_PRIVATE_KEY: undefined } as unknown as Env,
        owner.id,
        sub.id,
        Date.now(),
      ),
    ).toBe("not_configured");
    expect(calls).toHaveLength(0);
    await resetSubs(owner.id);
  });
});
