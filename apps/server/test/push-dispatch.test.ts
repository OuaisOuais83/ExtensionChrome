// NOTIF-02 server side (plan 04.1-04): a brief sent from Claude produces one encrypted Web Push
// request on the recipient's browser subscription, carrying the verified sender e-mail and the
// message id only. The request body is decrypted by the independent RFC 8291 oracle of
// test/helpers/webpush-decrypt.ts, never by the library; fetch is tested by spying on
// globalThis.fetch (the push endpoint is answered, every other URL goes to the original fetch).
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
import {
  parseSubscription,
  upsertSubscription,
} from "../src/core/push-subscriptions.ts";
import { testOutbox } from "../src/email/sender.ts";
import { type ConsoleCapture, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  type BrowserKeys,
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
}

// Answers every push endpoint of the given hosts with the status, records the request, and passes
// every other URL to the original fetch.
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
    if (/^https:\/\/[^/]*(googleapis|mozilla|apple|windows)\./.test(url)) {
      const call: PushCall = {
        url,
        headers: new Headers(init?.headers),
        body: new Uint8Array(init?.body as Uint8Array),
        redirect: init?.redirect,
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
      ["body", "id", "title", "type", "v"].sort(),
    );
    expect(payload).toEqual({
      v: 1,
      type: "arrivee",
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
