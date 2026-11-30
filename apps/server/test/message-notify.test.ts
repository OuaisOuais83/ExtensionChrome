// The arrival e-mail of a delivered brief (plan 03-05, RECV-01): an outbox row written in the
// send batch, dispatched after the tool answered, throttled, idempotent, and never at the
// expense of the send. Expected copy is built from env.PRODUCT_NAME, never hardcoded.
import { env } from "cloudflare:workers";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { dispatchNotification, notificationId } from "../src/core/notify.ts";
import { sendMessage } from "../src/core/send-message.ts";
import { buildMessageReceivedMail } from "../src/email/notifications.ts";
import { testOutbox } from "../src/email/sender.ts";
import { fr } from "../src/ui/page.tsx";
import { parseKeyring } from "../src/vault/vault.ts";
import {
  type ConsoleCapture,
  captureConsole,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { freshEmail, page } from "./helpers/signin.ts";

const CANARY = "CANARY-03-05-MAIL";
const NBSP = " ";

function briefOf(args: Record<string, string>) {
  return {
    title: args.title ?? "",
    objective: args.objective ?? "",
    context: args.context ?? "",
    decisions: args.decisions ?? "",
    constraints: args.constraints ?? "",
    openQuestions: args.open_questions ?? "",
  };
}

function thousands(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

function arrivalMails(address: string) {
  return testOutbox().filter(
    (mail) =>
      mail.to === address &&
      mail.subject === `Nouveau message sur ${env.PRODUCT_NAME}`,
  );
}

interface Row {
  id: string;
  kind: string;
  ref_id: string;
  user_id: string;
  actor_id: string | null;
  state: string;
  attempts: number;
  created_at: number;
  sent_at: number | null;
  error_class: string | null;
}

async function rowFor(refId: string): Promise<Row | null> {
  return env.DB.prepare(
    "SELECT * FROM notification WHERE kind = 'message_received' AND ref_id = ?1",
  )
    .bind(refId)
    .first<Row>();
}

interface Person {
  id: string;
  email: string;
  cookie?: string;
}

// A user row without a sign-in: enough to send from and to through the use case.
async function plainUser(prefix: string): Promise<Person> {
  const id = `u_${crypto.randomUUID().replaceAll("-", "")}`;
  const email = freshEmail(prefix);
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
     VALUES (?1, ?2, ?3, 1, ?4, ?4)`,
  )
    .bind(id, "Personne Test", email, new Date(now).toISOString())
    .run();
  return { id, email };
}

async function signedUser(prefix: string): Promise<Person> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, "Personne Test");
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, cookie };
}

async function deliver(from: Person, to: Person, tag: string, now?: number) {
  const ring = await parseKeyring(env.VAULT_KEYRING);
  const result = await sendMessage(
    {
      db: env.DB,
      ring,
      senderId: from.id,
      ...(now === undefined ? {} : { now: () => now }),
    },
    { to: to.email, brief: briefOf(sampleBrief(tag)) },
  );
  if (!result.ok) {
    throw new Error(`send refused: ${result.reason}`);
  }
  return result;
}

function parsedLogs(capture: ConsoleCapture): Record<string, unknown>[] {
  return capture.lines.flatMap((line) => {
    try {
      return [JSON.parse(line) as Record<string, unknown>];
    } catch {
      return [];
    }
  });
}

describe("the arrival e-mail through the real send_message tool", () => {
  let alice: ClaudeAccount;
  let bruno: ClaudeAccount;
  let capture: ConsoleCapture;

  beforeAll(async () => {
    alice = await accountWithClaude("alice-notify", "Alice Zorglub");
    bruno = await accountWithClaude("bruno-notify");
    await insertContactPair(alice.id, bruno.id);
    capture = captureConsole();
  });

  afterAll(() => {
    capture.restore();
  });

  it("sends one factual e-mail with the verified address, the size and one link", async () => {
    const sent = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief(CANARY),
    });
    expect(sent.isError).toBe(false);
    const messageId = String(sent.structured?.messageId);
    const sizeChars = Number(sent.structured?.sizeChars);

    await vi.waitFor(() => {
      expect(arrivalMails(bruno.email)).toHaveLength(1);
    });
    const mail = arrivalMails(bruno.email)[0];
    if (!mail) {
      throw new Error("no mail");
    }
    const url = `${env.PUBLIC_BASE_URL}/messages/${messageId}`;

    expect(mail.subject).toBe(`Nouveau message sur ${env.PRODUCT_NAME}`);
    expect(mail.text).toContain(
      fr(
        `${alice.email} vous a envoyé un message (${thousands(sizeChars)} caractères).`,
      ),
    );
    expect(mail.text.split("\n")).toContain(url);
    expect(mail.text).toContain(
      fr(
        "Le texte du message n'est pas inclus dans cet e-mail : il ne s'affiche qu'après votre acceptation.",
      ),
    );
    expect(mail.text).toContain(
      fr(
        `${env.PRODUCT_NAME} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
      ),
    );
    // Exactly one link of ours in each part, no image.
    expect(mail.text.match(/https?:\/\/\S+/g)).toEqual([url]);
    expect([...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(
      [url],
    );
    expect(mail.html).toContain(`>${url}</a>`);
    expect(mail.html).not.toContain("<img");

    // Nothing the sender wrote or chose (D14).
    for (const part of [mail.subject, mail.text, mail.html]) {
      expect(part).not.toContain(CANARY);
      expect(part).not.toContain("Lancement");
      expect(part).not.toContain("Zorglub");
    }

    const row = await rowFor(messageId);
    expect(row).toMatchObject({
      kind: "message_received",
      ref_id: messageId,
      user_id: bruno.id,
      actor_id: alice.id,
      state: "sent",
      attempts: 1,
    });
    expect(row?.id).toMatch(/^ntf_[A-Za-z0-9_-]{22}$/);
    expect(row?.id).toBe(await notificationId("message_received", messageId));
    expect(row?.sent_at).toEqual(expect.any(Number));
    expect(row?.error_class).toBeNull();
    for (const value of Object.values(row ?? {})) {
      expect(String(value)).not.toContain("@");
    }
  });

  it("logs queued then sent with the kind and the transport, and no address", async () => {
    const events = parsedLogs(capture).filter(
      (line) => line.event === "notification",
    );
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          notifyKind: "message_received",
          notifyOutcome: "queued",
        }),
        expect.objectContaining({
          notifyKind: "message_received",
          notifyOutcome: "sent",
          emailTransport: "test",
        }),
      ]),
    );
    expect(capture.text()).not.toContain(alice.email);
    expect(capture.text()).not.toContain(bruno.email);
  });

  it("adds no notification and no e-mail for a duplicate send", async () => {
    const before = {
      rows: await countRows("notification", "user_id = ?1", [bruno.id]),
      mails: arrivalMails(bruno.email).length,
    };
    const again = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief(CANARY),
    });
    expect(again.isError).toBe(false);
    expect(again.structured?.status).toBe("duplicate");
    expect(await countRows("notification", "user_id = ?1", [bruno.id])).toBe(
      before.rows,
    );
    expect(arrivalMails(bruno.email)).toHaveLength(before.mails);
  });
});

describe("the claim, the throttle and the outbox states", () => {
  it("sends once when two dispatches race for the same row", async () => {
    const from = await plainUser("race-from");
    const to = await plainUser("race-to");
    await insertContactPair(from.id, to.id);
    const result = await deliver(from, to, "RACE");
    const id = result.notification?.id;
    expect(result.notification?.state).toBe("pending");
    expect(id).toMatch(/^ntf_/);
    await Promise.all([
      dispatchNotification(env, String(id)),
      dispatchNotification(env, String(id)),
    ]);
    expect(arrivalMails(to.email)).toHaveLength(1);
    const row = await rowFor(result.receipt.messageId);
    expect(row?.state).toBe("sent");
    expect(row?.attempts).toBe(1);
  });

  it("suppresses a second brief from the same sender within 10 minutes, then sends after", async () => {
    const from = await plainUser("pair-from");
    const to = await plainUser("pair-to");
    await insertContactPair(from.id, to.id);
    const t0 = Date.now();
    const first = await deliver(from, to, "PAIR-1", t0);
    expect(first.notification?.state).toBe("pending");
    const second = await deliver(from, to, "PAIR-2", t0 + 60_000);
    expect(second.status).toBe("sent");
    expect(second.notification?.state).toBe("suppressed");
    expect(await countRows("message", "recipient_id = ?1", [to.id])).toBe(2);
    // A suppressed row is never dispatched.
    await dispatchNotification(env, String(second.notification?.id));
    expect(arrivalMails(to.email)).toHaveLength(0);
    const third = await deliver(from, to, "PAIR-3", t0 + 11 * 60_000);
    expect(third.notification?.state).toBe("pending");
  });

  it("suppresses the eleventh notification of one recipient within an hour", async () => {
    const to = await plainUser("flood-to");
    const t0 = Date.now();
    const states: (string | undefined)[] = [];
    for (let index = 0; index < 11; index += 1) {
      const from = await plainUser(`flood-from-${index}`);
      await insertContactPair(from.id, to.id);
      const result = await deliver(from, to, "FLOOD", t0 + index * 1000);
      expect(result.status).toBe("sent");
      states.push(result.notification?.state);
    }
    expect(states.slice(0, 10)).toEqual(Array(10).fill("pending"));
    expect(states[10]).toBe("suppressed");
  });

  it("never throttles a recipient's other users", async () => {
    const from = await plainUser("iso-from");
    const to = await plainUser("iso-to");
    const other = await plainUser("iso-other");
    await insertContactPair(from.id, to.id);
    await insertContactPair(from.id, other.id);
    const t0 = Date.now();
    expect((await deliver(from, to, "ISO", t0)).notification?.state).toBe(
      "pending",
    );
    expect(
      (await deliver(from, other, "ISO", t0 + 1000)).notification?.state,
    ).toBe("pending");
  });
});

describe("a failing e-mail never fails the send", () => {
  const SECRET = "PROVIDER-SECRET-TEXT";
  const resendEnv = {
    ...env,
    EMAIL_TRANSPORT: "resend",
    RESEND_API_KEY: "re_test_key_CANARY",
    EMAIL_FROM: `${env.PRODUCT_NAME} <connexion@mail.example.test>`,
    PUBLIC_BASE_URL: "https://app.example.test",
  } as Env;
  let capture: ConsoleCapture;

  beforeAll(() => {
    capture = captureConsole();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    capture.restore();
  });

  it("sends through Resend with the notification id as Idempotency-Key", async () => {
    const from = await plainUser("resend-ok-from");
    const to = await plainUser("resend-ok-to");
    await insertContactPair(from.id, to.id);
    const result = await deliver(from, to, "RESEND-OK");
    const id = String(result.notification?.id);
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response('{"id":"x"}', { status: 200 });
    });
    await dispatchNotification(resendEnv, id);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.resend.com/emails");
    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get("idempotency-key")).toBe(id);
    const body = JSON.parse(String(calls[0]?.init?.body)) as {
      to: string[];
      text: string;
    };
    expect(body.to).toEqual([to.email]);
    expect(body.text).toContain(
      `https://app.example.test/messages/${result.receipt.messageId}`,
    );
    expect((await rowFor(result.receipt.messageId))?.state).toBe("sent");
  });

  it("marks the row failed on a provider error, keeps the message readable, logs no provider text", async () => {
    const from = await plainUser("resend-ko-from");
    const to = await signedUser("resend-ko-to");
    await insertContactPair(from.id, to.id);
    const result = await deliver(from, to, "RESEND-KO");
    const messageId = result.receipt.messageId;
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(`${SECRET} ${to.email}`, { status: 500 }),
    );
    await expect(
      dispatchNotification(resendEnv, String(result.notification?.id)),
    ).resolves.toBeUndefined();
    const row = await rowFor(messageId);
    expect(row).toMatchObject({
      state: "failed",
      error_class: "send_failed",
      attempts: 1,
    });
    expect(
      await env.DB.prepare("SELECT state FROM message WHERE id = ?1")
        .bind(messageId)
        .first<{ state: string }>(),
    ).toEqual({ state: "delivered" });
    const opened = await page(`/messages/${messageId}`, to.cookie);
    expect(opened.response.status).toBe(200);
    expect(capture.text()).not.toContain(SECRET);
    expect(capture.text()).not.toContain(to.email);
    const failed = parsedLogs(capture).filter(
      (line) =>
        line.event === "notification" && line.notifyOutcome === "failed",
    );
    expect(failed).toEqual([
      expect.objectContaining({
        notifyKind: "message_received",
        emailTransport: "resend",
      }),
    ]);
  });

  it("marks the row failed with transport_invalid for an unknown transport", async () => {
    const from = await plainUser("pigeon-from");
    const to = await plainUser("pigeon-to");
    await insertContactPair(from.id, to.id);
    const result = await deliver(from, to, "PIGEON");
    await expect(
      dispatchNotification(
        { ...env, EMAIL_TRANSPORT: "carrier-pigeon" } as Env,
        String(result.notification?.id),
      ),
    ).resolves.toBeUndefined();
    expect(await rowFor(result.receipt.messageId)).toMatchObject({
      state: "failed",
      error_class: "transport_invalid",
    });
  });

  it("ignores an unknown or already-claimed notification without throwing", async () => {
    await expect(
      dispatchNotification(env, "ntf_does-not-exist-00000"),
    ).resolves.toBeUndefined();
  });
});

describe("buildMessageReceivedMail", () => {
  const args = {
    productName: env.PRODUCT_NAME,
    baseUrl: "https://app.example.test/",
    to: "paul@example.test",
    senderEmail: "a&b+c@example.test",
    sizeChars: 1,
    messageId: "msg_AAAAAAAAAAAAAAAAAAAAAA",
  };

  it("uses the singular for one character and no-break thousands above", () => {
    expect(buildMessageReceivedMail(args).text).toContain("(1 caractère)");
    const big = buildMessageReceivedMail({ ...args, sizeChars: 12_345 });
    expect(big.text).toContain(`(12${NBSP}345 caractères)`);
    expect(big.html).toContain(`(12${NBSP}345 caractères)`);
  });

  it("escapes the sender address in the HTML part and carries no header data but address and subject", () => {
    const mail = buildMessageReceivedMail(args);
    expect(mail.html).toContain("a&#38;b+c@example.test");
    expect(mail.html).not.toContain("a&b+c");
    expect(mail.to).toBe("paul@example.test");
    expect(mail.text).toContain(
      "https://app.example.test/messages/msg_AAAAAAAAAAAAAAAAAAAAAA",
    );
    expect(Object.keys(mail).sort()).toEqual(["html", "subject", "text", "to"]);
  });
});
