// The e-mail of a held send (plan 04-09, UI-SPEC D33 and P20): one fixed text with one link to the
// list, at most one per 10 minutes per user, never at the expense of the held request, and a
// fourth notification kind that leaves the phase-3 table intact (decision R17). Expected copy is
// built from env.PRODUCT_NAME, never hardcoded.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchNotification, notificationId } from "../src/core/notify.ts";
import { holdSend } from "../src/core/policy/egress.ts";
import { prepareSend } from "../src/core/send-message.ts";
import { buildSendPendingMail } from "../src/email/notifications.ts";
import { escapeHtml, testOutbox } from "../src/email/sender.ts";
import { fr } from "../src/ui/page.tsx";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { type ClaudeAccount, callTool, sampleBrief } from "./helpers/phase3.ts";
import { acceptedMessage, openMessage, readerPair } from "./helpers/phase4.ts";

const CANARY = "CANARY-04-HELDMAIL";
const SUBJECT = `Un envoi attend votre confirmation sur ${env.PRODUCT_NAME}`;
const LINK = `${env.PUBLIC_BASE_URL.replace(/\/+$/, "")}/envois-en-attente`;
const MINUTE = 60 * 1000;

function mailsOf(address: string) {
  return testOutbox().filter(
    (mail) => mail.to === address && mail.subject === SUBJECT,
  );
}

interface NotificationRow {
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

function heldRows(userId: string): Promise<NotificationRow[]> {
  return env.DB.prepare(
    "SELECT * FROM notification WHERE kind = 'send_pending' AND user_id = ?1 ORDER BY created_at, id",
  )
    .bind(userId)
    .all<NotificationRow>()
    .then((result) => result.results);
}

function idOf(text: string): string {
  return /\/confirmer\/([0-9a-f]{32})/.exec(text)?.[1] ?? "";
}

// b has read a message of a, so every send of b is held.
async function taintedPair(prefix: string) {
  const { a, b } = await readerPair(prefix);
  const message = await acceptedMessage(a, b);
  expect((await openMessage(b.token, message.id)).isError).toBe(false);
  return { a, b };
}

function send(from: ClaudeAccount, to: ClaudeAccount, canary: string) {
  return callTool(from.token, "send_message", {
    to: to.email,
    ...sampleBrief(canary),
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the mail builder", () => {
  it("has the subject, the five sentences and the footer of the spec, and one link", () => {
    const mail = buildSendPendingMail({
      to: "paul@example.test",
      productName: "Produit",
      base: "https://app.example.test/",
    });
    expect(mail.to).toBe("paul@example.test");
    expect(mail.subject).toBe("Un envoi attend votre confirmation sur Produit");
    const sentences = [
      "Bonjour,",
      "Votre Claude a demandé un envoi après avoir lu un message reçu. Il ne part pas tant que vous ne l'avez pas confirmé.",
      "Pour voir le destinataire et le texte exact, puis confirmer ou annuler, ouvrez cette page :",
      "Vous n'attendiez pas cet envoi ? Ouvrez la page et annulez-le, ou ignorez cet e-mail : rien ne partira.",
      "Produit fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.",
    ];
    for (const sentence of sentences) {
      expect(mail.text).toContain(fr(sentence));
      expect(mail.html).toContain(escapeHtml(fr(sentence)));
    }
    const url = "https://app.example.test/envois-en-attente";
    expect(mail.text.split("\n")).toContain(url);
    expect(mail.text.match(/https?:\/\/\S+/g)).toEqual([url]);
    expect([...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(
      [url],
    );
    expect(mail.html).toContain(`>${url}</a>`);
    expect(mail.html).not.toContain("<img");
    expect(mail.html).not.toContain("<script");
  });
});

describe("a held send through the real send_message tool", () => {
  it("sends one fixed e-mail to the user, with no recipient, size, title, text or name", async () => {
    const { a, b } = await taintedPair("p4-hm-one");
    const sent = await send(b, a, CANARY);
    expect(sent.structured?.status).toBe("pending");
    const pendingId = idOf(sent.text);
    expect(pendingId).toHaveLength(32);

    await vi.waitFor(() => {
      expect(mailsOf(b.email)).toHaveLength(1);
    });
    const mail = mailsOf(b.email)[0];
    if (!mail) {
      throw new Error("no mail");
    }
    expect(mail.to).toBe(b.email);
    expect(mail.text).toContain(
      fr(
        "Votre Claude a demandé un envoi après avoir lu un message reçu. Il ne part pas tant que vous ne l'avez pas confirmé.",
      ),
    );
    expect(mail.text).toContain(
      fr(
        "Vous n'attendiez pas cet envoi ? Ouvrez la page et annulez-le, ou ignorez cet e-mail : rien ne partira.",
      ),
    );
    expect(mail.text).toContain(
      fr(
        `${env.PRODUCT_NAME} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
      ),
    );
    expect(mail.text.split("\n")).toContain(LINK);
    expect(mail.text.match(/https?:\/\/\S+/g)).toEqual([LINK]);
    expect([...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(
      [LINK],
    );
    expect(mail.html).toContain(`>${LINK}</a>`);
    // No item link, no id of the request.
    for (const part of [mail.subject, mail.text, mail.html]) {
      expect(part).not.toContain(pendingId);
      expect(part).not.toContain("/confirmer/");
      expect(part).not.toContain(a.email);
      expect(part).not.toContain(a.name);
      expect(part).not.toContain(CANARY);
      expect(part).not.toContain("Lancement");
      expect(part).not.toMatch(/caractère/);
    }

    const notificationKey = await notificationId("send_pending", pendingId);
    expect(mail.idempotencyKey).toBe(notificationKey);
    const rows = await heldRows(b.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: notificationKey,
      kind: "send_pending",
      ref_id: pendingId,
      user_id: b.id,
      actor_id: null,
      state: "sent",
      attempts: 1,
      error_class: null,
    });
    for (const value of Object.values(rows[0] ?? {})) {
      expect(String(value)).not.toContain("@");
    }
  });

  it("sends one mail per 10 minutes at most, and none for an identical held send", async () => {
    const { a, b } = await taintedPair("p4-hm-throttle");
    const t0 = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t0);
    const first = await send(b, a, `${CANARY}-1`);
    expect(first.structured?.status).toBe("pending");
    await vi.waitFor(() => {
      expect(mailsOf(b.email)).toHaveLength(1);
    });

    // Identical request: the same pending, no new notification, no new mail.
    vi.setSystemTime(t0 + MINUTE);
    const again = await send(b, a, `${CANARY}-1`);
    expect(idOf(again.text)).toBe(idOf(first.text));
    expect(await heldRows(b.id)).toHaveLength(1);

    // Other content within 10 minutes: held, its row suppressed, nothing sent.
    vi.setSystemTime(t0 + 2 * MINUTE);
    const second = await send(b, a, `${CANARY}-2`);
    expect(second.structured?.status).toBe("pending");
    expect(idOf(second.text)).not.toBe(idOf(first.text));
    const rows = await heldRows(b.id);
    expect(rows.map((row) => row.state)).toEqual(["sent", "suppressed"]);
    await dispatchNotification(env, String(rows[1]?.id));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(mailsOf(b.email)).toHaveLength(1);
    expect((await heldRows(b.id))[1]?.state).toBe("suppressed");

    // More than 10 minutes after the first one: a second mail.
    vi.setSystemTime(t0 + 11 * MINUTE);
    const third = await send(b, a, `${CANARY}-3`);
    expect(third.structured?.status).toBe("pending");
    await vi.waitFor(() => {
      expect(mailsOf(b.email)).toHaveLength(2);
    });
    expect((await heldRows(b.id)).map((row) => row.state)).toEqual([
      "sent",
      "suppressed",
      "sent",
    ]);
  });

  it("writes no notification for a request refused by a cap", async () => {
    const { a, b } = await taintedPair("p4-hm-cap");
    for (const index of [1, 2, 3]) {
      const held = await send(b, a, `${CANARY}-CAP-${index}`);
      expect(held.structured?.status).toBe("pending");
    }
    const before = (await heldRows(b.id)).length;
    expect(before).toBe(3);
    const refused = await send(b, a, `${CANARY}-CAP-4`);
    expect(refused.isError).toBe(true);
    expect(await heldRows(b.id)).toHaveLength(before);
  });
});

describe("a failing provider", () => {
  const resendEnv = {
    ...env,
    EMAIL_TRANSPORT: "resend",
    RESEND_API_KEY: "re_test_key_CANARY",
    EMAIL_FROM: `${env.PRODUCT_NAME} <connexion@mail.example.test>`,
    PUBLIC_BASE_URL: "https://app.example.test",
  } as Env;

  it("ends the row failed and never touches the held request", async () => {
    const { a, b } = await taintedPair("p4-hm-fail");
    const ring = await keyringFromEnv(env);
    const prepared = await prepareSend(
      { db: env.DB, ring, senderId: b.id },
      { to: a.email, brief: briefOfCanary(`${CANARY}-FAIL`) },
    );
    if (!prepared.ok) {
      throw new Error("send not prepared");
    }
    const held = await holdSend(
      env.DB,
      ring,
      prepared.prepared,
      a.id,
      Date.now(),
    );
    if (held.kind !== "held") {
      throw new Error("not held");
    }
    expect(held.notification?.state).toBe("pending");
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response("provider said no", { status: 500 });
    });
    await expect(
      dispatchNotification(resendEnv, String(held.notification?.id)),
    ).resolves.toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(new Headers(calls[0]?.init?.headers).get("idempotency-key")).toBe(
      held.notification?.id,
    );
    const rows = await heldRows(b.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      state: "failed",
      error_class: "send_failed",
      attempts: 1,
    });
    const pending = await env.DB.prepare(
      "SELECT status, ciphertext FROM pending_send WHERE id = ?1",
    )
      .bind(held.pendingId)
      .first<{ status: string; ciphertext: unknown }>();
    expect(pending?.status).toBe("pending");
    expect(pending?.ciphertext).not.toBeNull();
  });

  it("sends the same mail through Resend with the link of the configured host", async () => {
    const { a, b } = await taintedPair("p4-hm-resend");
    const ring = await keyringFromEnv(env);
    const prepared = await prepareSend(
      { db: env.DB, ring, senderId: b.id },
      { to: a.email, brief: briefOfCanary(`${CANARY}-RESEND`) },
    );
    if (!prepared.ok) {
      throw new Error("send not prepared");
    }
    const held = await holdSend(
      env.DB,
      ring,
      prepared.prepared,
      a.id,
      Date.now(),
    );
    if (held.kind !== "held") {
      throw new Error("not held");
    }
    const calls: { init: RequestInit | undefined }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      calls.push({ init });
      return new Response('{"id":"x"}', { status: 200 });
    });
    await dispatchNotification(resendEnv, String(held.notification?.id));
    const body = JSON.parse(String(calls[0]?.init?.body)) as {
      to: string[];
      subject: string;
      text: string;
    };
    expect(body.to).toEqual([b.email]);
    expect(body.subject).toBe(SUBJECT);
    expect(body.text.match(/https?:\/\/\S+/g)).toEqual([
      "https://app.example.test/envois-en-attente",
    ]);
    expect((await heldRows(b.id))[0]?.state).toBe("sent");
  });
});

function briefOfCanary(canary: string) {
  const brief = sampleBrief(canary);
  return {
    title: brief.title ?? "",
    objective: brief.objective ?? "",
    context: brief.context ?? "",
    decisions: brief.decisions ?? "",
    constraints: brief.constraints ?? "",
    openQuestions: brief.open_questions ?? "",
  };
}

describe("the notification table after migration 0010", () => {
  interface Column {
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
    pk: number;
  }

  it("keeps the columns, the unique pair, the index and the foreign keys of phase 3", async () => {
    const info = await env.DB.prepare(
      'PRAGMA table_info("notification")',
    ).all<Column>();
    expect(
      info.results.map((column) => [
        column.name,
        column.type,
        column.notnull,
        column.dflt_value,
        column.pk,
      ]),
    ).toEqual([
      ["id", "TEXT", 1, null, 1],
      ["kind", "TEXT", 1, null, 0],
      ["ref_id", "TEXT", 1, null, 0],
      ["user_id", "TEXT", 1, null, 0],
      ["actor_id", "TEXT", 0, null, 0],
      ["state", "TEXT", 1, null, 0],
      ["attempts", "INTEGER", 1, "0", 0],
      ["created_at", "INTEGER", 1, null, 0],
      ["sent_at", "INTEGER", 0, null, 0],
      ["error_class", "TEXT", 0, null, 0],
    ]);

    const indexes = await env.DB.prepare(
      'PRAGMA index_list("notification")',
    ).all<{
      name: string;
      unique: number;
      origin: string;
    }>();
    const names = indexes.results.map((index) => index.name);
    expect(names).toContain("notification_pair_idx");
    const pair = await env.DB.prepare(
      'PRAGMA index_info("notification_pair_idx")',
    ).all<{ name: string }>();
    expect(pair.results.map((column) => column.name)).toEqual([
      "user_id",
      "actor_id",
      "created_at",
    ]);
    const unique = indexes.results.filter(
      (index) => index.unique === 1 && index.origin === "u",
    );
    expect(unique).toHaveLength(1);
    const uniqueColumns = await env.DB.prepare(
      `PRAGMA index_info("${unique[0]?.name}")`,
    ).all<{ name: string }>();
    expect(uniqueColumns.results.map((column) => column.name)).toEqual([
      "kind",
      "ref_id",
    ]);

    const keys = await env.DB.prepare(
      'PRAGMA foreign_key_list("notification")',
    ).all<{ from: string; table: string; to: string; on_delete: string }>();
    expect(
      keys.results
        .map((key) => [key.from, key.table, key.to, key.on_delete])
        .sort(),
    ).toEqual([
      ["actor_id", "user", "id", "SET NULL"],
      ["user_id", "user", "id", "CASCADE"],
    ]);

    const table = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notification'",
    ).first<{ sql: string }>();
    expect(table?.sql).toMatch(/\) STRICT$/);
    // The rebuild left no temporary table behind.
    const leftovers = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE name LIKE 'notification%' AND type = 'table'",
    ).all<{ name: string }>();
    expect(leftovers.results.map((row) => row.name)).toEqual(["notification"]);
  });

  it("accepts the four kinds and still refuses an unknown one", async () => {
    const owner = await env.DB.prepare(
      'SELECT "id" FROM "user" LIMIT 1',
    ).first<{
      id: string;
    }>();
    if (!owner) {
      throw new Error("no user");
    }
    const insert = (kind: string, ref: string) =>
      env.DB.prepare(
        `INSERT INTO notification (id, kind, ref_id, user_id, actor_id, state, attempts, created_at)
         VALUES (?1, ?2, ?3, ?4, NULL, 'pending', 0, ?5)`,
      )
        .bind(`ntf_schema_${ref}`, kind, ref, owner.id, Date.now())
        .run();
    for (const kind of [
      "message_received",
      "contact_request",
      "contact_confirmed",
      "send_pending",
    ]) {
      await expect(insert(kind, `schema-${kind}`)).resolves.toBeDefined();
    }
    await expect(insert("send_pending_x", "schema-unknown")).rejects.toThrow();
    // UNIQUE (kind, ref_id) still holds.
    await expect(
      env.DB.prepare(
        `INSERT INTO notification (id, kind, ref_id, user_id, state, attempts, created_at)
         VALUES ('ntf_schema_twin', 'send_pending', 'schema-send_pending', ?1, 'pending', 0, ?2)`,
      )
        .bind(owner.id, Date.now())
        .run(),
    ).rejects.toThrow();
    await env.DB.prepare(
      "DELETE FROM notification WHERE id LIKE 'ntf_schema_%'",
    ).run();
  });
});
